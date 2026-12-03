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
            reclaimAfter: uint64(block.timestamp) + DELAY + 1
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
        return abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, EMITTER, key, originAmount, txHash, logIndex));
    }

    /// @dev Route through the proxy as the real network would, with the requester injected.
    function _route(bytes32 key, uint256 originAmount, uint256 txHash, uint256 logIndex)
        internal
        returns (bool delivered, bool ok)
    {
        (delivered, ok,) = proxy.execute(address(gate), _payload(key, originAmount, txHash, logIndex), 400_000, WATCH);
    }

    /*//////////////////////////////////////////////////////////////
                                  COMMIT
    //////////////////////////////////////////////////////////////*/

    function test_commitEscrowsFundsAndStoresTerms() public {
        bytes32 id = _commitDefault();
        assertEq(id, gate.commitmentIdOf(SEPOLIA, EMITTER, KEY));
        assertEq(token.balanceOf(address(gate)), AMOUNT);

        WracklineGate.Commitment memory c = gate.commitmentOf(id);
        assertEq(c.sponsor, SPONSOR);
        assertEq(c.beneficiary, BENEFICIARY);
        assertEq(c.token, address(token));
        assertEq(c.amount, AMOUNT);
        assertTrue(c.status == WracklineGate.Status.Funded);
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
                         ROUTE: HAPPY PATH AND RECEIPT
    //////////////////////////////////////////////////////////////*/

    function test_routeReleasesToBeneficiaryAndEmitsReceipt() public {
        bytes32 id = _commitDefault();
        bytes32 eventId = gate.eventIdOf(SEPOLIA, EMITTER, 0xABCD, 7);

        vm.expectEmit(true, true, true, true, address(gate));
        emit WracklineGate.Wracklined(
            id, eventId, BENEFICIARY, address(token), AMOUNT, 5e18, bytes32(uint256(0xABCD)), true
        );
        (bool delivered, bool ok) = _route(KEY, 5e18, 0xABCD, 7);

        assertTrue(delivered);
        assertTrue(ok);
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT, "paid exactly the committed amount, not the origin amount");
        assertEq(token.balanceOf(address(gate)), 0);
        assertEq(gate.releasedCount(), 1);
        assertTrue(gate.routed(eventId));
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
    }

    function test_originAmountIsNeverThePayoutAmount() public {
        // Cleara reports 18-decimal units, the gate pays 6-decimal units. Mixing them would be a 1e12 error.
        _commitDefault();
        _route(KEY, 3e18, 1, 1);
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    /*//////////////////////////////////////////////////////////////
                         ROUTE: AUTHENTICATION (both guards)
    //////////////////////////////////////////////////////////////*/

    function test_routeRejectsDirectCallerEvenWithCorrectRvmId() public {
        _commitDefault();
        // Guard 1: caller must be the callback proxy. An attacker passes the right injected address by hand.
        vm.prank(address(0xA77AC));
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(0xA77AC), address(proxy)));
        gate.route(WATCH, SEPOLIA, EMITTER, KEY, 5e18, 1, 1);
        assertEq(token.balanceOf(BENEFICIARY), 0);
    }

    function test_routeRejectsWrongReactiveContractThroughRealProxy() public {
        _commitDefault();
        // Guard 2: caller is the real proxy, but the request came from a different reactive contract.
        (bool delivered, bool ok,) = proxy.execute(address(gate), _payload(KEY, 5e18, 1, 1), 400_000, address(0x0BAD));
        assertTrue(delivered);
        assertFalse(ok, "unauthorised reactive contract must revert");
        assertEq(token.balanceOf(BENEFICIARY), 0);
        assertEq(gate.releasedCount(), 0);
    }

    function test_proxyOverwritesAnAttackerSuppliedSlotZero() public {
        _commitDefault();
        // The watch (or anything) encodes a lie in slot 0. The network overwrites it with the real requester.
        bytes memory lie = abi.encodeCall(IWracklineGate.route, (WATCH, SEPOLIA, EMITTER, KEY, 5e18, 1, 1));
        (bool delivered, bool ok,) = proxy.execute(address(gate), lie, 400_000, address(0x0BAD));
        assertTrue(delivered);
        assertFalse(ok, "the lie in slot 0 is discarded, so the real (wrong) requester is what gets checked");
    }

    /*//////////////////////////////////////////////////////////////
                       ROUTE: IDEMPOTENCY AND MISSES
    //////////////////////////////////////////////////////////////*/

    function test_secondDeliveryOfSameLogPaysNothing() public {
        _commitDefault();
        _route(KEY, 5e18, 0xABCD, 7);
        bytes32 eventId = gate.eventIdOf(SEPOLIA, EMITTER, 0xABCD, 7);

        vm.expectEmit(true, false, false, false, address(gate));
        emit WracklineGate.Duplicate(eventId);
        (bool delivered, bool ok) = _route(KEY, 5e18, 0xABCD, 7);

        assertTrue(delivered);
        assertTrue(ok, "a duplicate does not revert, which would be billed");
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
        assertEq(gate.releasedCount(), 1);
    }

    function test_differentLogForReleasedKeyIsUnmatchedNotPaid() public {
        bytes32 id = _commitDefault();
        _route(KEY, 5e18, 1, 1);
        bytes32 eventId2 = gate.eventIdOf(SEPOLIA, EMITTER, 2, 2);

        vm.expectEmit(true, true, false, true, address(gate));
        emit WracklineGate.Unmatched(id, eventId2, 5e18, WracklineGate.Status.Released);
        _route(KEY, 5e18, 2, 2);

        assertEq(token.balanceOf(BENEFICIARY), AMOUNT, "paid once");
    }

    function test_eventWithNoCommitmentIsUnmatchedAndConsumed() public {
        bytes32 id = gate.commitmentIdOf(SEPOLIA, EMITTER, KEY);
        bytes32 eventId = gate.eventIdOf(SEPOLIA, EMITTER, 1, 1);

        vm.expectEmit(true, true, false, true, address(gate));
        emit WracklineGate.Unmatched(id, eventId, 5e18, WracklineGate.Status.None);
        (, bool ok) = _route(KEY, 5e18, 1, 1);
        assertTrue(ok);
        assertTrue(gate.routed(eventId), "consumed");

        // Funding afterwards does not retroactively release. Commit before the event.
        _commitDefault();
        _route(KEY, 5e18, 1, 1); // replay of the same log
        assertEq(token.balanceOf(BENEFICIARY), 0);
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Funded);
    }

    function test_belowOriginMinimumKeepsCommitmentFundedAndRetryable() public {
        bytes32 id = _commit(_params(address(token), AMOUNT, 4e18, KEY));
        bytes32 eventId = gate.eventIdOf(SEPOLIA, EMITTER, 1, 1);

        vm.expectEmit(true, true, false, true, address(gate));
        emit WracklineGate.BelowMinimum(id, eventId, 3e18, 4e18);
        _route(KEY, 3e18, 1, 1);
        assertEq(token.balanceOf(BENEFICIARY), 0);
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Funded);

        _route(KEY, 4e18, 2, 2); // a different, large-enough event releases it
        assertEq(token.balanceOf(BENEFICIARY), AMOUNT);
    }

    function test_commitmentsAreScopedByOriginChainAndContract() public {
        _commitDefault();
        // Same key, but from a different emitter. Must not match.
        bytes memory otherEmitter =
            abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, address(0xE222), KEY, 5e18, 1, 1));
        proxy.execute(address(gate), otherEmitter, 400_000, WATCH);
        // Same key and emitter, different chain. Must not match.
        bytes memory otherChain =
            abi.encodeCall(IWracklineGate.route, (address(0), BASE_SEPOLIA, EMITTER, KEY, 5e18, 2, 2));
        proxy.execute(address(gate), otherChain, 400_000, WATCH);
        assertEq(token.balanceOf(BENEFICIARY), 0);
        assertEq(gate.releasedCount(), 0);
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
        assertTrue(ok, "callback must succeed even when the payout transfer fails");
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

    function test_gasBurningTokenCannotFailTheCallback() public {
        GasBurnToken t = new GasBurnToken();
        bytes32 id = _commitWith(t);
        uint256 gasBefore = gasleft();
        _assertEscrowedNotLost(t, id);
        assertLt(gasBefore - gasleft(), 400_000, "bounded by the 100k transfer cap, not the callback gas");
    }

    function test_returnBombTokenCannotFailTheCallback() public {
        ReturnBombToken t = new ReturnBombToken();
        bytes32 id = _commitWith(t);
        uint256 gasBefore = gasleft();
        // The bomb returns ~512 KiB. Only 32 bytes may be copied, so the callback stays cheap and succeeds.
        // The first word is `true`, so the transfer counts as delivered.
        (bool delivered, bool ok) = _route(KEY, 5e18, 1, 1);
        assertTrue(delivered);
        assertTrue(ok);
        assertLt(gasBefore - gasleft(), 300_000, "return data was not copied in full");
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
    }

    function test_noReturnTokenIsPaidDirectly() public {
        NoReturnToken usdt = new NoReturnToken();
        usdt.mint(SPONSOR, 1e9);
        vm.startPrank(SPONSOR);
        usdt.approve(address(gate), type(uint256).max);
        gate.commit(_params(address(usdt), AMOUNT, 0, KEY));
        vm.stopPrank();
        _route(KEY, 5e18, 1, 1);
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
        gate.commit(_params(address(t), AMOUNT, 0, KEY));
        vm.stopPrank();

        t.setFailing(true);
        _route(KEY, 5e18, 1, 1);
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
        vm.startPrank(SPONSOR);
        t.approve(address(gate), type(uint256).max);
        gate.commit(_params(address(t), AMOUNT, 0, KEY));
        vm.stopPrank();

        t.arm(address(gate), attack);
        _route(KEY, 5e18, 1, 1);

        assertTrue(t.attacked(), "the token did attempt re-entry");
        assertFalse(t.attackSucceeded(), "re-entry must fail");
        assertEq(bytes4(t.attackReturn()), WracklineGate.Reentrancy.selector, "rejected by the lock, not by chance");
        assertEq(t.balanceOf(BENEFICIARY), AMOUNT, "paid exactly once");
        assertEq(gate.releasedCount(), 1);
    }

    function test_reentryIntoClaimIsBlockedByTheLock() public {
        _assertReentryBlockedBy(abi.encodeCall(WracklineGate.claim, (address(0xC1A1))));
    }

    function test_reentryIntoReclaimIsBlockedByTheLock() public {
        _assertReentryBlockedBy(abi.encodeCall(WracklineGate.reclaim, (bytes32(uint256(1)))));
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
        _route(KEY, 5e18, 1, 1);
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

    function test_callbackInDebtIsNotDelivered() public {
        _commitDefault();
        proxy.setDebt(address(gate), 1);
        (bool delivered,,) = proxy.execute(address(gate), _payload(KEY, 5e18, 1, 1), 400_000, WATCH);
        assertFalse(delivered, "a contract in debt receives nothing");
        assertEq(token.balanceOf(BENEFICIARY), 0);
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
    ///         Mutating: claim, commit, coverDebt, pay, reclaim, route. Everything else is a getter or a pure helper.
    function test_externalSurfaceIsExactlyTheReviewedList() public view {
        string memory json = vm.readFile("out/WracklineGate.sol/WracklineGate.json");
        string[] memory ids = vm.parseJsonKeys(json, ".methodIdentifiers");
        assertEq(ids.length, 16, "the external surface changed: review the new function, then update this pin");

        string[16] memory reviewed = [
            "MIN_RECLAIM_DELAY()",
            "TRANSFER_GAS_CAP()",
            "_CALLBACK_SENDER()",
            "_SERVICE_PROVIDER()",
            "claim(address)",
            "commit((uint256,address,bytes32,address,address,uint128,uint128,uint64))",
            "commitmentIdOf(uint256,address,bytes32)",
            "commitmentOf(bytes32)",
            "coverDebt()",
            "escrowed(address,address)",
            "eventIdOf(uint256,address,uint256,uint256)",
            "pay(uint256)",
            "reclaim(bytes32)",
            "releasedCount()",
            "route(address,uint256,address,bytes32,uint256,uint256,uint256)",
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
