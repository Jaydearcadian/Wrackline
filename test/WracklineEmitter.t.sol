// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { Vm } from "forge-std/Vm.sol";
import { WracklineEmitter } from "../src/harness/WracklineEmitter.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";

contract WracklineEmitterTest is Test {
    WracklineEmitter internal emitter;

    function setUp() public {
        emitter = new WracklineEmitter();
    }

    /// @notice The mock must be indistinguishable from Cleara to the watch's decoder: same topic0, same topic count,
    ///         same data length, same amount offset.
    function test_emitsExactlyTheClearaV2Shape() public {
        vm.recordLogs();
        emitter.emitSettlement(bytes32(uint256(42)), 1.5e18);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(logs.length, 1);
        assertEq(logs[0].emitter, address(emitter));
        assertEq(uint256(logs[0].topics[0]), OriginEvents.CLEARA_SETTLEMENT_EXECUTED, "same topic0 as Cleara V2");
        assertEq(logs[0].topics.length, OriginEvents.CLEARA_OPCODE, "LOG4");
        assertEq(logs[0].topics[1], bytes32(uint256(42)), "topic1 is the obligation key");
        assertEq(logs[0].data.length, OriginEvents.CLEARA_DATA_LENGTH, "six static words");

        bytes memory d = logs[0].data;
        uint256 amount;
        assembly {
            amount := mload(add(add(d, 0x20), 128))
        }
        assertEq(amount, 1.5e18, "amount at the offset the decoder reads");
    }

    function test_identifiersAreDeterministic() public {
        vm.recordLogs();
        emitter.emitSettlement(bytes32(uint256(7)), 1);
        emitter.emitSettlement(bytes32(uint256(7)), 1);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs[0].topics[2], logs[1].topics[2], "settlementId reproducible");
        assertEq(logs[0].topics[3], logs[1].topics[3], "residualId reproducible");
        assertEq(emitter.emitted(), 2);
    }

    function test_carriesAVisibleMockNotice() public view {
        assertGt(bytes(emitter.NOTICE()).length, 0);
        assertEq(keccak256(bytes(emitter.NOTICE())) == keccak256(bytes("")), false);
    }
}
