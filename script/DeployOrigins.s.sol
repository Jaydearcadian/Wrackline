// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { SettlementDesk } from "../src/origins/SettlementDesk.sol";
import { SagaDesk } from "../src/origins/SagaDesk.sol";
import { TestUSD } from "../src/origins/TestUSD.sol";
import { Config } from "./Config.sol";

/// @notice Step 0. Deploy Wrackline's origin contracts and its test dollar. Run once per chain:
///         - Ethereum Sepolia: TestUSD + SettlementDesk (the settlement origin).
///         - Base Sepolia:     TestUSD + SagaDesk (the saga origin). This TestUSD is also the payout token of the
///                             release gate and the token of the breaker vaults and the clearing stack.
///
///   forge script script/DeployOrigins.s.sol --rpc-url $RPC_SEPOLIA --account <keystore> --broadcast
///   forge script script/DeployOrigins.s.sol --rpc-url $RPC_BASE_SEPOLIA --account <keystore> --broadcast
///
/// Record the printed addresses: the watch subscribes to the desks, and the origins are immutable in the watch.
contract DeployOrigins is Script {
    function run() external returns (address token, address origin) {
        bool sepolia = block.chainid == Config.SEPOLIA;
        require(
            sepolia || block.chainid == Config.BASE_SEPOLIA, "DeployOrigins: run on Ethereum Sepolia or Base Sepolia"
        );
        vm.startBroadcast();
        token = address(new TestUSD());
        origin = sepolia ? address(new SettlementDesk()) : address(new SagaDesk());
        vm.stopBroadcast();
        console.log("TestUSD:", token);
        console.log(sepolia ? "SettlementDesk:" : "SagaDesk:", origin);
    }
}
