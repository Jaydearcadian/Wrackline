// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WracklineWatch } from "../src/WracklineWatch.sol";
import { Config } from "./Config.sol";

/// @notice Step 1. Deploy the reactive contract on Reactive Lasna and fund it. The gate does not exist yet, so the
///         watch is deployed with no gate and skips events (counting them as `skippedNoGate`) until `SetGate`.
///
/// Environment:
///   ORIGIN_MODE            real | mock               (default: real). There is no "both": a mock origin must never
///                          share a watch and gate with real origins (audit C-06). Deploy a separate pair for mock.
///   CLEARA_ADAPTER         Cleara SettlementAdapterV2 on Sepolia   (default: the pre-existing deployment)
///   TALOS_VAULT            TalosSagaVault on Base Sepolia          (default: the pre-existing deployment)
///                          For a live run set both to the fresh deployments from origins/. Origins are IMMUTABLE
///                          in the watch, so deploy the origins first.
///   MOCK_EMITTER           address of WracklineEmitter (required for mock)
///   MOCK_EMITTER_CHAIN_ID  chain the mock lives on     (default: 11155111)
///   CLEARA_DUST            floor in the origin's units (default: 1e15, an 18-decimal token)
///   TALOS_DUST             floor in the origin's units (default: 1000, a 6-decimal token)
///   WATCH_FUNDING          wei of REACT to fund with   (default: 5 ether)
///
///   forge script script/DeployWatch.s.sol --rpc-url https://lasna-rpc.rnk.dev/ --account <keystore-name> --broadcast
///
/// The reactive contract pays for every reactive transaction in REACT. It must hold funds BEFORE the first event
/// arrives. A contract in debt receives nothing and nothing on-chain says so. Get testnet REACT by sending Sepolia ETH
/// to the Reactive faucet (see docs/RUNBOOK.md).
contract DeployWatch is Script {
    function run() external returns (address watch) {
        require(block.chainid == Config.LASNA, "DeployWatch: run this against Reactive Lasna (5318007)");

        string memory mode = vm.envOr("ORIGIN_MODE", string("real"));
        uint256 clearaDustRaw = vm.envOr("CLEARA_DUST", uint256(Config.DEFAULT_CLEARA_DUST));
        uint256 talosDustRaw = vm.envOr("TALOS_DUST", uint256(Config.DEFAULT_TALOS_DUST));
        require(clearaDustRaw <= type(uint128).max, "DeployWatch: CLEARA_DUST exceeds uint128");
        require(talosDustRaw <= type(uint128).max, "DeployWatch: TALOS_DUST exceeds uint128");
        // forge-lint: disable-next-line(unsafe-typecast)
        uint128 clearaDust = uint128(clearaDustRaw);
        // forge-lint: disable-next-line(unsafe-typecast)
        uint128 talosDust = uint128(talosDustRaw);
        uint256 funding = vm.envOr("WATCH_FUNDING", uint256(5 ether));
        address clearaAdapter = vm.envOr("CLEARA_ADAPTER", Config.CLEARA_ADAPTER_V2);
        address talosVault = vm.envOr("TALOS_VAULT", Config.TALOS_VAULT);

        WracklineWatch.Origin[] memory origins;
        bytes32 m = keccak256(bytes(mode));
        if (m == keccak256("real")) {
            origins = Config.realOrigins(clearaAdapter, talosVault, clearaDust, talosDust);
        } else if (m == keccak256("mock")) {
            address mockEmitter = vm.envAddress("MOCK_EMITTER");
            uint256 mockChain = vm.envOr("MOCK_EMITTER_CHAIN_ID", Config.SEPOLIA);
            require(mockEmitter != address(0), "DeployWatch: MOCK_EMITTER is zero");
            // The emitter lives on another chain, so its code cannot be checked here. preflight.sh checks it.
            origins = Config.mockOnly(clearaDust, mockChain, mockEmitter);
        } else if (m == keccak256("both")) {
            revert("DeployWatch: ORIGIN_MODE=both was removed (audit C-06). Deploy a separate mock watch and gate");
        } else {
            revert("DeployWatch: ORIGIN_MODE must be real or mock");
        }

        vm.startBroadcast();
        watch = address(new WracklineWatch{ value: funding }(origins, Config.BASE_SEPOLIA, Config.CALLBACK_GAS_LIMIT));
        vm.stopBroadcast();

        console.log("WracklineWatch:", watch);
        console.log("origins subscribed:", origins.length);
        for (uint256 i; i < origins.length; ++i) {
            console.log("  chain", origins[i].chainId, "emitter", origins[i].emitter);
        }
        console.log("funded (wei):", funding);
        console.log("NEXT: deploy the gate with CALLBACK_SENDER=<this address>, then run SetGate.");
    }
}
