// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGateAuto } from "../src/WracklineGateAuto.sol";
import { IWracklineGate } from "../src/interfaces/IWracklineGate.sol";
import { Vm } from "forge-std/Vm.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import {
    MockToken,
    RevertingTransferToken,
    GasBurnToken,
    ReturnBombToken,
    ReentrantToken
} from "./mocks/Tokens.sol";

/// @notice The v2 gate pays inside the callback. These tests pin that it pays, that it pays only what a proof
///         releases, that it is bounded, and that it can never make the callback fail.
contract WracklineGateAutoTest is OmniTest {
    address internal constant WATCH = address(0xA7C4);
    address internal constant EMITTER = address(0xE111);
    address internal constant SPONSOR = address(0x5905);
    address internal constant BENEFICIARY = address(0xBEEF);
    bytes32 internal constant KEY = keccak256("obligation-key");
    uint64 internal constant DELAY = 1 days;
    uint128 internal constant AMOUNT = 1_500_000;
    uint256 internal constant TOPIC = uint256(keccak256("Settled(bytes32,uint256)"));
    uint256 internal constant OTHER_TOPIC = uint256(keccak256("RolledBack(bytes32,uint256)"));
    uint64 internal constant CALLBACK_GAS = 1_000_000;

    WracklineGateAuto internal gate;
    MockToken internal token;

    function setUp() public override {
        super.setUp();
        gate = new WracklineGateAuto(IPayable(payable(address(proxy))), WATCH, DELAY);
        token = new MockToken();
    }

    /*//////////////////////////////// helpers ////////////////////////////////*/

    function _fund(address sponsor, address tok) internal {
        MockToken(tok).mint(sponsor, 1_000_000_000);
        vm.prank(sponsor);
        MockToken(tok).approve(address(gate), type(uint256).max);
    }

    function _params(address tok, address beneficiary, uint128 amount, uint128 minOrigin, uint256 required)
        internal
        view
        returns (WracklineGateAuto.CommitParams memory)
    {
        return WracklineGateAuto.CommitParams({
            originChainId: SEPOLIA,
            originContract: EMITTER,
            key: KEY,
            beneficiary: beneficiary,
            token: tok,
            amount: amount,
            minOriginAmount: minOrigin,
            reclaimAfter: uint64(block.timestamp) + DELAY + 1,
            requiredTopic0: required
        });
    }

    function _commit(address sponsor, WracklineGateAuto.CommitParams memory p) internal returns (bytes32) {
        vm.prank(sponsor);
        return gate.commit(p);
    }

    function _commitDefault() internal returns (bytes32) {
        _fund(SPONSOR, address(token));
        return _commit(SPONSOR, _params(address(token), BENEFICIARY, AMOUNT, 0, 0));
    }

    function _routeWith(uint64 gasLimit, uint256 topic, uint256 originAmount, uint256 txHash)
        internal
        returns (bool delivered, bool ok)
    {
        bytes memory payload = abi.encodeCall(
            IWracklineGate.route, (address(0), SEPOLIA, EMITTER, KEY, topic, originAmount, txHash, 0)
        );
        (delivered, ok,) = proxy.execute(address(gate), payload, gasLimit, WATCH);
    }

    function _route(uint256 txHash) internal returns (bool delivered, bool ok) {
        return _routeWith(CALLBACK_GAS, TOPIC, 2_500_000, txHash);
    }

    function _eid(uint256 txHash) internal pure returns (bytes32) {
        return keccak256(abi.encode(SEPOLIA, EMITTER, txHash, uint256(0)));
    }

    /*//////////////////////////////// it pays ////////////////////////////////*/

    function test_callbackPaysTheBeneficiaryWithoutAnyReleaseCall() public {
        bytes32 id = _commitDefault();
        assertEq(token.balanceOf(BENEFICIARY), 0);

        (bool delivered, bool ok) = _route(1);
        assertTrue(delivered && ok, "callback delivered");

        assertEq(token.balanceOf(BENEFICIARY), AMOUNT, "paid in the callback");
        assertEq(token.balanceOf(address(gate)), 0, "gate holds nothing");
        assertTrue(gate.commitmentOf(id).status == WracklineGateAuto.Status.Released);
        assertEq(gate.releasedCount(), 1);
        assertEq(gate.releasingProofOf(id), bytes32(0), "nothing left to release");
    }

    function test_theReceiptAndTheSummaryAreEmitted() public {
        bytes32 id = _commitDefault();
        vm.recordLogs();
        _route(1);
        bytes32 wracklined = keccak256("Wracklined(bytes32,bytes32,address,address,uint128,uint256,bytes32,bool)");
        bytes32 auto_ = keccak256("AutoRelease(bytes32,bytes32,uint256,uint256,bool)");
        uint256 receipts;
        uint256 summaries;
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == wracklined) {
                ++receipts;
                assertEq(logs[i].topics[1], id);
            }
            if (logs[i].topics[0] == auto_) {
                ++summaries;
                (uint256 released, uint256 scanned, bool more) = abi.decode(logs[i].data, (uint256, uint256, bool));
                assertEq(released, 1);
                assertEq(scanned, 1);
                assertFalse(more);
            }
        }
        assertEq(receipts, 1, "one receipt");
        assertEq(summaries, 1, "one summary");
    }

    function test_everySponsorOnTheSameKeyIsPaid() public {
        address s2 = address(0x5906);
        address b2 = address(0xBEE2);
        _fund(SPONSOR, address(token));
        _fund(s2, address(token));
        _commit(SPONSOR, _params(address(token), BENEFICIARY, AMOUNT, 0, 0));
        _commit(s2, _params(address(token), b2, 700_000, 0, 0));
        _route(1);
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
        assertEq(token.balanceOf(b2), 700_000);
        assertEq(gate.releasedCount(), 2);
    }

    /*////////////////////////// it pays only what a proof releases ////////////////////////////*/

    function test_aCommitmentFundedAfterTheProofIsNotPaid() public {
        _fund(SPONSOR, address(token));
        _route(1); // the proof first
        bytes32 id = _commit(SPONSOR, _params(address(token), BENEFICIARY, AMOUNT, 0, 0));
        assertEq(token.balanceOf(BENEFICIARY), 0);
        assertTrue(gate.commitmentOf(id).status == WracklineGateAuto.Status.Funded);
        vm.expectRevert(
            abi.encodeWithSelector(WracklineGateAuto.ProvenBeforeCommit.selector, id, _eid(1))
        );
        gate.release(id, _eid(1));
    }

    function test_theWrongOutcomeIsNotPaid() public {
        _fund(SPONSOR, address(token));
        bytes32 id = _commit(SPONSOR, _params(address(token), BENEFICIARY, AMOUNT, 0, TOPIC));
        _routeWith(CALLBACK_GAS, OTHER_TOPIC, 2_500_000, 1);
        assertEq(token.balanceOf(BENEFICIARY), 0);
        assertTrue(gate.commitmentOf(id).status == WracklineGateAuto.Status.Funded);
        // the right outcome later does pay
        _routeWith(CALLBACK_GAS, TOPIC, 2_500_000, 2);
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    function test_belowTheMinimumIsNotPaid() public {
        _fund(SPONSOR, address(token));
        bytes32 id = _commit(SPONSOR, _params(address(token), BENEFICIARY, AMOUNT, 5_000_000, 0));
        _routeWith(CALLBACK_GAS, TOPIC, 2_500_000, 1);
        assertEq(token.balanceOf(BENEFICIARY), 0);
        assertTrue(gate.commitmentOf(id).status == WracklineGateAuto.Status.Funded);
        _routeWith(CALLBACK_GAS, TOPIC, 5_000_000, 2);
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    function test_aRedeliveredLogNeverPaysTwice() public {
        _commitDefault();
        _route(1);
        // a second sponsor funds after the first proof, then the same log is delivered again
        address s2 = address(0x5906);
        _fund(s2, address(token));
        _commit(s2, _params(address(token), BENEFICIARY, AMOUNT, 0, 0));
        _route(1); // the same origin log
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT, "no second payout from a duplicate");
        assertEq(gate.releasedCount(), 1);
    }

    function test_reclaimAfterAnAutomaticPayoutIsRefused() public {
        bytes32 id = _commitDefault();
        _route(1);
        vm.warp(block.timestamp + DELAY + 2);
        vm.prank(SPONSOR);
        vm.expectRevert(
            abi.encodeWithSelector(WracklineGateAuto.NotFunded.selector, id, WracklineGateAuto.Status.Released)
        );
        gate.reclaim(id);
    }

    /*//////////////////////////////// it is bounded ////////////////////////////////*/

    function test_oneCallbackPaysAtMostFourAndTheRestStayReleasable() public {
        uint256 count = 7;
        bytes32[] memory ids = new bytes32[](count);
        for (uint256 i; i < count; ++i) {
            address s = address(uint160(0x7000 + i));
            _fund(s, address(token));
            ids[i] = _commit(s, _params(address(token), address(uint160(0x8000 + i)), 100_000, 0, 0));
        }
        vm.recordLogs();
        (bool delivered, bool ok) = _route(1);
        assertTrue(delivered && ok);
        assertEq(gate.releasedCount(), gate.MAX_AUTO_RELEASES(), "bounded");

        bytes32 auto_ = keccak256("AutoRelease(bytes32,bytes32,uint256,uint256,bool)");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool sawMore;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == auto_) {
                (, , bool more) = abi.decode(logs[i].data, (uint256, uint256, bool));
                sawMore = more;
            }
        }
        assertTrue(sawMore, "the summary says some remain");

        // the three oldest are still Funded and release() pays them
        uint256 left;
        for (uint256 i; i < count; ++i) {
            if (gate.commitmentOf(ids[i]).status == WracklineGateAuto.Status.Funded) {
                ++left;
                gate.release(ids[i], _eid(1));
            }
        }
        assertEq(left, count - gate.MAX_AUTO_RELEASES());
        assertEq(gate.releasedCount(), count);
    }

    function test_aLowGasCallbackStillRecordsTheProofAndLeavesThePayoutToRelease() public {
        bytes32 id = _commitDefault();
        // enough to record the proof, not enough to start a payout (GAS_PER_AUTO_RELEASE)
        (bool delivered, bool ok) = _routeWith(200_000, TOPIC, 2_500_000, 1);
        assertTrue(delivered && ok, "the callback still succeeds");
        assertTrue(gate.routed(_eid(1)), "the proof is recorded");
        assertTrue(gate.commitmentOf(id).status == WracklineGateAuto.Status.Funded, "not paid yet");
        gate.release(id, _eid(1));
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    /*////////////////////////// it can never fail the callback //////////////////////////*/

    function test_aTokenThatRevertsFallsBackToEscrowAndTheCallbackSucceeds() public {
        RevertingTransferToken bad = new RevertingTransferToken();
        _fund(SPONSOR, address(bad));
        bytes32 id = _commit(SPONSOR, _params(address(bad), BENEFICIARY, AMOUNT, 0, 0));
        (bool delivered, bool ok) = _route(1);
        assertTrue(delivered && ok, "callback succeeded");
        assertTrue(gate.commitmentOf(id).status == WracklineGateAuto.Status.Released);
        assertEq(gate.escrowed(BENEFICIARY, address(bad)), AMOUNT, "credited to escrow");
    }

    function test_aGasBurningTokenCannotStarveTheCallback() public {
        GasBurnToken bad = new GasBurnToken();
        _fund(SPONSOR, address(bad));
        _commit(SPONSOR, _params(address(bad), BENEFICIARY, AMOUNT, 0, 0));
        (bool delivered, bool ok) = _route(1);
        assertTrue(delivered && ok, "callback succeeded");
        assertEq(gate.escrowed(BENEFICIARY, address(bad)), AMOUNT);
    }

    function test_aReturnBombTokenCannotStarveTheCallback() public {
        ReturnBombToken bad = new ReturnBombToken();
        _fund(SPONSOR, address(bad));
        _commit(SPONSOR, _params(address(bad), BENEFICIARY, AMOUNT, 0, 0));
        (bool delivered, bool ok) = _route(1);
        assertTrue(delivered && ok, "callback succeeded");
    }

    function test_aHostileTokenDoesNotBlockTheHonestPayoutBesideIt() public {
        GasBurnToken bad = new GasBurnToken();
        address s2 = address(0x5906);
        _fund(SPONSOR, address(bad));
        _fund(s2, address(token));
        _commit(SPONSOR, _params(address(bad), BENEFICIARY, AMOUNT, 0, 0));
        _commit(s2, _params(address(token), address(0xBEE2), 700_000, 0, 0));
        (bool delivered, bool ok) = _route(1);
        assertTrue(delivered && ok);
        assertEq(token.balanceOf(address(0xBEE2)), 700_000, "the honest payout still arrived");
        assertEq(gate.escrowed(BENEFICIARY, address(bad)), AMOUNT);
    }

    function test_aReentrantTokenCannotReenterTheGate() public {
        ReentrantToken bad = new ReentrantToken();
        _fund(SPONSOR, address(bad));
        bytes32 id = _commit(SPONSOR, _params(address(bad), BENEFICIARY, AMOUNT, 0, 0));
        bad.arm(address(gate), abi.encodeCall(WracklineGateAuto.release, (id, _eid(1))));
        (bool delivered, bool ok) = _route(1);
        assertTrue(delivered && ok);
        assertFalse(bad.attackSucceeded(), "the reentrancy lock held");
        assertEq(gate.releasedCount(), 1, "paid exactly once");
    }

    /*////////////////////////////// the callback is still authenticated ///////////////////////////////*/

    function test_onlyTheProxyAndTheWatchCanTriggerAnAutomaticPayout() public {
        _commitDefault();
        bytes memory payload =
            abi.encodeCall(IWracklineGate.route, (WATCH, SEPOLIA, EMITTER, KEY, TOPIC, 2_500_000, 1, 0));
        vm.expectRevert();
        gate.route(WATCH, SEPOLIA, EMITTER, KEY, TOPIC, 2_500_000, 1, 0); // not the proxy
        assertEq(token.balanceOf(BENEFICIARY), 0);
        // from the proxy but with a different reactive contract injected
        (bool delivered, bool ok,) = proxy.execute(address(gate), payload, CALLBACK_GAS, address(0xBAD));
        assertTrue(delivered);
        assertFalse(ok, "wrong reactive sender is refused");
        assertEq(token.balanceOf(BENEFICIARY), 0);
    }
}
