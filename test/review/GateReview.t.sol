// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGate } from "../../src/WracklineGate.sol";
import { IWracklineGate } from "../../src/interfaces/IWracklineGate.sol";
import { OmniTest } from "../utils/OmniHarness.sol";
import { MockToken } from "../mocks/Tokens.sol";

/// @notice Independent review of the C-05 prove-then-release gate. A `test_R##_*` test passes when the issue EXISTS.
///         A `test_refuted_*` test passes when a suspected issue is ABSENT.
contract GateReview is OmniTest {
    address internal constant WATCH = address(0xA7C4);
    address internal constant EMITTER = address(0xE111);
    address internal constant SPONSOR = address(0x5905);
    address internal constant BENEFICIARY = address(0xBEEF);
    address internal constant STRANGER = address(0x7111D);
    bytes32 internal constant KEY = keccak256("obligation-key");
    uint64 internal constant DELAY = 1 days;
    uint128 internal constant AMOUNT = 1_500_000;
    uint256 internal constant TOPIC = uint256(keccak256("Settled(bytes32,uint256)"));

    WracklineGate internal gate;
    MockToken internal token;

    function setUp() public override {
        super.setUp();
        gate = new WracklineGate(IPayable(payable(address(proxy))), WATCH, DELAY);
        token = new MockToken();
        token.mint(SPONSOR, 1_000_000_000);
        vm.prank(SPONSOR);
        token.approve(address(gate), type(uint256).max);
    }

    function _commit() internal returns (bytes32 id, uint64 reclaimAfter) {
        reclaimAfter = uint64(block.timestamp) + DELAY + 1;
        WracklineGate.CommitParams memory p = WracklineGate.CommitParams({
            originChainId: SEPOLIA,
            originContract: EMITTER,
            key: KEY,
            beneficiary: BENEFICIARY,
            token: address(token),
            amount: AMOUNT,
            minOriginAmount: 0,
            reclaimAfter: reclaimAfter,
            requiredTopic0: 0
        });
        vm.prank(SPONSOR);
        id = gate.commit(p);
    }

    function _route(uint256 txHash, uint256 logIndex) internal returns (bytes32 eventId) {
        bytes memory payload =
            abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, EMITTER, KEY, TOPIC, 1e18, txHash, logIndex));
        (bool delivered, bool ok,) = proxy.execute(address(gate), payload, 400_000, WATCH);
        require(delivered && ok, "route");
        eventId = keccak256(abi.encode(SEPOLIA, EMITTER, txHash, logIndex));
    }

    /// @notice R-01 (fixed): once a proof that releases a commitment is on the gate, the sponsor can no longer reclaim
    ///         it. Before the fix, proof and payout were separate transactions and `reclaim` ignored recorded proofs.
    function test_R01_sponsorCannotReclaimAfterValidProofIsRecorded() public {
        (bytes32 id, uint64 reclaimAfter) = _commit();

        // The origin event happens and its proof lands 23 hours before the reclaim deadline.
        vm.warp(block.timestamp + 1 hours);
        bytes32 eventId = _route(0xABCD, 3);
        assertEq(gate.releasingProofOf(id), eventId, "the gate knows the proof releases the commitment");

        // Nobody has released yet. At the deadline the sponsor tries to reclaim and is refused.
        vm.warp(reclaimAfter);
        vm.prank(SPONSOR);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.ReleasableByProof.selector, id, eventId));
        gate.reclaim(id);

        // Anyone can still release it to the beneficiary.
        gate.release(id, eventId);
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT, "beneficiary paid");
    }

    /// @notice R-01 edge: a proof recorded BEFORE the commit does not block the reclaim.
    function test_R01_proofBeforeCommitDoesNotBlockReclaim() public {
        _route(0x1111, 1);
        (bytes32 id, uint64 reclaimAfter) = _commit();
        assertEq(gate.releasingProofOf(id), bytes32(0));
        vm.warp(reclaimAfter);
        uint256 before = token.balanceOf(SPONSOR);
        vm.prank(SPONSOR);
        gate.reclaim(id);
        assertEq(token.balanceOf(SPONSOR), before + AMOUNT);
    }

    /// @notice R-01 edge: the per-key proof list is exposed oldest first.
    function test_R01_proofsOfKeyListsEveryProofInOrder() public {
        (bytes32 id,) = _commit();
        bytes32 a = _route(0x2222, 1);
        bytes32 b = _route(0x3333, 2);
        bytes32[] memory list = gate.proofsOfKey(gate.commitmentOf(id).keyId);
        assertEq(list.length, 2);
        assertEq(list[0], a);
        assertEq(list[1], b);
        assertEq(gate.releasingProofOf(id), b, "newest releasing proof");
    }

    /// @notice R-03 (Info): a commitment id is one-shot per (sponsor, key, requiredTopic0) for ever. After a reclaim
    ///         (for example a late origin event), the same sponsor cannot fund the same key again with the same
    ///         outcome filter.
    function test_R03_sponsorCannotRecommitSameKeyAfterReclaim() public {
        (bytes32 id, uint64 reclaimAfter) = _commit();
        vm.warp(reclaimAfter);
        vm.prank(SPONSOR);
        gate.reclaim(id);

        WracklineGate.CommitParams memory p = WracklineGate.CommitParams({
            originChainId: SEPOLIA,
            originContract: EMITTER,
            key: KEY,
            beneficiary: BENEFICIARY,
            token: address(token),
            amount: AMOUNT,
            minOriginAmount: 0,
            reclaimAfter: uint64(block.timestamp) + DELAY + 1,
            requiredTopic0: 0
        });
        vm.prank(SPONSOR);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.AlreadyCommitted.selector, id));
        gate.commit(p);
    }

    /// @notice Refuted: a third party cannot choose a gas limit for `release` that makes the payout transfer run out of
    ///         gas while the outer call still completes into escrow. The 100k cap plus the 63/64 rule means any gas
    ///         that leaves enough for the escrow write also forwards the full 100k to a standard token.
    function test_refuted_releaseGasGriefCannotForceEscrow() public {
        (bytes32 id,) = _commit();
        bytes32 eventId = _route(0xABCD, 3);
        bytes memory call_ = abi.encodeCall(WracklineGate.release, (id, eventId));
        uint256 successes;
        for (uint256 g = 30_000; g <= 400_000; g += 500) {
            uint256 snap = vm.snapshotState();
            vm.prank(STRANGER);
            (bool ok,) = address(gate).call{ gas: g }(call_);
            if (ok) {
                ++successes;
                assertEq(gate.escrowed(BENEFICIARY, address(token)), 0, "forced into escrow");
                assertEq(token.balanceOf(BENEFICIARY), AMOUNT, "paid directly");
            }
            vm.revertToState(snap);
        }
        assertGt(successes, 0, "some gas limit releases");
    }

    /// @notice Refuted: a proof for one key cannot release a commitment on another key, and a proof cannot release the
    ///         same commitment twice.
    function test_refuted_proofCannotCrossKeysOrDoubleRelease() public {
        (bytes32 id,) = _commit();
        bytes memory otherKey = abi.encodeCall(
            IWracklineGate.route, (address(0), SEPOLIA, EMITTER, keccak256("other"), TOPIC, 1e18, 0x99, 0)
        );
        (bool d, bool ok,) = proxy.execute(address(gate), otherKey, 400_000, WATCH);
        assertTrue(d && ok);
        bytes32 otherEvent = keccak256(abi.encode(SEPOLIA, EMITTER, uint256(0x99), uint256(0)));
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.WrongKey.selector, id, otherEvent));
        gate.release(id, otherEvent);

        bytes32 eventId = _route(0xABCD, 3);
        gate.release(id, eventId);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.NotFunded.selector, id, WracklineGate.Status.Released));
        gate.release(id, eventId);
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }
}
