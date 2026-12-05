// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IBreakerReceiver } from "./IBreakerReceiver.sol";

/// @title Guardable
/// @notice Inherit this to make a contract freezable by the cross-chain breaker. A protocol OPTS IN by extending it and
///         putting `whenNotFrozen` on the functions that must stop in an emergency.
///
/// @dev The contract points at the `BreakerReceiver` on its own chain and a `scope`. `whenNotFrozen` reverts while that
///      scope, or the GLOBAL scope, is frozen. This is a pull: one cross-chain message flips the receiver's flag and
///      every Guardable on the chain stops at once, with no per-contract message and no bound on how many are protected.
///
///      This can only contain, not prevent: an exploit that completes in one transaction finishes before any
///      cross-chain message arrives. What a freeze stops is the same attack, or the same compromised key, reaching the
///      functions guarded here on this chain after the decision is made. Choose which functions to guard accordingly:
///      guard the ones that move value or authority, not reads.
abstract contract Guardable {
    /// @notice The breaker on this chain. Immutable: a guard that could be repointed is not a guard.
    IBreakerReceiver public immutable BREAKER;
    /// @notice This contract's scope. `bytes32(0)` means it only responds to a GLOBAL trip.
    bytes32 public immutable BREAKER_SCOPE;

    error Frozen(bytes32 scope);
    error InvalidBreaker(address breaker);

    /// @dev The breaker must be a deployed contract (audit C-16). An EOA or a typo would make every `whenNotFrozen`
    ///      call revert forever, which is a permanent freeze nobody can lift.
    constructor(IBreakerReceiver breaker_, bytes32 scope_) {
        if (address(breaker_).code.length == 0) revert InvalidBreaker(address(breaker_));
        BREAKER = breaker_;
        BREAKER_SCOPE = scope_;
    }

    modifier whenNotFrozen() {
        _requireNotFrozen();
        _;
    }

    function _requireNotFrozen() internal view {
        if (BREAKER.isFrozen(BREAKER_SCOPE)) revert Frozen(BREAKER_SCOPE);
    }

    /// @notice Convenience view for a UI or an agent.
    function frozen() public view returns (bool) {
        return BREAKER.isFrozen(BREAKER_SCOPE);
    }
}
