// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { IERC20Minimal } from "../src/interfaces/IERC20Minimal.sol";
import { Config } from "./Config.sol";

/// @notice Step 4. Sponsor funds a commitment on Base Sepolia, bound to an origin event key. COMMIT BEFORE THE EVENT:
///         a proof recorded before the commitment can never release it. After the callback lands, release the
///         commitment with script/Release.s.sol.
///
///         commitmentId = keccak256(abi.encode(ORIGIN_CHAIN_ID, ORIGIN_CONTRACT, KEY, sponsor, REQUIRED_TOPIC0)),
///         where sponsor is the broadcasting account (`gate.commitmentIdOf` computes it).
///
/// Environment:
///   GATE               WracklineGate address
///   ORIGIN_CHAIN_ID    chain of the origin event            (e.g. 11155111)
///   ORIGIN_CONTRACT    contract that will emit the event
///   KEY                bytes32 topic1 of the event (obligationId or sagaId)
///   BENEFICIARY        who is paid on release
///   TOKEN              payout token (required; the live run uses Talos' test USDC 0x798f07d2..., 6 decimals)
///   AMOUNT             payout in TOKEN units                (default: 1500000 = 1.50 at 6 decimals)
///   MIN_ORIGIN_AMOUNT  release only if the event reports at least this, in the ORIGIN's units (default: 0)
///   RECLAIM_IN         seconds from now until the sponsor may reclaim (default: 86400)
///   RECLAIM_MARGIN     extra seconds added for the time between simulation and inclusion (default: 120)
///   REQUIRED_TOPIC0    only this origin event signature releases it, 0 = any watched event (default: 0)
///
///   forge script script/Commit.s.sol --rpc-url $BASE_SEPOLIA_RPC --account <keystore-name> --broadcast
contract Commit is Script {
    function run() external returns (bytes32 id) {
        require(block.chainid == Config.BASE_SEPOLIA, "Commit: run this against Base Sepolia (84532)");

        WracklineGate gate = WracklineGate(payable(vm.envAddress("GATE")));
        // Required: Config.TALOS_TEST_USDC is the pre-existing Talos deployment, not the live run's token.
        address token = vm.envAddress("TOKEN");
        uint256 amountRaw = vm.envOr("AMOUNT", uint256(1_500_000));
        uint256 minRaw = vm.envOr("MIN_ORIGIN_AMOUNT", uint256(0));
        // RECLAIM_MARGIN covers the gap between the simulated block and the block the commit lands in. Without it a
        // RECLAIM_IN equal to the gate's minimum reverts ReclaimTooSoon on-chain (seen live on 2026-12-04).
        uint256 reclaimAt =
            block.timestamp + vm.envOr("RECLAIM_IN", uint256(1 days)) + vm.envOr("RECLAIM_MARGIN", uint256(120));
        // Checked narrowing (audit X-12): an oversized value is refused instead of silently truncated.
        require(amountRaw != 0 && amountRaw <= type(uint128).max, "Commit: AMOUNT out of range");
        require(minRaw <= type(uint128).max, "Commit: MIN_ORIGIN_AMOUNT exceeds uint128");
        require(reclaimAt <= type(uint64).max, "Commit: RECLAIM_IN too large");
        // forge-lint: disable-next-line(unsafe-typecast)
        uint128 amount = uint128(amountRaw);

        WracklineGate.CommitParams memory p = WracklineGate.CommitParams({
            originChainId: vm.envUint("ORIGIN_CHAIN_ID"),
            originContract: vm.envAddress("ORIGIN_CONTRACT"),
            key: vm.envBytes32("KEY"),
            beneficiary: vm.envAddress("BENEFICIARY"),
            token: token,
            amount: amount,
            // forge-lint: disable-next-line(unsafe-typecast)
            minOriginAmount: uint128(minRaw),
            // forge-lint: disable-next-line(unsafe-typecast)
            reclaimAfter: uint64(reclaimAt),
            requiredTopic0: vm.envOr("REQUIRED_TOPIC0", uint256(0))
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
        console.log("keyId (match Proven events against this):");
        console.logBytes32(gate.keyIdOf(p.originChainId, p.originContract, p.key));
        console.log("amount:", amount);
        console.log("reclaimable after:", p.reclaimAfter);
    }
}
