// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { IERC20Minimal } from "../src/interfaces/IERC20Minimal.sol";
import { Config } from "./Config.sol";

/// @notice Step 4. Sponsor funds a commitment on Base Sepolia, bound to an origin event key. COMMIT BEFORE THE EVENT:
///         an event that arrives with no funded commitment is consumed and never retroactively released.
///
/// Environment:
///   GATE               WracklineGate address
///   ORIGIN_CHAIN_ID    chain of the origin event            (e.g. 11155111)
///   ORIGIN_CONTRACT    contract that will emit the event
///   KEY                bytes32 topic1 of the event (obligationId or sagaId)
///   BENEFICIARY        who is paid on release
///   TOKEN              payout token                         (default: Talos test USDC, 6 decimals)
///   AMOUNT             payout in TOKEN units                (default: 1500000 = 1.50 at 6 decimals)
///   MIN_ORIGIN_AMOUNT  release only if the event reports at least this, in the ORIGIN's units (default: 0)
///   RECLAIM_IN         seconds from now until the sponsor may reclaim (default: 86400)
///
///   forge script script/Commit.s.sol --rpc-url $BASE_SEPOLIA_RPC --account <keystore-name> --broadcast
contract Commit is Script {
    function run() external returns (bytes32 id) {
        require(block.chainid == Config.BASE_SEPOLIA, "Commit: run this against Base Sepolia (84532)");

        WracklineGate gate = WracklineGate(payable(vm.envAddress("GATE")));
        address token = vm.envOr("TOKEN", Config.TALOS_TEST_USDC);
        uint128 amount = uint128(vm.envOr("AMOUNT", uint256(1_500_000)));

        WracklineGate.CommitParams memory p = WracklineGate.CommitParams({
            originChainId: vm.envUint("ORIGIN_CHAIN_ID"),
            originContract: vm.envAddress("ORIGIN_CONTRACT"),
            key: vm.envBytes32("KEY"),
            beneficiary: vm.envAddress("BENEFICIARY"),
            token: token,
            amount: amount,
            minOriginAmount: uint128(vm.envOr("MIN_ORIGIN_AMOUNT", uint256(0))),
            // forge-lint: disable-next-line(unsafe-typecast)
            reclaimAfter: uint64(block.timestamp + vm.envOr("RECLAIM_IN", uint256(1 days)))
        });

        vm.startBroadcast();
        IERC20Minimal(token).balanceOf(msg.sender); // fail early on a non-token address
        (bool approved,) =
            token.call(abi.encodeWithSignature("approve(address,uint256)", address(gate), uint256(amount)));
        require(approved, "Commit: approve failed");
        id = gate.commit(p);
        vm.stopBroadcast();

        console.log("commitmentId:");
        console.logBytes32(id);
        console.log("amount:", amount);
        console.log("reclaimable after:", p.reclaimAfter);
    }
}
