// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title OriginEvents
/// @notice Event identities Wrackline subscribes to. Each `topic0` below was read back from deployed runtime bytecode
///         on its origin chain (see docs/ORIGINS.md). `test/OriginEvents.t.sol` re-derives every hash from its
///         signature string, so a typo here fails the build instead of silently subscribing to nothing.
library OriginEvents {
    /// @dev Cleara `SettlementAdapterV2`, Ethereum Sepolia. Three indexed topics (obligation, settlement, residual) and
    ///      six static data words: debtor, creditor, assetClassId, token, amount, expiresAt. Emits as LOG4.
    ///      NOTE: this is the real nine-field V2 signature. An earlier three-field signature recorded in the
    ///      deliberation ledger does not exist on chain.
    uint256 internal constant CLEARA_SETTLEMENT_EXECUTED =
        0xd06c6eeb166f822ee6f48c5e36bd18923d0b6ce76b09affc5c5c21cf5b132752;

    /// @dev Talos `TalosSagaVault`, Base Sepolia. `SagaRecovered(bytes32 indexed,address indexed,uint256,string)`.
    ///      Two indexed topics. Emits as LOG3. Data: amount, string offset, string length, string bytes.
    uint256 internal constant TALOS_SAGA_RECOVERED = 0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0;

    /// @dev Talos `SagaRolledBack(bytes32 indexed,address indexed,uint256,string)`. Same shape as `SagaRecovered`.
    uint256 internal constant TALOS_SAGA_ROLLED_BACK =
        0x625b63217b89beb8b9ddf01a63ef73f3febaa093453b1ac64399e340ba6d8796;

    uint8 internal constant KIND_NONE = 0;
    uint8 internal constant KIND_CLEARA_SETTLEMENT = 1;
    uint8 internal constant KIND_TALOS_RECOVERED = 2;
    uint8 internal constant KIND_TALOS_ROLLED_BACK = 3;

    /// @dev `opCode` is the number of topics in the original log, including topic0.
    uint256 internal constant CLEARA_OPCODE = 4;
    uint256 internal constant TALOS_OPCODE = 3;

    /// @dev Cleara data is six static 32-byte words.
    uint256 internal constant CLEARA_DATA_LENGTH = 192;
    /// @dev Byte offset of the `amount` word inside Cleara data (debtor, creditor, assetClassId, token, amount).
    uint256 internal constant CLEARA_AMOUNT_OFFSET = 128;
    /// @dev Smallest valid Talos data: amount, string offset, string length (empty string).
    uint256 internal constant TALOS_MIN_DATA_LENGTH = 96;
}
