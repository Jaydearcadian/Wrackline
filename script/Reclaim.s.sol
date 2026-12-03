// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { Config } from "./Config.sol";

/// @notice Sponsor recovers an unreleased commitment after its reclaim time. This is the only recovery path when an
///         origin event never happens or its callback never lands. The reactive primitive cannot detect absence.
///
/// Environment: GATE, COMMITMENT_ID
///
///   forge script script/Reclaim.s.sol --rpc-url $BASE_SEPOLIA_RPC --account <keystore-name> --broadcast
contract Reclaim is Script {
    function run() external {
        require(block.chainid == Config.BASE_SEPOLIA, "Reclaim: run this against Base Sepolia (84532)");
        WracklineGate gate = WracklineGate(payable(vm.envAddress("GATE")));
        bytes32 id = vm.envBytes32("COMMITMENT_ID");

        WracklineGate.Commitment memory c = gate.commitmentOf(id);
        console.log("status (0 none,1 funded,2 released,3 reclaimed):", uint8(c.status));
        console.log("reclaimAfter:", c.reclaimAfter, "now:", block.timestamp);

        vm.startBroadcast();
        gate.reclaim(id);
        vm.stopBroadcast();
    }
}
