// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { AbstractPayer } from "@reactive/src/base/AbstractPayer.sol";
import { BreakerWatch } from "../../src/breaker/BreakerWatch.sol";
import { IBreakerReceiver } from "../../src/breaker/IBreakerReceiver.sol";
import { BreakerEvents } from "../../src/breaker/BreakerEvents.sol";
import { OmniTest, MockSystem } from "../utils/OmniHarness.sol";

contract BreakerWatchTest is OmniTest {
    address internal constant CONTROLLER = address(0xC047);
    uint256 internal constant REACTIVE_IGNORE = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
    bytes32 internal constant SCOPE = keccak256("s");
    BreakerWatch internal watch;
    address internal recvBase = makeAddr("recvBase");
    address internal recvSep = makeAddr("recvSep");

    function setUp() public override {
        super.setUp();
        watch = new BreakerWatch{ value: 1 ether }(SEPOLIA, CONTROLLER, 400_000);
        watch.setDestinations(_dests());
    }

    function _dests() internal view returns (BreakerWatch.Destination[] memory d) {
        d = new BreakerWatch.Destination[](2);
        d[0] = BreakerWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(recvBase));
        d[1] = BreakerWatch.Destination(SEPOLIA, IBreakerReceiver(recvSep));
    }

    function _decision(bytes32 scope) internal view returns (IReactive.LogRecord memory r) {
        r.chainId = SEPOLIA;
        r.contractAddress = CONTROLLER;
        r.topic0 = BreakerEvents.BREAKER_TRIPPED;
        r.topic1 = uint256(scope);
        r.opCode = 3;
        r.txHash = 0xABCD;
    }

    function test_subscribesToTheControllerDecisionOnly() public view {
        assertEq(system.subCount(), 1);
        (address sub, uint256 c, address e, uint256 t0, uint256 t1,,) = system.subs(0);
        assertEq(sub, address(watch));
        assertEq(c, SEPOLIA);
        assertEq(e, CONTROLLER);
        assertEq(t0, BreakerEvents.BREAKER_TRIPPED);
        assertEq(t1, REACTIVE_IGNORE);
    }

    function test_constructorRejectsBadConfig() public {
        vm.expectRevert(BreakerWatch.InvalidConfig.selector);
        new BreakerWatch(0, CONTROLLER, 400_000);
        vm.expectRevert(BreakerWatch.InvalidConfig.selector);
        new BreakerWatch(SEPOLIA, address(0), 400_000);
        vm.expectRevert(BreakerWatch.InvalidConfig.selector);
        new BreakerWatch(SEPOLIA, CONTROLLER, 99_999);
    }

    function test_setDestinationsIsOwnerOnlyAndOnce() public {
        BreakerWatch w = new BreakerWatch{ value: 1 ether }(SEPOLIA, CONTROLLER, 400_000);
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(BreakerWatch.NotOwner.selector, address(0xBAD)));
        w.setDestinations(_dests());

        w.setDestinations(_dests());
        assertTrue(w.destinationsSet());
        assertEq(w.destinationCount(), 2);
        vm.expectRevert(BreakerWatch.DestinationsAlreadySet.selector);
        w.setDestinations(_dests());
    }

    function test_setDestinationsRejectsEmptyTooManyAndZero() public {
        BreakerWatch w = new BreakerWatch{ value: 1 ether }(SEPOLIA, CONTROLLER, 400_000);
        BreakerWatch.Destination[] memory none = new BreakerWatch.Destination[](0);
        vm.expectRevert(BreakerWatch.InvalidConfig.selector);
        w.setDestinations(none);

        BreakerWatch.Destination[] memory tooMany = new BreakerWatch.Destination[](9);
        for (uint256 i; i < 9; ++i) tooMany[i] = BreakerWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(recvBase));
        vm.expectRevert(BreakerWatch.InvalidConfig.selector);
        w.setDestinations(tooMany);

        BreakerWatch.Destination[] memory zero = new BreakerWatch.Destination[](1);
        zero[0] = BreakerWatch.Destination(0, IBreakerReceiver(recvBase));
        vm.expectRevert(BreakerWatch.InvalidConfig.selector);
        w.setDestinations(zero);
    }

    function test_reactOnlyFromSystem() public {
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), SYSTEM_ADDR));
        watch.react(_decision(SCOPE));
    }

    function test_decisionFansOutOneRequestPerDestination() public {
        deliver(address(watch), _decision(SCOPE));
        assertEq(watch.seen(), 1);
        assertEq(watch.requested(), 2);
        assertEq(system.requestCount(), 2);

        MockSystem.Request memory r0 = system.requestAt(0);
        assertEq(r0.chainId, BASE_SEPOLIA);
        assertEq(r0.recipient, recvBase);
        assertEq(r0.gasLimit, 400_000);
        assertEq(bytes4(r0.payload), IBreakerReceiver.trip.selector);
        (address slot0, bytes32 scope,,,) =
            abi.decode(_stripSelector(r0.payload), (address, bytes32, uint256, address, uint256));
        assertEq(slot0, address(0), "slot 0 is the reserved placeholder");
        assertEq(scope, SCOPE);

        MockSystem.Request memory r1 = system.requestAt(1);
        assertEq(r1.chainId, SEPOLIA);
        assertEq(r1.recipient, recvSep);
    }

    function test_decisionsBeforeDestinationsSetAreSkipped() public {
        BreakerWatch w = new BreakerWatch{ value: 1 ether }(SEPOLIA, CONTROLLER, 400_000);
        deliver(address(w), _decision(SCOPE));
        assertEq(w.seen(), 1);
        assertEq(w.skipped(), 1);
        assertEq(w.requested(), 0);
    }

    function test_wrongChainEmitterOrTopicIsSkipped() public {
        IReactive.LogRecord memory a = _decision(SCOPE);
        a.chainId = 1;
        deliver(address(watch), a);
        IReactive.LogRecord memory b = _decision(SCOPE);
        b.contractAddress = address(0xFA4E);
        deliver(address(watch), b);
        IReactive.LogRecord memory c = _decision(SCOPE);
        c.topic0 = 0x1234;
        deliver(address(watch), c);
        assertEq(watch.seen(), 3);
        assertEq(watch.skipped(), 3);
        assertEq(watch.requested(), 0);
    }

    function test_globalScopeFansOut() public {
        deliver(address(watch), _decision(BreakerEvents.GLOBAL_SCOPE));
        assertEq(watch.requested(), 2);
        (, bytes32 scope,,,) =
            abi.decode(_stripSelector(system.requestAt(0).payload), (address, bytes32, uint256, address, uint256));
        assertEq(scope, bytes32(0));
    }

    function _stripSelector(bytes memory payload) internal pure returns (bytes memory out) {
        out = new bytes(payload.length - 4);
        for (uint256 i = 0; i < out.length; ++i) out[i] = payload[i + 4];
    }

    /// @notice C-16: the watch can be wound down. Pause unsubscribes, a queued decision is skipped, resume restores.
    function test_pauseUnsubscribesAndSkipsQueuedLogs() public {
        assertEq(system.subCount(), 1);
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(BreakerWatch.NotOwner.selector, address(0xBAD)));
        watch.pause();
        watch.pause();
        assertFalse(watch.active());
        assertEq(system.subCount(), 0);
        vm.expectRevert(BreakerWatch.AlreadyPaused.selector);
        watch.pause();

        deliver(address(watch), _decision(SCOPE));
        assertEq(watch.requested(), 0, "a queued decision after pause requests nothing");
        assertEq(watch.skipped(), 1);

        watch.resume();
        assertTrue(watch.active());
        assertEq(system.subCount(), 1);
        vm.expectRevert(BreakerWatch.NotPaused.selector);
        watch.resume();
        deliver(address(watch), _decision(SCOPE));
        assertEq(watch.requested(), 2);
    }
}
