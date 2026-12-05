// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { Vm } from "forge-std/Vm.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";
import { SettlementEmitter, SagaEmitter, LogFactory, RecordedSagaLog } from "./utils/Origins.sol";

/// @notice Every subscribed `topic0` is re-derived from its signature string, and also compared with the topic the
///         compiler actually emits. A typo in `OriginEvents` would subscribe to nothing and fail silently on-chain.
contract OriginEventsTest is Test {
    function test_settlementTopicMatchesSignature() public pure {
        assertEq(
            OriginEvents.SETTLEMENT_EXECUTED,
            uint256(keccak256("SettlementExecuted(bytes32,address,address,address,uint256)"))
        );
    }

    function test_sagaTopicsMatchSignatures() public pure {
        assertEq(OriginEvents.SAGA_RECOVERED, uint256(keccak256("SagaRecovered(bytes32,address,uint256,string)")));
        assertEq(OriginEvents.SAGA_ROLLED_BACK, uint256(keccak256("SagaRolledBack(bytes32,address,uint256,string)")));
    }

    function test_settlementEmittedLogShape() public {
        SettlementEmitter e = new SettlementEmitter();
        vm.recordLogs();
        e.emitSettlement(bytes32(uint256(1)), 5e18);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(logs.length, 1);
        assertEq(uint256(logs[0].topics[0]), OriginEvents.SETTLEMENT_EXECUTED, "topic0");
        assertEq(logs[0].topics.length, OriginEvents.SETTLEMENT_OPCODE, "three indexed + topic0");
        assertEq(logs[0].data.length, OriginEvents.SETTLEMENT_DATA_LENGTH, "two static words: token, amount");
        assertEq(
            abi.decode(_slice(logs[0].data, OriginEvents.SETTLEMENT_AMOUNT_OFFSET), (uint256)), 5e18, "amount word"
        );
    }

    function test_sagaEmittedLogShape() public {
        SagaEmitter e = new SagaEmitter();
        vm.recordLogs();
        e.emitRecovered(bytes32(uint256(7)), 119_400_000, "reason");
        e.emitRolledBack(bytes32(uint256(8)), 42, "reason");
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(uint256(logs[0].topics[0]), OriginEvents.SAGA_RECOVERED);
        assertEq(uint256(logs[1].topics[0]), OriginEvents.SAGA_ROLLED_BACK);
        assertEq(logs[0].topics.length, OriginEvents.SAGA_OPCODE);
        assertEq(abi.decode(logs[0].data, (uint256)), 119_400_000, "amount is the first data word");
    }

    /// @notice SagaContained is deliberately NOT subscribed. Its only amount is "unresolved", not recovered.
    function test_containedIsNotASubscribedTopic() public pure {
        uint256 contained = uint256(keccak256("SagaContained(bytes32,uint256,string)"));
        assertTrue(contained != OriginEvents.SAGA_RECOVERED);
        assertTrue(contained != OriginEvents.SAGA_ROLLED_BACK);
    }

    function test_recordedSagaLogDecodes() public pure {
        assertEq(RecordedSagaLog.record().topic0, OriginEvents.SAGA_RECOVERED, "real topic0");
        assertEq(abi.decode(RecordedSagaLog.record().data, (uint256)), RecordedSagaLog.AMOUNT, "119.4M units");
    }

    function _slice(bytes memory b, uint256 from) private pure returns (bytes memory out) {
        out = new bytes(b.length - from);
        for (uint256 i = 0; i < out.length; ++i) {
            out[i] = b[from + i];
        }
    }
}
