// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { Vm } from "forge-std/Vm.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { IWracklineGate } from "../src/interfaces/IWracklineGate.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import { MockToken } from "./mocks/Tokens.sol";

/// @notice `script/evidence.sh` finds the receipt by a topic0 it computes from a signature string. If the contract's
///         event ever changes and the script does not, every real run would print a false FAIL. This pins both to the
///         compiler's own output and checks the data layout the script slices.
contract EvidenceSelectorTest is OmniTest {
    address internal constant WATCH = address(0xA7C4);
    address internal constant EMITTER = address(0xE111);
    address internal constant SPONSOR = address(0x5905);
    address internal constant BENEFICIARY = address(0xBEEF);
    bytes32 internal constant KEY = keccak256("k");
    uint256 internal constant TOPIC = uint256(keccak256("Settled(bytes32)"));

    function test_scriptSignatureMatchesTheContractEvent() public {
        WracklineGate gate = new WracklineGate(IPayable(payable(address(proxy))), WATCH, 1 hours);
        MockToken t = new MockToken();
        t.mint(SPONSOR, 1e9);
        vm.startPrank(SPONSOR);
        t.approve(address(gate), type(uint256).max);
        bytes32 id = gate.commit(
            WracklineGate.CommitParams({
                originChainId: SEPOLIA,
                originContract: EMITTER,
                key: KEY,
                beneficiary: BENEFICIARY,
                token: address(t),
                amount: 1_500_000,
                minOriginAmount: 0,
                reclaimAfter: uint64(block.timestamp + 2 hours),
                requiredTopic0: 0
            })
        );
        vm.stopPrank();

        vm.recordLogs();
        proxy.execute(
            address(gate),
            abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, EMITTER, KEY, TOPIC, 5e18, 0xABCD, 7)),
            400_000,
            WATCH
        );
        _checkProven(gate, vm.getRecordedLogs());
        bytes32 eventId = gate.eventIdOf(SEPOLIA, EMITTER, 0xABCD, 7);

        vm.recordLogs();
        gate.release(id, eventId);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        bytes32 scriptTopic = keccak256("Wracklined(bytes32,bytes32,address,address,uint128,uint256,bytes32,bool)");
        bool found;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(gate) || logs[i].topics[0] != scriptTopic) continue;
            found = true;
            assertEq(logs[i].topics.length, 4, "event + commitmentId + eventId + beneficiary");
            assertEq(logs[i].data.length, 5 * 32, "token, amount, originAmount, originTxHash, delivered");

            (address token, uint128 amount, uint256 originAmount, bytes32 originTx, bool delivered) =
                abi.decode(logs[i].data, (address, uint128, uint256, bytes32, bool));
            assertEq(token, address(t));
            assertEq(amount, 1_500_000);
            assertEq(originAmount, 5e18);
            assertEq(originTx, bytes32(uint256(0xABCD)));
            assertTrue(delivered);
        }
        assertTrue(found, "script/evidence.sh would not find the receipt: its signature string has drifted");
    }

    function _checkProven(WracklineGate gate, Vm.Log[] memory proofLogs) internal view {
        bytes32 provenTopic = keccak256("Proven(bytes32,bytes32,uint256,uint256,bytes32)");
        bool proven;
        for (uint256 i; i < proofLogs.length; ++i) {
            if (proofLogs[i].emitter != address(gate) || proofLogs[i].topics[0] != provenTopic) continue;
            proven = true;
            assertEq(proofLogs[i].topics.length, 4, "event + eventId + keyId + topic0");
            assertEq(proofLogs[i].topics[1], gate.eventIdOf(SEPOLIA, EMITTER, 0xABCD, 7));
            assertEq(proofLogs[i].topics[2], gate.keyIdOf(SEPOLIA, EMITTER, KEY));
            assertEq(uint256(proofLogs[i].topics[3]), TOPIC);
            (uint256 originAmount, bytes32 originTx) = abi.decode(proofLogs[i].data, (uint256, bytes32));
            assertEq(originAmount, 5e18);
            assertEq(originTx, bytes32(uint256(0xABCD)));
        }
        assertTrue(proven, "Proven signature drifted");
    }
}
