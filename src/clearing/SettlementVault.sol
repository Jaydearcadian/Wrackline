// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { AbstractCallback } from "@reactive/src/base/AbstractCallback.sol";
import { ISettlementVault, ICollateralVault } from "./ISettlementVault.sol";
import { IERC20Minimal } from "../interfaces/IERC20Minimal.sol";

/// @title SettlementVault  (EXPERIMENT)
/// @notice One per ledger, on the ledger's chain. Participants deposit the ledger's token. Registering an obligation
///         in the bound `ObligationLedger` LOCKS the debtor's collateral here for that epoch, so every obligation the
///         engine nets is fully funded. When the clearing engine delivers a cleared epoch's net payments, the vault
///         moves balances INTERNALLY out of the payers' locks, then returns every participant's unused lock to their
///         free balance. Receivers withdraw when they choose.
///
/// @dev Enforced:
///      - Collateral before netting (audit C-03, C-12). A debtor's net debt is at most its gross debts, and its gross
///        debts are all locked, so a payment can always be made from the lock. A payload that asks a payer for more
///        than it locked is rejected whole (`NettingRejected`) and moves nothing. Shortfalls cannot occur.
///      - Locked funds cannot be withdrawn. Only the free `balanceOf` is withdrawable.
///      - An epoch settles once. A redelivered callback is ignored.
///      - Liveness: if settlement has not landed `SETTLEMENT_TIMEOUT` seconds after the epoch closed, ANYONE may call
///        `unwind(epoch)`, which returns every lock and makes a late callback a no-op (audit C-11). An unwound epoch
///        settles nothing: the gross obligations in it are void as far as this vault is concerned.
///      - Authority is immutables: the callback proxy, the one engine allowed to drive settlement, and the one ledger
///        allowed to lock collateral. No owner.
///      - `deposit` and `withdraw` share a reentrancy lock, and `deposit` credits the measured balance delta (audit
///        C-08). Token calls accept tokens that return no data (USDT style).
contract SettlementVault is AbstractCallback, ISettlementVault, ICollateralVault {
    /// @inheritdoc ICollateralVault
    address public immutable TOKEN;
    /// @inheritdoc ICollateralVault
    address public immutable LEDGER;
    /// @inheritdoc ICollateralVault
    uint64 public immutable SETTLEMENT_TIMEOUT;

    uint64 public constant MIN_SETTLEMENT_TIMEOUT = 10 minutes;
    uint64 public constant MAX_SETTLEMENT_TIMEOUT = 30 days;

    /// @notice Free, withdrawable balance.
    mapping(address => uint256) public balanceOf;
    /// @notice Collateral locked by `account` for `epoch` and not yet paid out or returned.
    mapping(uint256 epoch => mapping(address account => uint256)) public lockedOf;
    /// @notice Every account that locked collateral in an epoch. Bounded by the ledger's participant cap.
    mapping(uint256 epoch => address[]) private _lockers;
    /// @notice When the ledger closed the epoch. Zero while it is open.
    mapping(uint256 epoch => uint64) public closedAt;
    mapping(uint256 => bool) public settled;
    mapping(uint256 => bool) public unwound;

    uint256 private _lock = 1;

    error ZeroAmount();
    error InsufficientBalance();
    error TokenCallFailed();
    error ZeroAddress();
    error LengthMismatch();
    error InvalidConfig();
    error NotLedger(address caller);
    error EpochNotOpen(uint256 epoch);
    error NotClosed(uint256 epoch);
    error AlreadyFinal(uint256 epoch);
    error TooEarly(uint256 epoch, uint64 unwindableAt);
    error Reentrancy();

    event Deposited(address indexed account, uint256 amount);
    event Withdrawn(address indexed account, uint256 amount);
    /// @notice `unlocked` counts the participants whose remaining lock was returned. Same topic0 as the earlier
    ///         `Settled(uint256,uint256,uint256)` whose third word was `shortfalls`.
    event Settled(uint256 indexed epoch, uint256 payments, uint256 unlocked);
    event Netted(uint256 indexed epoch, address indexed from, address indexed to, uint256 amount);
    event AlreadySettled(uint256 indexed epoch);
    event Locked(uint256 indexed epoch, address indexed account, uint256 amount);
    event Unlocked(uint256 indexed epoch, address indexed account, uint256 amount);
    event EpochClosed(uint256 indexed epoch, uint64 unwindableAt);
    /// @notice The payload asked a payer for more than it locked, or named a zero receiver. Nothing moved; the epoch
    ///         stays closed and can be unwound after the deadline.
    event NettingRejected(uint256 indexed epoch);
    event Unwound(uint256 indexed epoch, uint256 unlocked);

    /// @param callbackProxy_ Callback proxy on this chain.
    /// @param engine_ The ClearingEngine (Reactive) allowed to drive settlement.
    /// @param token_ The ledger's token. Must equal `ledger_.TOKEN()`.
    /// @param ledger_ The ObligationLedger allowed to lock collateral. Bind it afterwards with `ledger.bindVault`.
    /// @param settlementTimeout_ Seconds after close before anyone can unwind an unsettled epoch.
    constructor(
        IPayable callbackProxy_,
        address engine_,
        IERC20Minimal token_,
        address ledger_,
        uint64 settlementTimeout_
    ) payable AbstractCallback(callbackProxy_, engine_) {
        if (
            address(callbackProxy_) == address(0) || engine_ == address(0) || address(token_) == address(0)
                || ledger_ == address(0)
        ) revert ZeroAddress();
        if (
            address(token_).code.length == 0 || ledger_.code.length == 0 || settlementTimeout_ < MIN_SETTLEMENT_TIMEOUT
                || settlementTimeout_ > MAX_SETTLEMENT_TIMEOUT || ICollateralVault(ledger_).TOKEN() != address(token_)
        ) revert InvalidConfig();
        TOKEN = address(token_);
        LEDGER = ledger_;
        SETTLEMENT_TIMEOUT = settlementTimeout_;
    }

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    modifier onlyLedger() {
        if (msg.sender != LEDGER) revert NotLedger(msg.sender);
        _;
    }

    /*//////////////////////////////////////////////////////////////
                              DEPOSIT / WITHDRAW
    //////////////////////////////////////////////////////////////*/

    function deposit(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 before = IERC20Minimal(TOKEN).balanceOf(address(this));
        _call(abi.encodeCall(IERC20Minimal.transferFrom, (msg.sender, address(this), amount)));
        uint256 received = IERC20Minimal(TOKEN).balanceOf(address(this)) - before;
        balanceOf[msg.sender] += received;
        emit Deposited(msg.sender, received);
    }

    /// @notice Withdraw from the free balance. Collateral locked for an open or unsettled epoch is not withdrawable.
    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[msg.sender] < amount) revert InsufficientBalance();
        balanceOf[msg.sender] -= amount;
        _call(abi.encodeCall(IERC20Minimal.transfer, (msg.sender, amount)));
        emit Withdrawn(msg.sender, amount);
    }

    /*//////////////////////////////////////////////////////////////
                              LEDGER HOOKS
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc ICollateralVault
    function lock(uint256 epoch, address account, uint256 amount) external onlyLedger {
        if (closedAt[epoch] != 0) revert EpochNotOpen(epoch);
        uint256 bal = balanceOf[account];
        if (bal < amount) revert InsufficientBalance();
        balanceOf[account] = bal - amount;
        uint256 prior = lockedOf[epoch][account];
        if (prior == 0) _lockers[epoch].push(account);
        lockedOf[epoch][account] = prior + amount;
        emit Locked(epoch, account, amount);
    }

    /// @inheritdoc ICollateralVault
    function close(uint256 epoch) external onlyLedger {
        if (closedAt[epoch] != 0) revert EpochNotOpen(epoch);
        uint64 now_ = uint64(block.timestamp);
        closedAt[epoch] = now_;
        emit EpochClosed(epoch, now_ + SETTLEMENT_TIMEOUT);
    }

    /*//////////////////////////////////////////////////////////////
                              SETTLEMENT
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc ISettlementVault
    /// @dev Two guards: the proxy, and the one engine. Never reverts on a business miss (billing): a replay is
    ///      `AlreadySettled`, an inconsistent payload is `NettingRejected`.
    function applyNetting(
        address rvmId_,
        uint256 epoch,
        address[] calldata from,
        address[] calldata to,
        uint256[] calldata amount
    ) external override onlyServiceProvider onlyCallbackSender(rvmId_) {
        uint256 n = from.length;
        if (to.length != n || amount.length != n) revert LengthMismatch();
        if (settled[epoch] || unwound[epoch]) {
            emit AlreadySettled(epoch);
            return;
        }
        if (closedAt[epoch] == 0 || !_covered(epoch, from, to, amount)) {
            emit NettingRejected(epoch);
            return;
        }
        settled[epoch] = true;

        for (uint256 i = 0; i < n; ++i) {
            // Covered above, so this cannot underflow.
            lockedOf[epoch][from[i]] -= amount[i];
            balanceOf[to[i]] += amount[i];
            emit Netted(epoch, from[i], to[i], amount[i]);
        }
        emit Settled(epoch, n, _unlockAll(epoch));
    }

    /// @notice Return every lock of a closed epoch whose settlement has not landed by the deadline. Anyone may call.
    ///         After this a late settlement callback for the epoch is ignored.
    function unwind(uint256 epoch) external {
        uint64 closed = closedAt[epoch];
        if (closed == 0) revert NotClosed(epoch);
        if (settled[epoch] || unwound[epoch]) revert AlreadyFinal(epoch);
        uint64 at = closed + SETTLEMENT_TIMEOUT;
        if (block.timestamp < at) revert TooEarly(epoch, at);
        unwound[epoch] = true;
        emit Unwound(epoch, _unlockAll(epoch));
    }

    function coverDebt() external {
        _coverDebt();
    }

    /*//////////////////////////////////////////////////////////////
                                  VIEWS
    //////////////////////////////////////////////////////////////*/

    function lockersOf(uint256 epoch) external view returns (address[] memory) {
        return _lockers[epoch];
    }

    /// @notice When `unwind(epoch)` becomes callable. Zero while the epoch is open.
    function unwindableAt(uint256 epoch) external view returns (uint64) {
        uint64 closed = closedAt[epoch];
        return closed == 0 ? 0 : closed + SETTLEMENT_TIMEOUT;
    }

    /*//////////////////////////////////////////////////////////////
                                INTERNALS
    //////////////////////////////////////////////////////////////*/

    /// @dev Every payer's total across the payload must fit inside what it locked, and no receiver may be zero.
    ///      Payloads are at most participants - 1 long, so the quadratic aggregation is small.
    function _covered(uint256 epoch, address[] calldata from, address[] calldata to, uint256[] calldata amount)
        private
        view
        returns (bool)
    {
        uint256 n = from.length;
        address[] memory payers = new address[](n);
        uint256[] memory owed = new uint256[](n);
        uint256 k;
        for (uint256 i = 0; i < n; ++i) {
            if (to[i] == address(0)) return false;
            uint256 j;
            while (j < k && payers[j] != from[i]) ++j;
            if (j == k) payers[k++] = from[i];
            owed[j] += amount[i];
        }
        for (uint256 j = 0; j < k; ++j) {
            if (owed[j] > lockedOf[epoch][payers[j]]) return false;
        }
        return true;
    }

    function _unlockAll(uint256 epoch) private returns (uint256 count) {
        address[] storage lockers = _lockers[epoch];
        uint256 n = lockers.length;
        for (uint256 i = 0; i < n; ++i) {
            address a = lockers[i];
            uint256 rem = lockedOf[epoch][a];
            if (rem == 0) continue;
            lockedOf[epoch][a] = 0;
            balanceOf[a] += rem;
            ++count;
            emit Unlocked(epoch, a, rem);
        }
    }

    /// @dev Accepts tokens that return nothing and tokens that return `true` (audit C-16).
    function _call(bytes memory data) private {
        (bool ok, bytes memory ret) = TOKEN.call(data);
        if (!ok || (ret.length != 0 && (ret.length < 32 || !abi.decode(ret, (bool))))) revert TokenCallFailed();
    }
}
