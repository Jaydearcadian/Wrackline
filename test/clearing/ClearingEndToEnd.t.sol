// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { Vm } from "forge-std/Vm.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { ObligationLedger } from "../../src/clearing/ObligationLedger.sol";
import { ClearingEngine } from "../../src/clearing/ClearingEngine.sol";
import { ClearingMath } from "../../src/clearing/ClearingMath.sol";
import { SettlementVault } from "../../src/clearing/SettlementVault.sol";
import { ISettlementVault, ICollateralVault } from "../../src/clearing/ISettlementVault.sol";
import { IERC20Minimal } from "../../src/interfaces/IERC20Minimal.sol";
import { OmniTest } from "../utils/OmniHarness.sol";
import { MockToken } from "../mocks/Tokens.sol";

/// @notice The whole clearing path through the simulated reactive pipeline: obligations and a close on the ledger, the
///         engine nets them on Lasna, and the settlement vault applies the net payments on the destination.
contract ClearingEndToEndTest is OmniTest {
    uint256 internal constant MAX_PARTICIPANTS = 8;
    uint256 internal constant MAX_OBLIGATIONS = 16;
    uint64 internal constant TIMEOUT = 1 hours;

    ObligationLedger internal ledger;
    ClearingEngine internal engine;
    SettlementVault internal vault;
    MockToken internal token;

    address internal clearer = makeAddr("clearer");
    address internal A = makeAddr("A");
    address internal B = makeAddr("B");
    address internal C = makeAddr("C");

    function setUp() public override {
        super.setUp();
        token = new MockToken();
        // Production order (script/deploy.sh): ledger, engine with the PREDICTED vault address, vault with the engine
        // and the ledger, then the one-shot ledger.bindVault(vault).
        ledger = new ObligationLedger(address(token), clearer, MAX_OBLIGATIONS, MAX_PARTICIPANTS, 1);
        uint256 nonce = vm.getNonce(address(this));
        address predictedVault = vm.computeCreateAddress(address(this), nonce + 1);
        engine = new ClearingEngine{ value: 1 ether }(
            SEPOLIA, address(ledger), BASE_SEPOLIA, predictedVault, 500_000, MAX_PARTICIPANTS
        );
        vault = new SettlementVault(
            IPayable(payable(address(proxy))), address(engine), IERC20Minimal(address(token)), address(ledger), TIMEOUT
        );
        require(address(vault) == predictedVault, "vault address prediction");
        ledger.bindVault(ICollateralVault(address(vault)));

        // Fund participants and the vault.
        for (uint256 i; i < 3; ++i) {
            address who = [A, B, C][i];
            token.mint(who, 1_000_000);
            vm.startPrank(who);
            token.approve(address(vault), type(uint256).max);
            vault.deposit(500_000);
            vm.stopPrank();
        }
    }

    /// @dev Register an obligation on the ledger and deliver the resulting log to the engine immediately.
    function _register(address debtor, address creditor, uint256 amount) internal {
        deliver(address(engine), _recordRegister(debtor, creditor, amount));
    }

    function _close() internal {
        deliver(address(engine), _recordClose());
    }

    /// @dev Perform the ledger action but return its LogRecord WITHOUT delivering, so a test can choose the order the
    ///      engine sees logs in.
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

    function _lastAsRecord() internal returns (IReactive.LogRecord memory r) {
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

    /// @notice The canonical ring. 240 gross owed, the vault moves exactly 40 net, and balances end where netting says.
    function test_ringClearsToNetFortyOnChain() public {
        _register(A, B, 100);
        _register(B, C, 80);
        _register(C, A, 60);
        assertEq(engine.obligationsSeen(0), 3);
        _close();
        assertTrue(engine.cleared(0));
        assertEq(pump(), 1, "one settlement callback delivered");
        assertTrue(vault.settled(0));

        // Net: A -40, B +20, C +20. Deposits were 500k each.
        assertEq(vault.balanceOf(A), 500_000 - 40);
        assertEq(vault.balanceOf(B), 500_000 + 20);
        assertEq(vault.balanceOf(C), 500_000 + 20);
        // Conservation: the vault's credited balances still sum to the total deposited, and no lock remains.
        assertEq(vault.balanceOf(A) + vault.balanceOf(B) + vault.balanceOf(C), 1_500_000);
        assertEq(vault.lockedOf(0, A) + vault.lockedOf(0, B) + vault.lockedOf(0, C), 0);
        assertEq(token.balanceOf(address(vault)), 1_500_000);
    }

    /// @notice Order independence: all three obligations and the close happen on the ledger (so the close announces 3),
    ///         but the engine is given the close log BEFORE the third obligation. It must wait for the full count.
    function test_closeBeforeLastObligationStillClears() public {
        IReactive.LogRecord memory r0 = _recordRegister(A, B, 100);
        IReactive.LogRecord memory r1 = _recordRegister(B, C, 80);
        IReactive.LogRecord memory r2 = _recordRegister(C, A, 60);
        IReactive.LogRecord memory close = _recordClose(); // announces count = 3

        deliver(address(engine), r0);
        deliver(address(engine), r1);
        deliver(address(engine), close); // close seen with only 2 obligations
        assertFalse(engine.cleared(0), "waits: has 2, needs 3");
        assertEq(pump(), 0);

        deliver(address(engine), r2); // the third completes it
        assertTrue(engine.cleared(0));
        assertEq(pump(), 1);
        assertEq(vault.balanceOf(A), 500_000 - 40);
        assertEq(vault.balanceOf(B), 500_000 + 20);
        assertEq(vault.balanceOf(C), 500_000 + 20);
    }

    function test_balancedRingSettlesWithNoPayment() public {
        _register(A, B, 50);
        _register(B, C, 50);
        _register(C, A, 50);
        assertEq(vault.balanceOf(A), 500_000 - 50, "registration locked the debt");
        _close();
        assertTrue(engine.cleared(0));
        assertEq(pump(), 1, "an empty settlement still lands, to release the locks");
        assertTrue(vault.settled(0));
        assertEq(vault.balanceOf(A), 500_000);
        assertEq(vault.balanceOf(B), 500_000);
        assertEq(vault.balanceOf(C), 500_000);
    }

    function test_redeliveredSettlementDoesNotDoubleApply() public {
        _register(A, B, 100);
        _register(B, C, 80);
        _register(C, A, 60);
        _close();
        pump();
        uint256 balA = vault.balanceOf(A);
        // Rebuild the same call the engine made and replay it through the proxy.
        address[] memory from = new address[](2);
        address[] memory to = new address[](2);
        uint256[] memory amt = new uint256[](2);
        from[0] = A;
        to[0] = B;
        amt[0] = 20;
        from[1] = A;
        to[1] = C;
        amt[1] = 20;
        bytes memory payload = abi.encodeCall(ISettlementVault.applyNetting, (address(0), uint256(0), from, to, amt));
        (bool delivered, bool ok,) = proxy.execute(address(vault), payload, 500_000, address(engine));
        assertTrue(delivered);
        assertTrue(ok, "replay does not revert");
        assertEq(vault.balanceOf(A), balA, "already settled, no double apply");
    }

    /// @notice A debtor short of deposited funds cannot register the debt at all (audit C-03): shortfalls cannot occur.
    function test_underfundedDebtorCannotRegister() public {
        address D = makeAddr("D");
        token.mint(D, 1_000_000);
        vm.startPrank(D);
        token.approve(address(vault), type(uint256).max);
        vault.deposit(10); // only 10 deposited
        vm.expectRevert(SettlementVault.InsufficientBalance.selector);
        ledger.register(A, 1000);
        ledger.register(A, 10); // what it can cover is fine
        vm.stopPrank();
        assertEq(vault.balanceOf(D), 0);
        assertEq(vault.lockedOf(0, D), 10);
    }

    /// @notice Locks persist across epochs independently: an obligation in epoch 1 does not touch epoch 0's lock.
    function test_locksArePerEpoch() public {
        _register(A, B, 100);
        _close();
        _register(A, C, 7);
        assertEq(vault.lockedOf(0, A), 100);
        assertEq(vault.lockedOf(1, A), 7);
        pump();
        assertEq(vault.lockedOf(0, A), 0);
        assertEq(vault.lockedOf(1, A), 7, "epoch 1 still open");
        assertEq(vault.balanceOf(A), 500_000 - 100 - 7);
    }

    function test_withdrawAfterClearing() public {
        _register(A, B, 100);
        _register(B, C, 80);
        _register(C, A, 60);
        _close();
        pump();
        // B started with 1,000,000, deposited 500,000 (so held 500,000), and netting credited +20.
        assertEq(token.balanceOf(B), 500_000);
        vm.prank(B);
        vault.withdraw(500_020);
        assertEq(token.balanceOf(B), 1_000_020);
    }

    /*//////////////////////////////////////////////////////////////
                         VAULT / LEDGER BINDING AND HOOKS
    //////////////////////////////////////////////////////////////*/

    function test_onlyLedgerCanLockOrClose() public {
        vm.expectRevert(abi.encodeWithSelector(SettlementVault.NotLedger.selector, address(this)));
        vault.lock(0, A, 1);
        vm.expectRevert(abi.encodeWithSelector(SettlementVault.NotLedger.selector, address(this)));
        vault.close(0);
    }

    function test_bindVaultIsOneShotDeployerOnlyAndChecked() public {
        vm.prank(A);
        vm.expectRevert(abi.encodeWithSelector(ObligationLedger.NotDeployer.selector, A));
        ledger.bindVault(ICollateralVault(address(vault)));
        vm.expectRevert(abi.encodeWithSelector(ObligationLedger.VaultAlreadyBound.selector, address(vault)));
        ledger.bindVault(ICollateralVault(address(vault)));

        // A vault bound to a different ledger is refused.
        ObligationLedger l2 = new ObligationLedger(address(token), clearer, 4, 4, 1);
        vm.expectRevert(ObligationLedger.InvalidConfig.selector);
        l2.bindVault(ICollateralVault(address(vault)));
    }

    function test_ledgerConstructorBounds() public {
        vm.expectRevert(ObligationLedger.InvalidConfig.selector);
        new ObligationLedger(address(token), clearer, 0, 8, 1);
        vm.expectRevert(ObligationLedger.InvalidConfig.selector);
        new ObligationLedger(address(token), clearer, 33, 8, 1);
        vm.expectRevert(ObligationLedger.InvalidConfig.selector);
        new ObligationLedger(address(token), clearer, 16, 1, 1);
        vm.expectRevert(ObligationLedger.InvalidConfig.selector);
        new ObligationLedger(address(token), clearer, 16, 9, 1);
        vm.expectRevert(ObligationLedger.InvalidConfig.selector);
        new ObligationLedger(address(token), clearer, 16, 8, 0);
    }

    function test_vaultConstructorValidates() public {
        IPayable px = IPayable(payable(address(proxy)));
        vm.expectRevert(SettlementVault.InvalidConfig.selector);
        new SettlementVault(px, address(engine), IERC20Minimal(address(token)), address(ledger), 10 minutes - 1);
        vm.expectRevert(SettlementVault.InvalidConfig.selector);
        new SettlementVault(px, address(engine), IERC20Minimal(address(token)), address(ledger), 30 days + 1);
        MockToken other = new MockToken();
        vm.expectRevert(SettlementVault.InvalidConfig.selector);
        new SettlementVault(px, address(engine), IERC20Minimal(address(other)), address(ledger), TIMEOUT);
        vm.expectRevert(SettlementVault.ZeroAddress.selector);
        new SettlementVault(px, address(engine), IERC20Minimal(address(token)), address(0), TIMEOUT);
    }

    function test_engineRejectsTooManyParticipantsConfig() public {
        vm.expectRevert(ClearingEngine.InvalidConfig.selector);
        new ClearingEngine(SEPOLIA, address(ledger), BASE_SEPOLIA, address(vault), 500_000, 17);
    }

    /// @notice A payload that asks a payer for more than it locked is rejected whole: nothing moves, the epoch stays
    ///         closed and can be unwound after the deadline.
    function test_overdrawingPayloadIsRejectedWhole() public {
        _register(A, B, 100);
        vm.prank(clearer);
        ledger.requestClearing();
        address[] memory from = new address[](2);
        address[] memory to = new address[](2);
        uint256[] memory amt = new uint256[](2);
        from[0] = A;
        to[0] = B;
        amt[0] = 60;
        from[1] = A;
        to[1] = C;
        amt[1] = 41; // 101 in total, one more than A locked
        bytes memory payload = abi.encodeCall(ISettlementVault.applyNetting, (address(0), uint256(0), from, to, amt));
        (, bool ok,) = proxy.execute(address(vault), payload, 500_000, address(engine));
        assertTrue(ok, "a rejection does not revert");
        assertFalse(vault.settled(0));
        assertEq(vault.balanceOf(B), 500_000);
        assertEq(vault.lockedOf(0, A), 100);

        vm.warp(block.timestamp + TIMEOUT);
        vault.unwind(0);
        assertEq(vault.balanceOf(A), 500_000);
        vm.expectRevert(abi.encodeWithSelector(SettlementVault.AlreadyFinal.selector, 0));
        vault.unwind(0);
    }

    function test_unwindRequiresClosedUnsettledEpoch() public {
        _register(A, B, 100);
        vm.expectRevert(abi.encodeWithSelector(SettlementVault.NotClosed.selector, 0));
        vault.unwind(0);
        _close();
        pump();
        vm.warp(block.timestamp + TIMEOUT);
        vm.expectRevert(abi.encodeWithSelector(SettlementVault.AlreadyFinal.selector, 0));
        vault.unwind(0);
    }

    function test_lockersViewAndUnwindableAt() public {
        _register(A, B, 1);
        _register(A, C, 1);
        _register(B, C, 1);
        address[] memory l = vault.lockersOf(0);
        assertEq(l.length, 2);
        assertEq(l[0], A);
        assertEq(l[1], B);
        assertEq(vault.unwindableAt(0), 0);
        _close();
        assertEq(vault.unwindableAt(0), block.timestamp + TIMEOUT);
    }

    /// @notice The engine ignores a redelivered close and seqs beyond the announced count.
    function test_engineIgnoresDuplicateCloseAndOutOfRangeSeq() public {
        IReactive.LogRecord memory r0 = _recordRegister(A, B, 100);
        IReactive.LogRecord memory close = _recordClose();
        deliver(address(engine), close);
        deliver(address(engine), close);
        assertEq(engine.announcedCount(0), 1);
        uint256 seq = r0.topic2;
        r0.topic2 = 5; // seq beyond the announced count (memory structs alias, so restore it after)
        deliver(address(engine), r0);
        assertEq(engine.obligationsSeen(0), 0);
        r0.topic2 = seq;
        deliver(address(engine), r0);
        assertTrue(engine.cleared(0));
        assertFalse(engine.failed(0));
    }

    /// @notice computePayments is pure and callable; calling it changes nothing.
    function test_computePaymentsIsPure() public view {
        ClearingMath.Obligation[] memory o = new ClearingMath.Obligation[](1);
        o[0] = ClearingMath.Obligation(A, B, 5);
        ClearingMath.Payment[] memory p = engine.computePayments(o, 8);
        assertEq(p.length, 1);
        assertEq(p[0].amount, 5);
    }

    /// @notice Fuzz: random funded obligations always clear, the vault stays solvent and every lock is released.
    function testFuzz_lockedNettingConservesAndReleases(uint64[6] memory amts) public {
        address[3] memory who = [A, B, C];
        uint256 n;
        for (uint256 i; i < 6; ++i) {
            uint256 a = bound(amts[i], 1, 80_000);
            _register(who[i % 3], who[(i + 1 + i / 3) % 3], a);
            ++n;
        }
        _close();
        assertEq(pump(), 1);
        assertTrue(vault.settled(0));
        uint256 total;
        for (uint256 i; i < 3; ++i) {
            assertEq(vault.lockedOf(0, who[i]), 0);
            total += vault.balanceOf(who[i]);
        }
        assertEq(total, 1_500_000, "conservation");
        assertEq(token.balanceOf(address(vault)), 1_500_000, "solvent");
    }
}
