// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { console } from "forge-std/console.sol";
import { WracklineWatch } from "../src/WracklineWatch.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { IWracklineGate } from "../src/interfaces/IWracklineGate.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";
import { Config } from "../script/Config.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import { RealTalosFixture } from "./utils/Origins.sol";
import { MockToken, GasBurnToken } from "./mocks/Tokens.sol";

/// @notice Measures the gas the destination callback actually needs and asserts the configured `gasLimit` covers the
///         WORST case with headroom. Since the audit fix for C-05, `route` only records a proof and never touches a
///         token, so its cost no longer depends on the payout token. The token transfer moved to `release`, an
///         ordinary transaction with no callback budget, which is measured here for reference. The proxy withholds part of the requested gas for its own accounting, and a limit
///         that clears that overhead but not the method surfaces as a `CallbackFailure`, which still bills the gate.
contract GasBudgetTest is OmniTest {
    address internal constant WATCH = address(0xA7C4);
    address internal constant EMITTER = address(0xE111);
    address internal constant SPONSOR = address(0x5905);
    bytes32 internal constant KEY = keccak256("gas");

    /// @dev Must equal `Config.CALLBACK_GAS_LIMIT`. Asserted below.
    uint64 internal constant CONFIGURED_GAS_LIMIT = 400_000;
    /// @dev Real proxies withhold gas for their own accounting and payment settlement. Budget generously for it.
    uint256 internal constant PROXY_OVERHEAD_ALLOWANCE = 100_000;

    WracklineGate internal gate;
    MockToken internal token;

    function setUp() public override {
        super.setUp();
        gate = new WracklineGate(IPayable(payable(address(proxy))), WATCH, 1 hours);
        token = new MockToken();
        token.mint(SPONSOR, 1e9);
        vm.prank(SPONSOR);
        token.approve(address(gate), type(uint256).max);
    }

    function _commit(address tok) internal returns (bytes32) {
        vm.prank(SPONSOR);
        return gate.commit(
            WracklineGate.CommitParams({
                originChainId: SEPOLIA,
                originContract: EMITTER,
                key: KEY,
                beneficiary: address(0xBEEF),
                token: tok,
                amount: 1_500_000,
                minOriginAmount: 0,
                reclaimAfter: uint64(block.timestamp + 2 hours),
                requiredTopic0: 0
            })
        );
    }

    function _routeGas(uint256 txHash) internal returns (uint256 used) {
        bytes memory payload = abi.encodeCall(
            IWracklineGate.route,
            (address(0), SEPOLIA, EMITTER, KEY, OriginEvents.CLEARA_SETTLEMENT_EXECUTED, 5e18, txHash, 1)
        );
        // Call the gate as the proxy, measuring only the callback body.
        vm.prank(address(proxy));
        (bool ok,) = address(gate).call(_inject(payload, WATCH));
        assertTrue(ok);
        used = vm.lastCallGas().gasTotalUsed;
    }

    function _inject(bytes memory payload, address rvm) internal pure returns (bytes memory) {
        assembly {
            mstore(add(payload, 36), rvm)
        }
        return payload;
    }

    /// @notice The limit this suite budgets against must be the limit the deploy scripts actually request.
    function test_budgetedLimitIsTheLimitTheDeployScriptsUse() public pure {
        assertEq(CONFIGURED_GAS_LIMIT, Config.CALLBACK_GAS_LIMIT);
        assertGe(Config.CALLBACK_GAS_LIMIT, 100_000, "network ignores requests under 100k");
    }

    /// @notice Worst case for the callback: a fresh proof (every slot zero to non-zero). Independent of tokens.
    function test_worstCaseRouteFitsWithHeadroom() public {
        _commit(address(token));
        uint256 used = _routeGas(1);
        console.log("route() worst case (fresh proof) gas:", used);
        assertLt(used + PROXY_OVERHEAD_ALLOWANCE, CONFIGURED_GAS_LIMIT, "limit covers route + proxy overhead");
    }

    /// @notice `release` with a token that burns its whole 100,000 gas allowance falls back to escrow. Not a callback,
    ///         so there is no network limit; this pins that it stays bounded.
    function test_releaseWithGasBurningTokenIsBounded() public {
        GasBurnToken burn = new GasBurnToken();
        burn.mint(SPONSOR, 1e9);
        vm.startPrank(SPONSOR);
        burn.approve(address(gate), type(uint256).max);
        vm.stopPrank();
        bytes32 id = _commit(address(burn));
        _routeGas(1);

        gate.release(id, gate.eventIdOf(SEPOLIA, EMITTER, 1, 1));
        uint256 used = vm.lastCallGas().gasTotalUsed;
        console.log("release() worst case (token burns 100k) gas:", used);
        assertGt(used, 100_000, "the token really did burn its allowance");
        assertLt(used, 250_000);
        assertEq(gate.escrowed(address(0xBEEF), address(burn)), 1_500_000);
    }

    function test_duplicateAndUnmatchedPathsAreCheap() public {
        _routeGas(1); // unmatched, consumed
        uint256 dup = _routeGas(1); // duplicate
        console.log("duplicate delivery gas:", dup);
        assertLt(dup, 60_000);
    }

    function test_reactGasOnRealTalosLog() public {
        WracklineWatch.Origin[] memory o = new WracklineWatch.Origin[](1);
        o[0] = WracklineWatch.Origin(
            BASE_SEPOLIA,
            RealTalosFixture.VAULT,
            OriginEvents.TALOS_SAGA_RECOVERED,
            OriginEvents.KIND_TALOS_RECOVERED,
            1000
        );
        WracklineWatch w = new WracklineWatch{ value: 1 ether }(o, BASE_SEPOLIA, CONFIGURED_GAS_LIMIT);
        w.setGate(address(gate));

        vm.prank(SYSTEM_ADDR);
        w.react(RealTalosFixture.record());
        console.log("react() gas on the real Talos log (mock system contract):", vm.lastCallGas().gasTotalUsed);
    }
}
