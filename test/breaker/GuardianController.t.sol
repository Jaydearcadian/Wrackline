// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { GuardianController } from "../../src/breaker/GuardianController.sol";

contract GuardianControllerTest is Test {
    GuardianController internal gc;
    address internal owner = makeAddr("owner");
    address internal guardian = makeAddr("guardian");
    address internal stranger = makeAddr("stranger");

    function setUp() public {
        gc = new GuardianController(owner);
    }

    function test_constructorMakesOwnerAGuardian() public view {
        assertEq(gc.owner(), owner);
        assertTrue(gc.isGuardian(owner));
    }

    function test_constructorRejectsZero() public {
        vm.expectRevert(GuardianController.ZeroAddress.selector);
        new GuardianController(address(0));
    }

    function test_onlyGuardianCanTrip() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(GuardianController.NotGuardian.selector, stranger));
        gc.trip(keccak256("s"), "x");
    }

    function test_tripEmitsAndCounts() public {
        vm.prank(owner);
        vm.expectEmit(true, true, false, true, address(gc));
        emit GuardianController.BreakerTripped(keccak256("s"), owner, "reason");
        gc.trip(keccak256("s"), "reason");
        assertEq(gc.tripCount(keccak256("s")), 1);
    }

    function test_reTripIsAllowed() public {
        vm.startPrank(owner);
        gc.trip(keccak256("s"), "a");
        gc.trip(keccak256("s"), "b");
        vm.stopPrank();
        assertEq(gc.tripCount(keccak256("s")), 2);
    }

    function test_ownerManagesGuardians() public {
        vm.prank(owner);
        gc.setGuardian(guardian, true);
        assertTrue(gc.isGuardian(guardian));
        vm.prank(guardian);
        gc.trip(keccak256("s"), "by delegate");

        vm.prank(owner);
        gc.setGuardian(guardian, false);
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(GuardianController.NotGuardian.selector, guardian));
        gc.trip(keccak256("s"), "no longer");
    }

    function test_onlyOwnerManagesGuardiansAndOwnership() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(GuardianController.NotOwner.selector, stranger));
        gc.setGuardian(stranger, true);
        vm.expectRevert(abi.encodeWithSelector(GuardianController.NotOwner.selector, stranger));
        gc.transferOwnership(stranger);
        vm.stopPrank();
    }

    function test_ownershipTransfer() public {
        vm.prank(owner);
        gc.transferOwnership(guardian);
        assertEq(gc.owner(), owner, "two-step: unchanged until accepted");
        vm.prank(guardian);
        gc.acceptOwnership();
        assertEq(gc.owner(), guardian);
        assertFalse(gc.isGuardian(owner), "previous owner's guardian role revoked");
        vm.prank(guardian);
        gc.setGuardian(stranger, true);
        assertTrue(gc.isGuardian(stranger));
    }
}
