// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { Vm } from "forge-std/Vm.sol";
import { WracklineEmitter } from "../src/harness/WracklineEmitter.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";
import { MetricEmitter } from "../src/harness/MetricEmitter.sol";
import { Config } from "../script/Config.sol";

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

/// @notice C-06 / C-09: the demo origins are owner-only, so nobody else can bill the watch and gate they feed.
contract HarnessOwnerOnlyTest is Test {
    function test_mockEmitterIsOwnerOnly() public {
        WracklineEmitter emitter = new WracklineEmitter();
        assertEq(emitter.OWNER(), address(this));
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(WracklineEmitter.NotOwner.selector, stranger));
        emitter.emitSettlement(bytes32(uint256(1)), 1e18);
        assertEq(emitter.emitted(), 0);
    }

    function test_metricEmitterIsOwnerOnly() public {
        MetricEmitter metric = new MetricEmitter();
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(MetricEmitter.NotOwner.selector, stranger));
        metric.emitWithdrawal(stranger, type(uint256).max);
        metric.emitWithdrawal(stranger, 1); // the owner can
    }

    /// @notice C-06: the deploy config has no mode that mixes the mock with real origins.
    function test_configMockOnlyHasExactlyOneOrigin() public pure {
        assertEq(Config.mockOnly(1, Config.SEPOLIA, address(0xE111)).length, 1);
        assertEq(Config.realOrigins(address(1), address(2), 1, 1).length, 3);
    }
}
