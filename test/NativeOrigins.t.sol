// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { Vm } from "forge-std/Vm.sol";
import { WracklineWatch } from "../src/WracklineWatch.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";
import { SettlementDesk } from "../src/origins/SettlementDesk.sol";
import { SagaDesk } from "../src/origins/SagaDesk.sol";
import { TestUSD } from "../src/origins/TestUSD.sol";
import { Config } from "../script/Config.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import { LogFactory } from "./utils/Origins.sol";

/// @notice The whole release loop with Wrackline's own origin contracts, not emitters: a real `SettlementDesk.settle`
///         or `SagaDesk.recover/rollBack` call produces the log, the watch (with `Config.realOrigins`, the set the live
///         deploy uses) reacts, the proxy delivers, the gate records the proof, anyone releases.
contract NativeOriginsTest is OmniTest {
    address internal constant SPONSOR = address(0x5905);
    address internal constant BENEFICIARY = address(0xBEEF);
    address internal constant DEBTOR = address(0xD3B7);
    address internal constant CREDITOR = address(0xC4ED);
    address internal constant AGENT = address(0xA6E7);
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
        usd.mint(DEBTOR, 10_000e6);
        vm.prank(DEBTOR);
        usd.approve(address(desk), type(uint256).max);
        usd.mint(AGENT, 10_000e6);
        vm.prank(AGENT);
        usd.approve(address(saga), type(uint256).max);
    }

    function _commit(uint256 chain, address origin, bytes32 key, uint128 amount, uint128 minOrigin, uint256 topic)
        internal
        returns (bytes32)
    {
        vm.prank(SPONSOR);
        return gate.commit(
            WracklineGate.CommitParams({
                originChainId: chain,
                originContract: origin,
                key: key,
                beneficiary: BENEFICIARY,
                token: address(usd),
                amount: amount,
                minOriginAmount: minOrigin,
                reclaimAfter: uint64(block.timestamp) + DELAY + 1,
                requiredTopic0: topic
            })
        );
    }

    /// @dev Turn the last recorded log into what Reactive delivers, on `chain`, and run it through react and the proxy.
    function _deliverLast(uint256 chain, uint256 txHash) internal returns (bytes32 eventId) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        Vm.Log memory l = logs[logs.length - 1];
        IReactive.LogRecord memory r = LogFactory.toRecord(l, chain, txHash, 0);
        deliver(address(watch), r);
        pump();
        eventId = gate.eventIdOf(chain, l.emitter, txHash, 0);
    }

    function test_settlementReleasesThePayoutCommittedToTheDebtorsObligation() public {
        bytes32 key = desk.obligationIdOf(DEBTOR, CREDITOR, address(usd), "invoice-17");
        bytes32 id = _commit(SEPOLIA, address(desk), key, 1_500_000, 0, 0);

        vm.recordLogs();
        vm.prank(DEBTOR);
        assertEq(desk.settle("invoice-17", CREDITOR, address(usd), 250e6), key);
        bytes32 eventId = _deliverLast(SEPOLIA, 0x5E77);

        assertEq(usd.balanceOf(CREDITOR), 250e6, "the creditor was paid on the origin chain");
        assertEq(gate.releasingProofOf(id), eventId, "the gate holds the proof");
        vm.prank(address(0x7111D));
        gate.release(id, eventId);
        assertEq(usd.balanceOf(BENEFICIARY), 1_500_000, "payout released");
    }

    function test_settlementBelowTheMinimumDoesNotRelease() public {
        bytes32 key = desk.obligationIdOf(DEBTOR, CREDITOR, address(usd), "small");
        bytes32 id = _commit(SEPOLIA, address(desk), key, 1_000_000, 100e6, 0);
        vm.recordLogs();
        vm.prank(DEBTOR);
        desk.settle("small", CREDITOR, address(usd), 99e6);
        bytes32 eventId = _deliverLast(SEPOLIA, 0x5E78);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.BelowMinimum.selector, uint128(99e6), uint128(100e6)));
        gate.release(id, eventId);
    }

    /// @notice Nobody but the debtor can produce an event under the debtor's obligation id.
    function test_anotherAccountCannotSettleSomeoneElsesObligation() public {
        bytes32 key = desk.obligationIdOf(DEBTOR, CREDITOR, address(usd), "invoice-18");
        address attacker = address(0xBAD);
        usd.mint(attacker, 1);
        vm.startPrank(attacker);
        usd.approve(address(desk), 1);
        bytes32 got = desk.settle("invoice-18", CREDITOR, address(usd), 1);
        vm.stopPrank();
        assertTrue(got != key, "the attacker's obligation id is its own, not the debtor's");
    }

    function test_anObligationSettlesOnce() public {
        vm.startPrank(DEBTOR);
        bytes32 key = desk.settle("once", CREDITOR, address(usd), 1e6);
        vm.expectRevert(abi.encodeWithSelector(SettlementDesk.AlreadySettled.selector, key));
        desk.settle("once", CREDITOR, address(usd), 1e6);
        vm.stopPrank();
    }

    function test_sagaRecoveryReleasesOnlyTheRecoveryCommitment() public {
        vm.prank(AGENT);
        bytes32 sagaId = saga.open("job-1", address(usd), 40e6, 1 hours);
        bytes32 onRecover = _commit(BASE_SEPOLIA, address(saga), sagaId, 1_000_000, 0, OriginEvents.SAGA_RECOVERED);
        bytes32 onRollBack = _commit(BASE_SEPOLIA, address(saga), sagaId, 1_000_000, 0, OriginEvents.SAGA_ROLLED_BACK);

        vm.recordLogs();
        vm.prank(AGENT);
        saga.recover(sagaId, "dependent leg failed; recovered");
        bytes32 eventId = _deliverLast(BASE_SEPOLIA, 0x5A6A);

        assertEq(usd.balanceOf(AGENT), 10_000e6, "the escrow went back to the agent");
        gate.release(onRecover, eventId);
        assertEq(usd.balanceOf(BENEFICIARY), 1_000_000);
        vm.expectRevert(
            abi.encodeWithSelector(
                WracklineGate.WrongOutcome.selector, OriginEvents.SAGA_ROLLED_BACK, OriginEvents.SAGA_RECOVERED
            )
        );
        gate.release(onRollBack, eventId);
    }

    function test_sagaRollBackReleasesAnyOutcomeCommitment() public {
        vm.prank(AGENT);
        bytes32 sagaId = saga.open("job-2", address(usd), 5e6, 1 hours);
        bytes32 any = _commit(BASE_SEPOLIA, address(saga), sagaId, 2_000_000, 0, 0);
        vm.recordLogs();
        vm.prank(AGENT);
        saga.rollBack(sagaId, "abandoned");
        gate.release(any, _deliverLast(BASE_SEPOLIA, 0x5A6B));
        assertEq(usd.balanceOf(BENEFICIARY), 2_000_000);
    }

    function test_onlyTheAgentEndsASagaUntilTheDeadline() public {
        vm.prank(AGENT);
        bytes32 sagaId = saga.open("job-3", address(usd), 5e6, 1 hours);
        vm.expectRevert(abi.encodeWithSelector(SagaDesk.NotAgent.selector, address(this)));
        saga.recover(sagaId, "not mine");
        vm.expectRevert(abi.encodeWithSelector(SagaDesk.NotAgent.selector, address(this)));
        saga.rollBack(sagaId, "too early");
        vm.warp(block.timestamp + 1 hours + 1);
        saga.rollBack(sagaId, "deadline passed");
        assertEq(uint8(saga.sagaOf(sagaId).status), uint8(SagaDesk.Status.RolledBack));
        assertEq(usd.balanceOf(AGENT), 10_000e6, "the escrow went back to the agent, not the caller");
    }

    function test_completedSagaPaysTheRecipientAndEmitsNothingWatched() public {
        vm.prank(AGENT);
        bytes32 sagaId = saga.open("job-4", address(usd), 7e6, 1 hours);
        vm.recordLogs();
        vm.prank(AGENT);
        saga.complete(sagaId, CREDITOR);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            uint256 t = uint256(logs[i].topics[0]);
            assertTrue(t != OriginEvents.SAGA_RECOVERED && t != OriginEvents.SAGA_ROLLED_BACK);
        }
        assertEq(usd.balanceOf(CREDITOR), 7e6);
    }

    function test_testUsdMintIsCappedPerCall() public {
        vm.expectRevert(abi.encodeWithSelector(TestUSD.MintTooLarge.selector, 10_000e6 + 1, 10_000e6));
        usd.mint(address(1), 10_000e6 + 1);
    }

    function testFuzz_settlementAmountIsWhatTheWatchDecodes(uint96 amount) public {
        vm.assume(amount >= Config.DEFAULT_SETTLEMENT_DUST && amount <= 10_000e6);
        vm.recordLogs();
        vm.prank(DEBTOR);
        desk.settle(bytes32(uint256(amount)), CREDITOR, address(usd), amount);
        _deliverLast(SEPOLIA, uint256(amount) + 1);
        assertEq(watch.requested(), 1, "a settlement above the dust floor always requests a callback");
    }
}
