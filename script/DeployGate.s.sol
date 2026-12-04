// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { Config } from "./Config.sol";

/// @notice Step 2. Deploy the gate on Base Sepolia, bound to the watch from step 1.
///
/// Environment:
///   CALLBACK_SENDER   address of the WracklineWatch from DeployWatch. REQUIRED.
///   RECLAIM_DELAY     minimum seconds between funding and reclaim (default: 3600, at least 600)
///   GATE_FUNDING      wei of ETH to fund callback fees with       (default: 0.01 ether)
///
///   forge script script/DeployGate.s.sol --rpc-url $BASE_SEPOLIA_RPC --account <keystore-name> --broadcast
///
/// DANGER: `CALLBACK_SENDER` and the proxy are immutable. A wrong value cannot be fixed. The contract has to be
/// redeployed, and then the watch redeployed too, because the watch's `setGate` is one-shot. Check the address twice.
/// The gate pays for every callback in this chain's native token. A gate in debt receives nothing.
contract DeployGate is Script {
    function run() external returns (address gate) {
        require(block.chainid == Config.BASE_SEPOLIA, "DeployGate: run this against Base Sepolia (84532)");

        address watch = vm.envAddress("CALLBACK_SENDER");
        require(watch != address(0), "DeployGate: CALLBACK_SENDER is zero");
        uint256 delayRaw = vm.envOr("RECLAIM_DELAY", uint256(3600));
        require(delayRaw >= 10 minutes && delayRaw <= type(uint64).max, "DeployGate: RECLAIM_DELAY out of range");
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 delay = uint64(delayRaw);
        uint256 funding = vm.envOr("GATE_FUNDING", uint256(0.01 ether));

        require(Config.PROXY_BASE_SEPOLIA.code.length != 0, "DeployGate: callback proxy has no code on this chain");

        vm.startBroadcast();
        gate = address(new WracklineGate{ value: funding }(IPayable(payable(Config.PROXY_BASE_SEPOLIA)), watch, delay));
        vm.stopBroadcast();

        console.log("WracklineGate:", gate);
        console.log("callback proxy:", Config.PROXY_BASE_SEPOLIA);
        console.log("authorised callback sender:", watch);
        console.log("NEXT: run SetGate on Lasna with GATE=<this address>.");
        console.log("Callbacks only record proofs. Release commitments with script/Release.s.sol.");
    }
}
