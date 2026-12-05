// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { Vm } from "forge-std/Vm.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { ObligationLedger } from "../../src/clearing/ObligationLedger.sol";
import { ClearingEngine } from "../../src/clearing/ClearingEngine.sol";
import { SettlementVault } from "../../src/clearing/SettlementVault.sol";
import { ICollateralVault } from "../../src/clearing/ISettlementVault.sol";
import { IERC20Minimal } from "../../src/interfaces/IERC20Minimal.sol";
import { OmniTest } from "../utils/OmniHarness.sol";
import { MockToken } from "../mocks/Tokens.sol";

/// @dev Accepts requestCallbackV_1_0 and does nothing, for gas measurement.
contract NoopSystem {
    fallback() external payable { }
}

/// @notice AUDIT REGRESSION tests for the clearing slice (ObligationLedger -> ClearingEngine -> SettlementVault).
///         Each `test_Cxx_*` keeps the attack setup from the original PoC (docs/audit/contracts.md) and now passes
///         because the attack FAILS. The gas tests measure the fixed code.
contract ClearingAuditPoC is OmniTest {
    uint256 internal constant MAX_PARTICIPANTS = 8;
    uint256 internal constant MAX_OBLIGATIONS = 16;
    uint64 internal constant TIMEOUT = 1 hours;
    uint256 internal constant REGISTERED_TOPIC =
        uint256(keccak256("ObligationRegistered(uint256,uint256,address,address,uint256)"));
    uint256 internal constant CLEARING_TOPIC = uint256(keccak256("ClearingRequested(uint256,uint256)"));

    ObligationLedger internal ledger;
    ClearingEngine internal engine;
    SettlementVault internal vault;
    MockToken internal token;

    address internal clearer = makeAddr("clearer");
    address internal A = makeAddr("A");
    address internal B = makeAddr("B");
    address internal C = makeAddr("C");
    address internal M = makeAddr("attacker");

    function setUp() public override {
        super.setUp();
        token = new MockToken();
        ledger = new ObligationLedger(address(token), clearer, MAX_OBLIGATIONS, MAX_PARTICIPANTS, 1);
        uint256 nonce = vm.getNonce(address(this));
        address predictedVault = vm.computeCreateAddress(address(this), nonce + 1);
        engine = new ClearingEngine{ value: 1 ether }(
            SEPOLIA, address(ledger), BASE_SEPOLIA, predictedVault, 600_000, MAX_PARTICIPANTS
        );
        vault = new SettlementVault(
            IPayable(payable(address(proxy))), address(engine), IERC20Minimal(address(token)), address(ledger), TIMEOUT
        );
        require(address(vault) == predictedVault, "vault prediction");
        ledger.bindVault(ICollateralVault(address(vault)));

        address[3] memory who = [A, B, C];
        for (uint256 i; i < 3; ++i) {
            _fund(who[i], 500_000);
        }
    }

    // ----------------------------------------------------------------- helpers

    function _fund(address who, uint256 amount) internal {
        token.mint(who, amount);
        vm.startPrank(who);
        token.approve(address(vault), type(uint256).max);
        vault.deposit(amount);
        vm.stopPrank();
    }

    function _recordRegister(address debtor, address creditor, uint256 amount)
        internal
        returns (IReactive.LogRecord memory)
    {
        vm.recordLogs();
        vm.prank(debtor);
        ledger.register(creditor, amount);
        return _lastAsRecord();
    }

    function _recordClose() internal returns (IReactive.LogRecord memory) {
        vm.recordLogs();
        vm.prank(clearer);
        ledger.requestClearing();
        return _lastAsRecord();
    }

    function _lastAsRecord() internal view returns (IReactive.LogRecord memory r) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        Vm.Log memory l = logs[logs.length - 1];
        r.chainId = SEPOLIA;
        r.contractAddress = address(ledger);
        r.topic0 = uint256(l.topics[0]);
        if (l.topics.length > 1) r.topic1 = uint256(l.topics[1]);
        if (l.topics.length > 2) r.topic2 = uint256(l.topics[2]);
        if (l.topics.length > 3) r.topic3 = uint256(l.topics[3]);
        r.data = l.data;
        r.opCode = l.topics.length;
        r.txHash = uint256(keccak256(abi.encode(l.data, block.number, gasleft())));
    }

    /// @dev A hand-built ObligationRegistered log the real ledger would refuse to emit: models a hostile or corrupted
    ///      payload reaching the engine.
    function _forgedRegister(uint256 epoch, uint256 seq, address debtor, address creditor, uint256 amount)
        internal
        view
        returns (IReactive.LogRecord memory r)
    {
        r.chainId = SEPOLIA;
        r.contractAddress = address(ledger);
        r.topic0 = REGISTERED_TOPIC;
        r.topic1 = epoch;
        r.topic2 = seq;
        r.topic3 = uint256(uint160(debtor));
        r.data = abi.encode(creditor, amount);
        r.opCode = 4;
    }

    function _forgedClose(uint256 epoch, uint256 count) internal view returns (IReactive.LogRecord memory r) {
        r.chainId = SEPOLIA;
        r.contractAddress = address(ledger);
        r.topic0 = CLEARING_TOPIC;
        r.topic1 = epoch;
        r.data = abi.encode(count);
        r.opCode = 2;
    }

    /// @dev Deliver without bubbling a revert, so a test can observe whether react() reverted.
    function _tryDeliver(IReactive.LogRecord memory r) internal returns (bool ok) {
        vm.prank(SYSTEM_ADDR);
        (ok,) = address(engine).call(abi.encodeCall(IReactive.react, (r)));
    }

    // --------------------------------------------------------------- C-01

    /// @notice C-01 (fixed): registering a debt of (2^256 - X) to a victim is refused at the ledger, so it never reaches
    ///         netting. A forged log carrying the same amount straight into the engine is rejected and fails the epoch;
    ///         the victim's balance is untouched and the attacker gains nothing.
    function test_C01_forgedDebtViaInt256WrapStealsVictimDeposit() public {
        uint256 steal = 400_000;
        uint256 huge = type(uint256).max - steal + 1;
        _fund(M, 1);
        vm.prank(M);
        vm.expectRevert(abi.encodeWithSelector(ObligationLedger.AmountTooLarge.selector, huge));
        ledger.register(A, huge);

        // Defence in depth: the same payload delivered to the engine directly.
        assertTrue(_tryDeliver(_forgedRegister(0, 0, M, A, huge)), "react() does not revert");
        assertTrue(_tryDeliver(_forgedClose(0, 1)), "react() does not revert");
        assertTrue(engine.cleared(0) && engine.failed(0), "epoch failed, not netted");
        pump(); // the empty settlement is rejected by the vault (the ledger never closed epoch 0)

        assertEq(vault.balanceOf(A), 500_000, "victim untouched");
        assertEq(vault.balanceOf(M), 1, "attacker credited nothing");
    }

    /// @notice C-01 (fixed, second effect): an amount of 2^255 no longer makes react() revert. The epoch is marked failed
    ///         with an event, the empty settlement releases the honest debtor's lock, and nothing is stuck.
    function test_C01_hugeAmountMakesReactRevertAndEpochUnclearable() public {
        deliver(address(engine), _recordRegister(A, B, 100));
        deliver(address(engine), _forgedRegister(0, 1, M, C, uint256(1) << 255));
        vm.prank(clearer);
        ledger.requestClearing(); // closes epoch 0 in the vault (its own log announces 1)
        bool ok = _tryDeliver(_forgedClose(0, 2));
        assertTrue(ok, "react() did not revert on the close log");
        assertTrue(engine.cleared(0), "epoch 0 is finalised");
        assertTrue(engine.failed(0), "and marked failed");
        assertEq(system.requestCount(), 1, "an empty settlement was requested to release locks");
        assertEq(vault.lockedOf(0, A), 100);
        pump();
        assertTrue(vault.settled(0));
        assertEq(vault.lockedOf(0, A), 0, "lock released");
        assertEq(vault.balanceOf(A), 500_000, "A paid nothing on a failed epoch");
    }

    /// @notice C-01/C-02: any revert inside the clearing math (here TooManyParticipants from a forged set the ledger
    ///         would refuse) is caught by the self-call: the epoch is failed with an event and react() succeeds.
    function test_C01_engineSurvivesClearingMathRevert() public {
        // Nine distinct participants against a cap of 8 makes ClearingMath revert inside the self-call.
        for (uint256 i; i < 8; ++i) {
            deliver(
                address(engine), _forgedRegister(5, i, address(uint160(0xA000 + i)), address(uint160(0xB000 + i)), 1)
            );
        }
        vm.recordLogs();
        assertTrue(_tryDeliver(_forgedClose(5, 8)));
        assertTrue(engine.failed(5));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool sawFailed;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == ClearingEngine.EpochFailed.selector) sawFailed = true;
        }
        assertTrue(sawFailed, "EpochFailed emitted");
    }

    // --------------------------------------------------------------- C-02

    /// @notice C-02 (fixed): the ledger enforces the distinct-participant cap at registration, so the epoch can never
    ///         exceed what the engine accepts. The honest obligations clear.
    function test_C02_participantCapOverflowRevertsReactAndBricksEpoch() public {
        deliver(address(engine), _recordRegister(A, B, 100));
        deliver(address(engine), _recordRegister(B, C, 80));
        _fund(M, 100);
        // A, B, C, M + 4 fresh creditors = 8 participants: allowed. The fifth fresh creditor is refused.
        for (uint256 i = 1; i <= 4; ++i) {
            deliver(address(engine), _recordRegister(M, address(uint160(0xD000 + i)), 1));
        }
        vm.prank(M);
        vm.expectRevert(ObligationLedger.TooManyParticipants.selector);
        ledger.register(address(uint160(0xD005)), 1);
        assertEq(ledger.participantCount(0), MAX_PARTICIPANTS);

        bool ok = _tryDeliver(_recordClose());
        assertTrue(ok, "react() does not revert");
        assertTrue(engine.cleared(0) && !engine.failed(0), "honest A->B / B->C obligations clear");
        pump();
        assertTrue(vault.settled(0));
        assertEq(vault.balanceOf(C), 500_000 + 80);
    }

    /// @notice C-02 (fixed, spam): registering now locks collateral, so an unfunded spammer cannot register at all, and
    ///         a funded one is bounded by the participant and obligation caps and must lock real funds for every slot.
    function test_C02_epochCanBeFilledBySpam() public {
        vm.prank(M);
        vm.expectRevert(SettlementVault.InsufficientBalance.selector);
        ledger.register(address(uint160(0xD000)), 1);

        _fund(M, MAX_OBLIGATIONS);
        for (uint256 i; i < MAX_PARTICIPANTS - 1; ++i) {
            vm.prank(M);
            ledger.register(address(uint160(0xD000 + i)), 1);
        }
        vm.prank(M);
        vm.expectRevert(ObligationLedger.TooManyParticipants.selector);
        ledger.register(address(uint160(0xDFFF)), 1);
        assertEq(vault.lockedOf(0, M), MAX_PARTICIPANTS - 1, "every spam slot is locked collateral");
        vm.prank(M);
        vm.expectRevert(SettlementVault.InsufficientBalance.selector);
        vault.withdraw(MAX_OBLIGATIONS);
    }

    /// @notice C-02: amounts below the ledger's minimum are refused, so the floor is a configurable cost per slot.
    function test_C02_minimumAmountIsEnforced() public {
        ObligationLedger l = new ObligationLedger(address(token), clearer, 4, 4, 1000);
        vm.expectRevert(ObligationLedger.VaultNotBound.selector);
        l.register(A, 1000);
        SettlementVault v = new SettlementVault(
            IPayable(payable(address(proxy))), address(engine), IERC20Minimal(address(token)), address(l), TIMEOUT
        );
        l.bindVault(ICollateralVault(address(v)));
        vm.prank(A);
        vm.expectRevert(abi.encodeWithSelector(ObligationLedger.AmountTooSmall.selector, 999, 1000));
        l.register(B, 999);
    }

    // --------------------------------------------------------------- C-03

    /// @notice C-03 (fixed): B's sockpuppet S cannot register an IOU it cannot pay, because registering locks S's
    ///         collateral and S has none. B's real debt to C stays locked and is paid in full at settlement.
    function test_C03_sockpuppetIouDischargesRealDebt() public {
        address S = makeAddr("sockpuppet-of-B");
        deliver(address(engine), _recordRegister(B, C, 100));
        vm.prank(S);
        vm.expectRevert(SettlementVault.InsufficientBalance.selector);
        ledger.register(B, 100);

        // B cannot run with the money owed to C.
        vm.prank(B);
        vm.expectRevert(SettlementVault.InsufficientBalance.selector);
        vault.withdraw(500_000);

        deliver(address(engine), _recordClose());
        assertEq(pump(), 1);
        assertEq(vault.balanceOf(B), 500_000 - 100, "B paid its debt");
        assertEq(vault.balanceOf(C), 500_000 + 100, "C received it");
        assertEq(vault.lockedOf(0, B), 0);
    }

    /// @notice C-03: even a FUNDED sockpuppet only moves its own collateral. The creditor is paid either way.
    function test_C03_fundedSockpuppetPaysWithItsOwnCollateral() public {
        address S = makeAddr("sockpuppet-of-B");
        _fund(S, 100);
        deliver(address(engine), _recordRegister(B, C, 100));
        deliver(address(engine), _recordRegister(S, B, 100));
        deliver(address(engine), _recordClose());
        pump();
        assertEq(vault.balanceOf(C), 500_000 + 100, "C is paid from S's locked funds");
        assertEq(vault.balanceOf(B), 500_000, "B nets to zero");
        assertEq(vault.balanceOf(S), 0, "the IOU was real money");
    }

    // ---------------------------------------------------------- C-11 / C-12

    /// @notice C-12 (fixed): a net payer who sees the close cannot withdraw before settlement lands; the lock holds.
    function test_C12_netPayerCannotWithdrawBeforeSettlement() public {
        deliver(address(engine), _recordRegister(A, B, 300_000));
        deliver(address(engine), _recordClose());
        vm.prank(A);
        vm.expectRevert(SettlementVault.InsufficientBalance.selector);
        vault.withdraw(500_000);
        vm.prank(A);
        vault.withdraw(200_000); // the free part is still withdrawable
        pump();
        assertEq(vault.balanceOf(B), 800_000);
    }

    /// @notice C-11 (fixed): if the settlement callback never lands (here: the vault is in debt and the proxy drops
    ///         it), anyone can unwind the epoch after the deadline, and a late callback is then a no-op.
    function test_C11_failedCallbackCanBeUnwoundAfterDeadline() public {
        deliver(address(engine), _recordRegister(A, B, 100));
        deliver(address(engine), _recordClose());
        proxy.setDebt(address(vault), 1);
        pump(); // dropped
        assertFalse(vault.settled(0));

        vm.expectRevert(abi.encodeWithSelector(SettlementVault.TooEarly.selector, 0, vault.unwindableAt(0)));
        vault.unwind(0);
        vm.warp(block.timestamp + TIMEOUT);
        vm.prank(makeAddr("anyone"));
        vault.unwind(0);
        assertTrue(vault.unwound(0));
        assertEq(vault.balanceOf(A), 500_000, "lock returned");

        // A late or retried callback cannot settle an unwound epoch.
        proxy.setDebt(address(vault), 0);
        bytes memory late = system.requestAt(0).payload;
        (, bool ok,) = proxy.execute(address(vault), late, 600_000, address(engine));
        assertTrue(ok);
        assertEq(vault.balanceOf(B), 500_000, "nothing moved after unwind");
    }

    /// @notice C-11: a missing clearer cannot keep collateral locked. Anyone may close an epoch that has been open for
    ///         the settlement timeout.
    function test_C11_anyoneCanCloseAStaleEpoch() public {
        _recordRegister(A, B, 100);
        vm.prank(M);
        vm.expectRevert(abi.encodeWithSelector(ObligationLedger.NotClearer.selector, M));
        ledger.requestClearing();
        vm.warp(block.timestamp + TIMEOUT);
        vm.prank(M);
        ledger.requestClearing();
        assertEq(ledger.epoch(), 1);
        assertGt(vault.closedAt(0), 0);
    }

    // --------------------------------------------------------------- C-04

    /// @notice C-04 (fixed): the engine de-duplicates ObligationRegistered by (epoch, seq). The redelivered r0 is
    ///         ignored, the epoch waits for the genuine r1, and clears on {r0, r1}, which nets to zero.
    function test_C04_redeliveredObligationIsDoubleCountedAndRealOneDropped() public {
        IReactive.LogRecord memory r0 = _recordRegister(A, B, 100);
        IReactive.LogRecord memory r1 = _recordRegister(B, A, 100); // genuinely cancels r0
        IReactive.LogRecord memory close = _recordClose(); // announces 2

        deliver(address(engine), r0);
        deliver(address(engine), r0); // redelivery
        deliver(address(engine), close);
        assertFalse(engine.cleared(0), "a duplicate is not counted");
        assertEq(engine.obligationsSeen(0), 1);
        deliver(address(engine), r1);
        assertTrue(engine.cleared(0));
        assertEq(engine.obligationsSeen(0), 2);
        pump();

        // Correct netting of {A->B 100, B->A 100} moves nothing, and both locks are returned.
        assertEq(vault.balanceOf(A), 500_000);
        assertEq(vault.balanceOf(B), 500_000);
        assertEq(vault.lockedOf(0, A) + vault.lockedOf(0, B), 0);
    }

    /// @notice C-04: a redelivery with a DIFFERENT payload under a seen seq cannot displace the first delivery.
    function test_C04_duplicateSeqCannotDisplaceGenuine() public {
        IReactive.LogRecord memory r0 = _recordRegister(A, B, 100);
        deliver(address(engine), r0);
        deliver(address(engine), _forgedRegister(0, 0, A, M, 100_000));
        assertEq(engine.obligationAt(0, 0).creditor, B);
        assertEq(engine.obligationAt(0, 0).amount, 100);
    }

    // ------------------------------------------------------- gas (checked sound)

    /// @notice Worst case of applyNetting within the ledger's caps: 8 participants, every one a locker who locked its
    ///         ENTIRE free balance (so every balance credit writes a zero slot), 7 payments (the most 8 participants
    ///         need), and a remainder for every payer (so every unlock writes too). 8 participants means at most 8
    ///         distinct balance slots, which bounds the expensive zero-to-non-zero writes.
    function test_gas_applyNettingWorstCaseFitsCallbackLimit() public {
        address[] memory from = new address[](7);
        address[] memory to = new address[](7);
        uint256[] memory amt = new uint256[](7);
        for (uint256 i; i < 8; ++i) {
            address p = address(uint160(0xF000 + i));
            _fund(p, 1000);
            vm.prank(p);
            ledger.register(address(uint160(0xF000 + ((i + 1) % 8))), 1000);
            if (i < 7) {
                from[i] = p;
                to[i] = address(uint160(0xF000 + i + 1));
                amt[i] = 600;
            }
        }
        vm.prank(clearer);
        ledger.requestClearing();
        // Direct call as the proxy, so only the vault's own execution is measured.
        vm.prank(address(proxy));
        vault.applyNetting(address(engine), 0, from, to, amt);
        uint256 used = vm.lastCallGas().gasTotalUsed;
        emit log_named_uint("applyNetting worst-case gas (vault only, 8 participants)", used);
        assertTrue(vault.settled(0));
        assertLt(used, 450_000, "leaves >= 150k of the deploy.sh default CALLBACK_GAS (600k) for the proxy");
    }

    /// @notice Beyond the caps, for scale: 7 payments to 7 FRESH receivers plus 8 unlocks (15 distinct zero slots).
    ///         The engine cannot produce this within 8 participants; it bounds a buggy or hostile payload.
    function test_gas_applyNettingSyntheticOverestimate() public {
        address[] memory from = new address[](7);
        address[] memory to = new address[](7);
        uint256[] memory amt = new uint256[](7);
        for (uint256 i; i < 8; ++i) {
            address p = address(uint160(0xF000 + i));
            _fund(p, 1000);
            vm.prank(p);
            ledger.register(address(uint160(0xF000 + ((i + 1) % 8))), 1000);
            if (i < 7) {
                from[i] = p;
                to[i] = address(uint160(0xF100 + i));
                amt[i] = 600;
            }
        }
        vm.prank(clearer);
        ledger.requestClearing();
        vm.prank(address(proxy));
        vault.applyNetting(address(engine), 0, from, to, amt);
        uint256 used = vm.lastCallGas().gasTotalUsed;
        emit log_named_uint("applyNetting synthetic overestimate (15 fresh slots)", used);
        assertLt(used, 600_000);
    }

    /// @notice Gas of the react() that clears a full epoch (16 obligations, 8 participants).
    function test_gas_reactClearingFullEpoch() public {
        address[8] memory p;
        for (uint256 i; i < 8; ++i) {
            p[i] = address(uint160(0xA000 + i));
            _fund(p[i], 1e9);
        }
        for (uint256 i; i < MAX_OBLIGATIONS; ++i) {
            deliver(address(engine), _recordRegister(p[i % 8], p[(i * 3 + 1) % 8], 1000 + i * 7));
        }
        IReactive.LogRecord memory close = _recordClose();
        // Replace the recording mock (which SSTOREs the whole payload) with a no-op, so only the engine is measured.
        vm.etch(SYSTEM_ADDR, address(new NoopSystem()).code);
        deliver(address(engine), close);
        uint256 used = vm.lastCallGas().gasTotalUsed;
        assertTrue(engine.cleared(0));
        assertFalse(engine.failed(0));
        emit log_named_uint("react(close) gas, 16 obligations / 8 participants", used);
        assertLt(used, 900_000, "under the reactive transaction gas cap");
    }
}
