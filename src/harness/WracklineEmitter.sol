// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title WracklineEmitter  (MOCK ORIGIN, TEST HARNESS ONLY)
/// @notice Emits the exact Cleara `SettlementAdapterV2.SettlementExecuted` event so the watch's real decoder runs
///         against a log whose encoding the compiler generated. It performs NO settlement and moves NO tokens. Only the
///         deployer can emit (audit C-06): every event costs the watch a reactive transaction and the gate a callback,
///         so an open emitter would let anyone drain both. It exists so the full reactive loop can be exercised
///         repeatably when the real Cleara adapter cannot be driven (its events need keys held by its operators).
///         Never configure it in the same watch as real origins (script/Config.sol has no such mode).
///
/// @dev Honesty rule: any demo, README, video or evidence row that uses this contract as the origin MUST say so.
///      Evidence gathered against this emitter proves the reactive loop and the gate. It does not prove Cleara
///      integration. `docs/EVIDENCE.md` keeps the two columns separate for that reason.
contract WracklineEmitter {
    /// @dev Byte-for-byte the same signature as Cleara's `SettlementAdapterV2.SettlementExecuted`.
    event SettlementExecuted(
        bytes32 indexed obligationId,
        bytes32 indexed settlementId,
        bytes32 indexed residualId,
        address debtor,
        address creditor,
        bytes32 assetClassId,
        address token,
        uint256 amount,
        uint64 expiresAt
    );

    string public constant NOTICE = "MOCK ORIGIN. Emits a Cleara-shaped event. Settles nothing. Not Cleara.";

    uint256 public emitted;

    address public immutable OWNER;

    error NotOwner(address caller);

    constructor() {
        OWNER = msg.sender;
    }

    /// @notice Emit one Cleara-shaped settlement event. Identifiers are derived deterministically from
    ///         `obligationId`, so the same call is reproducible and the gate's commitment key is predictable.
    /// @param obligationId Becomes topic1, the key a gate commitment is bound to.
    /// @param amount Reported settled amount, in whatever units the caller wants to demonstrate.
    function emitSettlement(bytes32 obligationId, uint256 amount) external {
        if (msg.sender != OWNER) revert NotOwner(msg.sender);
        unchecked {
            ++emitted;
        }
        emit SettlementExecuted(
            obligationId,
            keccak256(abi.encode("wrackline.mock.settlement", obligationId)),
            keccak256(abi.encode("wrackline.mock.residual", obligationId)),
            msg.sender,
            address(0xC4ED),
            keccak256("MOCK"),
            address(this),
            amount,
            // forge-lint: disable-next-line(unsafe-typecast)
            uint64(block.timestamp + 1 days)
        );
    }
}
