// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice The single callback entry point the reactive watch targets. It records a proof; `release` pays.
/// @dev The first parameter is reserved. Reactive Network overwrites the first 160 bits of the callback payload with
///      the address of the reactive contract that requested the callback, so the watch encodes `address(0)` there and
///      the gate authenticates the injected value with `onlyCallbackSender`.
interface IWracklineGate {
    /// @param rvmId_ Injected by Reactive Network: the reactive contract that requested this callback.
    /// @param originChainId_ Chain on which the origin event was emitted.
    /// @param originContract_ Contract that emitted the origin event.
    /// @param key_ Commitment key, taken from topic1 of the origin event (obligationId or sagaId).
    /// @param originTopic0_ Signature hash (topic0) of the origin event, so a commitment can require one outcome.
    /// @param originAmount_ Amount reported by the origin event, in the origin's own token units.
    /// @param originTxHash_ Transaction hash of the origin event, as delivered in the `LogRecord`.
    /// @param originLogIndex_ Log index of the origin event within its block.
    function route(
        address rvmId_,
        uint256 originChainId_,
        address originContract_,
        bytes32 key_,
        uint256 originTopic0_,
        uint256 originAmount_,
        uint256 originTxHash_,
        uint256 originLogIndex_
    ) external;
}
