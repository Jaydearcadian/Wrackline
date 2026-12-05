// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import { MockToken } from "./mocks/Tokens.sol";

/// @notice Fixed id vectors shared with the TypeScript SDK (packages/sdk/test/ids-vectors.test.ts). The SDK's
///         `keyIdOf` and `commitmentIdOf` must equal the gate's own functions; both suites pin the same constants, so a
///         drift on either side fails a build. The vectors were computed with `cast abi-encode` + `cast keccak`.
contract IdVectorsTest is OmniTest {
    address internal constant SETTLEMENT_DESK = 0x52Ee91dF05783B31d5a12a8636C350499FAb4316;
    address internal constant SAGA_DESK = 0x3E371D82d91c9919A41d3e371eDF711acF207EFe;
    address internal constant SPONSOR = 0x1d771Ec828755949f4D3701647667F1F17051239;
    address internal constant SPONSOR_2 = 0x2E882fD939866A5Af5e4812758778f2f28162340;
    bytes32 internal constant KEY_LIVE_1 = 0xf59c678c3646e107fecd38c235fb812f0af7a2c649240886a0ead498def47248;
    bytes32 internal constant KEY_LIVE_2 = 0xf8e33a0873b80bde955b25966ee24d19e8ab1fc08b19077fc114e80003773e59;
    uint256 internal constant SAGA_RECOVERED = uint256(keccak256("SagaRecovered(bytes32,address,uint256,string)"));
    uint256 internal constant SAGA_ROLLED_BACK = uint256(keccak256("SagaRolledBack(bytes32,address,uint256,string)"));

    WracklineGate internal gate;

    function setUp() public override {
        super.setUp();
        gate = new WracklineGate(IPayable(payable(address(proxy))), address(0xA7C4), 1 hours);
    }

    function test_keyIdVectors() public view {
        assertEq(KEY_LIVE_1, 0xf59c678c3646e107fecd38c235fb812f0af7a2c649240886a0ead498def47248);
        assertEq(
            gate.keyIdOf(SEPOLIA, SETTLEMENT_DESK, KEY_LIVE_1),
            0x5995e5bb3c6a2139da74bf11637deaa5720e6434d0c177b8f57c03812bd0133f
        );
        assertEq(
            gate.keyIdOf(BASE_SEPOLIA, SAGA_DESK, KEY_LIVE_2),
            0xc13a707c276d0159dd3e8687efe7aac68b32e2da8465872a89ab1d76902cfe11
        );
    }

    function test_commitmentIdVectors() public view {
        assertEq(
            gate.commitmentIdOf(SEPOLIA, SETTLEMENT_DESK, KEY_LIVE_1, SPONSOR, 0),
            0xa1249ba36648648cc3ea99b2e359d3ddefbe0fcb5e126abad3a3c17977437bde
        );
        assertEq(
            gate.commitmentIdOf(SEPOLIA, SETTLEMENT_DESK, KEY_LIVE_1, SPONSOR_2, 0),
            0x4ac36b0338026a74dd371ee6b834fe18b941292e810cf1fb369acf6ddecd7cca
        );
        assertEq(
            gate.commitmentIdOf(BASE_SEPOLIA, SAGA_DESK, KEY_LIVE_2, SPONSOR, SAGA_RECOVERED),
            0x5aee7245a2ba4864aa777eb6fd4f8ea2a1e3954e62c5c695be2ba5995b5b933e
        );
        assertEq(
            gate.commitmentIdOf(BASE_SEPOLIA, SAGA_DESK, KEY_LIVE_2, SPONSOR, SAGA_ROLLED_BACK),
            0x36e994d0d4f11fce49607d5e01e06865bc9de721f79f7547d2acefc9e0155b92
        );
        assertEq(
            gate.commitmentIdOf(BASE_SEPOLIA, SAGA_DESK, KEY_LIVE_2, SPONSOR, 0),
            0x6b4078e47f789cbf54fd8f4875c8119029f40a9fbe292e66d3bd87b9304dc526
        );
    }

    /// @dev The id `commit` assigns is the one predicted for its msg.sender, which is what the SDK's prepareCommit computes.
    function test_commitAssignsThePredictedId() public {
        MockToken t = new MockToken();
        t.mint(SPONSOR, 10);
        vm.startPrank(SPONSOR);
        t.approve(address(gate), 10);
        bytes32 id = gate.commit(
            WracklineGate.CommitParams({
                originChainId: BASE_SEPOLIA,
                originContract: SAGA_DESK,
                key: KEY_LIVE_2,
                beneficiary: SPONSOR_2,
                token: address(t),
                amount: 10,
                minOriginAmount: 0,
                reclaimAfter: uint64(block.timestamp + 2 hours),
                requiredTopic0: SAGA_RECOVERED
            })
        );
        vm.stopPrank();
        assertEq(id, 0x5aee7245a2ba4864aa777eb6fd4f8ea2a1e3954e62c5c695be2ba5995b5b933e);
        assertEq(gate.commitmentOf(id).keyId, 0xc13a707c276d0159dd3e8687efe7aac68b32e2da8465872a89ab1d76902cfe11);
    }
}
