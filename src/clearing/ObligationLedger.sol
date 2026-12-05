// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ICollateralVault } from "./ISettlementVault.sol";

/// @title ObligationLedger  (EXPERIMENT)
/// @notice One per chain and per token. A debtor registers what THEY owe, so nobody can register a debt in someone
///         else's name, and registering LOCKS the amount from the debtor's balance in the bound SettlementVault, so
///         nobody can register a debt they cannot pay. A clearer closes an epoch, which the reactive ClearingEngine
///         reacts to. Single-token by design, so netting is over participants only; a second token is a second ledger.
///
/// @dev Enforced here, at registration, so the engine never sees an epoch it cannot clear:
///      - amount in [MIN_AMOUNT, type(uint128).max] (audit C-01);
///      - at most MAX_OBLIGATIONS_PER_EPOCH obligations and MAX_PARTICIPANTS distinct addresses (debtors and
///        creditors) per epoch (audit C-02);
///      - the debtor's collateral is locked in the vault, or the registration reverts (audit C-03).
///      The engine needs the obligation count in the close event so it can clear only once it has seen them all,
///      which keeps clearing correct whatever order the logs arrive in.
///
///      Binding: the vault's ledger is immutable, and the vault's address is not known when this ledger is deployed,
///      so the deployer binds it once with `bindVault`. Until then `register` reverts.
contract ObligationLedger {
    /// @notice Hard bounds on the constructor caps. They keep the engine's clearing `react()` and the vault's
    ///         settlement callback inside their gas budgets (see test/WorstCaseGas.t.sol).
    uint256 public constant MAX_OBLIGATIONS_LIMIT = 32;
    uint256 public constant MAX_PARTICIPANTS_LIMIT = 8;
    uint256 public constant MAX_AMOUNT = type(uint128).max;

    /// @notice The token all obligations in this ledger are denominated in. Equals the vault's token.
    address public immutable TOKEN;
    address public immutable CLEARER;
    /// @notice The only address that may call `bindVault`, once.
    address public immutable DEPLOYER;
    uint256 public immutable MAX_OBLIGATIONS_PER_EPOCH;
    uint256 public immutable MAX_PARTICIPANTS;
    /// @notice Smallest obligation, in token units. Makes filling an epoch with dust cost real locked collateral.
    uint256 public immutable MIN_AMOUNT;

    /// @notice The SettlementVault collateral is locked in. Set once by `bindVault`.
    ICollateralVault public vault;

    uint256 public epoch;
    mapping(uint256 => uint256) public obligationCount;
    mapping(uint256 => uint256) public participantCount;
    mapping(uint256 => mapping(address => bool)) public isParticipant;
    /// @notice Timestamp of the first registration in an epoch. Zero while the epoch is empty.
    mapping(uint256 => uint64) public openedAt;

    error NotClearer(address caller);
    error NotDeployer(address caller);
    error ZeroParty();
    error SelfDebt();
    error ZeroAmount();
    error AmountTooSmall(uint256 amount, uint256 minimum);
    error AmountTooLarge(uint256 amount);
    error EpochFull();
    error TooManyParticipants();
    error NothingToClear();
    error InvalidConfig();
    error VaultNotBound();
    error VaultAlreadyBound(address vault);

    event ObligationRegistered(
        uint256 indexed epoch, uint256 indexed seq, address indexed debtor, address creditor, uint256 amount
    );
    event ClearingRequested(uint256 indexed epoch, uint256 count);
    event VaultBound(address indexed vault);

    /// @param token Token of every obligation. The vault must hold the same token.
    /// @param clearer Who closes epochs. Anyone may close an epoch that has been open `vault.SETTLEMENT_TIMEOUT()`.
    /// @param maxObligationsPerEpoch 1 to MAX_OBLIGATIONS_LIMIT.
    /// @param maxParticipants 2 to MAX_PARTICIPANTS_LIMIT. Must not exceed the engine's MAX_PARTICIPANTS.
    /// @param minAmount Smallest obligation, at least 1.
    constructor(
        address token,
        address clearer,
        uint256 maxObligationsPerEpoch,
        uint256 maxParticipants,
        uint256 minAmount
    ) {
        if (token == address(0) || clearer == address(0)) revert ZeroParty();
        if (
            maxObligationsPerEpoch == 0 || maxObligationsPerEpoch > MAX_OBLIGATIONS_LIMIT || maxParticipants < 2
                || maxParticipants > MAX_PARTICIPANTS_LIMIT || minAmount == 0 || minAmount > MAX_AMOUNT
        ) revert InvalidConfig();
        TOKEN = token;
        CLEARER = clearer;
        DEPLOYER = msg.sender;
        MAX_OBLIGATIONS_PER_EPOCH = maxObligationsPerEpoch;
        MAX_PARTICIPANTS = maxParticipants;
        MIN_AMOUNT = minAmount;
    }

    /// @notice One-shot: bind the SettlementVault that was deployed with this ledger's address.
    function bindVault(ICollateralVault vault_) external {
        if (msg.sender != DEPLOYER) revert NotDeployer(msg.sender);
        if (address(vault) != address(0)) revert VaultAlreadyBound(address(vault));
        if (address(vault_).code.length == 0 || vault_.LEDGER() != address(this) || vault_.TOKEN() != TOKEN) {
            revert InvalidConfig();
        }
        vault = vault_;
        emit VaultBound(address(vault_));
    }

    /// @notice Register an obligation the caller owes to `creditor`. The caller is always the debtor, and `amount` is
    ///         locked from the caller's free balance in the vault until the epoch settles or is unwound.
    function register(address creditor, uint256 amount) external returns (uint256 seq) {
        ICollateralVault v = vault;
        if (address(v) == address(0)) revert VaultNotBound();
        if (creditor == address(0)) revert ZeroParty();
        if (creditor == msg.sender) revert SelfDebt();
        if (amount == 0) revert ZeroAmount();
        if (amount < MIN_AMOUNT) revert AmountTooSmall(amount, MIN_AMOUNT);
        if (amount > MAX_AMOUNT) revert AmountTooLarge(amount);

        uint256 e = epoch;
        seq = obligationCount[e];
        if (seq >= MAX_OBLIGATIONS_PER_EPOCH) revert EpochFull();
        obligationCount[e] = seq + 1;
        if (seq == 0) openedAt[e] = uint64(block.timestamp);

        uint256 parts = participantCount[e];
        if (!isParticipant[e][msg.sender]) {
            isParticipant[e][msg.sender] = true;
            ++parts;
        }
        if (!isParticipant[e][creditor]) {
            isParticipant[e][creditor] = true;
            ++parts;
        }
        if (parts > MAX_PARTICIPANTS) revert TooManyParticipants();
        participantCount[e] = parts;

        v.lock(e, msg.sender, amount);
        emit ObligationRegistered(e, seq, msg.sender, creditor, amount);
    }

    /// @notice Close the current epoch for clearing and open the next. The count lets the engine know when it has seen
    ///         every obligation for this epoch. Clearer-only, except that anyone may close an epoch that has been open
    ///         for the vault's SETTLEMENT_TIMEOUT, so a missing clearer cannot keep collateral locked.
    function requestClearing() external returns (uint256 closedEpoch, uint256 count) {
        closedEpoch = epoch;
        count = obligationCount[closedEpoch];
        if (count == 0) revert NothingToClear();
        if (msg.sender != CLEARER && block.timestamp < uint256(openedAt[closedEpoch]) + vault.SETTLEMENT_TIMEOUT()) {
            revert NotClearer(msg.sender);
        }
        epoch = closedEpoch + 1;
        vault.close(closedEpoch);
        emit ClearingRequested(closedEpoch, count);
    }

    /// @notice When anyone (not only the clearer) may close the current epoch. Zero while it is empty.
    function openClosableAt() external view returns (uint256) {
        uint64 opened = openedAt[epoch];
        if (opened == 0 || address(vault) == address(0)) return 0;
        return uint256(opened) + vault.SETTLEMENT_TIMEOUT();
    }
}
