// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { WracklineGate } from "../src/WracklineGate.sol";
import { IWracklineGate } from "../src/interfaces/IWracklineGate.sol";
import { MockCallbackProxy } from "./utils/OmniHarness.sol";
import { MockToken, ToggleToken } from "./mocks/Tokens.sol";

/// @notice Drives the gate with random sequences of commit, route (including duplicates and unmatched events),
///         release, reclaim, claim and time travel, with a token that can start failing mid-run.
contract GateHandler is Test {
    uint256 internal constant ORIGIN_CHAIN = 11_155_111;
    address internal constant EMITTER = address(0xE111);
    address internal constant WATCH = address(0xA7C4);

    WracklineGate public gate;
    MockCallbackProxy public proxy;
    ToggleToken public token;

    address[3] public sponsors = [address(0x5001), address(0x5002), address(0x5003)];
    address[3] public beneficiaries = [address(0xB001), address(0xB002), address(0xB003)];
    bytes32[] public keys;
    bytes32[] public ids;
    uint256 public nextKey;

    // Ghost accounting. Everything the gate should be holding, rebuilt independently from the actions taken.
    uint256 public totalCommitted;
    uint256 public totalPaidDirect;
    uint256 public totalReclaimed;
    uint256 public totalClaimed;
    uint256 public totalEscrowedCredit;
    uint256 public releaseCount;

    constructor(WracklineGate gate_, MockCallbackProxy proxy_, ToggleToken token_) {
        gate = gate_;
        proxy = proxy_;
        token = token_;
        for (uint256 i; i < sponsors.length; ++i) {
            token.mint(sponsors[i], 1e15);
            vm.prank(sponsors[i]);
            token.approve(address(gate), type(uint256).max);
        }
    }

    function keyCount() external view returns (uint256) {
        return keys.length;
    }

    function commit(uint8 s, uint8 b, uint64 amount, uint64 minOrigin) external {
        amount = uint64(bound(amount, 1, 1e9));
        address sponsor = sponsors[s % 3];
        bytes32 key = keccak256(abi.encode("k", nextKey++));
        vm.prank(sponsor);
        bytes32 id = gate.commit(
            WracklineGate.CommitParams({
                originChainId: ORIGIN_CHAIN,
                originContract: EMITTER,
                key: key,
                beneficiary: beneficiaries[b % 3],
                token: address(token),
                amount: amount,
                minOriginAmount: uint128(minOrigin),
                reclaimAfter: uint64(block.timestamp + 1 hours),
                requiredTopic0: 0
            })
        );
        keys.push(key);
        ids.push(id);
        totalCommitted += amount;
    }

    function route(uint8 which, uint64 originAmount, uint8 txSeed) external {
        if (keys.length == 0) return;
        bytes32 key = keys[which % keys.length];
        // Few distinct tx hashes, so duplicates and replays happen often.
        bytes memory payload = abi.encodeCall(
            IWracklineGate.route,
            (address(0), ORIGIN_CHAIN, EMITTER, key, uint256(1), uint256(originAmount), uint256(txSeed % 4), 1)
        );
        proxy.execute(address(gate), payload, 400_000, WATCH);
    }

    /// @dev Release any commitment against any of the few event ids; most attempts revert, which is the point.
    function release(uint8 which, uint8 txSeed, bool failTransfer) external {
        if (ids.length == 0) return;
        bytes32 id = ids[which % ids.length];
        token.setFailing(failTransfer);
        WracklineGate.Commitment memory before_ = gate.commitmentOf(id);
        uint256 balBefore = token.balanceOf(before_.beneficiary);
        try gate.release(id, gate.eventIdOf(ORIGIN_CHAIN, EMITTER, uint256(txSeed % 4), 1)) { } catch { }
        WracklineGate.Commitment memory after_ = gate.commitmentOf(id);
        if (before_.status == WracklineGate.Status.Funded && after_.status == WracklineGate.Status.Released) {
            ++releaseCount;
            uint256 paid = token.balanceOf(before_.beneficiary) - balBefore;
            if (paid == before_.amount) totalPaidDirect += before_.amount;
            else totalEscrowedCredit += before_.amount;
        }
    }

    function reclaim(uint8 which, uint32 warp) external {
        if (keys.length == 0) return;
        vm.warp(block.timestamp + bound(warp, 0, 3 hours));
        bytes32 id = ids[which % ids.length];
        WracklineGate.Commitment memory c = gate.commitmentOf(id);
        token.setFailing(false);
        vm.prank(c.sponsor);
        try gate.reclaim(id) {
            totalReclaimed += c.amount;
        } catch { }
    }

    function claim(uint8 b) external {
        address ben = beneficiaries[b % 3];
        token.setFailing(false);
        uint256 owed = gate.escrowed(ben, address(token));
        vm.prank(ben);
        try gate.claim(address(token)) {
            totalClaimed += owed;
        } catch { }
    }
}

/// @notice Conservation: whatever order things happen in, the gate's token balance equals what it still owes.
contract InvariantsTest is Test {
    WracklineGate internal gate;
    MockCallbackProxy internal proxy;
    ToggleToken internal token;
    GateHandler internal handler;

    function setUp() public {
        proxy = new MockCallbackProxy();
        gate = new WracklineGate(IPayable(payable(address(proxy))), address(0xA7C4), 1 hours);
        token = new ToggleToken();
        handler = new GateHandler(gate, proxy, token);

        targetContract(address(handler));
        bytes4[] memory sels = new bytes4[](5);
        sels[0] = GateHandler.commit.selector;
        sels[1] = GateHandler.route.selector;
        sels[2] = GateHandler.reclaim.selector;
        sels[3] = GateHandler.claim.selector;
        sels[4] = GateHandler.release.selector;
        targetSelector(FuzzSelector({ addr: address(handler), selectors: sels }));
    }

    /// @dev Sum what the gate owes: every still-Funded commitment, plus every unclaimed escrow credit.
    function _owed() internal view returns (uint256 funded, uint256 escrow) {
        uint256 n = handler.keyCount();
        for (uint256 i; i < n; ++i) {
            bytes32 id = handler.ids(i);
            WracklineGate.Commitment memory c = gate.commitmentOf(id);
            if (c.status == WracklineGate.Status.Funded) funded += c.amount;
        }
        for (uint256 j; j < 3; ++j) {
            escrow += gate.escrowed(handler.beneficiaries(j), address(token));
        }
    }

    /// @notice I9. The gate holds exactly what it owes: funded commitments plus unclaimed escrow. No more (nothing
    ///         stranded), no less (nothing promised that it cannot pay).
    function invariant_gateBalanceEqualsWhatItOwes() public view {
        (uint256 funded, uint256 escrow) = _owed();
        assertEq(token.balanceOf(address(gate)), funded + escrow, "gate balance != funded commitments + escrow");
    }

    /// @notice Independent bookkeeping agrees with the contract's own accounting.
    function invariant_ghostLedgerBalances() public view {
        uint256 outflow = handler.totalPaidDirect() + handler.totalReclaimed() + handler.totalClaimed();
        uint256 held = handler.totalCommitted() - outflow;
        assertEq(token.balanceOf(address(gate)), held, "committed minus everything paid out must equal the balance");
    }

    /// @notice Every commitment is paid at most once: releases never exceed commitments made.
    function invariant_neverMoreReleasesThanCommitments() public view {
        assertLe(handler.releaseCount(), handler.keyCount());
    }
}
