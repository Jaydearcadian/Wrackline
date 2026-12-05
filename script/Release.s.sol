// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { Config } from "./Config.sol";

/// @notice Step 6. Release a funded commitment against the proof a callback recorded. Anyone may send this: it can
///         only pay the commitment's beneficiary. Find EVENT_ID in the gate's `Proven` events whose keyId matches the
///         commitment's keyId (Commit.s.sol prints it).
///
/// Environment: GATE, COMMITMENT_ID, EVENT_ID
///
///   forge script script/Release.s.sol --rpc-url $BASE_SEPOLIA_RPC --account <keystore-name> --broadcast
contract Release is Script {
    function run() external {
        require(block.chainid == Config.BASE_SEPOLIA, "Release: run this against Base Sepolia (84532)");
        WracklineGate gate = WracklineGate(payable(vm.envAddress("GATE")));
        bytes32 id = vm.envBytes32("COMMITMENT_ID");
        bytes32 eventId = vm.envBytes32("EVENT_ID");

        WracklineGate.Commitment memory c = gate.commitmentOf(id);
        WracklineGate.Proof memory p = gate.proofOf(eventId);
        require(c.status == WracklineGate.Status.Funded, "Release: commitment is not funded");
        require(p.seq != 0, "Release: no proof recorded for EVENT_ID");
        require(p.keyId == c.keyId, "Release: EVENT_ID proves a different key");
        console.log("origin amount:", p.originAmount, "minimum:", c.minOriginAmount);

        vm.startBroadcast();
        gate.release(id, eventId);
        vm.stopBroadcast();

        console.log("released to", c.beneficiary);
    }
}
