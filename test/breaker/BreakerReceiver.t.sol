// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { AbstractPayer } from "@reactive/src/base/AbstractPayer.sol";
import { BreakerReceiver } from "../../src/breaker/BreakerReceiver.sol";
import { IBreakerReceiver } from "../../src/breaker/IBreakerReceiver.sol";
import { OmniTest } from "../utils/OmniHarness.sol";

contract BreakerReceiverTest is OmniTest {
    address internal WATCH;
    address internal guardian = makeAddr("guardian");
    bytes32 internal constant SCOPE = keccak256("vault.base");
    bytes32 internal constant GLOBAL = bytes32(0);
    uint64 internal constant DELAY = 1 hours;
    address internal constant CONTROLLER = address(0xC047);

    BreakerReceiver internal recv;

    function setUp() public override {
        super.setUp();
        WATCH = makeAddr("watch");
        recv = new BreakerReceiver(IPayable(payable(address(proxy))), WATCH, guardian, DELAY);
    }

    function _trip(bytes32 scope) internal returns (bool delivered, bool ok) {
        bytes memory payload = abi.encodeCall(IBreakerReceiver.trip, (address(0), scope, SEPOLIA, CONTROLLER, 0xABCD));
        (delivered, ok,) = proxy.execute(address(recv), payload, 400_000, WATCH);
    }

    /*//////////////////////////////////////////////////////////////
                               CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    function test_constructorSetsImmutablesAndGuardian() public view {
        assertEq(address(recv._SERVICE_PROVIDER()), address(proxy));
        assertEq(recv._CALLBACK_SENDER(), WATCH);
        assertEq(recv.guardian(), guardian);
        assertEq(recv.UNFREEZE_DELAY(), DELAY);
    }

    function test_constructorRejectsZeros() public {
        vm.expectRevert(BreakerReceiver.ZeroAddress.selector);
        new BreakerReceiver(IPayable(payable(address(proxy))), address(0), guardian, DELAY);
        vm.expectRevert(BreakerReceiver.ZeroAddress.selector);
        new BreakerReceiver(IPayable(payable(address(proxy))), WATCH, address(0), DELAY);
    }

    /*//////////////////////////////////////////////////////////////
                              FREEZE (CALLBACK)
    //////////////////////////////////////////////////////////////*/

    function test_authenticatedTripFreezesScope() public {
        assertFalse(recv.isFrozen(SCOPE));
        vm.expectEmit(true, false, false, true, address(recv));
        emit BreakerReceiver.Frozen(SCOPE, SEPOLIA, CONTROLLER, 0xABCD);
        (bool delivered, bool ok) = _trip(SCOPE);
        assertTrue(delivered);
        assertTrue(ok);
        assertTrue(recv.isFrozen(SCOPE));
        assertEq(recv.tripsReceived(), 1);
        BreakerReceiver.FrozenInfo memory fi = recv.frozenInfo(SCOPE);
        assertTrue(fi.frozen);
        assertEq(fi.originController, CONTROLLER);
        assertEq(fi.originTxHash, 0xABCD);
    }

    function test_globalTripFreezesEveryScope() public {
        _trip(GLOBAL);
        assertTrue(recv.isFrozen(GLOBAL));
        assertTrue(recv.isFrozen(SCOPE), "a specific scope reads frozen when GLOBAL is frozen");
        assertTrue(recv.isFrozen(keccak256("anything.else")));
    }

    function test_directCallerIsRejectedEvenWithRightInjectedAddress() public {
        // Guard 1: must come through the callback proxy.
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(0xBAD), address(proxy)));
        recv.trip(WATCH, SCOPE, SEPOLIA, CONTROLLER, 1);
        assertFalse(recv.isFrozen(SCOPE));
    }

    function test_wrongReactiveSenderThroughRealProxyIsRejected() public {
        // Guard 2: proxy is genuine, but the request came from a different reactive contract.
        bytes memory payload = abi.encodeCall(IBreakerReceiver.trip, (address(0), SCOPE, SEPOLIA, CONTROLLER, 1));
        (bool delivered, bool ok,) = proxy.execute(address(recv), payload, 400_000, address(0x0BAD));
        assertTrue(delivered);
        assertFalse(ok, "unauthorised reactive contract must revert");
        assertFalse(recv.isFrozen(SCOPE));
    }

    function test_reTripIsIdempotentAndDoesNotRevert() public {
        _trip(SCOPE);
        vm.expectEmit(true, false, false, false, address(recv));
        emit BreakerReceiver.AlreadyFrozen(SCOPE);
        (bool delivered, bool ok) = _trip(SCOPE);
        assertTrue(delivered);
        assertTrue(ok, "a repeat trip must not revert: a reverting callback is billed with no reason");
        assertEq(recv.tripsReceived(), 2);
    }

    /*//////////////////////////////////////////////////////////////
                            LOCAL, SLOW UNFREEZE
    //////////////////////////////////////////////////////////////*/

    function test_unfreezeIsLocalGuardianOnly() public {
        _trip(SCOPE);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.NotGuardian.selector, address(this)));
        recv.requestUnfreeze(SCOPE);
    }

    function test_unfreezeRequiresFrozenScope() public {
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.NotFrozen.selector, SCOPE));
        recv.requestUnfreeze(SCOPE);
    }

    function test_unfreezeHonoursTheDelay() public {
        _trip(SCOPE);
        vm.startPrank(guardian);
        uint64 readyAt = uint64(block.timestamp) + DELAY;
        vm.expectEmit(true, false, false, true, address(recv));
        emit BreakerReceiver.UnfreezeRequested(SCOPE, readyAt);
        recv.requestUnfreeze(SCOPE);

        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.UnfreezeNotReady.selector, SCOPE, readyAt));
        recv.executeUnfreeze(SCOPE);
        assertTrue(recv.isFrozen(SCOPE), "still frozen before the delay");

        vm.warp(readyAt);
        recv.executeUnfreeze(SCOPE);
        vm.stopPrank();
        assertFalse(recv.isFrozen(SCOPE), "unfrozen only after the delay");
    }

    function test_executeWithoutRequestReverts() public {
        _trip(SCOPE);
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.NoUnfreezePending.selector, SCOPE));
        recv.executeUnfreeze(SCOPE);
    }

    function test_cancelUnfreeze() public {
        _trip(SCOPE);
        vm.startPrank(guardian);
        recv.requestUnfreeze(SCOPE);
        recv.cancelUnfreeze(SCOPE);
        vm.warp(block.timestamp + DELAY + 1);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.NoUnfreezePending.selector, SCOPE));
        recv.executeUnfreeze(SCOPE);
        vm.stopPrank();
        assertTrue(recv.isFrozen(SCOPE));
    }

    /// @notice A fresh trip during a pending unfreeze cancels the unfreeze: the danger is back.
    function test_tripDuringPendingUnfreezeCancelsIt() public {
        _trip(SCOPE);
        vm.prank(guardian);
        recv.requestUnfreeze(SCOPE);
        assertTrue(recv.unfreezeReadyAt(SCOPE) != 0);

        vm.expectEmit(true, false, false, false, address(recv));
        emit BreakerReceiver.UnfreezeCancelled(SCOPE);
        _trip(SCOPE); // re-trip

        assertEq(recv.unfreezeReadyAt(SCOPE), 0, "pending unfreeze was cancelled");
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.NoUnfreezePending.selector, SCOPE));
        recv.executeUnfreeze(SCOPE);
    }

    /// @notice There is no cross-chain unfreeze. The callback can only ever freeze. This pins that.
    function test_noCrossChainUnfreezeExists() public {
        _trip(SCOPE);
        vm.prank(guardian);
        recv.requestUnfreeze(SCOPE);
        vm.warp(block.timestamp + DELAY);
        // Re-delivering the trip callback (the only cross-chain entry) must not unfreeze; it cancels the unfreeze.
        _trip(SCOPE);
        assertTrue(recv.isFrozen(SCOPE), "the only cross-chain callback freezes, never unfreezes");
    }

    function test_guardianCanBeRotated() public {
        address next = makeAddr("next");
        vm.prank(guardian);
        recv.setGuardian(next);
        assertEq(recv.guardian(), guardian, "two-step: unchanged until accepted");
        vm.prank(next);
        recv.acceptGuardian();
        assertEq(recv.guardian(), next);
        _trip(SCOPE);
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.NotGuardian.selector, guardian));
        recv.requestUnfreeze(SCOPE);
        vm.prank(next);
        recv.requestUnfreeze(SCOPE);
    }
}
