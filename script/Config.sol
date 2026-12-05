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

    // The origins are Wrackline's own contracts (src/origins/): SettlementDesk on Ethereum Sepolia and SagaDesk on Base
    // Sepolia, deployed by script/DeployOrigins.s.sol. A live run passes their addresses as SETTLEMENT_DESK and
    // SAGA_DESK (see DeployWatch). These defaults are placeholders that make a missing address fail loudly.
    address internal constant UNSET = address(0);

    /// @notice Gas limit requested for each callback. At least 100,000 or the network drops it. 400,000 leaves room
    ///         for the proxy's withheld overhead plus the gate's `route` (a token-free proof write, see GasBudget.t.sol).
    uint64 internal constant CALLBACK_GAS_LIMIT = 400_000;

    /// @notice Dust floors in the origin's own units. Both origins settle in TestUSD (6 decimals).
    uint128 internal constant DEFAULT_SETTLEMENT_DUST = 1000; // 0.001 tUSD
    uint128 internal constant DEFAULT_SAGA_DUST = 1000; // 0.001 tUSD

    /// @notice The settlement event plus both saga outcomes (recovered and rolled back).
    /// @param settlementDesk `SettlementDesk` on Ethereum Sepolia.
    /// @param sagaDesk `SagaDesk` on Base Sepolia.
    function realOrigins(address settlementDesk, address sagaDesk, uint128 settlementDust, uint128 sagaDust)
        internal
        pure
        returns (WracklineWatch.Origin[] memory o)
    {
        o = new WracklineWatch.Origin[](3);
        o[0] = WracklineWatch.Origin(
            SEPOLIA, settlementDesk, OriginEvents.SETTLEMENT_EXECUTED, OriginEvents.KIND_SETTLEMENT, settlementDust
        );
        o[1] = WracklineWatch.Origin(
            BASE_SEPOLIA, sagaDesk, OriginEvents.SAGA_RECOVERED, OriginEvents.KIND_SAGA_RECOVERED, sagaDust
        );
        o[2] = WracklineWatch.Origin(
            BASE_SEPOLIA, sagaDesk, OriginEvents.SAGA_ROLLED_BACK, OriginEvents.KIND_SAGA_ROLLED_BACK, sagaDust
        );
    }

    /// @notice Mock emitter only. Use for the deterministic harness runs, never as the headline demo. There is
    ///         deliberately no "real plus mock" set (audit C-06): a mock origin must never share a watch and gate with
    ///         real origins, because every mock event is billed to that watch and gate.
    function mockOnly(uint128 settlementDust, uint256 mockChainId, address mockEmitter)
        internal
        pure
        returns (WracklineWatch.Origin[] memory o)
    {
        o = new WracklineWatch.Origin[](1);
        o[0] = WracklineWatch.Origin(
            mockChainId, mockEmitter, OriginEvents.SETTLEMENT_EXECUTED, OriginEvents.KIND_SETTLEMENT, settlementDust
        );
    }
}
