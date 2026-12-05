// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { Vm } from "forge-std/Vm.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { GuardianController } from "../../src/breaker/GuardianController.sol";
import { BreakerWatch } from "../../src/breaker/BreakerWatch.sol";
import { BreakerReceiver } from "../../src/breaker/BreakerReceiver.sol";
import { IBreakerReceiver } from "../../src/breaker/IBreakerReceiver.sol";
import { FreezableVault } from "../../src/breaker/FreezableVault.sol";
import { Guardable } from "../../src/breaker/Guardable.sol";
import {
    PlaygroundTripper, PlaygroundGuardian, IGuardianControllerTrip, IBreakerReceiverGuardian
} from "../../src/breaker/Playground.sol";
import { OmniTest } from "../utils/OmniHarness.sol";
import { MockToken } from "../mocks/Tokens.sol";

/// @notice The public playground breaker: anyone trips one scope (with a cooldown) and anyone unfreezes it through the
///         receiver's timelock. Other scopes, GLOBAL, cancelling and the guardian role stay with the owner.
contract PlaygroundTest is OmniTest {
    GuardianController internal gc;
    BreakerWatch internal watch;
    BreakerReceiver internal recv;
    PlaygroundTripper internal tripper;
    PlaygroundGuardian internal pg;
    FreezableVault internal vault;
    FreezableVault internal other;
    MockToken internal token;

    address internal visitor = makeAddr("visitor");
    address internal stranger = makeAddr("stranger");
    bytes32 internal constant SCOPE = keccak256("playground.vault.base");
    bytes32 internal constant OTHER = keccak256("breaker.vault.base");
    uint64 internal constant DELAY = 600;
    uint64 internal constant COOLDOWN = 300;
    uint256 internal txn = 0x1000;

    function setUp() public override {
        super.setUp();
        gc = new GuardianController(address(this));
        watch = new BreakerWatch{ value: 1 ether }(SEPOLIA, address(gc), 400_000);
        recv = new BreakerReceiver(IPayable(payable(address(proxy))), address(watch), address(this), DELAY);
        BreakerWatch.Destination[] memory d = new BreakerWatch.Destination[](1);
        d[0] = BreakerWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(address(recv)));
        watch.setDestinations(d);

        tripper = new PlaygroundTripper(IGuardianControllerTrip(address(gc)), SCOPE, COOLDOWN);
        gc.setGuardian(address(tripper), true);
        pg = new PlaygroundGuardian(IBreakerReceiverGuardian(address(recv)), SCOPE, address(this));
        recv.setGuardian(address(pg));
        vm.prank(stranger);
        pg.accept();
        assertEq(recv.guardian(), address(pg));

        token = new MockToken();
        vault = new FreezableVault(IBreakerReceiver(address(recv)), SCOPE, address(token));
        other = new FreezableVault(IBreakerReceiver(address(recv)), OTHER, address(token));
        token.mint(visitor, 1_000);
        vm.startPrank(visitor);
        token.approve(address(vault), type(uint256).max);
        token.approve(address(other), type(uint256).max);
        vault.deposit(100);
        other.deposit(100);
        vm.stopPrank();
    }

    /// @dev Send `fn` as `who`, then deliver the controller's BreakerTripped log through the watch and the proxy.
    function _tripAs(address who, string memory reason) internal {
        vm.recordLogs();
        vm.prank(who);
        tripper.trip(reason);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter != address(gc)) continue;
            IReactive.LogRecord memory r;
            r.chainId = SEPOLIA;
            r.contractAddress = address(gc);
            r.topic0 = uint256(logs[i].topics[0]);
            r.topic1 = uint256(logs[i].topics[1]);
            r.topic2 = uint256(logs[i].topics[2]);
            r.data = logs[i].data;
            r.opCode = 3;
            r.txHash = ++txn;
            r.blockNumber = block.number;
            deliver(address(watch), r);
            pump();
            return;
        }
        revert("no BreakerTripped log");
    }

    function test_anyoneTripsThePlaygroundScopeAndOnlyThatScope() public {
        _tripAs(visitor, "trying it");
        assertTrue(recv.isFrozen(SCOPE));
        assertFalse(recv.isFrozen(OTHER), "another scope is untouched");
        assertFalse(recv.isFrozen(bytes32(0)), "never GLOBAL");
        vm.prank(visitor);
        vm.expectRevert(abi.encodeWithSelector(Guardable.Frozen.selector, SCOPE));
        vault.withdraw(1);
        vm.prank(visitor);
        other.withdraw(1);
        assertEq(tripper.trips(), 1);
    }

    function test_cooldownBetweenTrips() public {
        _tripAs(visitor, "one");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(PlaygroundTripper.CoolingDown.selector, uint64(block.timestamp) + COOLDOWN));
        tripper.trip("two");
        vm.warp(block.timestamp + COOLDOWN);
        vm.prank(stranger);
        tripper.trip("two");
        assertEq(tripper.trips(), 2);
    }

    function test_reasonIsCapped() public {
        vm.expectRevert(PlaygroundTripper.ReasonTooLong.selector);
        tripper.trip(string(new bytes(121)));
    }

    function test_anyoneUnfreezesThroughTheTimelock() public {
        _tripAs(visitor, "freeze");
        vm.prank(stranger);
        pg.requestUnfreeze();
        uint64 readyAt = recv.unfreezeReadyAt(SCOPE);
        assertEq(readyAt, uint64(block.timestamp) + DELAY);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.UnfreezeNotReady.selector, SCOPE, readyAt));
        pg.executeUnfreeze();
        vm.warp(readyAt);
        vm.prank(visitor);
        pg.executeUnfreeze();
        assertFalse(recv.isFrozen(SCOPE));
        vm.prank(visitor);
        vault.withdraw(1);
    }

    function test_otherScopesCancelAndHandoverAreOwnerOnly() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(PlaygroundGuardian.NotOwner.selector, stranger));
        pg.requestUnfreezeOf(OTHER);
        vm.expectRevert(abi.encodeWithSelector(PlaygroundGuardian.NotOwner.selector, stranger));
        pg.executeUnfreezeOf(OTHER);
        vm.expectRevert(abi.encodeWithSelector(PlaygroundGuardian.NotOwner.selector, stranger));
        pg.cancelUnfreeze(SCOPE);
        vm.expectRevert(abi.encodeWithSelector(PlaygroundGuardian.NotOwner.selector, stranger));
        pg.handOver(stranger);
        vm.stopPrank();
        // The owner can take the role back with the receiver's two-step handover.
        pg.handOver(address(this));
        recv.acceptGuardian();
        assertEq(recv.guardian(), address(this));
    }

    function test_theOwnerIsStillAGuardianOfTheController() public {
        vm.recordLogs();
        gc.trip(OTHER, "owner decision");
        assertEq(vm.getRecordedLogs().length, 1);
    }
}
