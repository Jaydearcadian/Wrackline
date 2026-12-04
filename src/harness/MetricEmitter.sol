// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice DEMO metric source for the detection breaker. Emits a metric event shaped like the ones a detector watches: an
///         indexed account and a non-indexed amount as the first data word. Anyone can call it: it exists so a detector
///         can be exercised on demand. In a real deployment the detector watches a real contract's event instead.
contract MetricEmitter {
    event Withdrawal(address indexed account, uint256 amount);

    function emitWithdrawal(address account, uint256 amount) external {
        emit Withdrawal(account, amount);
    }
}
