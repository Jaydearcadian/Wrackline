// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGate } from "../../src/WracklineGate.sol";
import { IWracklineGate } from "../../src/interfaces/IWracklineGate.sol";
import { OmniTest } from "../utils/OmniHarness.sol";
import { MockToken } from "../mocks/Tokens.sol";

/// @notice AUDIT PoCs for WracklineGate. Each passes when the issue described in .tools/audit/contracts.md is PRESENT,
///         or, for the "refuted" tests, when the suspected issue is ABSENT.
contract GateAuditPoC is OmniTest {
    address internal constant WATCH = address(0xA7C4);
    address internal constant ORIGIN = address(0xC1EA);
    bytes32 internal constant KEY = keccak256("obligation-42");
    uint64 internal constant DELAY = 1 hours;

    address internal sponsor = makeAddr("sponsor");
    address internal beneficiary = makeAddr("beneficiary");
    address internal attacker = makeAddr("attacker");

    WracklineGate internal gate;
    MockToken internal usdc;

    function setUp() public override {
        super.setUp();
        gate = new WracklineGate(IPayable(payable(address(proxy))), WATCH, DELAY);
        usdc = new MockToken();
        usdc.mint(sponsor, 1_000_000_000);
        vm.prank(sponsor);
        usdc.approve(address(gate), type(uint256).max);
    }

    function _p(address tok, address ben, uint128 amount) internal view returns (WracklineGate.CommitParams memory) {
        return WracklineGate.CommitParams({
            originChainId: SEPOLIA,
            originContract: ORIGIN,
            key: KEY,
            beneficiary: ben,
            token: tok,
            amount: amount,
            minOriginAmount: 0,
            reclaimAfter: uint64(block.timestamp) + DELAY
        });
    }

    function _route(bytes32 key, uint256 txHash) internal returns (bool ok) {
        bytes memory payload = abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, ORIGIN, key, 1e18, txHash, 0));
        (, ok,) = proxy.execute(address(gate), payload, 400_000, WATCH);
    }

    /// @notice C-05: commitment ids are global per (chain, origin, key) and never return to `None`. Anyone can
    ///         front-run a sponsor with a 1-unit commitment in a token they deployed, and the real sponsor can never
    ///         fund that key. The real origin event then pays the squatter's dummy commitment.
    function test_C05_keySquattingBlocksRealSponsorForever() public {
        MockToken junk = new MockToken();
        junk.mint(attacker, 1);
        vm.startPrank(attacker);
        junk.approve(address(gate), 1);
        bytes32 id = gate.commit(_p(address(junk), attacker, 1));
        vm.stopPrank();

        vm.prank(sponsor);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.AlreadyCommitted.selector, id));
        gate.commit(_p(address(usdc), beneficiary, 1_000_000));

        // Even after the squatter reclaims, the key stays burned.
        vm.warp(block.timestamp + DELAY);
        vm.prank(attacker);
        gate.reclaim(id);
        vm.prank(sponsor);
        vm.expectRevert(abi.encodeWithSelector(WracklineGate.AlreadyCommitted.selector, id));
        gate.commit(_p(address(usdc), beneficiary, 1_000_000));
    }

    /// @notice C-05 (impact on release): if the squatter commits first, the genuine origin event releases the
    ///         squatter's commitment, and the event id is consumed.
    function test_C05_realEventReleasesSquatterCommitment() public {
        MockToken junk = new MockToken();
        junk.mint(attacker, 1);
        vm.startPrank(attacker);
        junk.approve(address(gate), 1);
        bytes32 id = gate.commit(_p(address(junk), attacker, 1));
        vm.stopPrank();

        assertTrue(_route(KEY, 0xABC));
        assertEq(uint8(gate.commitmentOf(id).status), uint8(WracklineGate.Status.Released));
        assertEq(junk.balanceOf(attacker), 1);
    }

    /// @notice Refutes a suspected issue: a spoofed direct call to route() with the correct watch address as rvmId is
    ///         rejected, because msg.sender is not the proxy.
    function test_refuted_directRouteCallWithSpoofedRvmIdReverts() public {
        vm.prank(sponsor);
        gate.commit(_p(address(usdc), beneficiary, 1_000_000));
        vm.prank(attacker);
        vm.expectRevert();
        gate.route(WATCH, SEPOLIA, ORIGIN, KEY, 1e18, 1, 0);
    }

    /// @notice Refutes a suspected issue: a callback for the same key from a DIFFERENT origin contract (for example the
    ///         permissionless mock emitter configured alongside the real Cleara adapter) cannot release the commitment.
    function test_refuted_otherOriginContractCannotReleaseKey() public {
        vm.prank(sponsor);
        bytes32 id = gate.commit(_p(address(usdc), beneficiary, 1_000_000));
        bytes memory payload =
            abi.encodeCall(IWracklineGate.route, (address(0), SEPOLIA, address(0xE111), KEY, 1e18, 7, 0));
        (, bool ok,) = proxy.execute(address(gate), payload, 400_000, WATCH);
        assertTrue(ok);
        assertEq(uint8(gate.commitmentOf(id).status), uint8(WracklineGate.Status.Funded));
    }
}
