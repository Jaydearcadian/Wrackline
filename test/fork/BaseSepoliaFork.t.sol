// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGate } from "../../src/WracklineGate.sol";
import { IWracklineGate } from "../../src/interfaces/IWracklineGate.sol";
import { Config } from "../../script/Config.sol";
import { OriginEvents } from "../../src/libraries/OriginEvents.sol";

interface ITestUsdc {
    function mint(address to, uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
}

/// @notice Runs the real `WracklineGate` on a Base Sepolia fork against the REAL Reactive callback proxy and Talos'
///         REAL deployed `tUSDC`. The real proxy only accepts deliveries from Reactive's signer, so delivery itself is
///         simulated with `vm.prank(proxy)`. What this proves is everything on the gate's side of that boundary:
///         that the proxy address is a real contract exposing `debt(address)`, that the gate authenticates against it,
///         and that the demo payout token works with the gate's exact-amount accounting.
///
///         Skipped unless BASE_SEPOLIA_RPC is set.
///           BASE_SEPOLIA_RPC=https://sepolia.base.org forge test --match-path "test/fork/BaseSepolia*" -vv
contract BaseSepoliaForkTest is Test {
    address internal constant WATCH = address(0xA7C4);
    address internal constant SPONSOR = address(0x5905);
    address internal constant BENEFICIARY = address(0xBEEF);
    bytes32 internal constant KEY = keccak256("fork-obligation");

    WracklineGate internal gate;
    ITestUsdc internal usdc = ITestUsdc(Config.TALOS_TEST_USDC);
    bool internal forked;

    function setUp() public {
        string memory rpc = vm.envOr("BASE_SEPOLIA_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        forked = true;
        assertEq(block.chainid, Config.BASE_SEPOLIA, "not Base Sepolia");

        gate = new WracklineGate(IPayable(payable(Config.PROXY_BASE_SEPOLIA)), WATCH, 1 hours);

        usdc.mint(SPONSOR, 10_000_000);
        vm.prank(SPONSOR);
        usdc.approve(address(gate), type(uint256).max);
    }

    modifier onlyFork() {
        if (!forked) {
            vm.skip(true, "BASE_SEPOLIA_RPC not set");
            return;
        }
        _;
    }

    function _commit() internal returns (bytes32) {
        vm.prank(SPONSOR);
        return gate.commit(
            WracklineGate.CommitParams({
                originChainId: Config.SEPOLIA,
                originContract: Config.CLEARA_ADAPTER_V2,
                key: KEY,
                beneficiary: BENEFICIARY,
                token: Config.TALOS_TEST_USDC,
                amount: 1_500_000,
                minOriginAmount: 0,
                reclaimAfter: uint64(block.timestamp + 2 hours),
                requiredTopic0: 0
            })
        );
    }

    function test_realProxyIsAContractWithDebtGetter() public onlyFork {
        assertGt(Config.PROXY_BASE_SEPOLIA.code.length, 0, "callback proxy has code");
        assertEq(IPayable(payable(Config.PROXY_BASE_SEPOLIA)).debt(address(gate)), 0, "fresh gate owes nothing");
    }

    function test_demoTokenIsSixDecimalsAndWorksWithExactAmountAccounting() public onlyFork {
        assertEq(usdc.decimals(), 6);
        bytes32 id = _commit();
        assertEq(usdc.balanceOf(address(gate)), 1_500_000, "exact amount held, so no fee-on-transfer surprise");
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Funded);
    }

    /// @notice Authenticated delivery from the real proxy address records a proof; release pays the real token.
    function test_authenticatedRouteFromRealProxyPaysRealToken() public onlyFork {
        bytes32 id = _commit();
        vm.prank(Config.PROXY_BASE_SEPOLIA);
        gate.route(
            WATCH,
            Config.SEPOLIA,
            Config.CLEARA_ADAPTER_V2,
            KEY,
            OriginEvents.CLEARA_SETTLEMENT_EXECUTED,
            340_000e18,
            0xC1EA,
            0
        );
        gate.release(id, gate.eventIdOf(Config.SEPOLIA, Config.CLEARA_ADAPTER_V2, 0xC1EA, 0));

        assertEq(usdc.balanceOf(BENEFICIARY), 1_500_000);
        assertEq(gate.releasedCount(), 1);
        assertTrue(gate.commitmentOf(id).status == WracklineGate.Status.Released);
    }

    function test_outsiderCannotRouteEvenImpersonatingTheWatch() public onlyFork {
        _commit();
        vm.expectRevert();
        gate.route(WATCH, Config.SEPOLIA, Config.CLEARA_ADAPTER_V2, KEY, 1, 340_000e18, 1, 0);
        assertEq(usdc.balanceOf(BENEFICIARY), 0);
    }

    function test_realProxyWithWrongReactiveSenderIsRejected() public onlyFork {
        _commit();
        vm.prank(Config.PROXY_BASE_SEPOLIA);
        vm.expectRevert();
        gate.route(address(0x0BAD), Config.SEPOLIA, Config.CLEARA_ADAPTER_V2, KEY, 1, 340_000e18, 1, 0);
    }

    function test_reclaimWorksOnRealTokenAfterDelay() public onlyFork {
        bytes32 id = _commit();
        vm.warp(block.timestamp + 3 hours);
        uint256 before = usdc.balanceOf(SPONSOR);
        vm.prank(SPONSOR);
        gate.reclaim(id);
        assertEq(usdc.balanceOf(SPONSOR) - before, 1_500_000);
    }
}
