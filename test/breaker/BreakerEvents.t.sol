// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { Vm } from "forge-std/Vm.sol";
import { BreakerEvents } from "../../src/breaker/BreakerEvents.sol";
import { GuardianController } from "../../src/breaker/GuardianController.sol";

/// @notice The watch's subscribed topic0 must equal the hash of the real signature, and must equal the topic the
///         GuardianController actually emits. A typo here would subscribe to nothing and never fire, which for a
///         circuit breaker is the worst possible silent failure.
contract BreakerEventsTest is Test {
    function test_trippedTopicMatchesSignature() public pure {
        assertEq(BreakerEvents.BREAKER_TRIPPED, uint256(keccak256("BreakerTripped(bytes32,address,string)")));
    }

    function test_emittedTopicMatchesConstant() public {
        GuardianController gc = new GuardianController(address(this));
        vm.recordLogs();
        gc.trip(keccak256("vault.base"), "drain detected");
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(logs.length, 1);
        assertEq(uint256(logs[0].topics[0]), BreakerEvents.BREAKER_TRIPPED, "topic0");
        assertEq(logs[0].topics.length, BreakerEvents.TRIPPED_OPCODE, "two indexed topics + topic0 => LOG3");
        assertEq(logs[0].topics[1], keccak256("vault.base"), "topic1 is the scope");
        assertEq(address(uint160(uint256(logs[0].topics[2]))), address(this), "topic2 is the guardian");
        assertEq(abi.decode(logs[0].data, (string)), "drain detected", "reason is the only data word group");
    }

    function test_globalScopeIsZero() public pure {
        assertEq(BreakerEvents.GLOBAL_SCOPE, bytes32(0));
    }
}
