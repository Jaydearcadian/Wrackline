// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { AbstractPayer } from "@reactive/src/base/AbstractPayer.sol";
import { Vm } from "forge-std/Vm.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { GuardianController } from "../../src/breaker/GuardianController.sol";
import { BreakerWatch } from "../../src/breaker/BreakerWatch.sol";
import { BreakerReceiver } from "../../src/breaker/BreakerReceiver.sol";
import { IBreakerReceiver } from "../../src/breaker/IBreakerReceiver.sol";
import { FreezableVault } from "../../src/breaker/FreezableVault.sol";
import { Guardable } from "../../src/breaker/Guardable.sol";
import { BreakerEvents } from "../../src/breaker/BreakerEvents.sol";
import { OmniTest, MockSystem } from "../utils/OmniHarness.sol";
import { MockToken } from "../mocks/Tokens.sol";

/// @notice A decision on the origin chain, through the real reactive pipeline (mocked system contract and proxy), freezes
///         guarded contracts on two destination chains at once. Then the local, slow unfreeze brings them back.
contract BreakerEndToEndTest is OmniTest {
    GuardianController internal gc;
    BreakerWatch internal watch;
    BreakerReceiver internal baseRecv;
    BreakerReceiver internal sepoliaRecv;
    FreezableVault internal vaultA; // on "base", scope S1
    FreezableVault internal vaultB; // on "base", scope S2
    FreezableVault internal vaultC; // on "sepolia", scope S1
    MockToken internal token;

    address internal guardianBase = makeAddr("guardianBase");
    address internal guardianSep = makeAddr("guardianSep");
    address internal user = makeAddr("user");
    bytes32 internal constant S1 = keccak256("scope.one");
    bytes32 internal constant S2 = keccak256("scope.two");
    uint64 internal constant DELAY = 1 hours;

    function setUp() public override {
        super.setUp();
        // The production deploy order, which breaks the watch<->receiver cycle:
        // 1. the decision source,
        gc = new GuardianController(address(this));
        // 2. the watch (destinations not set yet),
        watch = new BreakerWatch{ value: 1 ether }(SEPOLIA, address(gc), 400_000);
        // 3. the receivers, each trusting the watch (immutable),
        baseRecv = new BreakerReceiver(IPayable(payable(address(proxy))), address(watch), guardianBase, DELAY);
        sepoliaRecv = new BreakerReceiver(IPayable(payable(address(proxy))), address(watch), guardianSep, DELAY);
        // 4. bind the destinations into the watch (once).
        watch.setDestinations(_destsFor(address(baseRecv), address(sepoliaRecv)));

        token = new MockToken();
        vaultA = new FreezableVault(IBreakerReceiver(address(baseRecv)), S1, address(token));
        vaultB = new FreezableVault(IBreakerReceiver(address(baseRecv)), S2, address(token));
        vaultC = new FreezableVault(IBreakerReceiver(address(sepoliaRecv)), S1, address(token));

        token.mint(user, 1_000_000);
        vm.startPrank(user);
        token.approve(address(vaultA), type(uint256).max);
        token.approve(address(vaultB), type(uint256).max);
        token.approve(address(vaultC), type(uint256).max);
        vaultA.deposit(300_000);
        vaultB.deposit(300_000);
        vaultC.deposit(300_000);
        vm.stopPrank();
    }

    function _destsFor(address base, address sep) internal view returns (BreakerWatch.Destination[] memory d) {
        d = new BreakerWatch.Destination[](2);
        d[0] = BreakerWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(base));
        d[1] = BreakerWatch.Destination(SEPOLIA, IBreakerReceiver(sep));
    }

    /// @dev Emit the real decision and turn the recorded log into the LogRecord Reactive delivers.
    function _trip(bytes32 scope, string memory reason, uint256 txHash)
        internal
        returns (IReactive.LogRecord memory r)
    {
        vm.recordLogs();
        gc.trip(scope, reason);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        Vm.Log memory l = logs[0];
        r.chainId = SEPOLIA;
        r.contractAddress = address(gc);
        r.topic0 = uint256(l.topics[0]);
        r.topic1 = uint256(l.topics[1]);
        r.topic2 = uint256(l.topics[2]);
        r.data = l.data;
        r.opCode = 3;
        r.txHash = txHash;
        r.blockNumber = block.number;
    }

    function _depositOk(FreezableVault v) internal {
        vm.prank(user);
        v.deposit(1);
    }

    function _withdrawFrozen(FreezableVault v, bytes32 scope) internal {
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(Guardable.Frozen.selector, scope));
        v.withdraw(1);
    }

    /// @notice The headline: one decision on the origin chain freezes a scope on BOTH destination chains, and the
    ///         guarded withdrawals stop, while an unrelated scope keeps working.
    function test_oneDecisionFreezesMatchingScopeOnEveryChain() public {
        // Before: everything works.
        vm.startPrank(user);
        vaultA.withdraw(1);
        vaultB.withdraw(1);
        vaultC.withdraw(1);
        vm.stopPrank();

        // Decision: trip scope S1.
        deliver(address(watch), _trip(S1, "exploit on a shared key", 0xABCD));
        assertEq(watch.seen(), 1);
        assertEq(watch.requested(), 2, "fanned out to both destinations");
        assertEq(pump(), 2, "both freeze callbacks delivered");

        // S1 is frozen on both chains: vaultA (base, S1) and vaultC (sepolia, S1) stop withdrawing.
        assertTrue(baseRecv.isFrozen(S1));
        assertTrue(sepoliaRecv.isFrozen(S1));
        _withdrawFrozen(vaultA, S1);
        _withdrawFrozen(vaultC, S1);

        // vaultB is scope S2, untouched.
        assertFalse(baseRecv.isFrozen(S2));
        vm.prank(user);
        vaultB.withdraw(1);

        // Deposits still work everywhere, even into a frozen vault.
        _depositOk(vaultA);
        _depositOk(vaultC);
    }

    function test_globalDecisionFreezesEveryScopeEverywhere() public {
        deliver(address(watch), _trip(BreakerEvents.GLOBAL_SCOPE, "halt all", 0x1));
        assertEq(pump(), 2);
        _withdrawFrozen(vaultA, S1);
        _withdrawFrozen(vaultB, S2);
        _withdrawFrozen(vaultC, S1);
    }

    function test_unfreezeIsPerChainAndSlow() public {
        deliver(address(watch), _trip(S1, "x", 0x1));
        pump();
        _withdrawFrozen(vaultA, S1);
        _withdrawFrozen(vaultC, S1);

        // Unfreeze base only, and only after its delay. Sepolia stays frozen: unfreezing is local.
        vm.prank(guardianBase);
        baseRecv.requestUnfreeze(S1);
        vm.warp(block.timestamp + DELAY);
        vm.prank(guardianBase);
        baseRecv.executeUnfreeze(S1);

        vm.prank(user);
        vaultA.withdraw(1); // base works again
        _withdrawFrozen(vaultC, S1); // sepolia still frozen

        // The base guardian cannot touch sepolia.
        vm.prank(guardianBase);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.NotGuardian.selector, guardianBase));
        sepoliaRecv.requestUnfreeze(S1);
    }

    function test_decisionFromAWrongControllerIsIgnored() public {
        GuardianController rogue = new GuardianController(address(this));
        IReactive.LogRecord memory r = _trip(S1, "x", 0x1);
        r.contractAddress = address(rogue); // same event, wrong emitter
        deliver(address(watch), r);
        assertEq(watch.requested(), 0);
        assertEq(watch.skipped(), 1);
        assertEq(pump(), 0);
        assertFalse(baseRecv.isFrozen(S1));
    }

    function test_reactNeverRevertsAndCountsSeenFirst() public {
        IReactive.LogRecord memory r;
        r.chainId = 999;
        r.contractAddress = address(0xDEAD);
        r.topic0 = 0x1234;
        deliver(address(watch), r);
        assertEq(watch.seen(), 1);
        assertEq(watch.skipped(), 1);
        assertEq(watch.requested(), 0);
    }

    /// @notice A redelivered decision just re-freezes, harmlessly. No double effect.
    function test_redeliveredDecisionIsHarmless() public {
        IReactive.LogRecord memory r = _trip(S1, "x", 0xABCD);
        deliver(address(watch), r);
        assertEq(pump(), 2);
        assertTrue(baseRecv.isFrozen(S1));
        uint256 tripsBefore = baseRecv.tripsReceived();

        // Redelivering re-requests and re-delivers: the watch is stateless about duplicates by design. The receiver
        // absorbs the repeat as AlreadyFrozen, so nothing changes and nothing reverts.
        deliver(address(watch), r);
        assertEq(pump(), 2, "fresh callbacks, re-delivered");
        assertTrue(baseRecv.isFrozen(S1));
        assertEq(baseRecv.tripsReceived(), tripsBefore + 1, "the repeat reached the receiver and was absorbed");
    }

    function testFuzz_reactNeverReverts(
        uint256 chainId,
        address emitter,
        uint256 topic0,
        uint256 topic1,
        bytes calldata data
    ) public {
        IReactive.LogRecord memory r;
        r.chainId = chainId;
        r.contractAddress = emitter;
        r.topic0 = topic0;
        r.topic1 = topic1;
        r.data = data;
        r.opCode = 3;
        deliver(address(watch), r);
        assertEq(watch.seen(), 1);
    }
}
