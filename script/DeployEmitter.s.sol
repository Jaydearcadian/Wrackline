// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WracklineEmitter } from "../src/harness/WracklineEmitter.sol";
import { Config } from "./Config.sol";

/// @notice Step 0 (optional). Deploy the MOCK settlement-shaped emitter on the chain you want as the mock origin
///         (Ethereum Sepolia by default). Skip this step if you drive the real SettlementDesk. Only the deploying
///         account can emit from it. Never subscribe it in the same watch as real origins.
///
/// Environment:
///   MOCK_EMITTER_CHAIN_ID  chain to deploy on (default: 11155111). The script refuses any other chain.
///
///   forge script script/DeployEmitter.s.sol --rpc-url $SEPOLIA_RPC --account <keystore-name> --broadcast
contract DeployEmitter is Script {
    function run() external returns (address emitter) {
        uint256 chain = vm.envOr("MOCK_EMITTER_CHAIN_ID", Config.SEPOLIA);
        require(block.chainid == chain, "DeployEmitter: connected chain is not MOCK_EMITTER_CHAIN_ID");
        require(chain != Config.LASNA, "DeployEmitter: the mock origin does not belong on Lasna");
        vm.startBroadcast();
        emitter = address(new WracklineEmitter());
        vm.stopBroadcast();

        console.log("WracklineEmitter (MOCK ORIGIN):", emitter);
        console.log("owner (only it can emit):", WracklineEmitter(emitter).OWNER());
        console.log("Set MOCK_EMITTER to this address and MOCK_EMITTER_CHAIN_ID to this chain's ID.");
    }
}
