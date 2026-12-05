// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { Vm } from "forge-std/Vm.sol";
import { WracklineWatch } from "../src/WracklineWatch.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import { SettlementEmitter, SagaEmitter, LogFactory, RecordedSagaLog } from "./utils/Origins.sol";
import { MockToken } from "./mocks/Tokens.sol";

/// @notice Origin event -> react() -> callback request -> proxy delivery -> route() (proof) -> release() -> payout,
///         with both real
///         origins, in the deploy order the docs prescribe (watch, then gate with the watch address, then setGate).
contract EndToEndTest is OmniTest {
    address internal constant SETTLEMENT_ORIGIN = 0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e;
    address internal constant SPONSOR = address(0x5905);
    address internal constant BENEFICIARY = address(0xBEEF);
    uint64 internal constant DELAY = 1 days;

    WracklineWatch internal watch;
    WracklineGate internal gate;
    MockToken internal usdc;
    SettlementEmitter internal settlementEmitter;

    function setUp() public override {
        super.setUp();

        WracklineWatch.Origin[] memory o = new WracklineWatch.Origin[](2);
        o[0] = WracklineWatch.Origin(
            SEPOLIA, SETTLEMENT_ORIGIN, OriginEvents.SETTLEMENT_EXECUTED, OriginEvents.KIND_SETTLEMENT, 1e15
        );
        o[1] = WracklineWatch.Origin(
            BASE_SEPOLIA, RecordedSagaLog.VAULT, OriginEvents.SAGA_RECOVERED, OriginEvents.KIND_SAGA_RECOVERED, 1000
        );

        // Deploy order from the Reactive docs: reactive contract first, then the callback contract with its address.
        watch = new WracklineWatch{ value: 1 ether }(o, BASE_SEPOLIA, 400_000);
        gate = new WracklineGate(IPayable(payable(address(proxy))), address(watch), DELAY);
        watch.setGate(address(gate));

        usdc = new MockToken();
        usdc.mint(SPONSOR, 1_000_000_000);
        vm.prank(SPONSOR);
        usdc.approve(address(gate), type(uint256).max);

        settlementEmitter = new SettlementEmitter();
    }

    function _commit(uint256 originChain, address emitter, bytes32 key, uint128 amount, uint128 minOrigin)
        internal
        returns (bytes32 id)
    {
        vm.prank(SPONSOR);
        id = gate.commit(
            WracklineGate.CommitParams({
                originChainId: originChain,
                originContract: emitter,
                key: key,
                beneficiary: BENEFICIARY,
                token: address(usdc),
                amount: amount,
                minOriginAmount: minOrigin,
                reclaimAfter: uint64(block.timestamp) + DELAY + 1,
                requiredTopic0: 0
            })
        );
    }

    /// @dev Release `id` against the proof recorded for log `r`, from an arbitrary third party.
    function _release(bytes32 id, IReactive.LogRecord memory r) internal {
        bytes32 eventId = keccak256(abi.encode(r.chainId, r.contractAddress, r.txHash, r.logIndex));
        vm.prank(address(0x7111D));
        gate.release(id, eventId);
    }

    function _settlementLog(bytes32 obligation, uint256 amount, uint256 txHash)
        internal
        returns (IReactive.LogRecord memory r)
    {
        vm.recordLogs();
        settlementEmitter.emitSettlement(obligation, amount);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        r = LogFactory.toRecord(logs[0], SEPOLIA, txHash, 0);
        r.contractAddress = SETTLEMENT_ORIGIN;
    }

    /// @notice The headline flow: a settlement on Sepolia releases a funded payout on Base Sepolia.
    function test_settlementReleasesPayoutOnBase() public {
        bytes32 obligation = keccak256("obligation-A");
        bytes32 id = _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, 1_500_000, 0); // 1.50 mUSDC

        IReactive.LogRecord memory r = _settlementLog(obligation, 340_000e18, 0xC1EA);
        deliver(address(watch), r);
        assertEq(watch.requested(), 1, "watch requested a callback");
        assertEq(usdc.balanceOf(BENEFICIARY), 0, "nothing paid until the callback is delivered");

        assertEq(pump(), 1);
        assertTrue(gate.routed(gate.eventIdOf(SEPOLIA, SETTLEMENT_ORIGIN, 0xC1EA, 0)), "proof recorded");
        assertEq(usdc.balanceOf(BENEFICIARY), 0, "the proof alone pays nothing");
        _release(id, r);

        assertEq(usdc.balanceOf(BENEFICIARY), 1_500_000, "1.50 mUSDC paid");
        assertEq(gate.releasedCount(), 1);
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
    }

    /// @notice A recorded saga recovery: the 119.4M log releases a commitment keyed by the real saga id.
    function test_recordedSagaRecoveryLogReleasesPayout() public {
        bytes32 id = _commit(BASE_SEPOLIA, RecordedSagaLog.VAULT, RecordedSagaLog.SAGA_ID, 119_400_000, 119_400_000);

        deliver(address(watch), RecordedSagaLog.record());
        pump();
        _release(id, RecordedSagaLog.record());

        assertEq(usdc.balanceOf(BENEFICIARY), 119_400_000);
        assertEq(gate.releasedCount(), 1);
    }

    /// @notice Both origins through one watch and one gate, each hitting its own commitment.
    function test_twoOriginsOneWatchOneGate() public {
        bytes32 obligation = keccak256("obligation-B");
        bytes32 a = _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, 1_000_000, 0);
        bytes32 b = _commit(BASE_SEPOLIA, RecordedSagaLog.VAULT, RecordedSagaLog.SAGA_ID, 2_000_000, 0);

        IReactive.LogRecord memory r = _settlementLog(obligation, 5e18, 0x1);
        deliver(address(watch), r);
        deliver(address(watch), RecordedSagaLog.record());
        assertEq(pump(), 2);
        _release(a, r);
        _release(b, RecordedSagaLog.record());

        assertEq(usdc.balanceOf(BENEFICIARY), 3_000_000);
        assertEq(gate.releasedCount(), 2);
    }

    /// @notice The network can deliver the same log twice. The second must not pay.
    function test_redeliveredLogDoesNotPayTwice() public {
        bytes32 obligation = keccak256("obligation-C");
        bytes32 id = _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, 1_000_000, 0);
        IReactive.LogRecord memory r = _settlementLog(obligation, 5e18, 0x2);

        deliver(address(watch), r);
        pump();
        _release(id, r);
        deliver(address(watch), r);
        pump();
        vm.expectRevert();
        _release(id, r);

        assertEq(watch.requested(), 2, "watch is stateless about duplicates by design");
        assertEq(usdc.balanceOf(BENEFICIARY), 1_000_000, "the gate is the idempotency boundary");
        assertEq(gate.releasedCount(), 1);
    }

    /// @notice Dust below the origin floor is counted on the reactive side and never reaches the gate.
    function test_dustNeverReachesTheGate() public {
        bytes32 obligation = keccak256("obligation-D");
        _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, 1_000_000, 0);

        deliver(address(watch), _settlementLog(obligation, 1e15 - 1, 0x3));
        assertEq(watch.skippedDust(), 1);
        assertEq(pump(), 0, "no callback was even requested");
        assertEq(usdc.balanceOf(BENEFICIARY), 0);
    }

    /// @notice The unfixable case, handled honestly: if the origin event never happens, nothing is released and the
    ///         sponsor takes the money back after the delay. There is no network-side timeout.
    function test_originEventNeverHappensSponsorReclaims() public {
        bytes32 obligation = keccak256("obligation-E");
        bytes32 id = _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, 1_000_000, 0);

        assertEq(pump(), 0, "no event, no callback");
        vm.warp(block.timestamp + DELAY + 2);

        uint256 before = usdc.balanceOf(SPONSOR);
        vm.prank(SPONSOR);
        gate.reclaim(id);
        assertEq(usdc.balanceOf(SPONSOR) - before, 1_000_000);
        assertEq(usdc.balanceOf(BENEFICIARY), 0);
    }

    /// @notice Funding after the event does not retroactively release. This is the documented "commit first" rule.
    function test_lateCommitIsNotRetroactivelyReleased() public {
        bytes32 obligation = keccak256("obligation-F");
        IReactive.LogRecord memory r = _settlementLog(obligation, 5e18, 0x4);
        deliver(address(watch), r);
        pump();

        bytes32 id = _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, 1_000_000, 0);
        deliver(address(watch), r); // network redelivers the same log
        pump();
        vm.expectRevert(
            abi.encodeWithSelector(
                WracklineGate.ProvenBeforeCommit.selector, id, gate.eventIdOf(SEPOLIA, SETTLEMENT_ORIGIN, 0x4, 0)
            )
        );
        _release(id, r);

        assertEq(usdc.balanceOf(BENEFICIARY), 0);
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Funded, "still reclaimable");
    }

    /// @notice A different reactive contract cannot drive this gate, even through the real proxy.
    function test_foreignReactiveContractCannotDriveTheGate() public {
        bytes32 obligation = keccak256("obligation-G");
        bytes32 id = _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, 1_000_000, 0);

        WracklineWatch.Origin[] memory o = new WracklineWatch.Origin[](1);
        o[0] = WracklineWatch.Origin(
            SEPOLIA, SETTLEMENT_ORIGIN, OriginEvents.SETTLEMENT_EXECUTED, OriginEvents.KIND_SETTLEMENT, 0
        );
        WracklineWatch rogue = new WracklineWatch{ value: 0.1 ether }(o, BASE_SEPOLIA, 400_000);
        rogue.setGate(address(gate)); // points at our gate, but is not the authorised sender

        IReactive.LogRecord memory r = _settlementLog(obligation, 5e18, 0x5);
        deliver(address(rogue), r);
        pump();

        assertFalse(
            gate.routed(gate.eventIdOf(SEPOLIA, SETTLEMENT_ORIGIN, 0x5, 0)),
            "rogue watch rejected by onlyCallbackSender"
        );
        vm.expectRevert();
        _release(id, r);
        assertEq(usdc.balanceOf(BENEFICIARY), 0);
        assertEq(gate.releasedCount(), 0);
    }

    /// @notice A watch deployed with the wrong gate address silently strands callbacks. Documented failure mode:
    ///         the proxy reports NotAContract / failure and the sponsor reclaims.
    function test_watchPointedAtWrongGateDeliversNothing() public {
        WracklineWatch.Origin[] memory o = new WracklineWatch.Origin[](1);
        o[0] = WracklineWatch.Origin(
            SEPOLIA, SETTLEMENT_ORIGIN, OriginEvents.SETTLEMENT_EXECUTED, OriginEvents.KIND_SETTLEMENT, 0
        );
        WracklineWatch w = new WracklineWatch{ value: 0.1 ether }(o, BASE_SEPOLIA, 400_000);
        w.setGate(address(0xDEAD)); // no code there

        bytes32 obligation = keccak256("obligation-H");
        _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, 1_000_000, 0);
        deliver(address(w), _settlementLog(obligation, 5e18, 0x6));

        assertEq(w.requested(), 1, "the watch believes it succeeded: there is no acknowledgement");
        pump();
        assertEq(usdc.balanceOf(BENEFICIARY), 0, "nothing arrived. Only the destination-side receipt tells the truth");
    }

    /// @notice After a pause, no new logs are expected. The reactive side records that subscriptions are gone.
    function test_pauseRemovesSubscriptionsResumeRestores() public {
        assertEq(system.subCount(), 2);
        watch.pause();
        assertEq(system.subCount(), 0);
        watch.resume();
        assertEq(system.subCount(), 2);
    }

    /// @notice C-15: a log the node had already queued before `pause()` is still delivered, and is skipped, so a
    ///         paused watch requests no callback.
    function test_queuedLogAfterPauseRequestsNothing() public {
        bytes32 obligation = keccak256("obligation-P");
        _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, 1_000_000, 0);
        watch.pause();
        deliver(address(watch), _settlementLog(obligation, 5e18, 0x9));
        assertEq(watch.requested(), 0);
        assertEq(watch.skippedPaused(), 1);
        assertEq(pump(), 0);
    }

    /// @notice Invariant-style fuzz: whatever order events and redeliveries arrive in, the gate pays at most
    ///         the committed amount, once.
    function testFuzz_neverPaysMoreThanCommittedAndNeverTwice(uint8 repeats, uint128 amount, uint256 originAmount)
        public
    {
        amount = uint128(bound(amount, 1, 1e9)); // sponsor holds 1e9
        originAmount = bound(originAmount, 1e15, type(uint128).max);
        repeats = uint8(bound(repeats, 1, 8));

        bytes32 obligation = keccak256("fuzz");
        bytes32 id = _commit(SEPOLIA, SETTLEMENT_ORIGIN, obligation, amount, 0);
        IReactive.LogRecord memory r = _settlementLog(obligation, originAmount, 0x77);

        for (uint256 i; i < repeats; ++i) {
            deliver(address(watch), r);
            pump();
            if (i == 0) _release(id, r);
            else vm.expectRevert();
            if (i != 0) _release(id, r);
        }

        assertEq(usdc.balanceOf(BENEFICIARY), amount, "exactly the committed amount");
        assertEq(usdc.balanceOf(address(gate)), 0, "gate holds nothing for this commitment afterwards");
        assertEq(gate.releasedCount(), 1);
    }
}
