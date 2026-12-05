// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { AbstractPayer } from "@reactive/src/base/AbstractPayer.sol";
import { Vm } from "forge-std/Vm.sol";
import { WracklineWatch } from "../src/WracklineWatch.sol";
import { IWracklineGate } from "../src/interfaces/IWracklineGate.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";
import { OmniTest, MockSystem } from "./utils/OmniHarness.sol";
import { SettlementEmitter, SagaEmitter, LogFactory, RecordedSagaLog } from "./utils/Origins.sol";

contract WracklineWatchTest is OmniTest {
    address internal constant SETTLEMENT_ORIGIN = 0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e;
    address internal constant SAGA_ORIGIN = RecordedSagaLog.VAULT;
    uint256 internal constant REACTIVE_IGNORE = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
    uint64 internal constant GAS = 400_000;
    address internal constant GATE = address(0x6A7E);

    WracklineWatch internal watch;
    SettlementEmitter internal settlementEmitter;
    SagaEmitter internal sagaEmitter;

    function setUp() public override {
        super.setUp();
        watch = _deploy(1e18, 1_000_000);
        watch.setGate(GATE);
        settlementEmitter = new SettlementEmitter();
        sagaEmitter = new SagaEmitter();
    }

    function _origins(uint128 settlementDust, uint128 sagaDust)
        internal
        pure
        returns (WracklineWatch.Origin[] memory o)
    {
        o = new WracklineWatch.Origin[](2);
        o[0] = WracklineWatch.Origin(
            SEPOLIA, SETTLEMENT_ORIGIN, OriginEvents.SETTLEMENT_EXECUTED, OriginEvents.KIND_SETTLEMENT, settlementDust
        );
        o[1] = WracklineWatch.Origin(
            BASE_SEPOLIA, SAGA_ORIGIN, OriginEvents.SAGA_RECOVERED, OriginEvents.KIND_SAGA_RECOVERED, sagaDust
        );
    }

    function _deploy(uint128 settlementDust, uint128 sagaDust) internal returns (WracklineWatch) {
        return new WracklineWatch{ value: 1 ether }(_origins(settlementDust, sagaDust), BASE_SEPOLIA, GAS);
    }

    /// @dev Produce a settlement log from the SettlementDesk signature, but attributed to the SETTLEMENT_ORIGIN address the watch trusts.
    function _settlementLog(bytes32 obligationId, uint256 amount, uint256 txHash)
        internal
        returns (IReactive.LogRecord memory r)
    {
        vm.recordLogs();
        settlementEmitter.emitSettlement(obligationId, amount);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        r = LogFactory.toRecord(logs[0], SEPOLIA, txHash, 3);
        r.contractAddress = SETTLEMENT_ORIGIN;
    }

    function _lastRequest() internal view returns (MockSystem.Request memory) {
        return system.requestAt(system.requestCount() - 1);
    }

    /*//////////////////////////////////////////////////////////////
                              SUBSCRIPTIONS
    //////////////////////////////////////////////////////////////*/

    function test_subscribesOncePerOriginWithExactArguments() public view {
        assertEq(system.subCount(), 2, "one subscription per origin");

        (address sub0, uint256 c0, address e0, uint256 t0a, uint256 t1a, uint256 t2a, uint256 t3a) = system.subs(0);
        assertEq(sub0, address(watch));
        assertEq(c0, SEPOLIA);
        assertEq(e0, SETTLEMENT_ORIGIN, "emitter pinned, never a wildcard");
        assertEq(t0a, OriginEvents.SETTLEMENT_EXECUTED);
        assertEq(t1a, REACTIVE_IGNORE);
        assertEq(t2a, REACTIVE_IGNORE);
        assertEq(t3a, REACTIVE_IGNORE);

        (, uint256 c1, address e1, uint256 t0b,,,) = system.subs(1);
        assertEq(c1, BASE_SEPOLIA);
        assertEq(e1, SAGA_ORIGIN);
        assertEq(t0b, OriginEvents.SAGA_RECOVERED);
    }

    function test_constructorRejectsBadConfig() public {
        WracklineWatch.Origin[] memory none = new WracklineWatch.Origin[](0);
        vm.expectRevert(WracklineWatch.InvalidConfig.selector);
        new WracklineWatch(none, BASE_SEPOLIA, GAS);

        vm.expectRevert(WracklineWatch.InvalidConfig.selector);
        new WracklineWatch(_origins(0, 0), 0, GAS);

        vm.expectRevert(WracklineWatch.InvalidConfig.selector);
        new WracklineWatch(_origins(0, 0), BASE_SEPOLIA, 99_999);

        WracklineWatch.Origin[] memory wild = _origins(0, 0);
        wild[0].emitter = address(0);
        vm.expectRevert(WracklineWatch.InvalidConfig.selector);
        new WracklineWatch(wild, BASE_SEPOLIA, GAS);

        WracklineWatch.Origin[] memory ignoreTopic = _origins(0, 0);
        ignoreTopic[0].topic0 = REACTIVE_IGNORE;
        vm.expectRevert(WracklineWatch.InvalidConfig.selector);
        new WracklineWatch(ignoreTopic, BASE_SEPOLIA, GAS);

        WracklineWatch.Origin[] memory badKind = _origins(0, 0);
        badKind[0].kind = 0;
        vm.expectRevert(WracklineWatch.InvalidConfig.selector);
        new WracklineWatch(badKind, BASE_SEPOLIA, GAS);

        WracklineWatch.Origin[] memory tooMany = new WracklineWatch.Origin[](9);
        for (uint256 i; i < 9; ++i) {
            tooMany[i] = _origins(0, 0)[0];
        }
        vm.expectRevert(WracklineWatch.InvalidConfig.selector);
        new WracklineWatch(tooMany, BASE_SEPOLIA, GAS);
    }

    function test_constructorAcceptsFunding() public view {
        assertEq(address(watch).balance, 1 ether);
    }

    /*//////////////////////////////////////////////////////////////
                              AUTHORIZATION
    //////////////////////////////////////////////////////////////*/

    function test_reactOnlyFromSystem() public {
        IReactive.LogRecord memory r = blank(SEPOLIA, SETTLEMENT_ORIGIN, OriginEvents.SETTLEMENT_EXECUTED);
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), SYSTEM_ADDR));
        watch.react(r);
        assertEq(watch.seen(), 0, "forged log must not be counted");
    }

    function test_ownerOnlyControls() public {
        vm.startPrank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(WracklineWatch.NotOwner.selector, address(0xBAD)));
        watch.pause();
        vm.expectRevert(abi.encodeWithSelector(WracklineWatch.NotOwner.selector, address(0xBAD)));
        watch.resume();
        vm.stopPrank();
    }

    function test_setGateOnceOnlyOwnerNoZero() public {
        WracklineWatch fresh = _deploy(0, 0);
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(WracklineWatch.NotOwner.selector, address(0xBAD)));
        fresh.setGate(GATE);

        vm.expectRevert(WracklineWatch.InvalidConfig.selector);
        fresh.setGate(address(0));
        vm.expectRevert(WracklineWatch.InvalidConfig.selector);
        fresh.setGate(address(fresh));

        fresh.setGate(GATE);
        assertEq(fresh.gate(), GATE);
        vm.expectRevert(abi.encodeWithSelector(WracklineWatch.GateAlreadySet.selector, GATE));
        fresh.setGate(address(0x1234));
    }

    /*//////////////////////////////////////////////////////////////
                             CALLBACK PAYLOAD
    //////////////////////////////////////////////////////////////*/

    function test_settlementEventRequestsCallbackWithDecodedFields() public {
        bytes32 obligation = keccak256("obligation-1");
        uint256 amount = 2.5e18;
        IReactive.LogRecord memory r = _settlementLog(obligation, amount, 0xAAAA);

        deliver(address(watch), r);

        assertEq(watch.seen(), 1);
        assertEq(watch.requested(), 1);
        assertEq(system.requestCount(), 1);

        MockSystem.Request memory req = _lastRequest();
        assertEq(req.requester, address(watch));
        assertEq(req.chainId, BASE_SEPOLIA, "destination");
        assertEq(req.recipient, GATE);
        assertEq(req.gasLimit, GAS);
        assertGe(req.gasLimit, 100_000, "network ignores requests under 100k gas");

        assertEq(bytes4(req.payload), IWracklineGate.route.selector);
        (
            address slot0,
            uint256 originChain,
            address emitter,
            bytes32 key,
            uint256 topic0,
            uint256 amt,
            uint256 txh,
            uint256 idx
        ) = abi.decode(
            _stripSelector(req.payload), (address, uint256, address, bytes32, uint256, uint256, uint256, uint256)
        );
        assertEq(slot0, address(0), "slot 0 is the reserved placeholder");
        assertEq(originChain, SEPOLIA);
        assertEq(emitter, SETTLEMENT_ORIGIN);
        assertEq(topic0, OriginEvents.SETTLEMENT_EXECUTED, "topic0 forwarded so a commitment can pick one");
        assertEq(key, obligation, "key is topic1 = obligationId");
        assertEq(amt, amount, "amount decoded from data word 5");
        assertEq(txh, 0xAAAA);
        assertEq(idx, 3);
    }

    function test_recordedSagaLogRequestsCallbackFor119_4M() public {
        deliver(address(watch), RecordedSagaLog.record());

        assertEq(watch.requested(), 1);
        MockSystem.Request memory req = _lastRequest();
        (, uint256 originChain, address emitter, bytes32 key, uint256 topic0, uint256 amt, uint256 txh, uint256 idx) = abi.decode(
            _stripSelector(req.payload), (address, uint256, address, bytes32, uint256, uint256, uint256, uint256)
        );
        assertEq(topic0, OriginEvents.SAGA_RECOVERED);
        assertEq(originChain, BASE_SEPOLIA);
        assertEq(emitter, RecordedSagaLog.VAULT);
        assertEq(key, RecordedSagaLog.SAGA_ID);
        assertEq(amt, 119_400_000, "the documented 119.4M returned");
        assertEq(txh, uint256(RecordedSagaLog.TX_HASH));
        assertEq(idx, RecordedSagaLog.LOG_INDEX);
    }

    function test_sagaRolledBackIsOnlyHandledIfConfigured() public {
        // Not configured in setUp, so a SagaRolledBack log from the same vault is unrecognised.
        vm.recordLogs();
        sagaEmitter.emitRolledBack(bytes32(uint256(1)), 500, "x");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        IReactive.LogRecord memory r = LogFactory.toRecord(logs[0], BASE_SEPOLIA, 1, 1);
        r.contractAddress = SAGA_ORIGIN;
        deliver(address(watch), r);
        assertEq(watch.requested(), 0);
        assertEq(watch.skippedUnrecognised(), 1);
    }

    /*//////////////////////////////////////////////////////////////
                               SKIP PATHS
    //////////////////////////////////////////////////////////////*/

    function test_seenCountsBeforeAnySkip() public {
        IReactive.LogRecord memory r = blank(1, address(0xDEAD), 0x1234);
        deliver(address(watch), r);
        assertEq(watch.seen(), 1, "counted even though skipped");
        assertEq(watch.requested(), 0);
        assertEq(watch.skippedUnrecognised(), 1);
        assertEq(system.requestCount(), 0);
    }

    function test_spoofedEmitterWithRealTopicIsIgnored() public {
        IReactive.LogRecord memory r = _settlementLog(bytes32(uint256(9)), 5e18, 0x1);
        r.contractAddress = address(0xFA4E); // same topic0, wrong contract
        deliver(address(watch), r);
        assertEq(watch.requested(), 0);
        assertEq(watch.skippedUnrecognised(), 1);
    }

    function test_wrongChainWithRealEmitterIsIgnored() public {
        IReactive.LogRecord memory r = _settlementLog(bytes32(uint256(9)), 5e18, 0x1);
        r.chainId = 1; // same address and topic0, but mainnet
        deliver(address(watch), r);
        assertEq(watch.requested(), 0);
        assertEq(watch.skippedUnrecognised(), 1);
    }

    function test_belowDustFloorIsCountedNotRequested() public {
        WracklineWatch w = _deploy(1e18, 1_000_000);
        w.setGate(GATE);
        IReactive.LogRecord memory r = _settlementLog(bytes32(uint256(2)), 1e18 - 1, 0x2);
        deliver(address(w), r);
        assertEq(w.seen(), 1);
        assertEq(w.skippedDust(), 1);
        assertEq(w.requested(), 0);

        IReactive.LogRecord memory ok = _settlementLog(bytes32(uint256(3)), 1e18, 0x3);
        deliver(address(w), ok);
        assertEq(w.requested(), 1, "exactly the floor passes");
    }

    function test_dustFloorIsPerOriginUnits() public {
        // An 18-decimal settlement floor of 1e18 must not block a 6-decimal saga amount of 1_000_000.
        WracklineWatch w = _deploy(1e18, 1_000_000);
        w.setGate(GATE);
        IReactive.LogRecord memory t = RecordedSagaLog.record();
        t.data = abi.encode(uint256(1_000_000), uint256(0x40), uint256(0));
        deliver(address(w), t);
        assertEq(w.requested(), 1);
    }

    function test_malformedShapesAreSkippedNeverReverted() public {
        // Wrong topic count.
        IReactive.LogRecord memory a = _settlementLog(bytes32(uint256(4)), 5e18, 0x4);
        a.opCode = 3;
        deliver(address(watch), a);
        // Short data.
        IReactive.LogRecord memory b = _settlementLog(bytes32(uint256(5)), 5e18, 0x5);
        b.data = new bytes(63);
        deliver(address(watch), b);
        // A saga log with data shorter than three words.
        IReactive.LogRecord memory c = RecordedSagaLog.record();
        c.data = new bytes(95);
        deliver(address(watch), c);
        // A saga log with the wrong topic count.
        IReactive.LogRecord memory d = RecordedSagaLog.record();
        d.opCode = 2;
        deliver(address(watch), d);

        assertEq(watch.seen(), 4);
        assertEq(watch.skippedMalformed(), 4);
        assertEq(watch.requested(), 0);
    }

    function test_gateNotSetSkipsInsteadOfRequestingToZero() public {
        WracklineWatch w = _deploy(0, 0);
        IReactive.LogRecord memory r = _settlementLog(bytes32(uint256(6)), 5e18, 0x6);
        deliver(address(w), r);
        assertEq(w.skippedNoGate(), 1);
        assertEq(w.requested(), 0);
        assertEq(system.requestCount(), 0);
    }

    /// @notice A reverting `react()` is billed in full and keeps being billed. It must be impossible for any input.
    function testFuzz_reactNeverReverts(
        uint256 chainId,
        address emitter,
        uint256 t0,
        uint256 t1,
        uint256 t2,
        uint256 t3,
        bytes memory data,
        uint256 opCode,
        uint256 txHash,
        uint256 logIndex
    ) public {
        IReactive.LogRecord memory r;
        r.chainId = chainId;
        r.contractAddress = emitter;
        r.topic0 = t0;
        r.topic1 = t1;
        r.topic2 = t2;
        r.topic3 = t3;
        r.data = data;
        r.opCode = opCode;
        r.txHash = txHash;
        r.logIndex = logIndex;
        deliver(address(watch), r);
        assertEq(watch.seen(), 1);
    }

    /// @notice Same, but aimed at the two real origins, so the decoder paths are actually reached.
    function testFuzz_reactNeverRevertsOnTrustedOrigins(bool settlement, bytes memory data, uint256 opCode, uint256 t1)
        public
    {
        IReactive.LogRecord memory r;
        if (settlement) {
            r = blank(SEPOLIA, SETTLEMENT_ORIGIN, OriginEvents.SETTLEMENT_EXECUTED);
        } else {
            r = blank(BASE_SEPOLIA, SAGA_ORIGIN, OriginEvents.SAGA_RECOVERED);
        }
        r.topic1 = t1;
        r.data = data;
        r.opCode = bound(opCode, 0, 6);
        deliver(address(watch), r);
        assertEq(watch.seen(), 1);
        assertEq(watch.seen(), watch.requested() + _totalSkipped());
    }

    function _totalSkipped() internal view returns (uint256) {
        return watch.skippedUnrecognised() + watch.skippedMalformed() + watch.skippedDust() + watch.skippedNoGate();
    }

    /*//////////////////////////////////////////////////////////////
                               PAUSE / RESUME
    //////////////////////////////////////////////////////////////*/

    function test_pauseRemovesEverySubscriptionAndResumeRestoresThem() public {
        assertTrue(watch.active());
        watch.pause();
        assertFalse(watch.active());
        assertEq(system.subCount(), 0, "unsubscribe matched all six arguments for every origin");

        vm.expectRevert(WracklineWatch.AlreadyPaused.selector);
        watch.pause();

        watch.resume();
        assertTrue(watch.active());
        assertEq(system.subCount(), 2);

        vm.expectRevert(WracklineWatch.NotPaused.selector);
        watch.resume();
    }

    function test_resumeSettlesDebtFirst() public {
        // Fund the system mock so it can accept a payment, then record debt for the watch.
        system.setDebt(address(watch), 0.25 ether);
        watch.pause();
        uint256 before = SYSTEM_ADDR.balance;
        watch.resume();
        assertEq(SYSTEM_ADDR.balance - before, 0.25 ether, "debt paid to the system contract before resubscribing");
    }

    function test_coverDebtIsOpenToAnyone() public {
        system.setDebt(address(watch), 0.1 ether);
        vm.prank(address(0xCAFE));
        watch.coverDebt();
        assertEq(address(watch).balance, 0.9 ether);
    }

    /*//////////////////////////////////////////////////////////////
                                  HELPERS
    //////////////////////////////////////////////////////////////*/

    function _stripSelector(bytes memory payload) internal pure returns (bytes memory out) {
        out = new bytes(payload.length - 4);
        for (uint256 i = 0; i < out.length; ++i) {
            out[i] = payload[i + 4];
        }
    }
}
