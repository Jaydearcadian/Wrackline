// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice Emits a metric event shaped like the ones a detector watches: an indexed account and a non-indexed amount as
///         the first data word. Used to produce logs whose encoding the compiler generates.
contract MetricEmitter {
    event Withdrawal(address indexed account, uint256 amount);

    function emitWithdrawal(address account, uint256 amount) external {
        emit Withdrawal(account, amount);
    }
}
