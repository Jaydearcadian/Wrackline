// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title OriginEvents
/// @notice The origin events Wrackline subscribes to, emitted by Wrackline's own origin contracts (src/origins/).
///         `test/OriginEvents.t.sol` re-derives every hash from its signature string and checks each log shape against
///         a log the compiler emitted, so a typo here fails the build instead of silently subscribing to nothing.
library OriginEvents {
    /// @dev `SettlementDesk.SettlementExecuted(bytes32 indexed obligationId, address indexed debtor,
    ///      address indexed creditor, address token, uint256 amount)`, Ethereum Sepolia. LOG4; data: token, amount.
    uint256 internal constant SETTLEMENT_EXECUTED = 0xba820109c51e163633ba6476d6ad7b6eb0c448fa2d5aa6e60da4f4d1d120d2b0;

    /// @dev `SagaDesk.SagaRecovered(bytes32 indexed sagaId, address indexed agent, uint256 amount, string reason)`,
    ///      Base Sepolia. LOG3; data: amount, string offset, string length, string bytes.
    uint256 internal constant SAGA_RECOVERED = 0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0;

    /// @dev `SagaDesk.SagaRolledBack(bytes32 indexed,address indexed,uint256,string)`. Same shape as `SagaRecovered`.
    uint256 internal constant SAGA_ROLLED_BACK = 0x625b63217b89beb8b9ddf01a63ef73f3febaa093453b1ac64399e340ba6d8796;

    uint8 internal constant KIND_NONE = 0;
    uint8 internal constant KIND_SETTLEMENT = 1;
    uint8 internal constant KIND_SAGA_RECOVERED = 2;
    uint8 internal constant KIND_SAGA_ROLLED_BACK = 3;

    /// @dev `opCode` is the number of topics in the original log, including topic0.
    uint256 internal constant SETTLEMENT_OPCODE = 4;
    uint256 internal constant SAGA_OPCODE = 3;

    /// @dev Settlement data is two static 32-byte words: token, amount.
    uint256 internal constant SETTLEMENT_DATA_LENGTH = 64;
    /// @dev Byte offset of the `amount` word inside settlement data.
    uint256 internal constant SETTLEMENT_AMOUNT_OFFSET = 32;
    /// @dev Smallest valid saga data: amount, string offset, string length (empty string).
    uint256 internal constant SAGA_MIN_DATA_LENGTH = 96;
}
