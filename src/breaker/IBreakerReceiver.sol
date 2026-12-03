// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice The callback entry point the reactive watch targets, plus the read every `Guardable` contract uses.
interface IBreakerReceiver {
    /// @notice Freeze a scope. Called by Reactive Network through the callback proxy.
    /// @dev The first parameter is reserved: Reactive Network overwrites the first 160 bits of the payload with the
    ///      requesting reactive contract's address, which the receiver authenticates. The watch passes `address(0)`.
    /// @param rvmId_ Injected by Reactive Network: the reactive contract that requested this callback.
    /// @param scope The scope to freeze. `bytes32(0)` is GLOBAL and freezes everything.
    /// @param originChainId Chain the tripping decision was made on.
    /// @param originController The GuardianController that emitted the decision.
    /// @param originTxHash Transaction hash of the decision, for the on-chain record.
    function trip(address rvmId_, bytes32 scope, uint256 originChainId, address originController, uint256 originTxHash)
        external;

    /// @notice True if `scope` is frozen, or if the GLOBAL scope is frozen. This is what `Guardable` reads.
    function isFrozen(bytes32 scope) external view returns (bool);
}
