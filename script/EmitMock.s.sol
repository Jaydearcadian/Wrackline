// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WracklineEmitter } from "../src/harness/WracklineEmitter.sol";

/// @notice Step 5 (mock origin only). Emit one Cleara-shaped settlement event from the MOCK emitter.
///         Evidence produced this way proves the reactive loop and the gate, not Cleara integration.
///
/// Environment:
///   MOCK_EMITTER   WracklineEmitter address
///   KEY            bytes32 obligation key (must match the commitment's KEY)
///   ORIGIN_AMOUNT  amount to report, in origin units (default: 1e18)
///
///   forge script script/EmitMock.s.sol --rpc-url $SEPOLIA_RPC --account <keystore-name> --broadcast
contract EmitMock is Script {
    function run() external {
        WracklineEmitter emitter = WracklineEmitter(vm.envAddress("MOCK_EMITTER"));
        bytes32 key = vm.envBytes32("KEY");
        uint256 amount = vm.envOr("ORIGIN_AMOUNT", uint256(1e18));

        vm.startBroadcast();
        emitter.emitSettlement(key, amount);
        vm.stopBroadcast();

        console.log("emitted from MOCK origin. key:");
        console.logBytes32(key);
        console.log("reported amount:", amount);
    }
}
