// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Vm } from "forge-std/Vm.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineWatch } from "../src/WracklineWatch.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import { LogFactory } from "./utils/Origins.sol";
import { MockToken } from "./mocks/Tokens.sol";

/// @dev Minimal views onto the REAL Cleara contracts. The real contracts compile under a different solc version, so
///      they are deployed from their built artifacts and called through these interfaces.
interface IClearaAdapter {
    function authorizeSettlement(
        bytes32 obligationId,
        bytes32 settlementId,
        bytes32 residualId,
        address debtor,
        address creditor,
        bytes32 assetClassId,
        address token,
        uint256 amount,
        uint64 expiresAt,
        bytes calldata signature
    ) external returns (bytes32);
    function executeSettlement(bytes32 obligationId) external;
    function authorizationDigest(
        bytes32 obligationId,
        bytes32 settlementId,
        bytes32 residualId,
        address debtor,
        address creditor,
        bytes32 assetClassId,
        address token,
        uint256 amount,
        uint64 expiresAt
    ) external view returns (bytes32);
}

interface IClearaToken {
    function mint(address to, uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
    function decimals() external view returns (uint8);
}

interface ITalosVault {
    function initiateSagaWithCovenant(
        bytes32 sagaId,
        bytes32 covenantId,
        address token,
        uint256 amount,
        uint256 timeoutSeconds,
        address settlementRecipient,
        address forwardRecipient,
        address feeRecipient
    ) external;
    function dispatchSaga(bytes32 sagaId) external;
    function executeForwardEffect(bytes32 sagaId, uint256 forwardAmount, uint256 feeAmount, bytes32 evidenceHash)
        external;
    function triggerRollbackByCommittedRoute(bytes32 sagaId, uint256 deltaAmount, string calldata faultReason) external;
}

interface ITalosToken {
    function mint(address to, uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
    function decimals() external view returns (uint8);
}

/// @notice Runs the owner's UNMODIFIED Cleara and Talos contracts (built by `origins/build.sh`) through their real
///         lifecycles and feeds the logs they actually emit into WracklineWatch and WracklineGate.
///
///         Every other suite derives logs from this repo's own copies of the events. This one cannot be fooled by a
///         wrong copy: if the watch's decoder or topic constants disagree with the real contracts, it fails here.
///
///         Skipped when the artifacts are absent. Build them first:  origins/build.sh
contract RealOriginsTest is OmniTest {
    string internal constant CLEARA_ADAPTER_ART = "origins/out-cleara/SettlementAdapterV2.sol/SettlementAdapterV2.json";
    string internal constant CLEARA_TOKEN_ART = "origins/out-cleara/MockERC20.sol/MockERC20.json";
    string internal constant TALOS_VAULT_ART = "origins/out-talos/TalosSagaVault.sol/TalosSagaVault.json";
    string internal constant TALOS_TOKEN_ART = "origins/out-talos/TestUsdc.sol/TestUsdc.json";

    address internal constant BENEFICIARY = address(0xBEEF);
    address internal constant SPONSOR = address(0x5905);
    uint64 internal constant DELAY = 1 hours;

    bool internal built;
    address internal admin = makeAddr("authorizationAdmin");
    address internal debtor = makeAddr("debtor");
    address internal creditor = makeAddr("creditor");
    address internal signer;
    uint256 internal signerKey;

    IClearaAdapter internal clearaAdapter;
    IClearaToken internal clearaToken;
    ITalosVault internal talosVault;
    ITalosToken internal talosToken;

    WracklineWatch internal watch;
    WracklineGate internal gate;
    MockToken internal payout;

    function setUp() public override {
        super.setUp();
        built = vm.exists(CLEARA_ADAPTER_ART) && vm.exists(TALOS_VAULT_ART);
        if (!built) return;

        (signer, signerKey) = makeAddrAndKey("authorizationSigner");

        // 1. Origins first, exactly as the runbook orders it: the watch's origin addresses are immutable.
        clearaToken = IClearaToken(deployCode(CLEARA_TOKEN_ART));
        clearaAdapter = IClearaAdapter(deployCode(CLEARA_ADAPTER_ART, abi.encode(admin, signer, address(clearaToken))));
        talosToken = ITalosToken(deployCode(TALOS_TOKEN_ART));
        talosVault = ITalosVault(deployCode(TALOS_VAULT_ART));

        // 2. Watch pointing at the real deployed origins. Dust floors are in each origin's own units.
        WracklineWatch.Origin[] memory o = new WracklineWatch.Origin[](3);
        o[0] = WracklineWatch.Origin(
            SEPOLIA,
            address(clearaAdapter),
            OriginEvents.CLEARA_SETTLEMENT_EXECUTED,
            OriginEvents.KIND_CLEARA_SETTLEMENT,
            1e15
        );
        o[1] = WracklineWatch.Origin(
            BASE_SEPOLIA,
            address(talosVault),
            OriginEvents.TALOS_SAGA_RECOVERED,
            OriginEvents.KIND_TALOS_RECOVERED,
            1000
        );
        o[2] = WracklineWatch.Origin(
            BASE_SEPOLIA,
            address(talosVault),
            OriginEvents.TALOS_SAGA_ROLLED_BACK,
            OriginEvents.KIND_TALOS_ROLLED_BACK,
            1000
        );
        watch = new WracklineWatch{ value: 1 ether }(o, BASE_SEPOLIA, 400_000);

        // 3. Gate bound to that watch, then the watch bound to the gate.
        gate = new WracklineGate(IPayable(payable(address(proxy))), address(watch), DELAY);
        watch.setGate(address(gate));

        payout = new MockToken();
        payout.mint(SPONSOR, 1e9);
        vm.prank(SPONSOR);
        payout.approve(address(gate), type(uint256).max);
    }

    modifier onlyBuilt() {
        if (!built) {
            vm.skip(true, "origins not built: run origins/build.sh");
            return;
        }
        _;
    }

    function _commit(uint256 chainId, address origin, bytes32 key, uint128 amount) internal returns (bytes32) {
        vm.prank(SPONSOR);
        return gate.commit(
            WracklineGate.CommitParams({
                originChainId: chainId,
                originContract: origin,
                key: key,
                beneficiary: BENEFICIARY,
                token: address(payout),
                amount: amount,
                minOriginAmount: 0,
                reclaimAfter: uint64(block.timestamp + 2 hours),
                requiredTopic0: 0
            })
        );
    }

    /// @dev Release `id` against the proof the callback recorded for (chain, origin, txHash, logIndex).
    function _release(bytes32 id, uint256 chainId, address origin, uint256 txHash, uint256 logIndex) internal {
        gate.release(id, gate.eventIdOf(chainId, origin, txHash, logIndex));
    }

    struct Auth {
        bytes32 obligationId;
        bytes32 settlementId;
        bytes32 residualId;
        address debtor;
        address creditor;
        bytes32 assetClassId;
        address token;
        uint256 amount;
        uint64 expiresAt;
    }

    function _digest(Auth memory a) internal view returns (bytes32) {
        return clearaAdapter.authorizationDigest(
            a.obligationId,
            a.settlementId,
            a.residualId,
            a.debtor,
            a.creditor,
            a.assetClassId,
            a.token,
            a.amount,
            a.expiresAt
        );
    }

    function _authorize(Auth memory a) internal {
        (uint8 v, bytes32 r, bytes32 sg) = vm.sign(signerKey, _digest(a));
        clearaAdapter.authorizeSettlement(
            a.obligationId,
            a.settlementId,
            a.residualId,
            a.debtor,
            a.creditor,
            a.assetClassId,
            a.token,
            a.amount,
            a.expiresAt,
            abi.encodePacked(r, sg, v)
        );
    }

    /// @dev The real Cleara flow: an authorisation signed by the signer, then the debtor executes.
    function _clearaSettle(bytes32 obligationId, uint256 amount) internal returns (Vm.Log memory) {
        Auth memory a = Auth({
            obligationId: obligationId,
            settlementId: keccak256(abi.encode("settlement", obligationId)),
            residualId: keccak256(abi.encode("residual", obligationId)),
            debtor: debtor,
            creditor: creditor,
            assetClassId: keccak256("USD"),
            token: address(clearaToken),
            amount: amount,
            expiresAt: uint64(block.timestamp + 1 days)
        });
        _authorize(a);

        clearaToken.mint(debtor, amount);
        vm.prank(debtor);
        clearaToken.approve(address(clearaAdapter), amount);

        vm.recordLogs();
        vm.prank(debtor);
        clearaAdapter.executeSettlement(obligationId);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (
                logs[i].emitter == address(clearaAdapter)
                    && uint256(logs[i].topics[0]) == OriginEvents.CLEARA_SETTLEMENT_EXECUTED
            ) return logs[i];
        }
        revert("real Cleara adapter did not emit the topic0 in OriginEvents: the constant is wrong");
    }

    /// @dev The real Talos flow, ending in a full unwind. `forward` > 0 yields SagaRecovered, 0 yields SagaRolledBack.
    function _talosUnwind(bytes32 sagaId, uint256 collateral, uint256 forward, uint256 fee)
        internal
        returns (Vm.Log memory log)
    {
        address agent = makeAddr("agent");
        talosToken.mint(agent, collateral);
        vm.prank(agent);
        talosToken.approve(address(talosVault), collateral);

        vm.prank(agent);
        talosVault.initiateSagaWithCovenant(
            sagaId,
            keccak256("covenant"),
            address(talosToken),
            collateral,
            1 hours,
            agent,
            address(0xF0A),
            address(0xFEE)
        );
        // This test contract deployed the vault, so it is the owner and the default relayer.
        talosVault.dispatchSaga(sagaId);
        if (forward + fee > 0) talosVault.executeForwardEffect(sagaId, forward, fee, keccak256("evidence"));

        uint256 remaining = collateral - forward - fee;
        vm.recordLogs();
        talosVault.triggerRollbackByCommittedRoute(sagaId, remaining, "dependent leg failure");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(talosVault) && logs[i].topics.length == 3) return logs[i];
        }
        revert("real Talos vault emitted no 3-topic recovery log");
    }

    /*//////////////////////////////////////////////////////////////
                                   CLEARA
    //////////////////////////////////////////////////////////////*/

    /// @notice The headline: a REAL Cleara settlement, driven through the real contract, releases a payout.
    function test_realClearaSettlementReleasesPayout() public onlyBuilt {
        bytes32 obligation = keccak256("real-cleara-obligation");
        bytes32 id = _commit(SEPOLIA, address(clearaAdapter), obligation, 1_500_000);

        Vm.Log memory log = _clearaSettle(obligation, 340_000e18);

        // The decoder's assumptions, checked against what the real contract emitted rather than assumed.
        assertEq(log.topics.length, OriginEvents.CLEARA_OPCODE, "real event is LOG4");
        assertEq(log.data.length, OriginEvents.CLEARA_DATA_LENGTH, "real event has six static words");
        assertEq(log.topics[1], obligation, "topic1 is the obligationId the commitment is keyed on");

        deliver(address(watch), LogFactory.toRecord(log, SEPOLIA, uint256(keccak256("tx-cleara")), 0));
        assertEq(watch.requested(), 1, "the real log passed every filter");
        assertEq(watch.skippedMalformed(), 0);
        pump();
        _release(id, SEPOLIA, address(clearaAdapter), uint256(keccak256("tx-cleara")), 0);

        assertEq(payout.balanceOf(BENEFICIARY), 1_500_000, "paid the committed amount, not 340,000e18");
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
    }

    /// @notice The amount the watch forwards is exactly what the real contract reported in its amount word.
    function test_realClearaAmountIsDecodedFromTheRealLog() public onlyBuilt {
        bytes32 obligation = keccak256("amount-check");
        bytes32 id = _commit(SEPOLIA, address(clearaAdapter), obligation, 1_000_000);
        Vm.Log memory log = _clearaSettle(obligation, 12_345e18);

        deliver(address(watch), LogFactory.toRecord(log, SEPOLIA, 1, 0));
        // The gate records the origin amount in the receipt. Read it back from the Wracklined event.
        pump();
        vm.recordLogs();
        _release(id, SEPOLIA, address(clearaAdapter), 1, 0);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool found;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(gate) && logs[i].topics[0] == WracklineGate.Wracklined.selector) {
                (,, uint256 originAmount,,) = abi.decode(logs[i].data, (address, uint128, uint256, bytes32, bool));
                assertEq(originAmount, 12_345e18);
                found = true;
            }
        }
        assertTrue(found);
    }

    function test_realClearaTokenDecimalsAreEighteen() public onlyBuilt {
        assertEq(clearaToken.decimals(), 18, "the dust floor in the demo config assumes 18");
    }

    /// @notice Cleara refuses a second execution of the same obligation, so a real event cannot repeat from there.
    function test_realClearaCannotSettleTwiceSoNoSecondEvent() public onlyBuilt {
        bytes32 obligation = keccak256("once");
        _clearaSettle(obligation, 1e18);
        vm.prank(debtor);
        vm.expectRevert();
        clearaAdapter.executeSettlement(obligation);
    }

    /*//////////////////////////////////////////////////////////////
                                    TALOS
    //////////////////////////////////////////////////////////////*/

    /// @notice A real Talos full recovery after a forward effect emits SagaRecovered and releases a payout.
    function test_realTalosRecoveryReleasesPayout() public onlyBuilt {
        bytes32 sagaId = keccak256("real-talos-saga-recovered");
        bytes32 id = _commit(BASE_SEPOLIA, address(talosVault), sagaId, 2_000_000);

        Vm.Log memory log = _talosUnwind(sagaId, 300e6, 180e6, 6e6);
        assertEq(
            uint256(log.topics[0]), OriginEvents.TALOS_SAGA_RECOVERED, "forward effect + full unwind = SagaRecovered"
        );
        assertEq(abi.decode(log.data, (uint256)), 114e6, "amount word is what the vault returned");

        deliver(address(watch), LogFactory.toRecord(log, BASE_SEPOLIA, uint256(keccak256("tx-talos-1")), 7));
        assertEq(watch.requested(), 1);
        pump();
        _release(id, BASE_SEPOLIA, address(talosVault), uint256(keccak256("tx-talos-1")), 7);

        assertEq(payout.balanceOf(BENEFICIARY), 2_000_000);
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
    }

    /// @notice A real Talos clean rollback (no forward effect) emits SagaRolledBack, the third configured origin.
    function test_realTalosCleanRollbackReleasesPayout() public onlyBuilt {
        bytes32 sagaId = keccak256("real-talos-saga-rolledback");
        bytes32 id = _commit(BASE_SEPOLIA, address(talosVault), sagaId, 700_000);

        Vm.Log memory log = _talosUnwind(sagaId, 50e6, 0, 0);
        assertEq(uint256(log.topics[0]), OriginEvents.TALOS_SAGA_ROLLED_BACK, "no forward effect = SagaRolledBack");

        deliver(address(watch), LogFactory.toRecord(log, BASE_SEPOLIA, 2, 3));
        pump();
        assertEq(
            gate.proofOf(gate.eventIdOf(BASE_SEPOLIA, address(talosVault), 2, 3)).topic0,
            OriginEvents.TALOS_SAGA_ROLLED_BACK
        );
        _release(id, BASE_SEPOLIA, address(talosVault), 2, 3);
        assertEq(payout.balanceOf(BENEFICIARY), 700_000);
    }

    /// @notice C-13: a sponsor who wants to pay only on RECOVERY sets requiredTopic0. A real clean rollback for the same
    ///         saga records a proof that cannot release it.
    function test_realTalosRollbackCannotReleaseARecoveryOnlyCommitment() public onlyBuilt {
        bytes32 sagaId = keccak256("real-talos-recovery-only");
        vm.prank(SPONSOR);
        bytes32 id = gate.commit(
            WracklineGate.CommitParams({
                originChainId: BASE_SEPOLIA,
                originContract: address(talosVault),
                key: sagaId,
                beneficiary: BENEFICIARY,
                token: address(payout),
                amount: 700_000,
                minOriginAmount: 0,
                reclaimAfter: uint64(block.timestamp + 2 hours),
                requiredTopic0: OriginEvents.TALOS_SAGA_RECOVERED
            })
        );
        Vm.Log memory log = _talosUnwind(sagaId, 50e6, 0, 0); // SagaRolledBack
        deliver(address(watch), LogFactory.toRecord(log, BASE_SEPOLIA, 4, 4));
        pump();
        bytes32 eventId = gate.eventIdOf(BASE_SEPOLIA, address(talosVault), 4, 4);
        vm.expectRevert(
            abi.encodeWithSelector(
                WracklineGate.WrongOutcome.selector,
                OriginEvents.TALOS_SAGA_RECOVERED,
                OriginEvents.TALOS_SAGA_ROLLED_BACK
            )
        );
        gate.release(id, eventId);
        assertEq(payout.balanceOf(BENEFICIARY), 0);
    }

    /// @notice A real PARTIAL unwind emits SagaContained, which the watch does not subscribe to. It must stay inert
    ///         even if a log is delivered anyway.
    function test_realTalosPartialUnwindEmitsContainedAndPaysNothing() public onlyBuilt {
        bytes32 sagaId = keccak256("real-talos-saga-contained");
        _commit(BASE_SEPOLIA, address(talosVault), sagaId, 700_000);

        address agent = makeAddr("agent2");
        talosToken.mint(agent, 100e6);
        vm.prank(agent);
        talosToken.approve(address(talosVault), 100e6);
        vm.prank(agent);
        talosVault.initiateSagaWithCovenant(
            sagaId, keccak256("c"), address(talosToken), 100e6, 1 hours, agent, address(0xF0A), address(0xFEE)
        );
        talosVault.dispatchSaga(sagaId);

        vm.recordLogs();
        talosVault.triggerRollbackByCommittedRoute(sagaId, 40e6, "partial"); // 60e6 stays: CONTAINED
        Vm.Log[] memory logs = vm.getRecordedLogs();

        bytes32 containedTopic = keccak256("SagaContained(bytes32,uint256,string)");
        bool sawContained;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(talosVault) || logs[i].topics[0] != containedTopic) continue;
            sawContained = true;
            // Force-deliver it to prove the watch ignores it rather than relying on the network not sending it.
            deliver(address(watch), LogFactory.toRecord(logs[i], BASE_SEPOLIA, 9, 9));
        }
        assertTrue(sawContained, "the real vault emits SagaContained on a partial unwind");
        assertEq(watch.requested(), 0);
        assertEq(watch.skippedUnrecognised(), 1);
        assertEq(payout.balanceOf(BENEFICIARY), 0);
    }

    /// @notice Both real origins in one run, one watch, one gate.
    function test_realClearaAndRealTalosTogether() public onlyBuilt {
        bytes32 ob = keccak256("both-cleara");
        bytes32 saga = keccak256("both-talos");
        bytes32 a = _commit(SEPOLIA, address(clearaAdapter), ob, 1_000_000);
        bytes32 b = _commit(BASE_SEPOLIA, address(talosVault), saga, 2_000_000);

        deliver(address(watch), LogFactory.toRecord(_clearaSettle(ob, 5e18), SEPOLIA, 11, 0));
        deliver(address(watch), LogFactory.toRecord(_talosUnwind(saga, 300e6, 180e6, 6e6), BASE_SEPOLIA, 12, 1));
        assertEq(pump(), 2);
        _release(a, SEPOLIA, address(clearaAdapter), 11, 0);
        _release(b, BASE_SEPOLIA, address(talosVault), 12, 1);
        assertEq(payout.balanceOf(BENEFICIARY), 3_000_000);
        assertEq(gate.releasedCount(), 2);
    }

    /// @notice A real event from a DIFFERENT deployment of the same code is not ours. This is the lookalike risk.
    function test_sameCodeDifferentDeploymentIsIgnored() public onlyBuilt {
        address otherAdapter = deployCode(CLEARA_ADAPTER_ART, abi.encode(admin, signer, address(clearaToken)));
        IClearaAdapter other = IClearaAdapter(otherAdapter);
        bytes32 obligation = keccak256("other-deployment");
        _commit(SEPOLIA, address(clearaAdapter), obligation, 1_000_000);

        // Settle on the OTHER adapter instance.
        IClearaAdapter saved = clearaAdapter;
        clearaAdapter = other;
        Vm.Log memory log = _clearaSettle(obligation, 5e18);
        clearaAdapter = saved;

        deliver(address(watch), LogFactory.toRecord(log, SEPOLIA, 21, 0));
        pump();
        assertEq(watch.skippedUnrecognised(), 1, "pinned to our adapter address, so a twin is ignored");
        assertEq(payout.balanceOf(BENEFICIARY), 0);
    }
}
