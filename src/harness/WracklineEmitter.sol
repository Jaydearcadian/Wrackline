// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title WracklineEmitter  (MOCK ORIGIN, TEST HARNESS ONLY)
/// @notice Emits the exact `SettlementDesk.SettlementExecuted` event without settling anything or moving any token, so
///         the reactive loop can be exercised with a mock origin. Only the deployer can emit (audit C-06): every event
///         costs the watch a reactive transaction and the gate a callback, so an open emitter would let anyone drain
///         both. Never configure it in the same watch as the real origins (script/Config.sol has no such mode).
///
/// @dev Honesty rule: any demo, README, video or evidence row that uses this contract as the origin MUST say so.
contract WracklineEmitter {
    /// @dev Byte-for-byte the same signature as `SettlementDesk.SettlementExecuted`.
    event SettlementExecuted(
        bytes32 indexed obligationId, address indexed debtor, address indexed creditor, address token, uint256 amount
    );

    string public constant NOTICE = "MOCK ORIGIN. Emits a SettlementDesk-shaped event. Settles nothing.";

    uint256 public emitted;

    address public immutable OWNER;

    error NotOwner(address caller);

    constructor() {
        OWNER = msg.sender;
    }

    /// @notice Emit one settlement-shaped event. `obligationId` becomes topic1, the key a gate commitment names.
    /// @param amount Reported settled amount, in whatever units the caller wants to demonstrate.
    function emitSettlement(bytes32 obligationId, uint256 amount) external {
        if (msg.sender != OWNER) revert NotOwner(msg.sender);
        unchecked {
            ++emitted;
        }
        emit SettlementExecuted(obligationId, msg.sender, address(0xC4ED), address(this), amount);
    }
}
