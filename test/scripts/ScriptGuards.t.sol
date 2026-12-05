// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { DeployWatch } from "../../script/DeployWatch.s.sol";
import { DeployEmitter } from "../../script/DeployEmitter.s.sol";
import { EmitMock } from "../../script/EmitMock.s.sol";
import { DeployGate } from "../../script/DeployGate.s.sol";
import { Commit } from "../../script/Commit.s.sol";
import { Config } from "../../script/Config.sol";

/// @notice Audit C-06 and X-12: the Foundry scripts refuse the wrong chain, refuse to mix the mock with real origins,
///         and refuse values that would be silently truncated. Each check fires before any broadcast.
contract ScriptGuardsTest is Test {
    function test_deployWatchRefusesBothMode() public {
        vm.chainId(Config.LASNA);
        vm.setEnv("ORIGIN_MODE", "both");
        DeployWatch s = new DeployWatch();
        vm.expectRevert(
            bytes("DeployWatch: ORIGIN_MODE=both was removed (audit C-06). Deploy a separate mock watch and gate")
        );
        s.run();
        vm.setEnv("ORIGIN_MODE", "real");
    }

    function test_deployWatchRefusesOversizedDust() public {
        vm.chainId(Config.LASNA);
        vm.setEnv("ORIGIN_MODE", "real");
        vm.setEnv("SETTLEMENT_DUST", vm.toString(uint256(type(uint128).max) + 1));
        DeployWatch s = new DeployWatch();
        vm.expectRevert(bytes("DeployWatch: SETTLEMENT_DUST exceeds uint128"));
        s.run();
        vm.setEnv("SETTLEMENT_DUST", "1000000000000000");
    }

    function test_deployEmitterAndEmitMockHaveChainGuards() public {
        vm.chainId(Config.BASE_SEPOLIA);
        vm.setEnv("MOCK_EMITTER_CHAIN_ID", vm.toString(Config.SEPOLIA));
        DeployEmitter d = new DeployEmitter();
        vm.expectRevert(bytes("DeployEmitter: connected chain is not MOCK_EMITTER_CHAIN_ID"));
        d.run();
        EmitMock e = new EmitMock();
        vm.expectRevert(bytes("EmitMock: connected chain is not MOCK_EMITTER_CHAIN_ID"));
        e.run();
    }

    function test_deployGateRefusesTinyReclaimDelay() public {
        vm.chainId(Config.BASE_SEPOLIA);
        vm.setEnv("CALLBACK_SENDER", vm.toString(address(0xA7C4)));
        vm.setEnv("RECLAIM_DELAY", "0");
        DeployGate s = new DeployGate();
        vm.expectRevert(bytes("DeployGate: RECLAIM_DELAY out of range"));
        s.run();
        vm.setEnv("RECLAIM_DELAY", "3600");
    }

    function test_commitRefusesTruncatingCasts() public {
        vm.chainId(Config.BASE_SEPOLIA);
        vm.setEnv("GATE", vm.toString(address(0x6A7E)));
        vm.setEnv("TOKEN", vm.toString(address(0x70C3)));
        vm.setEnv("AMOUNT", vm.toString(uint256(type(uint128).max) + 1));
        Commit s = new Commit();
        vm.expectRevert(bytes("Commit: AMOUNT out of range"));
        s.run();

        vm.setEnv("AMOUNT", "1500000");
        vm.setEnv("MIN_ORIGIN_AMOUNT", vm.toString(uint256(type(uint128).max) + 1));
        vm.expectRevert(bytes("Commit: MIN_ORIGIN_AMOUNT exceeds uint128"));
        s.run();

        vm.setEnv("MIN_ORIGIN_AMOUNT", "0");
        vm.setEnv("RECLAIM_IN", vm.toString(uint256(type(uint64).max)));
        vm.expectRevert(bytes("Commit: RECLAIM_IN too large"));
        s.run();
        vm.setEnv("RECLAIM_IN", "86400");
    }
}
