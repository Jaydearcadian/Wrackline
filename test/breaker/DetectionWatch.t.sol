// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { AbstractPayer } from "@reactive/src/base/AbstractPayer.sol";
import { Vm } from "forge-std/Vm.sol";
import { DetectionWatch } from "../../src/breaker/DetectionWatch.sol";
import { BreakerReceiver } from "../../src/breaker/BreakerReceiver.sol";
import { IBreakerReceiver } from "../../src/breaker/IBreakerReceiver.sol";
import { FreezableVault } from "../../src/breaker/FreezableVault.sol";
import { Guardable } from "../../src/breaker/Guardable.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { OmniTest, MockSystem } from "../utils/OmniHarness.sol";
import { MetricEmitter } from "../../src/harness/MetricEmitter.sol";
import { MockToken } from "../mocks/Tokens.sol";

contract DetectionWatchTest is OmniTest {
    uint256 internal constant REACTIVE_IGNORE = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
    uint256 internal constant WITHDRAWAL_TOPIC = uint256(keccak256("Withdrawal(address,uint256)"));
    bytes32 internal constant SCOPE = keccak256("vault.base");

    MetricEmitter internal emitter;
    address internal constant EMITTER_ADDR = address(0x4E71C); // the address the watch pins

    function setUp() public override {
        super.setUp();
        emitter = new MetricEmitter();
    }

    function _deploy(uint256 perEventCap, uint256 cumulativeCap, uint64 windowSeconds)
        internal
        returns (DetectionWatch w)
    {
        w = new DetectionWatch{ value: 1 ether }(
            SEPOLIA,
            EMITTER_ADDR,
            WITHDRAWAL_TOPIC,
            SCOPE,
            DetectionWatch.Rule(perEventCap, cumulativeCap, windowSeconds),
            400_000
        );
        DetectionWatch.Destination[] memory d = new DetectionWatch.Destination[](1);
        d[0] = DetectionWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(address(0xBEEF)));
        w.setDestinations(d);
    }

    /// @dev A real Withdrawal log, re-attributed to the pinned emitter address.
    function _metric(address account, uint256 amount, uint256 txHash) internal returns (IReactive.LogRecord memory r) {
        vm.recordLogs();
        emitter.emitWithdrawal(account, amount);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        r.chainId = SEPOLIA;
        r.contractAddress = EMITTER_ADDR;
        r.topic0 = uint256(logs[0].topics[0]);
        r.topic1 = uint256(logs[0].topics[1]);
        r.data = logs[0].data;
        r.opCode = 2;
        r.txHash = txHash;
    }

    function test_topicMatchesSignature() public pure {
        assertEq(WITHDRAWAL_TOPIC, uint256(keccak256("Withdrawal(address,uint256)")));
    }

    function test_subscribesToTheMetric() public {
        DetectionWatch w = _deploy(1000, 0, 0);
        assertEq(system.subCount(), 1);
        (, uint256 c, address e, uint256 t0,,,) = system.subs(0);
        assertEq(c, SEPOLIA);
        assertEq(e, EMITTER_ADDR);
        assertEq(t0, WITHDRAWAL_TOPIC);
    }

    function test_constructorRejectsRuleWithNoCaps() public {
        vm.expectRevert(DetectionWatch.InvalidConfig.selector);
        new DetectionWatch{ value: 1 ether }(
            SEPOLIA, EMITTER_ADDR, WITHDRAWAL_TOPIC, SCOPE, DetectionWatch.Rule(0, 0, 0), 400_000
        );
    }

    function test_constructorRejectsCumulativeWithoutWindow() public {
        vm.expectRevert(DetectionWatch.InvalidConfig.selector);
        new DetectionWatch{ value: 1 ether }(
            SEPOLIA, EMITTER_ADDR, WITHDRAWAL_TOPIC, SCOPE, DetectionWatch.Rule(0, 1000, 0), 400_000
        );
    }

    /*//////////////////////////////////////////////////////////////
                              PER-EVENT RULE
    //////////////////////////////////////////////////////////////*/

    function test_perEventCapTripsOnBreach() public {
        DetectionWatch w = _deploy(1_000_000, 0, 0);
        deliver(address(w), _metric(address(1), 999_999, 0x1)); // under
        assertEq(w.tripped(), 0);
        assertEq(system.requestCount(), 0);

        deliver(address(w), _metric(address(1), 1_000_001, 0x2)); // over
        assertEq(w.tripped(), 1);
        assertTrue(w.latched());
        assertEq(system.requestCount(), 1, "one freeze callback fanned out");
        MockSystem.Request memory req = system.requestAt(0);
        assertEq(req.chainId, BASE_SEPOLIA);
        assertEq(bytes4(req.payload), IBreakerReceiver.trip.selector);
    }

    function test_exactlyAtCapDoesNotTrip() public {
        DetectionWatch w = _deploy(1_000_000, 0, 0);
        deliver(address(w), _metric(address(1), 1_000_000, 0x1)); // == cap, strictly greater needed
        assertEq(w.tripped(), 0);
    }

    /*//////////////////////////////////////////////////////////////
                         CUMULATIVE (TUMBLING) RULE
    //////////////////////////////////////////////////////////////*/

    function test_cumulativeCapTripsWhenWindowSumExceeds() public {
        DetectionWatch w = _deploy(0, 1_000_000, 1 hours);
        deliver(address(w), _metric(address(1), 400_000, 0x1));
        deliver(address(w), _metric(address(1), 400_000, 0x2));
        assertEq(w.tripped(), 0, "800k still under 1m");
        deliver(address(w), _metric(address(1), 300_000, 0x3)); // 1.1m > 1m
        assertEq(w.tripped(), 1);
        assertEq(w.windowSum(), 1_100_000);
    }

    function test_tumblingWindowResetsAfterElapse() public {
        DetectionWatch w = _deploy(0, 1_000_000, 1 hours);
        deliver(address(w), _metric(address(1), 900_000, 0x1));
        assertEq(w.windowSum(), 900_000);
        vm.warp(block.timestamp + 1 hours + 1);
        deliver(address(w), _metric(address(1), 900_000, 0x2)); // new window, not cumulative with the first
        assertEq(w.tripped(), 0, "window reset, so 900k not 1.8m");
        assertEq(w.windowSum(), 900_000);
    }

    /*//////////////////////////////////////////////////////////////
                           LATCH AND RE-ARM
    //////////////////////////////////////////////////////////////*/

    function test_latchStopsFurtherTripsAndCost() public {
        DetectionWatch w = _deploy(1000, 0, 0);
        deliver(address(w), _metric(address(1), 5000, 0x1));
        assertEq(system.requestCount(), 1);
        // more breaches while latched do nothing and cost nothing
        deliver(address(w), _metric(address(1), 9999, 0x2));
        deliver(address(w), _metric(address(1), 9999, 0x3));
        assertEq(w.tripped(), 1);
        assertEq(system.requestCount(), 1, "no further callbacks while latched");
        assertEq(w.skipped(), 2, "latched events are skipped");
    }

    function test_rearmReenablesDetection() public {
        DetectionWatch w = _deploy(1000, 0, 0);
        deliver(address(w), _metric(address(1), 5000, 0x1));
        assertTrue(w.latched());
        w.rearm();
        assertFalse(w.latched());
        assertEq(w.windowSum(), 0);
        deliver(address(w), _metric(address(1), 5000, 0x2));
        assertEq(w.tripped(), 2, "trips again after re-arm");
        assertEq(system.requestCount(), 2);
    }

    function test_rearmIsOwnerOnlyAndNeedsLatch() public {
        DetectionWatch w = _deploy(1000, 0, 0);
        vm.expectRevert(DetectionWatch.NotLatched.selector);
        w.rearm();
        deliver(address(w), _metric(address(1), 5000, 0x1));
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(DetectionWatch.NotOwner.selector, address(0xBAD)));
        w.rearm();
    }

    /*//////////////////////////////////////////////////////////////
                         FILTERING AND ROBUSTNESS
    //////////////////////////////////////////////////////////////*/

    function test_spoofedEmitterOrWrongTopicIsIgnored() public {
        DetectionWatch w = _deploy(1, 0, 0);
        IReactive.LogRecord memory r = _metric(address(1), 1_000_000, 0x1);
        r.contractAddress = address(0xFA4E); // same topic, wrong emitter
        deliver(address(w), r);
        assertEq(w.tripped(), 0);
        assertEq(w.skipped(), 1);
    }

    function test_reactOnlyFromSystem() public {
        DetectionWatch w = _deploy(1, 0, 0);
        IReactive.LogRecord memory r = _metric(address(1), 1, 0x1); // build first; it makes external calls
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(0xBAD), SYSTEM_ADDR));
        w.react(r);
    }

    function test_beforeDestinationsSetNothingFires() public {
        DetectionWatch w = new DetectionWatch{ value: 1 ether }(
            SEPOLIA, EMITTER_ADDR, WITHDRAWAL_TOPIC, SCOPE, DetectionWatch.Rule(1, 0, 0), 400_000
        );
        deliver(address(w), _metric(address(1), 1_000_000, 0x1));
        assertEq(w.tripped(), 0);
        assertEq(w.skipped(), 1);
    }

    function testFuzz_reactNeverReverts(uint256 amount, bytes calldata data, uint256 opCode) public {
        DetectionWatch w = _deploy(1_000_000, 500_000, 1 hours);
        IReactive.LogRecord memory r;
        r.chainId = SEPOLIA;
        r.contractAddress = EMITTER_ADDR;
        r.topic0 = WITHDRAWAL_TOPIC;
        r.data = data;
        r.opCode = bound(opCode, 0, 4);
        deliver(address(w), r);
        assertEq(w.seen(), 1);
        // and a well-formed one too
        deliver(address(w), _metric(address(1), amount, 0x9));
        assertEq(w.seen(), 2);
    }

    /// @notice End to end through the real pipeline: a large withdrawal event on the origin automatically freezes a
    ///         vault on the destination, no human in the loop.
    function test_endToEndAutomaticFreeze() public {
        // Fresh receiver trusting the detector, and a vault guarded by it.
        DetectionWatch w = new DetectionWatch{ value: 1 ether }(
            SEPOLIA, EMITTER_ADDR, WITHDRAWAL_TOPIC, SCOPE, DetectionWatch.Rule(1_000_000, 0, 0), 400_000
        );
        BreakerReceiver recv =
            new BreakerReceiver(IPayable(payable(address(proxy))), address(w), address(this), 10 minutes);
        DetectionWatch.Destination[] memory d = new DetectionWatch.Destination[](1);
        d[0] = DetectionWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(address(recv)));
        w.setDestinations(d);

        MockToken token = new MockToken();
        FreezableVault vault = new FreezableVault(IBreakerReceiver(address(recv)), SCOPE, address(token));
        address user = makeAddr("user");
        token.mint(user, 10_000_000);
        vm.startPrank(user);
        token.approve(address(vault), type(uint256).max);
        vault.deposit(5_000_000);
        vault.withdraw(1); // works before
        vm.stopPrank();

        // A withdrawal over the cap is observed on the origin.
        deliver(address(w), _metric(user, 2_000_000, 0xABCD));
        assertEq(pump(), 1, "freeze callback delivered");
        assertTrue(recv.isFrozen(SCOPE));

        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(Guardable.Frozen.selector, SCOPE));
        vault.withdraw(1);
    }

    /// @notice C-16: the detector can be wound down. Pause unsubscribes, a queued metric is skipped, resume restores.
    function test_pauseUnsubscribesAndSkipsQueuedLogs() public {
        DetectionWatch w = _deploy(100, 0, 0);
        uint256 subs = system.subCount();
        w.pause();
        assertFalse(w.active());
        assertEq(system.subCount(), subs - 1);
        deliver(address(w), _metric(address(1), 1000, 1));
        assertEq(w.tripped(), 0);
        assertEq(w.skipped(), 1);
        w.resume();
        assertEq(system.subCount(), subs);
        deliver(address(w), _metric(address(1), 1000, 2));
        assertEq(w.tripped(), 1);
    }

    /// @notice C-07: windows longer than MAX_WINDOW_SECONDS are refused.
    function test_constructorRejectsOverlongWindow() public {
        vm.expectRevert(DetectionWatch.InvalidConfig.selector);
        new DetectionWatch(
            SEPOLIA, EMITTER_ADDR, WITHDRAWAL_TOPIC, SCOPE, DetectionWatch.Rule(0, 1, 365 days + 1), 400_000
        );
    }
}
