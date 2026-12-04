// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice DEMO metric source for the detection breaker. Emits a metric event shaped like the ones a detector watches: an
///         indexed account and a non-indexed amount as the first data word. Only the deployer can emit (audit C-09):
///         a detector trusts its metric, so a permissionless demo metric would let anyone freeze the guarded scope. In
///         a real deployment the detector watches a real contract's event instead.
contract MetricEmitter {
    event Withdrawal(address indexed account, uint256 amount);

    error NotOwner(address caller);

    address public immutable OWNER;

    constructor() {
        OWNER = msg.sender;
    }

    function emitWithdrawal(address account, uint256 amount) external {
        if (msg.sender != OWNER) revert NotOwner(msg.sender);
        emit Withdrawal(account, amount);
    }
}
