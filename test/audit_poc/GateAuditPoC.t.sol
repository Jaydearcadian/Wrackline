// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGate } from "../../src/WracklineGate.sol";
import { IWracklineGate } from "../../src/interfaces/IWracklineGate.sol";
import { OriginEvents } from "../../src/libraries/OriginEvents.sol";
import { OmniTest } from "../utils/OmniHarness.sol";
import { MockToken } from "../mocks/Tokens.sol";

/// @notice AUDIT REGRESSION tests for WracklineGate. Each `test_Cxx_*` keeps the attack setup of the original PoC and
///         now passes because the attack FAILS. The `test_refuted_*` tests still pass because the suspected issue is
///         absent.
contract GateAuditPoC is OmniTest {
    address internal constant WATCH = address(0xA7C4);
    address internal constant ORIGIN = address(0xC1EA);
    bytes32 internal constant KEY = keccak256("obligation-42");
    uint64 internal constant DELAY = 1 hours;
    uint256 internal constant TOPIC = OriginEvents.CLEARA_SETTLEMENT_EXECUTED;

    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");
    address internal attacker = makeAddr("attacker");

    WracklineGate internal gate;
    MockToken internal usdc;

    function setUp() public override {
        super.setUp();
        gate = new WracklineGate(IPayable(payable(address(proxy))), WATCH, DELAY);
        usdc = new MockToken();
        usdc.mint(sponsor, 1_000_000_000);
        vm.prank(sponsor);
        usdc.approve(address(gate), type(uint256).max);
    }

    function _p(address tok, address ben, uint128 amount) internal view returns (WracklineGate.CommitParams memory) {
        return WracklineGate.CommitParams({
            originChainId: SEPOLIA,
            originContract: ORIGIN,
            key: KEY,
            beneficiary: ben,
            token: tok,
            amount: amount,
            minOriginAmount: 0,
            reclaimAfter: uint64(block.timestamp) + DELAY,
            requiredTopic0: 0
        });
    }

    function _route(bytes32 key, uint256 txHash) internal returns (bool ok) {
        bytes memory payload =
            abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, ORIGIN, key, TOPIC, 1e18, txHash, 0));
        (, ok,) = proxy.execute(address(gate), payload, 400_000, WATCH);
    }

    /// @notice C-05 (fixed): a squatter front-runs the sponsor with a 1-unit junk-token commitment on the same key. The
    ///         sponsor's commit still succeeds, because the id includes the sponsor, and keeps working after the squatter
    ///         reclaims.
    function test_C05_keySquattingBlocksRealSponsorForever() public {
        MockToken junk = new MockToken();
        junk.mint(attacker, 1);
        vm.startPrank(attacker);
        junk.approve(address(gate), 1);
        bytes32 squat = gate.commit(_p(address(junk), attacker, 1));
        vm.stopPrank();

        vm.prank(sponsor);
        bytes32 id = gate.commit(_p(address(usdc), beneficiary, 1_000_000));
        assertTrue(id != squat, "different sponsors, different ids");
        assertEq(id, gate.commitmentIdOf(SEPOLIA, ORIGIN, KEY, sponsor, 0));
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Funded);

        vm.warp(block.timestamp + DELAY);
        vm.prank(attacker);
        gate.reclaim(squat);
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Funded, "unaffected by the squatter");
    }

    /// @notice C-05 (fixed, impact on release): the genuine origin event records ONE proof. The squatter's dummy
    ///         commitment no longer consumes it: the real sponsor's commitment is released against the same proof.
    function test_C05_realEventReleasesSquatterCommitment() public {
        MockToken junk = new MockToken();
        junk.mint(attacker, 1);
        vm.startPrank(attacker);
        junk.approve(address(gate), 1);
        bytes32 squat = gate.commit(_p(address(junk), attacker, 1));
        vm.stopPrank();
        vm.prank(sponsor);
        bytes32 id = gate.commit(_p(address(usdc), beneficiary, 1_000_000));

        assertTrue(_route(KEY, 0xABC));
        bytes32 eventId = gate.eventIdOf(SEPOLIA, ORIGIN, 0xABC, 0);
        gate.release(squat, eventId);
        gate.release(id, eventId);
        assertEq(usdc.balanceOf(beneficiary), 1_000_000, "the real beneficiary is paid");
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
    }

    /// @notice C-05: an attacker cannot pre-compute and occupy the sponsor's id either: it depends on msg.sender.
    function test_C05_attackerCannotOccupySponsorId() public {
        bytes32 sponsorId = gate.commitmentIdOf(SEPOLIA, ORIGIN, KEY, sponsor, 0);
        MockToken junk = new MockToken();
        junk.mint(attacker, 10);
        vm.startPrank(attacker);
        junk.approve(address(gate), 10);
        assertTrue(gate.commit(_p(address(junk), attacker, 1)) != sponsorId);
        vm.stopPrank();
        assertTrue(gate.commitmentOf(sponsorId).status == WracklineGate.Status.None);
    }

    /// @notice Refutes a suspected issue: a spoofed direct call to route() with the correct watch address as rvmId is
    ///         rejected, because msg.sender is not the proxy.
    function test_refuted_directRouteCallWithSpoofedRvmIdReverts() public {
        vm.prank(sponsor);
        gate.commit(_p(address(usdc), beneficiary, 1_000_000));
        vm.prank(attacker);
        vm.expectRevert();
        gate.route(WATCH, SEPOLIA, ORIGIN, KEY, TOPIC, 1e18, 1, 0);
    }

    /// @notice Refutes a suspected issue: a callback for the same key from a DIFFERENT origin contract (for example the
    ///         mock emitter) cannot release the commitment.
    function test_refuted_otherOriginContractCannotReleaseKey() public {
        vm.prank(sponsor);
        bytes32 id = gate.commit(_p(address(usdc), beneficiary, 1_000_000));
        bytes memory payload =
            abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, address(0xE111), KEY, TOPIC, 1e18, 7, 0));
        (, bool ok,) = proxy.execute(address(gate), payload, 400_000, WATCH);
        assertTrue(ok);
        bytes32 eventId = gate.eventIdOf(SEPOLIA, address(0xE111), 7, 0);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.WrongKey.selector, id, eventId));
        gate.release(id, eventId);
        assertEq(uint8(gate.commitmentOf(id).status), uint8(WracklineGate.Status.Funded));
    }
}
