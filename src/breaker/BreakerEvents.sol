// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title BreakerEvents
/// @notice Event identities the breaker subscribes to, and the scope convention. The watch's `topic0` is re-derived
///         from the signature in `test/breaker/BreakerEvents.t.sol`, so a typo fails the build instead of subscribing
///         to nothing.
library BreakerEvents {
    /// @dev `GuardianController.BreakerTripped(bytes32 indexed scope, address indexed guardian, string reason)`.
    ///      Two indexed topics, so it arrives as LOG3 and the reason string is the only data.
    uint256 internal constant BREAKER_TRIPPED = 0x85af8cf04395c2a1b8c769460f390bb0ff2f89b64c20fc1d3884bcd15cc3d54d;

    /// @dev The scope every guard also honours. Tripping GLOBAL freezes everything, whatever its own scope.
    bytes32 internal constant GLOBAL_SCOPE = bytes32(0);

    uint256 internal constant TRIPPED_OPCODE = 3;
}
