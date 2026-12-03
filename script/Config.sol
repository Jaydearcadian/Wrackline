// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { WracklineWatch } from "../src/WracklineWatch.sol";
import { OriginEvents } from "../src/libraries/OriginEvents.sol";

/// @notice Chain facts and origin addresses used by the deploy scripts.
/// @dev Every address here was read back from its chain before being committed (see docs/ORIGINS.md for the commands
///      and the dates). Callback proxies come from Reactive's "Origins & Destinations" table. Re-verify with
///      `script/preflight.sh` before deploying, because tables and deployments change.
library Config {
    // Chain IDs
    uint256 internal constant LASNA = 5_318_007;
    uint256 internal constant SEPOLIA = 11_155_111;
    uint256 internal constant BASE_SEPOLIA = 84_532;

    // Reactive system contract. Same address on Reactive Mainnet (1597) and Lasna (5318007).
    address internal constant SYSTEM = 0x8888888888888888888888888888888888888888;

    // Callback proxies, per destination chain. Only Base Sepolia is used as a destination.
    address internal constant PROXY_BASE_SEPOLIA = 0x476F44b11F5C942c58f4c8E3d0300E5710743585;
    address internal constant PROXY_SEPOLIA = 0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4;

    // PRE-EXISTING origin deployments, found on-chain and recorded in docs/ORIGINS.md. Their operators' keys are not
    // held here, so they cannot be driven. They remain as defaults and as test fixtures. A live run overrides them with
    // freshly deployed origins through CLEARA_ADAPTER and TALOS_VAULT (see DeployWatch and origins/).
    //
    // Cleara SettlementAdapterV2 on Ethereum Sepolia. Source: Cleara foundry/evidence/01-judge-path/
    // REPORTED_EXTERNAL_RUN.md (marked REPORT_ONLY by its author). Bytecode and event topic confirmed on-chain.
    address internal constant CLEARA_ADAPTER_V2 = 0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e;
    // Talos TalosSagaVault on Base Sepolia. Source: Talos docs/onchain-proof.md, 9,290 bytes of runtime code.
    address internal constant TALOS_VAULT = 0xF161e01Ff698b0ACF5A0471E0b058dF047E46294;

    // Demo payout token on Base Sepolia: Talos' open-mint test USDC, 6 decimals.
    address internal constant TALOS_TEST_USDC = 0x6a6097Ef738C67373310Cc3EEBd867B9423750a3;

    /// @notice Gas limit requested for each callback. At least 100,000 or the network drops it. 400,000 leaves room
    ///         for the proxy's withheld overhead plus the gate's worst case (a transfer capped at 100,000).
    uint64 internal constant CALLBACK_GAS_LIMIT = 400_000;

    /// @notice Dust floors are in the ORIGIN's own units. Cleara's mock token has 18 decimals, Talos' has 6.
    uint128 internal constant DEFAULT_CLEARA_DUST = 1e15; // 0.001 of an 18-decimal token
    uint128 internal constant DEFAULT_TALOS_DUST = 1000; // 0.001 of a 6-decimal token

    /// @notice Cleara settlement plus both Talos terminal events (recovered and clean rollback).
    /// @param clearaAdapter Cleara `SettlementAdapterV2` on Ethereum Sepolia.
    /// @param talosVault Talos `TalosSagaVault` on Base Sepolia.
    function realOrigins(address clearaAdapter, address talosVault, uint128 clearaDust, uint128 talosDust)
        internal
        pure
        returns (WracklineWatch.Origin[] memory o)
    {
        o = new WracklineWatch.Origin[](3);
        o[0] = WracklineWatch.Origin(
            SEPOLIA,
            clearaAdapter,
            OriginEvents.CLEARA_SETTLEMENT_EXECUTED,
            OriginEvents.KIND_CLEARA_SETTLEMENT,
            clearaDust
        );
        o[1] = WracklineWatch.Origin(
            BASE_SEPOLIA, talosVault, OriginEvents.TALOS_SAGA_RECOVERED, OriginEvents.KIND_TALOS_RECOVERED, talosDust
        );
        o[2] = WracklineWatch.Origin(
            BASE_SEPOLIA,
            talosVault,
            OriginEvents.TALOS_SAGA_ROLLED_BACK,
            OriginEvents.KIND_TALOS_ROLLED_BACK,
            talosDust
        );
    }

    /// @notice The pre-existing origin deployments. Used as fixtures. Their operators' keys are not held here.
    function preExistingOrigins(uint128 clearaDust, uint128 talosDust)
        internal
        pure
        returns (WracklineWatch.Origin[] memory)
    {
        return realOrigins(CLEARA_ADAPTER_V2, TALOS_VAULT, clearaDust, talosDust);
    }

    /// @notice Real origins plus one mock Cleara-shaped emitter, for a repeatable demo.
    function realPlusMock(
        address clearaAdapter,
        address talosVault,
        uint128 clearaDust,
        uint128 talosDust,
        uint256 mockChainId,
        address mockEmitter
    ) internal pure returns (WracklineWatch.Origin[] memory o) {
        WracklineWatch.Origin[] memory real = realOrigins(clearaAdapter, talosVault, clearaDust, talosDust);
        o = new WracklineWatch.Origin[](real.length + 1);
        for (uint256 i; i < real.length; ++i) {
            o[i] = real[i];
        }
        o[real.length] = WracklineWatch.Origin(
            mockChainId,
            mockEmitter,
            OriginEvents.CLEARA_SETTLEMENT_EXECUTED,
            OriginEvents.KIND_CLEARA_SETTLEMENT,
            clearaDust
        );
    }

    /// @notice Mock emitter only. Use for the deterministic harness runs, never as the headline demo.
    function mockOnly(uint128 clearaDust, uint256 mockChainId, address mockEmitter)
        internal
        pure
        returns (WracklineWatch.Origin[] memory o)
    {
        o = new WracklineWatch.Origin[](1);
        o[0] = WracklineWatch.Origin(
            mockChainId,
            mockEmitter,
            OriginEvents.CLEARA_SETTLEMENT_EXECUTED,
            OriginEvents.KIND_CLEARA_SETTLEMENT,
            clearaDust
        );
    }
}
