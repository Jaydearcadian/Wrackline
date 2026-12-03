// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WracklineWatch } from "../src/WracklineWatch.sol";
import { Config } from "./Config.sol";

/// @notice Step 3. Bind the gate to the watch on Lasna. One-shot: a second call reverts, so be certain.
///
/// Environment:
///   WATCH   the WracklineWatch address
///   GATE    the WracklineGate address (on Base Sepolia)
///
///   forge script script/SetGate.s.sol --rpc-url https://lasna-rpc.rnk.dev/ --account <keystore-name> --broadcast
///
/// Run `script/preflight.sh gate` first. This script cannot check the gate's code, because it lives on another chain.
contract SetGate is Script {
    function run() external {
        require(block.chainid == Config.LASNA, "SetGate: run this against Reactive Lasna (5318007)");
        WracklineWatch watch = WracklineWatch(payable(vm.envAddress("WATCH")));
        address gate = vm.envAddress("GATE");

        require(watch.gate() == address(0), "SetGate: gate already set (it is one-shot)");

        vm.startBroadcast();
        watch.setGate(gate);
        vm.stopBroadcast();

        console.log("watch", address(watch));
        console.log("gate set to", watch.gate());
    }
}
