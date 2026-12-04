// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { DetectionWatch } from "../../src/breaker/DetectionWatch.sol";
import { BreakerReceiver } from "../../src/breaker/BreakerReceiver.sol";
import { IBreakerReceiver } from "../../src/breaker/IBreakerReceiver.sol";
import { FreezableVault } from "../../src/breaker/FreezableVault.sol";
import { GuardianController } from "../../src/breaker/GuardianController.sol";
import { Guardable } from "../../src/breaker/Guardable.sol";
import { SettlementVault } from "../../src/clearing/SettlementVault.sol";
import { ObligationLedger } from "../../src/clearing/ObligationLedger.sol";
import { IERC20Minimal } from "../../src/interfaces/IERC20Minimal.sol";
import { OmniTest } from "../utils/OmniHarness.sol";

/// @notice ERC-777-style token: calls the sender's `tokensToSend` hook BEFORE moving balances, as ERC-777 does.
contract HookToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function approve(address s, uint256 a) external returns (bool) {
        allowance[msg.sender][s] = a;
        return true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }

    function transferFrom(address from, address to, uint256 a) external returns (bool) {
        if (from.code.length != 0) HookReceiver(from).tokensToSend(a);
        allowance[from][msg.sender] -= a;
        balanceOf[from] -= a;
        balanceOf[to] += a;
        return true;
    }
}

interface HookReceiver {
    function tokensToSend(uint256 a) external;
}

interface IDepositVault {
    function deposit(uint256 amount) external;
    function withdraw(uint256 amount) external;
    function balanceOf(address) external view returns (uint256);
}

/// @notice Re-enters `deposit` once from the ERC-777 send hook.
contract ReentrantDepositor is HookReceiver {
    IDepositVault internal vault;
    HookToken internal token;
    bool internal entered;
    /// @dev When true the hook catches the re-entry failure and records its revert data instead of bubbling it.
    bool public swallow;
    bytes public reentryError;

    function setSwallow(bool s) external {
        swallow = s;
    }

    constructor(IDepositVault v, HookToken t) {
        vault = v;
        token = t;
        t.approve(address(v), type(uint256).max);
    }

    function attack(uint256 a) external {
        vault.deposit(a);
    }

    function tokensToSend(uint256 a) external {
        if (entered) return;
        entered = true;
        if (!swallow) {
            vault.deposit(a);
            return;
        }
        try vault.deposit(a) { }
        catch (bytes memory err) {
            reentryError = err;
        }
    }

    function cashOut() external {
        vault.withdraw(vault.balanceOf(address(this)));
    }
}

/// @notice AUDIT REGRESSION tests for the breaker slice and the balance-delta vaults. Each `test_Cxx_*` keeps the
///         attack setup of the original PoC and now passes because the attack FAILS.
contract BreakerAuditPoC is OmniTest {
    uint256 internal constant WITHDRAWAL_TOPIC = uint256(keccak256("Withdrawal(address,uint256)"));
    address internal constant EMITTER_ADDR = address(0x4E71C);

    /// @notice C-07 (fixed): a window of type(uint64).max is refused by the constructor, and the largest allowed
    ///         window no longer overflows: react() succeeds on every event and the cumulative cap trips.
    function test_C07_largeWindowMakesReactRevert() public {
        vm.expectRevert(DetectionWatch.InvalidConfig.selector);
        new DetectionWatch{ value: 1 ether }(
            SEPOLIA,
            EMITTER_ADDR,
            WITHDRAWAL_TOPIC,
            keccak256("scope"),
            DetectionWatch.Rule(0, 1000, type(uint64).max),
            400_000
        );
        DetectionWatch w = new DetectionWatch{ value: 1 ether }(
            SEPOLIA, EMITTER_ADDR, WITHDRAWAL_TOPIC, keccak256("scope"), DetectionWatch.Rule(0, 1000, 365 days), 400_000
        );
        DetectionWatch.Destination[] memory d = new DetectionWatch.Destination[](1);
        d[0] = DetectionWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(address(0xBEEF)));
        w.setDestinations(d);

        IReactive.LogRecord memory r;
        r.chainId = SEPOLIA;
        r.contractAddress = EMITTER_ADDR;
        r.topic0 = WITHDRAWAL_TOPIC;
        r.data = abi.encode(uint256(10));
        r.opCode = 2;

        deliver(address(w), r); // first event: windowStart == 0 short-circuits
        vm.warp(block.timestamp + 1);
        r.data = abi.encode(uint256(5000)); // breaches the cumulative cap
        vm.prank(SYSTEM_ADDR);
        (bool ok,) = address(w).call(abi.encodeCall(IReactive.react, (r)));
        assertTrue(ok, "react() does not revert");
        assertEq(w.tripped(), 1, "the detector trips");
    }

    /// @notice C-07: with windowStart near the top of uint64 the widened sum still does not overflow.
    function test_C07_windowArithmeticIsWidened() public {
        DetectionWatch w = new DetectionWatch{ value: 1 ether }(
            SEPOLIA, EMITTER_ADDR, WITHDRAWAL_TOPIC, keccak256("scope"), DetectionWatch.Rule(0, 1000, 365 days), 400_000
        );
        DetectionWatch.Destination[] memory d = new DetectionWatch.Destination[](1);
        d[0] = DetectionWatch.Destination(BASE_SEPOLIA, IBreakerReceiver(address(0xBEEF)));
        w.setDestinations(d);
        IReactive.LogRecord memory r;
        r.chainId = SEPOLIA;
        r.contractAddress = EMITTER_ADDR;
        r.topic0 = WITHDRAWAL_TOPIC;
        r.data = abi.encode(uint256(10));
        r.opCode = 2;
        vm.warp(type(uint64).max - 1 days);
        deliver(address(w), r);
        vm.warp(type(uint64).max - 1);
        r.data = abi.encode(uint256(5000));
        deliver(address(w), r);
        assertEq(w.tripped(), 1);
    }

    /// @notice C-08 (fixed): with a token that has a pre-transfer hook (ERC-777 tokensToSend), re-entering deposit now
    ///         hits the reentrancy lock, so the whole deposit reverts and nobody is over-credited.
    function test_C08_settlementVaultDepositDoubleCreditWithHookToken() public {
        HookToken t = new HookToken();
        ObligationLedger l = new ObligationLedger(address(t), address(this), 4, 4, 1);
        SettlementVault v = new SettlementVault(
            IPayable(payable(address(proxy))), address(0xE9), IERC20Minimal(address(t)), address(l), 1 hours
        );
        address honest = makeAddr("honest");
        t.mint(honest, 1000);
        vm.startPrank(honest);
        t.approve(address(v), 1000);
        v.deposit(1000);
        vm.stopPrank();

        ReentrantDepositor atk = new ReentrantDepositor(IDepositVault(address(v)), t);
        t.mint(address(atk), 1000);
        // The re-entrant deposit reverts inside the token's transferFrom, so the outer deposit fails as a token call.
        vm.expectRevert(SettlementVault.TokenCallFailed.selector);
        atk.attack(500);
        assertEq(v.balanceOf(address(atk)), 0, "no double credit");
        assertEq(t.balanceOf(address(v)), 1000, "vault solvent: holds exactly the honest balance");

        // With the hook swallowing the failure, the reason is the lock, and only the real delta is credited.
        atk.setSwallow(true);
        atk.attack(500);
        assertEq(bytes4(atk.reentryError()), SettlementVault.Reentrancy.selector, "blocked by the lock");
        assertEq(v.balanceOf(address(atk)), 500, "credited exactly what arrived");
        assertEq(t.balanceOf(address(v)), 1500);
        assertEq(v.balanceOf(honest), 1000);
    }

    /// @notice C-08 on FreezableVault (same pattern, same fix).
    function test_C08_freezableVaultDepositDoubleCreditWithHookToken() public {
        HookToken t = new HookToken();
        BreakerReceiver rcv =
            new BreakerReceiver(IPayable(payable(address(proxy))), address(0xB4), address(this), 1 hours);
        FreezableVault v = new FreezableVault(IBreakerReceiver(address(rcv)), bytes32(0), address(t));
        address honest = makeAddr("honest");
        t.mint(honest, 1000);
        vm.startPrank(honest);
        t.approve(address(v), 1000);
        v.deposit(1000);
        vm.stopPrank();

        ReentrantDepositor atk = new ReentrantDepositor(IDepositVault(address(v)), t);
        t.mint(address(atk), 1000);
        vm.expectRevert(FreezableVault.TransferFailed.selector);
        atk.attack(500);
        assertEq(v.balanceOf(address(atk)), 0);
        assertEq(t.balanceOf(address(v)), 1000);

        atk.setSwallow(true);
        atk.attack(500);
        assertEq(bytes4(atk.reentryError()), FreezableVault.Reentrancy.selector, "blocked by the lock");
        assertEq(v.balanceOf(address(atk)), 500);
    }

    /// @notice C-10 (fixed): ownership moves in two steps and the old owner's guardian role is revoked when the new
    ///         owner accepts. A former (or compromised former) owner key can no longer trip.
    function test_C10_previousOwnerStaysGuardianAfterTransfer() public {
        address oldOwner = makeAddr("old");
        address newOwner = makeAddr("new");
        GuardianController g = new GuardianController(oldOwner);
        vm.prank(oldOwner);
        g.transferOwnership(newOwner);
        assertEq(g.owner(), oldOwner, "nothing changes until accepted");
        assertEq(g.pendingOwner(), newOwner);
        vm.prank(newOwner);
        g.acceptOwnership();
        assertEq(g.owner(), newOwner);
        assertFalse(g.isGuardian(oldOwner), "old owner's guardian role revoked");
        assertTrue(g.isGuardian(newOwner));
        vm.prank(oldOwner);
        vm.expectRevert(abi.encodeWithSelector(GuardianController.NotGuardian.selector, oldOwner));
        g.trip(bytes32(0), "no longer works");
        assertEq(g.tripCount(bytes32(0)), 0);
    }

    /// @notice C-10: a typo in transferOwnership cannot lose the contract; only the proposed address can accept.
    function test_C10_onlyPendingOwnerCanAccept() public {
        address o = makeAddr("o");
        GuardianController g = new GuardianController(o);
        vm.prank(o);
        g.transferOwnership(address(0xDEAD));
        vm.prank(makeAddr("x"));
        vm.expectRevert(abi.encodeWithSelector(GuardianController.NotPendingOwner.selector, makeAddr("x")));
        g.acceptOwnership();
        vm.prank(o);
        g.transferOwnership(makeAddr("fixed")); // the owner can still correct it
        assertEq(g.pendingOwner(), makeAddr("fixed"));
    }

    /// @notice C-10: the receiver's guardian handover is two-step as well.
    function test_C10_receiverGuardianHandoverIsTwoStep() public {
        address guardian = makeAddr("guardian");
        address next = makeAddr("next");
        BreakerReceiver rcv = new BreakerReceiver(IPayable(payable(address(proxy))), address(0xB4), guardian, 1 hours);
        vm.prank(guardian);
        rcv.setGuardian(next);
        assertEq(rcv.guardian(), guardian, "unchanged until accepted");
        vm.prank(makeAddr("x"));
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.NotPendingGuardian.selector, makeAddr("x")));
        rcv.acceptGuardian();
        vm.prank(next);
        rcv.acceptGuardian();
        assertEq(rcv.guardian(), next);
        assertEq(rcv.pendingGuardian(), address(0));
    }

    /// @notice C-14 (fixed): UNFREEZE_DELAY of zero (request and execute in one block) is refused.
    function test_C14_zeroUnfreezeDelayRejected() public {
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.InvalidDelay.selector, uint64(0)));
        new BreakerReceiver(IPayable(payable(address(proxy))), address(0xB4), address(this), 0);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.InvalidDelay.selector, uint64(10 minutes - 1)));
        new BreakerReceiver(IPayable(payable(address(proxy))), address(0xB4), address(this), 10 minutes - 1);
    }

    /// @notice C-16: a Guardable pointed at an EOA (which would revert every guarded call forever) is refused.
    function test_C16_guardableRejectsNonContractBreaker() public {
        HookToken t = new HookToken();
        vm.expectRevert(abi.encodeWithSelector(Guardable.InvalidBreaker.selector, address(0)));
        new FreezableVault(IBreakerReceiver(address(0)), bytes32(0), address(t));
        vm.expectRevert(abi.encodeWithSelector(Guardable.InvalidBreaker.selector, address(0xE0A)));
        new FreezableVault(IBreakerReceiver(address(0xE0A)), bytes32(0), address(t));
    }

    /// @notice Refutes timelock bypass: a fresh trip during a pending unfreeze cancels it, and an executeUnfreeze
    ///         attempted afterwards reverts. Also: a non-proxy caller cannot trip even with the right rvmId.
    function test_refuted_unfreezeTimelockCannotBeBypassed() public {
        address watch = address(0xB4);
        address guardian = makeAddr("guardian");
        BreakerReceiver rcv = new BreakerReceiver(IPayable(payable(address(proxy))), watch, guardian, 1 hours);
        bytes32 scope = keccak256("s");
        bytes memory payload = abi.encodeCall(IBreakerReceiver.trip, (address(0), scope, SEPOLIA, address(1), 1));
        (, bool ok,) = proxy.execute(address(rcv), payload, 200_000, watch);
        assertTrue(ok);

        vm.prank(guardian);
        rcv.requestUnfreeze(scope);
        vm.warp(block.timestamp + 30 minutes);
        (, ok,) = proxy.execute(address(rcv), payload, 200_000, watch); // fresh trip
        assertTrue(ok);
        vm.warp(block.timestamp + 2 hours);
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(BreakerReceiver.NoUnfreezePending.selector, scope));
        rcv.executeUnfreeze(scope);
        assertTrue(rcv.isFrozen(scope));

        vm.prank(makeAddr("anyone"));
        vm.expectRevert();
        rcv.trip(watch, keccak256("other"), SEPOLIA, address(1), 1);
    }
}
