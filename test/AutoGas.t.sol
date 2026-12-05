// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGateAuto } from "../src/WracklineGateAuto.sol";
import { IWracklineGate } from "../src/interfaces/IWracklineGate.sol";
import { OmniTest } from "./utils/OmniHarness.sol";
import { MockToken, GasBurnToken } from "./mocks/Tokens.sol";

/// @notice Measures what one automatic callback costs, so the callback gas the watch requests is justified.
contract AutoGasTest is OmniTest {
    address internal constant WATCH = address(0xA7C4);
    address internal constant EMITTER = address(0xE111);
    bytes32 internal constant KEY = keccak256("k");
    WracklineGateAuto internal gate;

    function setUp() public override {
        super.setUp();
        gate = new WracklineGateAuto(IPayable(payable(address(proxy))), WATCH, 1 days);
    }

    function _commitMany(address tok, uint256 n) internal {
        for (uint256 i; i < n; ++i) {
            address s = address(uint160(0x7000 + i));
            MockToken(tok).mint(s, 1_000_000);
            vm.startPrank(s);
            MockToken(tok).approve(address(gate), type(uint256).max);
            gate.commit(WracklineGateAuto.CommitParams({
                originChainId: SEPOLIA, originContract: EMITTER, key: KEY, beneficiary: address(uint160(0x8000 + i)), token: tok,
                amount: 100_000, minOriginAmount: 0, reclaimAfter: uint64(block.timestamp) + 1 days + 1, requiredTopic0: 0
            }));
            vm.stopPrank();
        }
    }

    function _routeGas() internal returns (uint256 used) {
        bytes memory payload = abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, EMITTER, KEY, 1, 1, 1, 0));
        uint256 g0 = gasleft();
        (bool delivered, bool ok,) = proxy.execute(address(gate), payload, 1_000_000, WATCH);
        used = g0 - gasleft();
        assertTrue(delivered && ok);
    }

    function test_gas_oneHonestPayout() public {
        _commitMany(address(new MockToken()), 1);
        emit log_named_uint("route + 1 payout", _routeGas());
    }

    function test_gas_fourHonestPayouts_theMaximum() public {
        _commitMany(address(new MockToken()), 4);
        uint256 used = _routeGas();
        emit log_named_uint("route + 4 payouts (the bound)", used);
        assertLt(used, 700_000, "inside the requested callback gas with headroom");
    }

    function test_gas_fourTokensThatBurnTheirWholeAllowance_worstCase() public {
        _commitMany(address(new GasBurnToken()), 4);
        uint256 used = _routeGas();
        emit log_named_uint("route + 4 gas-burning tokens (worst case)", used);
        assertLt(used, 1_000_000, "worst case still fits the 1,000,000 the watch requests");
        assertEq(gate.releasedCount(), 4);
    }
}
