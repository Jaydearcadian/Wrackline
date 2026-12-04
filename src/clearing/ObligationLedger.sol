// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title ObligationLedger  (EXPERIMENT)
/// @notice One per chain and per token. A debtor registers what THEY owe, so nobody can forge a debt in someone else's
///         name. A clearer closes an epoch, which the reactive ClearingEngine reacts to. Single-token by design, so
///         netting is over participants only; a second token is a second ledger.
///
/// @dev The engine needs the obligation count in the close event so it can clear only once it has seen them all, which
///      keeps clearing correct whatever order the logs arrive in.
contract ObligationLedger {
    /// @notice The token all obligations in this ledger are denominated in. Informational: settlement happens in the
    ///         SettlementVault, which holds the actual token.
    address public immutable TOKEN;
    address public immutable CLEARER;
    uint256 public immutable MAX_OBLIGATIONS_PER_EPOCH;

    uint256 public epoch;
    mapping(uint256 => uint256) public obligationCount;

    error NotClearer(address caller);
    error ZeroParty();
    error SelfDebt();
    error ZeroAmount();
    error EpochFull();
    error NothingToClear();

    event ObligationRegistered(
        uint256 indexed epoch, uint256 indexed seq, address indexed debtor, address creditor, uint256 amount
    );
    event ClearingRequested(uint256 indexed epoch, uint256 count);

    constructor(address token, address clearer, uint256 maxObligationsPerEpoch) {
        if (token == address(0) || clearer == address(0)) revert ZeroParty();
        TOKEN = token;
        CLEARER = clearer;
        MAX_OBLIGATIONS_PER_EPOCH = maxObligationsPerEpoch;
    }

    /// @notice Register an obligation the caller owes to `creditor`. The caller is always the debtor.
    function register(address creditor, uint256 amount) external returns (uint256 seq) {
        if (creditor == address(0)) revert ZeroParty();
        if (creditor == msg.sender) revert SelfDebt();
        if (amount == 0) revert ZeroAmount();
        seq = obligationCount[epoch];
        if (seq >= MAX_OBLIGATIONS_PER_EPOCH) revert EpochFull();
        obligationCount[epoch] = seq + 1;
        emit ObligationRegistered(epoch, seq, msg.sender, creditor, amount);
    }

    /// @notice Close the current epoch for clearing and open the next. The count lets the engine know when it has seen
    ///         every obligation for this epoch.
    function requestClearing() external returns (uint256 closedEpoch, uint256 count) {
        if (msg.sender != CLEARER) revert NotClearer(msg.sender);
        closedEpoch = epoch;
        count = obligationCount[closedEpoch];
        if (count == 0) revert NothingToClear();
        emit ClearingRequested(closedEpoch, count);
        epoch = closedEpoch + 1;
    }
}
