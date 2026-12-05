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
///   SETTLEMENT_DESK        SettlementDesk on Ethereum Sepolia (required for real)
///   SAGA_DESK              SagaDesk on Base Sepolia           (required for real)
///                          Deploy them first with script/DeployOrigins.s.sol: origins are IMMUTABLE in the watch.
///   MOCK_EMITTER           address of WracklineEmitter (required for mock)
///   MOCK_EMITTER_CHAIN_ID  chain the mock lives on     (default: 11155111)
///   SETTLEMENT_DUST        floor in the origin's units (default: 1000, 0.001 tUSD)
///   SAGA_DUST              floor in the origin's units (default: 1000, 0.001 tUSD)
///   WATCH_FUNDING          wei of REACT to fund with   (default: 5 ether)
///   CALLBACK_GAS           gas to request per callback (default: 400000; use 1000000 for the auto gate, which pays in the callback)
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
        uint256 settlementDustRaw = vm.envOr("SETTLEMENT_DUST", uint256(Config.DEFAULT_SETTLEMENT_DUST));
        uint256 sagaDustRaw = vm.envOr("SAGA_DUST", uint256(Config.DEFAULT_SAGA_DUST));
        require(settlementDustRaw <= type(uint128).max, "DeployWatch: SETTLEMENT_DUST exceeds uint128");
        require(sagaDustRaw <= type(uint128).max, "DeployWatch: SAGA_DUST exceeds uint128");
        // forge-lint: disable-next-line(unsafe-typecast)
        uint128 settlementDust = uint128(settlementDustRaw);
        // forge-lint: disable-next-line(unsafe-typecast)
        uint128 sagaDust = uint128(sagaDustRaw);
        uint256 funding = vm.envOr("WATCH_FUNDING", uint256(5 ether));
        uint256 cbGasRaw = vm.envOr("CALLBACK_GAS", uint256(Config.CALLBACK_GAS_LIMIT));
        require(cbGasRaw >= 100_000 && cbGasRaw <= 5_000_000, "DeployWatch: CALLBACK_GAS out of range");
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 cbGas = uint64(cbGasRaw);

        WracklineWatch.Origin[] memory origins;
        bytes32 m = keccak256(bytes(mode));
        if (m == keccak256("real")) {
            address settlementDesk = vm.envAddress("SETTLEMENT_DESK");
            address sagaDesk = vm.envAddress("SAGA_DESK");
            require(
                settlementDesk != address(0) && sagaDesk != address(0),
                "DeployWatch: SETTLEMENT_DESK and SAGA_DESK required"
            );
            origins = Config.realOrigins(settlementDesk, sagaDesk, settlementDust, sagaDust);
        } else if (m == keccak256("mock")) {
            address mockEmitter = vm.envAddress("MOCK_EMITTER");
            uint256 mockChain = vm.envOr("MOCK_EMITTER_CHAIN_ID", Config.SEPOLIA);
            require(mockEmitter != address(0), "DeployWatch: MOCK_EMITTER is zero");
            // The emitter lives on another chain, so its code cannot be checked here. preflight.sh checks it.
            origins = Config.mockOnly(settlementDust, mockChain, mockEmitter);
        } else if (m == keccak256("both")) {
            revert("DeployWatch: ORIGIN_MODE=both was removed (audit C-06). Deploy a separate mock watch and gate");
        } else {
            revert("DeployWatch: ORIGIN_MODE must be real or mock");
        }

        vm.startBroadcast();
        watch = address(new WracklineWatch{ value: funding }(origins, Config.BASE_SEPOLIA, cbGas));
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
