// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { Vm } from "forge-std/Vm.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { ObligationLedger } from "../../src/clearing/ObligationLedger.sol";
import { ClearingEngine } from "../../src/clearing/ClearingEngine.sol";
import { SettlementVault } from "../../src/clearing/SettlementVault.sol";
import { ISettlementVault } from "../../src/clearing/ISettlementVault.sol";
import { IERC20Minimal } from "../../src/interfaces/IERC20Minimal.sol";
import { OmniTest } from "../utils/OmniHarness.sol";
import { MockToken } from "../mocks/Tokens.sol";

/// @notice The whole clearing path through the simulated reactive pipeline: obligations and a close on the ledger, the
///         engine nets them on Lasna, and the settlement vault applies the net payments on the destination.
contract ClearingEndToEndTest is OmniTest {
    uint256 internal constant MAX_PARTICIPANTS = 8;
    uint256 internal constant MAX_OBLIGATIONS = 16;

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
        // 1. engine first (needs ledger+vault addresses). Deploy ledger and vault first actually; engine references
        //    them. Vault references engine. Break the cycle: deploy ledger, deploy engine (no vault yet)? Engine's
        //    vault is immutable. So: ledger, then vault needs engine, engine needs vault. Mirror the breaker: make the
        //    engine's VAULT immutable but deploy order ledger -> engine(placeholder? no). Simplest here: deploy ledger,
        //    deploy a throwaway to learn engine addr is not needed because we can compute. Instead: deploy engine with
        //    a predicted vault via CREATE is overkill. Use: deploy ledger, deploy vault with engine=computed?
        //    For the test we deploy ledger, then engine pointing at a vault we deploy right after at a known address by
        //    deploying vault FIRST with engine=address(this placeholder) is wrong too.
        // Clean approach used in production (documented): engine's vault settable-once. Here the engine takes vault at
        // construction, so deploy vault with the engine address by deploying engine first against a CREATE2-free
        // predicted address is avoided by giving SettlementVault a settable engine. To keep the test simple and honest
        // we deploy: ledger, engine(vault=predicted), then vault(engine). We instead make vault's engine the real one
        // by deploying engine with vault computed from nonce.
        ledger = new ObligationLedger(address(token), clearer, MAX_OBLIGATIONS);

        // Predict the vault address (this contract's next-after-engine CREATE), then deploy engine then vault.
        uint256 nonce = vm.getNonce(address(this));
        address predictedVault = vm.computeCreateAddress(address(this), nonce + 1);
        engine = new ClearingEngine{ value: 1 ether }(
            SEPOLIA, address(ledger), BASE_SEPOLIA, predictedVault, 500_000, MAX_PARTICIPANTS
        );
        vault = new SettlementVault(IPayable(payable(address(proxy))), address(engine), IERC20Minimal(address(token)));
        require(address(vault) == predictedVault, "vault address prediction");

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
        // Conservation: the vault's credited balances still sum to the total deposited.
        assertEq(vault.balanceOf(A) + vault.balanceOf(B) + vault.balanceOf(C), 1_500_000);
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
        _close();
        assertTrue(engine.cleared(0));
        assertEq(pump(), 0, "no callback: nothing to move");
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

    /// @notice A net payer short of deposited funds: a recorded shortfall, not a revert, then covered locally.
    function test_shortfallIsRecordedThenCovered() public {
        // D joins with a tiny deposit and owes a lot.
        address D = makeAddr("D");
        token.mint(D, 1_000_000);
        vm.startPrank(D);
        token.approve(address(vault), type(uint256).max);
        vault.deposit(10); // only 10 deposited
        vm.stopPrank();

        _register(D, A, 1000); // D owes A 1000 but has 10
        _close();
        assertEq(pump(), 1);

        // D paid what it had (10); A credited 10; 990 recorded as shortfall.
        assertEq(vault.balanceOf(D), 0);
        assertEq(vault.balanceOf(A), 500_000 + 10);
        assertEq(vault.shortfall(0, D, A), 990);

        // D funds and the shortfall is covered locally, no engine involved.
        vm.startPrank(D);
        vault.deposit(990);
        vm.stopPrank();
        vault.coverShortfall(0, D, A, 990);
        assertEq(vault.shortfall(0, D, A), 0);
        assertEq(vault.balanceOf(A), 500_000 + 1000);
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
}
