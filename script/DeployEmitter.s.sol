// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WracklineEmitter } from "../src/harness/WracklineEmitter.sol";

/// @notice Step 0 (optional). Deploy the MOCK Cleara-shaped emitter on the chain you want as the mock origin
///         (Ethereum Sepolia by default). Skip this step if you can drive the real Cleara adapter.
///
///   forge script script/DeployEmitter.s.sol --rpc-url $SEPOLIA_RPC --account <keystore-name> --broadcast
contract DeployEmitter is Script {
    function run() external returns (address emitter) {
        vm.startBroadcast();
        emitter = address(new WracklineEmitter());
        vm.stopBroadcast();

        console.log("WracklineEmitter (MOCK ORIGIN):", emitter);
        console.log("Set MOCK_EMITTER to this address and MOCK_EMITTER_CHAIN_ID to this chain's ID.");
    }
}
