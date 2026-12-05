// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { Vm } from "forge-std/Vm.sol";
import { WracklineWatch } from "../../src/WracklineWatch.sol";
import { WracklineGate } from "../../src/WracklineGate.sol";
import { SettlementDesk } from "../../src/origins/SettlementDesk.sol";
import { SagaDesk } from "../../src/origins/SagaDesk.sol";
import { TestUSD } from "../../src/origins/TestUSD.sol";
import { Config } from "../../script/Config.sol";
import { OmniTest } from "../utils/OmniHarness.sol";
import { LogFactory } from "../utils/Origins.sol";

/// @notice Review of the native origins (2026-12-05), docs/AUDIT.md "Origins review". Each test states the CURRENT
///         behaviour of the contracts. O-01 is fixed in SettlementDesk (the id binds the creditor and the token).
contract OriginsReviewTest is OmniTest {
    address internal constant SPONSOR = address(0x5905);
    address internal constant BENEFICIARY = address(0xBEEF);
    address internal constant DEBTOR = address(0xD3B7);
    address internal constant CREDITOR = address(0xC4ED);
    address internal constant DEBTOR_ALT = address(0xD3B8);
    uint64 internal constant DELAY = 1 days;

    TestUSD internal usd;
    SettlementDesk internal desk;
    SagaDesk internal saga;
    WracklineWatch internal watch;
    WracklineGate internal gate;

    function setUp() public override {
        super.setUp();
        usd = new TestUSD();
        desk = new SettlementDesk();
        saga = new SagaDesk();
        watch = new WracklineWatch{ value: 1 ether }(
            Config.realOrigins(address(desk), address(saga), Config.DEFAULT_SETTLEMENT_DUST, Config.DEFAULT_SAGA_DUST),
            BASE_SEPOLIA,
            Config.CALLBACK_GAS_LIMIT
        );
        gate = new WracklineGate(IPayable(payable(address(proxy))), address(watch), DELAY);
        watch.setGate(address(gate));
        usd.mint(SPONSOR, 10_000e6);
        vm.prank(SPONSOR);
        usd.approve(address(gate), type(uint256).max);
    }

    function _deliverLast(uint256 chain, uint256 txHash) internal returns (bytes32) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        Vm.Log memory l = logs[logs.length - 1];
        deliver(address(watch), LogFactory.toRecord(l, chain, txHash, 0));
        pump();
        return gate.eventIdOf(chain, l.emitter, txHash, 0);
    }

    /// @notice O-01, fixed. A sponsor commits 100 tUSD to "DEBTOR pays CREDITOR in tUSD under invoice-9", with a
    ///         250 tUSD floor. The debtor settles in a token it made, paid to its own second account. That settlement
    ///         carries a different obligation id (the id binds the creditor and the token), so it cannot release the
    ///         payout. The real settlement, to CREDITOR in tUSD, does.
    function test_O01_aSettlementInAnotherTokenOrToAnotherCreditorDoesNotRelease() public {
        bytes32 key = desk.obligationIdOf(DEBTOR, CREDITOR, address(usd), "invoice-9");
        vm.prank(SPONSOR);
        bytes32 id = gate.commit(
            WracklineGate.CommitParams({
                originChainId: SEPOLIA,
                originContract: address(desk),
                key: key,
                beneficiary: BENEFICIARY,
                token: address(usd),
                amount: 100e6,
                minOriginAmount: 250e6,
                reclaimAfter: uint64(block.timestamp) + DELAY + 1,
                requiredTopic0: 0
            })
        );

        vm.startPrank(DEBTOR);
        TestUSD junk = new TestUSD();
        junk.mint(DEBTOR, 500e6);
        junk.approve(address(desk), 500e6);
        vm.recordLogs();
        bytes32 junkId = desk.settle("invoice-9", DEBTOR_ALT, address(junk), 250e6);
        vm.stopPrank();
        bytes32 junkEvent = _deliverLast(SEPOLIA, 0x0101);
        assertTrue(junkId != key, "a junk settlement carries its own id");
        assertEq(gate.releasingProofOf(id), bytes32(0), "no proof can release the payout");
        vm.expectRevert();
        gate.release(id, junkEvent);

        // The same debtor, same label, the creditor but the wrong token: still another id.
        vm.prank(DEBTOR);
        assertTrue(desk.settle("invoice-9", CREDITOR, address(junk), 250e6) != key, "the token is part of the id");

        // The settlement the sponsor relied on releases it.
        usd.mint(DEBTOR, 250e6);
        vm.startPrank(DEBTOR);
        usd.approve(address(desk), 250e6);
        vm.recordLogs();
        assertEq(desk.settle("invoice-9", CREDITOR, address(usd), 250e6), key);
        vm.stopPrank();
        bytes32 eventId = _deliverLast(SEPOLIA, 0x0102);
        gate.release(id, eventId);
        assertEq(usd.balanceOf(BENEFICIARY), 100e6, "released by the real settlement");
        assertEq(usd.balanceOf(CREDITOR), 250e6, "and the creditor was paid in tUSD");
    }

    /// @notice O-02 (by design, documented). The agent alone chooses how its saga ends, so a payout committed to a saga's
    ///         outcome trusts the agent's report of that outcome. The saga's amount is in whatever token it opened with.
    function test_O02_theAgentAloneChoosesTheOutcome() public {
        address agent = address(0xA6E7);
        vm.startPrank(agent);
        TestUSD junk = new TestUSD();
        junk.mint(agent, 1e6);
        junk.approve(address(saga), 1e6);
        bytes32 sagaId = saga.open("job", address(junk), 1e6, 3600);
        saga.recover(sagaId, "it went fine, but recovered pays");
        vm.stopPrank();
        assertEq(uint8(saga.sagaOf(sagaId).status), uint8(SagaDesk.Status.Recovered));
    }

    /// @notice TestUSD: the per-call cap holds, totalSupply is checked arithmetic, and transfers to zero revert.
    function test_testUsdCapAndZeroAddress() public {
        vm.expectRevert(abi.encodeWithSelector(TestUSD.MintTooLarge.selector, 10_000e6 + 1, 10_000e6));
        usd.mint(address(this), 10_000e6 + 1);
        vm.expectRevert(TestUSD.ZeroAddress.selector);
        usd.mint(address(0), 1);
        vm.prank(SPONSOR);
        vm.expectRevert(TestUSD.ZeroAddress.selector);
        usd.transfer(address(0), 1);
    }

    /// @notice After the deadline anyone may roll a saga back, so escrow is never stuck; before it, only the agent.
    function test_sagaRollBackAfterDeadlineByAnyone() public {
        address agent = address(0xA6E7);
        usd.mint(agent, 1e6);
        vm.startPrank(agent);
        usd.approve(address(saga), 1e6);
        bytes32 sagaId = saga.open("late", address(usd), 1e6, 60);
        vm.stopPrank();
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(SagaDesk.NotAgent.selector, address(0xBAD)));
        saga.rollBack(sagaId, "early");
        vm.warp(block.timestamp + 61);
        vm.prank(address(0xBAD));
        saga.rollBack(sagaId, "deadline passed");
        assertEq(usd.balanceOf(agent), 1e6, "the escrow went back to the agent, not the caller");
    }
}
