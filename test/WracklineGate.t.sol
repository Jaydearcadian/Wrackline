// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { AbstractPayer } from "@reactive/src/base/AbstractPayer.sol";
import { AbstractCallback } from "@reactive/src/base/AbstractCallback.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { IWracklineGate } from "../src/interfaces/IWracklineGate.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import {
    MockToken,
    NoReturnToken,
    ReturnsFalseOnTransferToken,
    RevertingTransferToken,
    GasBurnToken,
    ReturnBombToken,
    FeeOnTransferToken,
    ReentrantToken,
    ToggleToken
} from "./mocks/Tokens.sol";

contract WracklineGateTest is OmniTest {
    address internal constant WATCH = address(0xA7C4);
    address internal constant EMITTER = address(0xE111);
    address internal constant SPONSOR = address(0x5905);
    address internal constant BENEFICIARY = address(0xBEEF);
    bytes32 internal constant KEY = keccak256("obligation-key");
    uint64 internal constant DELAY = 1 days;
    uint128 internal constant AMOUNT = 1_500_000; // 1.50 USDC at 6 decimals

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

    /*//////////////////////////////////////////////////////////////
                                 HELPERS
    //////////////////////////////////////////////////////////////*/

    uint256 internal constant TOPIC = uint256(keccak256("Settled(bytes32,uint256)"));
    uint256 internal constant OTHER_TOPIC = uint256(keccak256("RolledBack(bytes32,uint256)"));

    function _params(address tok, uint128 amount, uint128 minOrigin, bytes32 key)
        internal
        view
        returns (WracklineGate.CommitParams memory p)
    {
        p = WracklineGate.CommitParams({
            originChainId: SEPOLIA,
            originContract: EMITTER,
            key: key,
            beneficiary: BENEFICIARY,
            token: tok,
            amount: amount,
            minOriginAmount: minOrigin,
            reclaimAfter: uint64(block.timestamp) + DELAY + 1,
            requiredTopic0: 0
        });
    }

    function _commit(WracklineGate.CommitParams memory p) internal returns (bytes32) {
        vm.prank(SPONSOR);
        return gate.commit(p);
    }

    function _commitDefault() internal returns (bytes32) {
        return _commit(_params(address(token), AMOUNT, 0, KEY));
    }

    function _payload(bytes32 key, uint256 originAmount, uint256 txHash, uint256 logIndex)
        internal
        pure
        returns (bytes memory)
    {
        return abi.encodeCall(
            IWracklineGate.route, (address(0), SEPOLIA, EMITTER, key, TOPIC, originAmount, txHash, logIndex)
        );
    }

    /// @dev Route through the proxy as the real network would, with the requester injected.
    function _route(bytes32 key, uint256 originAmount, uint256 txHash, uint256 logIndex)
        internal
        returns (bool delivered, bool ok)
    {
        (delivered, ok,) = proxy.execute(address(gate), _payload(key, originAmount, txHash, logIndex), 400_000, WATCH);
    }

    /// @dev Computed locally (the documented derivation), so it is not an external call that would consume a
    ///      pending `vm.expectRevert`.
    function _eid(uint256 txHash, uint256 logIndex) internal pure returns (bytes32) {
        return keccak256(abi.encode(SEPOLIA, EMITTER, txHash, logIndex));
    }

    /// @dev Route the log, then release `id` against it from an arbitrary third party.
    function _routeAndRelease(bytes32 id, uint256 originAmount, uint256 txHash, uint256 logIndex) internal {
        (bool delivered, bool ok) = _route(KEY, originAmount, txHash, logIndex);
        assertTrue(delivered && ok, "route delivered");
        vm.prank(address(0x7111D));
        gate.release(id, _eid(txHash, logIndex));
    }

    /*//////////////////////////////////////////////////////////////
                                  COMMIT
    //////////////////////////////////////////////////////////////*/

    function test_commitEscrowsFundsAndStoresTerms() public {
        bytes32 id = _commitDefault();
        assertEq(id, gate.commitmentIdOf(SEPOLIA, EMITTER, KEY, SPONSOR, 0));
        assertEq(id, keccak256(abi.encode(SEPOLIA, EMITTER, KEY, SPONSOR, uint256(0))), "documented derivation");
        assertEq(token.balanceOf(address(gate)), AMOUNT);

        WracklineGate.Commitment memory c = gate.commitmentOf(id);
        assertEq(c.sponsor, SPONSOR);
        assertEq(c.beneficiary, BENEFICIARY);
        assertEq(c.token, address(token));
        assertEq(c.amount, AMOUNT);
        assertTrue(c.status == WracklineGate.Status.Funded);
        assertEq(c.keyId, keccak256(abi.encode(SEPOLIA, EMITTER, KEY)));
        assertEq(c.requiredTopic0, 0);
        assertGt(c.createdSeq, 0);
    }

    function test_commitRejectsBadParams() public {
        WracklineGate.CommitParams memory p = _params(address(token), AMOUNT, 0, KEY);

        p.originChainId = 0;
        vm.prank(SPONSOR);
        vm.expectRevert(WracklineGate.InvalidParams.selector);
        gate.commit(p);

        p = _params(address(token), AMOUNT, 0, KEY);
        p.originContract = address(0);
        vm.prank(SPONSOR);
        vm.expectRevert(WracklineGate.InvalidParams.selector);
        gate.commit(p);

        p = _params(address(token), AMOUNT, 0, bytes32(0));
        vm.prank(SPONSOR);
        vm.expectRevert(WracklineGate.InvalidParams.selector);
        gate.commit(p);

        p = _params(address(token), AMOUNT, 0, KEY);
        p.beneficiary = address(0);
        vm.prank(SPONSOR);
        vm.expectRevert(WracklineGate.InvalidParams.selector);
        gate.commit(p);

        p = _params(address(token), 0, 0, KEY);
        vm.prank(SPONSOR);
        vm.expectRevert(WracklineGate.InvalidParams.selector);
        gate.commit(p);

        p = _params(address(0xDEAD), AMOUNT, 0, KEY); // token with no code
        vm.prank(SPONSOR);
        vm.expectRevert(WracklineGate.InvalidParams.selector);
        gate.commit(p);
    }

    function test_commitEnforcesMinimumReclaimDelay() public {
        WracklineGate.CommitParams memory p = _params(address(token), AMOUNT, 0, KEY);
        p.reclaimAfter = uint64(block.timestamp) + DELAY - 1;
        vm.prank(SPONSOR);
        vm.expectRevert(
            abi.encodeWithSelector(
                WracklineGate.ReclaimTooSoon.selector, p.reclaimAfter, uint64(block.timestamp) + DELAY
            )
        );
        gate.commit(p);

        p.reclaimAfter = uint64(block.timestamp) + DELAY; // exactly the minimum is allowed
        vm.prank(SPONSOR);
        gate.commit(p);
    }

    function test_commitCannotOverwriteAnExistingCommitment() public {
        bytes32 id = _commitDefault();
        WracklineGate.CommitParams memory p = _params(address(token), 9, 0, KEY);
        vm.prank(SPONSOR);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.AlreadyCommitted.selector, id));
        gate.commit(p);
        assertEq(gate.commitmentOf(id).amount, AMOUNT, "original terms intact");
    }

    function test_commitRejectsFeeOnTransferToken() public {
        FeeOnTransferToken fot = new FeeOnTransferToken();
        fot.mint(SPONSOR, 1e9);
        vm.startPrank(SPONSOR);
        fot.approve(address(gate), type(uint256).max);
        vm.expectRevert(WracklineGate.TokenTransferFailed.selector);
        gate.commit(_params(address(fot), 1_000_000, 0, KEY));
        vm.stopPrank();
        assertEq(fot.balanceOf(address(gate)), 0, "reverted, nothing stranded");
    }

    function test_commitWorksWithNoReturnToken() public {
        NoReturnToken usdt = new NoReturnToken();
        usdt.mint(SPONSOR, 1e9);
        vm.startPrank(SPONSOR);
        usdt.approve(address(gate), type(uint256).max);
        gate.commit(_params(address(usdt), AMOUNT, 0, KEY));
        vm.stopPrank();
        assertEq(usdt.balanceOf(address(gate)), AMOUNT);
    }

    function test_commitWithoutAllowanceReverts() public {
        vm.prank(address(0x1234));
        vm.expectRevert();
        gate.commit(_params(address(token), AMOUNT, 0, KEY));
    }

    /*//////////////////////////////////////////////////////////////
                    ROUTE + RELEASE: HAPPY PATH AND RECEIPT
    //////////////////////////////////////////////////////////////*/

    function test_idDerivationsMatchTheDocs() public view {
        assertEq(gate.eventIdOf(SEPOLIA, EMITTER, 5, 6), _eid(5, 6));
        assertEq(gate.keyIdOf(SEPOLIA, EMITTER, KEY), keccak256(abi.encode(SEPOLIA, EMITTER, KEY)));
        assertEq(
            gate.commitmentIdOf(SEPOLIA, EMITTER, KEY, SPONSOR, TOPIC),
            keccak256(abi.encode(SEPOLIA, EMITTER, KEY, SPONSOR, TOPIC))
        );
    }

    function test_routeRecordsProofAndMovesNothing() public {
        bytes32 id = _commitDefault();
        bytes32 eventId = _eid(0xABCD, 7);

        vm.expectEmit(true, true, true, true, address(gate));
        emit WracklineGate.Proven(eventId, gate.keyIdOf(SEPOLIA, EMITTER, KEY), TOPIC, 5e18, bytes32(uint256(0xABCD)));
        (bool delivered, bool ok) = _route(KEY, 5e18, 0xABCD, 7);
        assertTrue(delivered && ok);
        assertTrue(gate.routed(eventId));
        assertEq(token.balanceOf(BENEFICIARY), 0, "the callback moves no tokens");
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Funded);

        WracklineGate.Proof memory p = gate.proofOf(eventId);
        assertEq(p.keyId, gate.keyIdOf(SEPOLIA, EMITTER, KEY));
        assertEq(p.topic0, TOPIC);
        assertEq(p.originAmount, 5e18);
        assertEq(p.originTxHash, bytes32(uint256(0xABCD)));
        assertGt(p.seq, gate.commitmentOf(id).createdSeq);
    }

    function test_releasePaysBeneficiaryAndEmitsReceipt() public {
        bytes32 id = _commitDefault();
        bytes32 eventId = _eid(0xABCD, 7);
        _route(KEY, 5e18, 0xABCD, 7);

        vm.expectEmit(true, true, true, true, address(gate));
        emit WracklineGate.Wracklined(
            id, eventId, BENEFICIARY, address(token), AMOUNT, 5e18, bytes32(uint256(0xABCD)), true
        );
        vm.prank(address(0x7111D)); // anyone may release
        gate.release(id, eventId);

        assertEq(token.balanceOf(BENEFICIARY), AMOUNT, "paid exactly the committed amount, not the origin amount");
        assertEq(token.balanceOf(address(gate)), 0);
        assertEq(gate.releasedCount(), 1);
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
    }

    function test_originAmountIsNeverThePayoutAmount() public {
        // An origin may report 18-decimal units while the gate pays 6-decimal units. Mixing them would be a 1e12 error.
        bytes32 id = _commitDefault();
        _routeAndRelease(id, 3e18, 1, 1);
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    function test_oneProofReleasesEverySponsorsCommitment() public {
        bytes32 id1 = _commitDefault();
        address sponsor2 = address(0x5906);
        token.mint(sponsor2, AMOUNT);
        vm.startPrank(sponsor2);
        token.approve(address(gate), AMOUNT);
        bytes32 id2 = gate.commit(_params(address(token), AMOUNT, 0, KEY));
        vm.stopPrank();
        assertTrue(id1 != id2, "ids differ by sponsor");

        _route(KEY, 5e18, 1, 1);
        gate.release(id1, _eid(1, 1));
        gate.release(id2, _eid(1, 1));
        assertEq(token.balanceOf(BENEFICIARY), 2 * AMOUNT);
        assertEq(gate.releasedCount(), 2);
    }

    /*//////////////////////////////////////////////////////////////
                         ROUTE: AUTHENTICATION (both guards)
    //////////////////////////////////////////////////////////////*/

    function test_routeRejectsDirectCallerEvenWithCorrectRvmId() public {
        _commitDefault();
        // Guard 1: caller must be the callback proxy. An attacker passes the right injected address by hand.
        vm.prank(address(0xA77AC));
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(0xA77AC), address(proxy)));
        gate.route(WATCH, SEPOLIA, EMITTER, KEY, TOPIC, 5e18, 1, 1);
        assertFalse(gate.routed(_eid(1, 1)));
    }

    function test_routeRejectsWrongReactiveContractThroughRealProxy() public {
        _commitDefault();
        // Guard 2: caller is the real proxy, but the request came from a different reactive contract.
        (bool delivered, bool ok,) = proxy.execute(address(gate), _payload(KEY, 5e18, 1, 1), 400_000, address(0x0BAD));
        assertTrue(delivered);
        assertFalse(ok, "unauthorised reactive contract must revert");
        assertFalse(gate.routed(_eid(1, 1)));
    }

    function test_proxyOverwritesAnAttackerSuppliedSlotZero() public {
        _commitDefault();
        // The watch (or anything) encodes a lie in slot 0. The network overwrites it with the real requester.
        bytes memory lie = abi.encodeCall(IWracklineGate.route, (WATCH, SEPOLIA, EMITTER, KEY, TOPIC, 5e18, 1, 1));
        (bool delivered, bool ok,) = proxy.execute(address(gate), lie, 400_000, address(0x0BAD));
        assertTrue(delivered);
        assertFalse(ok, "the lie in slot 0 is discarded, so the real (wrong) requester is what gets checked");
    }

    /*//////////////////////////////////////////////////////////////
                    ROUTE / RELEASE: IDEMPOTENCY AND MISSES
    //////////////////////////////////////////////////////////////*/

    function test_secondDeliveryOfSameLogIsDuplicate() public {
        bytes32 id = _commitDefault();
        _routeAndRelease(id, 5e18, 0xABCD, 7);
        bytes32 eventId = _eid(0xABCD, 7);
        uint64 seq = gate.proofOf(eventId).seq;

        vm.expectEmit(true, false, false, false, address(gate));
        emit WracklineGate.Duplicate(eventId);
        (bool delivered, bool ok) = _route(KEY, 1, 0xABCD, 7);

        assertTrue(delivered);
        assertTrue(ok, "a duplicate does not revert, which would be billed");
        assertEq(gate.proofOf(eventId).seq, seq, "first proof kept");
        assertEq(gate.proofOf(eventId).originAmount, 5e18, "first proof kept");
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
        assertEq(gate.releasedCount(), 1);
    }

    function test_releaseTwiceIsImpossible() public {
        bytes32 id = _commitDefault();
        _routeAndRelease(id, 5e18, 1, 1);
        _route(KEY, 5e18, 2, 2);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.NotFunded.selector, id, WracklineGate.Status.Released));
        gate.release(id, _eid(2, 2));
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT, "paid once");
    }

    function test_releaseWithoutProofReverts() public {
        bytes32 id = _commitDefault();
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.NotProven.selector, _eid(1, 1)));
        gate.release(id, _eid(1, 1));
    }

    function test_proofRecordedBeforeCommitCannotRelease() public {
        (, bool ok) = _route(KEY, 5e18, 1, 1);
        assertTrue(ok);
        assertTrue(gate.routed(_eid(1, 1)), "consumed");

        // Funding afterwards does not retroactively release. Commit before the event.
        bytes32 id = _commitDefault();
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.ProvenBeforeCommit.selector, id, _eid(1, 1)));
        gate.release(id, _eid(1, 1));
        _route(KEY, 5e18, 1, 1); // replay of the same log is a duplicate and cannot refresh the proof
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.ProvenBeforeCommit.selector, id, _eid(1, 1)));
        gate.release(id, _eid(1, 1));
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Funded);
    }

    function test_belowOriginMinimumKeepsCommitmentFundedAndRetryable() public {
        bytes32 id = _commit(_params(address(token), AMOUNT, 4e18, KEY));
        _route(KEY, 3e18, 1, 1);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.BelowMinimum.selector, uint128(3e18), uint128(4e18)));
        gate.release(id, _eid(1, 1));
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Funded);

        _routeAndRelease(id, 4e18, 2, 2); // a different, large-enough event releases it
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    function test_hugeOriginAmountSaturates() public {
        bytes32 id = _commit(_params(address(token), AMOUNT, type(uint128).max, KEY));
        _routeAndRelease(id, type(uint256).max, 1, 1);
        assertEq(gate.proofOf(_eid(1, 1)).originAmount, type(uint128).max);
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    function test_commitmentsAreScopedByOriginChainAndContract() public {
        bytes32 id = _commitDefault();
        // Same key, but from a different emitter. Must not match.
        bytes memory otherEmitter =
            abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, address(0xE222), KEY, TOPIC, 5e18, 1, 1));
        proxy.execute(address(gate), otherEmitter, 400_000, WATCH);
        bytes32 e1 = gate.eventIdOf(SEPOLIA, address(0xE222), 1, 1);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.WrongKey.selector, id, e1));
        gate.release(id, e1);
        // Same key and emitter, different chain. Must not match.
        bytes memory otherChain =
            abi.encodeCall(IWracklineGate.route, (address(0), BASE_SEPOLIA, EMITTER, KEY, TOPIC, 5e18, 2, 2));
        proxy.execute(address(gate), otherChain, 400_000, WATCH);
        bytes32 e2 = gate.eventIdOf(BASE_SEPOLIA, EMITTER, 2, 2);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.WrongKey.selector, id, e2));
        gate.release(id, e2);
        // Same origin, different key.
        _route(keccak256("other-key"), 5e18, 3, 3);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.WrongKey.selector, id, _eid(3, 3)));
        gate.release(id, _eid(3, 3));
        assertEq(token.balanceOf(BENEFICIARY), 0);
        assertEq(gate.releasedCount(), 0);
    }

    /*//////////////////////////////////////////////////////////////
                      C-13: CHOOSING THE RELEASING OUTCOME
    //////////////////////////////////////////////////////////////*/

    function test_requiredTopic0AcceptsOnlyThatOutcome() public {
        WracklineGate.CommitParams memory p = _params(address(token), AMOUNT, 0, KEY);
        p.requiredTopic0 = TOPIC;
        bytes32 id = _commit(p);
        assertEq(id, gate.commitmentIdOf(SEPOLIA, EMITTER, KEY, SPONSOR, TOPIC));
        assertEq(gate.commitmentOf(id).requiredTopic0, TOPIC);

        bytes memory other = abi.encodeCall(
            IWracklineGate.route,
            (address(0), SEPOLIA, EMITTER, KEY, OTHER_TOPIC, uint256(5e18), uint256(1), uint256(1))
        );
        proxy.execute(address(gate), other, 400_000, WATCH);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.WrongOutcome.selector, TOPIC, OTHER_TOPIC));
        gate.release(id, _eid(1, 1));

        _routeAndRelease(id, 5e18, 2, 2); // TOPIC
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    function test_requiredTopic0ZeroAcceptsAnyOutcome() public {
        bytes32 id = _commitDefault();
        bytes memory other = abi.encodeCall(
            IWracklineGate.route,
            (address(0), SEPOLIA, EMITTER, KEY, OTHER_TOPIC, uint256(5e18), uint256(1), uint256(1))
        );
        proxy.execute(address(gate), other, 400_000, WATCH);
        gate.release(id, _eid(1, 1));
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    function test_sameSponsorCanCommitOncePerOutcome() public {
        bytes32 any = _commitDefault();
        WracklineGate.CommitParams memory p = _params(address(token), AMOUNT, 0, KEY);
        p.requiredTopic0 = TOPIC;
        bytes32 specific = _commit(p);
        assertTrue(any != specific);
    }

    /*//////////////////////////////////////////////////////////////
                         ROUTE: HOSTILE / BROKEN TOKENS
    //////////////////////////////////////////////////////////////*/

    function _commitWith(MockToken t) internal returns (bytes32) {
        t.mint(SPONSOR, 1e9);
        vm.startPrank(SPONSOR);
        t.approve(address(gate), type(uint256).max);
        bytes32 id = gate.commit(_params(address(t), AMOUNT, 0, KEY));
        vm.stopPrank();
        return id;
    }

    function _assertEscrowedNotLost(MockToken t, bytes32 id) internal {
        (bool delivered, bool ok) = _route(KEY, 5e18, 1, 1);
        assertTrue(delivered);
        assertTrue(ok);
        gate.release(id, _eid(1, 1)); // must succeed even when the payout transfer fails
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
        assertEq(gate.escrowed(BENEFICIARY, address(t)), AMOUNT, "credited to escrow, not lost");
    }

    function test_tokenReturningFalseFallsBackToEscrow() public {
        ReturnsFalseOnTransferToken t = new ReturnsFalseOnTransferToken();
        _assertEscrowedNotLost(t, _commitWith(t));
    }

    function test_revertingTokenFallsBackToEscrow() public {
        RevertingTransferToken t = new RevertingTransferToken();
        _assertEscrowedNotLost(t, _commitWith(t));
    }

    function test_gasBurningTokenCannotFailTheRelease() public {
        GasBurnToken t = new GasBurnToken();
        bytes32 id = _commitWith(t);
        uint256 gasBefore = gasleft();
        _assertEscrowedNotLost(t, id);
        // Covers the callback (route, which also appends to the key's proof list: audit R-01) plus the release.
        assertLt(gasBefore - gasleft(), 450_000, "bounded by the 100k transfer cap");
    }

    function test_returnBombTokenCannotFailTheRelease() public {
        ReturnBombToken t = new ReturnBombToken();
        bytes32 id = _commitWith(t);
        (bool delivered, bool ok) = _route(KEY, 5e18, 1, 1);
        assertTrue(delivered);
        assertTrue(ok);
        uint256 gasBefore = gasleft();
        // The bomb returns ~512 KiB. Only 32 bytes may be copied, so the release stays cheap and succeeds.
        // The first word is `true`, so the transfer counts as delivered.
        gate.release(id, _eid(1, 1));
        assertLt(gasBefore - gasleft(), 300_000, "return data was not copied in full");
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
    }

    function test_noReturnTokenIsPaidDirectly() public {
        NoReturnToken usdt = new NoReturnToken();
        usdt.mint(SPONSOR, 1e9);
        vm.startPrank(SPONSOR);
        usdt.approve(address(gate), type(uint256).max);
        bytes32 id = gate.commit(_params(address(usdt), AMOUNT, 0, KEY));
        vm.stopPrank();
        _routeAndRelease(id, 5e18, 1, 1);
        assertEq(usdt.balanceOf(BENEFICIARY), AMOUNT);
        assertEq(gate.escrowed(BENEFICIARY, address(usdt)), 0);
    }

    function test_claimWithdrawsEscrowedPayoutOnce() public {
        // A token that fails to transfer at route time but works later (here: a normal token whose transfer we
        // simulate failing by crediting escrow through the false-returning path, then swapping behaviour is not
        // possible, so credit directly using a token that can toggle).
        ToggleToken t = new ToggleToken();
        t.mint(SPONSOR, 1e9);
        vm.startPrank(SPONSOR);
        t.approve(address(gate), type(uint256).max);
        bytes32 id = gate.commit(_params(address(t), AMOUNT, 0, KEY));
        vm.stopPrank();

        t.setFailing(true);
        _routeAndRelease(id, 5e18, 1, 1);
        assertEq(gate.escrowed(BENEFICIARY, address(t)), AMOUNT);

        t.setFailing(false);
        vm.prank(BENEFICIARY);
        gate.claim(address(t));
        assertEq(t.balanceOf(BENEFICIARY), AMOUNT);
        assertEq(gate.escrowed(BENEFICIARY, address(t)), 0);

        vm.prank(BENEFICIARY);
        vm.expectRevert(WracklineGate.NothingToClaim.selector);
        gate.claim(address(t));
    }

    function test_claimIsOnlyForTheCaller() public {
        vm.prank(address(0x1111));
        vm.expectRevert(WracklineGate.NothingToClaim.selector);
        gate.claim(address(token));
    }

    /*//////////////////////////////////////////////////////////////
                                REENTRANCY
    //////////////////////////////////////////////////////////////*/

    /// @notice During a payout the token calls back into the gate. The revert must be `Reentrancy()` specifically.
    ///         Asserting only "it failed" would pass for the wrong reason, because the token has no escrow to claim
    ///         and `claim` would also revert with `NothingToClaim`. `nonReentrant` runs first, so the lock decides.
    function _assertReentryBlockedBy(bytes memory attack) internal {
        ReentrantToken t = new ReentrantToken();
        t.mint(SPONSOR, 1e9);
        // A warm beneficiary slot keeps the hostile transfer inside the 100k cap, so the re-entry really runs.
        t.mint(BENEFICIARY, 1);
        vm.startPrank(SPONSOR);
        t.approve(address(gate), type(uint256).max);
        bytes32 id = gate.commit(_params(address(t), AMOUNT, 0, KEY));
        vm.stopPrank();

        t.arm(address(gate), attack);
        _routeAndRelease(id, 5e18, 1, 1);

        assertTrue(t.attacked(), "the token did attempt re-entry");
        assertFalse(t.attackSucceeded(), "re-entry must fail");
        assertEq(bytes4(t.attackReturn()), WracklineGate.Reentrancy.selector, "rejected by the lock, not by chance");
        assertEq(t.balanceOf(BENEFICIARY), AMOUNT + 1, "paid exactly once");
        assertEq(gate.releasedCount(), 1);
    }

    function test_reentryIntoClaimIsBlockedByTheLock() public {
        _assertReentryBlockedBy(abi.encodeCall(WracklineGate.claim, (address(0xC1A1))));
    }

    function test_reentryIntoReclaimIsBlockedByTheLock() public {
        _assertReentryBlockedBy(abi.encodeCall(WracklineGate.reclaim, (bytes32(uint256(1)))));
    }

    function test_reentryIntoReleaseIsBlockedByTheLock() public {
        _assertReentryBlockedBy(abi.encodeCall(WracklineGate.release, (bytes32(uint256(1)), bytes32(uint256(2)))));
    }

    function test_reentryIntoCommitIsBlockedByTheLock() public {
        _assertReentryBlockedBy(
            abi.encodeCall(WracklineGate.commit, (_params(address(token), AMOUNT, 0, keccak256("reenter"))))
        );
    }

    /*//////////////////////////////////////////////////////////////
                                  RECLAIM
    //////////////////////////////////////////////////////////////*/

    function test_reclaimReturnsFundsAfterTheDelayOnly() public {
        bytes32 id = _commitDefault();
        uint64 releaseAt = gate.commitmentOf(id).reclaimAfter;

        vm.prank(SPONSOR);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.ReclaimLocked.selector, releaseAt));
        gate.reclaim(id);

        vm.warp(releaseAt);
        uint256 before = token.balanceOf(SPONSOR);
        vm.prank(SPONSOR);
        gate.reclaim(id);
        assertEq(token.balanceOf(SPONSOR) - before, AMOUNT);
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Reclaimed);
    }

    function test_reclaimIsSponsorOnly() public {
        bytes32 id = _commitDefault();
        vm.warp(block.timestamp + 10 days);
        vm.prank(BENEFICIARY);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.NotSponsor.selector, BENEFICIARY, SPONSOR));
        gate.reclaim(id);
    }

    function test_reclaimTwiceOrAfterReleaseIsImpossible() public {
        bytes32 id = _commitDefault();
        _routeAndRelease(id, 5e18, 1, 1);
        vm.warp(block.timestamp + 10 days);
        vm.prank(SPONSOR);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.NotFunded.selector, id, WracklineGate.Status.Released));
        gate.reclaim(id);

        bytes32 id2 = _commit(_params(address(token), AMOUNT, 0, keccak256("second")));
        vm.warp(block.timestamp + 10 days);
        vm.startPrank(SPONSOR);
        gate.reclaim(id2);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.NotFunded.selector, id2, WracklineGate.Status.Reclaimed));
        gate.reclaim(id2);
        vm.stopPrank();
    }

    function test_eventAfterReclaimPaysNothing() public {
        bytes32 id = _commitDefault();
        vm.warp(block.timestamp + 10 days);
        vm.prank(SPONSOR);
        gate.reclaim(id);
        _route(KEY, 5e18, 1, 1);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.NotFunded.selector, id, WracklineGate.Status.Reclaimed));
        gate.release(id, _eid(1, 1));
        assertEq(token.balanceOf(BENEFICIARY), 0, "late callback cannot pay a reclaimed commitment");
    }

    function test_reclaimUnknownCommitmentReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(WracklineGate.NotFunded.selector, bytes32(uint256(1)), WracklineGate.Status.None)
        );
        gate.reclaim(bytes32(uint256(1)));
    }

    /*//////////////////////////////////////////////////////////////
                         CONSTRUCTOR / DEBT / NO ADMIN
    //////////////////////////////////////////////////////////////*/

    function test_constructorSetsImmutablesAndRejectsZero() public {
        assertEq(address(gate._SERVICE_PROVIDER()), address(proxy));
        assertEq(gate._CALLBACK_SENDER(), WATCH);
        assertEq(gate.MIN_RECLAIM_DELAY(), DELAY);

        vm.expectRevert(WracklineGate.InvalidParams.selector);
        new WracklineGate(IPayable(payable(address(0))), WATCH, DELAY);
        vm.expectRevert(WracklineGate.InvalidParams.selector);
        new WracklineGate(IPayable(payable(address(proxy))), address(0), DELAY);
    }

    /// @notice C-14: a zero (or tiny) reclaim delay is refused.
    function test_constructorRejectsReclaimDelayBelowFloor() public {
        vm.expectRevert(WracklineGate.InvalidParams.selector);
        new WracklineGate(IPayable(payable(address(proxy))), WATCH, 0);
        vm.expectRevert(WracklineGate.InvalidParams.selector);
        new WracklineGate(IPayable(payable(address(proxy))), WATCH, 10 minutes - 1);
        new WracklineGate(IPayable(payable(address(proxy))), WATCH, 10 minutes);
    }

    function test_callbackInDebtIsNotDelivered() public {
        _commitDefault();
        proxy.setDebt(address(gate), 1);
        (bool delivered,,) = proxy.execute(address(gate), _payload(KEY, 5e18, 1, 1), 400_000, WATCH);
        assertFalse(delivered, "a contract in debt receives nothing");
        assertFalse(gate.routed(_eid(1, 1)));
    }

    function test_callbackUnderMinimumGasIsDropped() public {
        _commitDefault();
        (bool delivered,,) = proxy.execute(address(gate), _payload(KEY, 5e18, 1, 1), 99_999, WATCH);
        assertFalse(delivered, "requests under 100k gas are ignored by the network");
    }

    function test_gateAcceptsFundingForCallbackFees() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(gate).call{ value: 1 ether }("");
        assertTrue(ok);
        assertEq(address(gate).balance, 1 ether);
    }

    /// @notice Pins the gate's entire external surface. A new function of any kind, especially an owner, admin or
    ///         rescue function, fails this test until it is reviewed and added here on purpose.
    ///         Mutating: claim, commit, coverDebt, pay, reclaim, release, route. Everything else is a getter or a pure
    ///         helper.
    function test_externalSurfaceIsExactlyTheReviewedList() public view {
        string memory json = vm.readFile("out/WracklineGate.sol/WracklineGate.json");
        string[] memory ids = vm.parseJsonKeys(json, ".methodIdentifiers");
        assertEq(ids.length, 22, "the external surface changed: review the new function, then update this pin");

        string[22] memory reviewed = [
            "MIN_RECLAIM_DELAY()",
            "MIN_RECLAIM_DELAY_FLOOR()",
            "TRANSFER_GAS_CAP()",
            "_CALLBACK_SENDER()",
            "_SERVICE_PROVIDER()",
            "claim(address)",
            "commit((uint256,address,bytes32,address,address,uint128,uint128,uint64,uint256))",
            "commitmentIdOf(uint256,address,bytes32,address,uint256)",
            "commitmentOf(bytes32)",
            "coverDebt()",
            "escrowed(address,address)",
            "eventIdOf(uint256,address,uint256,uint256)",
            "keyIdOf(uint256,address,bytes32)",
            "pay(uint256)",
            "proofOf(bytes32)",
            "proofsOfKey(bytes32)",
            "reclaim(bytes32)",
            "release(bytes32,bytes32)",
            "releasedCount()",
            "releasingProofOf(bytes32)",
            "route(address,uint256,address,bytes32,uint256,uint256,uint256,uint256)",
            "routed(bytes32)"
        ];
        for (uint256 i; i < ids.length; ++i) {
            bool known;
            for (uint256 j; j < reviewed.length && !known; ++j) {
                known = keccak256(bytes(ids[i])) == keccak256(bytes(reviewed[j]));
            }
            assertTrue(known, string.concat("unreviewed external function: ", ids[i]));
        }
    }
}
