// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { ClearingMath } from "../../src/clearing/ClearingMath.sol";

/// @notice The netting invariants, which are the acceptance criteria for clearing. Exercised on fixed cases and fuzzed.
contract ClearingMathTest is Test {
    uint256 internal constant MAX = 8;

    function _ob(address d, address c, uint256 a) internal pure returns (ClearingMath.Obligation memory) {
        return ClearingMath.Obligation(d, c, a);
    }

    address internal A = address(0xA);
    address internal B = address(0xB);
    address internal C = address(0xC);

    /// @notice The canonical ring: A->B 100, B->C 80, C->A 60. Gross 240, net is A owes 40 (20 to B, 20 to C).
    function test_ringNetsToForty() public view {
        ClearingMath.Obligation[] memory o = new ClearingMath.Obligation[](3);
        o[0] = _ob(A, B, 100);
        o[1] = _ob(B, C, 80);
        o[2] = _ob(C, A, 60);
        ClearingMath.Payment[] memory p = ClearingMath.clear(o, MAX);

        uint256 total;
        for (uint256 i; i < p.length; ++i) {
            total += p[i].amount;
            assertEq(p[i].from, A, "only A is a net payer");
        }
        assertEq(total, 40, "40 moved, not 240");
        assertLe(p.length, 2);
        _assertFullyCleared(o, p);
    }

    function test_bilateralOffset() public view {
        // A owes B 100, B owes A 60 -> A pays B 40, one payment.
        ClearingMath.Obligation[] memory o = new ClearingMath.Obligation[](2);
        o[0] = _ob(A, B, 100);
        o[1] = _ob(B, A, 60);
        ClearingMath.Payment[] memory p = ClearingMath.clear(o, MAX);
        assertEq(p.length, 1);
        assertEq(p[0].from, A);
        assertEq(p[0].to, B);
        assertEq(p[0].amount, 40);
    }

    function test_fullyOffsettingRingMovesNothing() public view {
        // A->B 50, B->C 50, C->A 50: everyone net zero, no payments.
        ClearingMath.Obligation[] memory o = new ClearingMath.Obligation[](3);
        o[0] = _ob(A, B, 50);
        o[1] = _ob(B, C, 50);
        o[2] = _ob(C, A, 50);
        ClearingMath.Payment[] memory p = ClearingMath.clear(o, MAX);
        assertEq(p.length, 0, "a balanced ring clears with no payment at all");
    }

    function test_atMostNMinusOnePayments() public view {
        // Star: A owes B, C, D each 30. Net: A -90, B/C/D +30. Needs 3 payments (n-1 = 3).
        address D = address(0xD);
        ClearingMath.Obligation[] memory o = new ClearingMath.Obligation[](3);
        o[0] = _ob(A, B, 30);
        o[1] = _ob(A, C, 30);
        o[2] = _ob(A, D, 30);
        ClearingMath.Payment[] memory p = ClearingMath.clear(o, MAX);
        assertEq(p.length, 3);
        _assertFullyCleared(o, p);
    }

    function clearExternal(ClearingMath.Obligation[] memory o, uint256 cap) external pure returns (uint256) {
        return ClearingMath.clear(o, cap).length;
    }

    function test_revertsOverParticipantCap() public {
        ClearingMath.Obligation[] memory o = new ClearingMath.Obligation[](1);
        o[0] = _ob(A, B, 1);
        vm.expectRevert(ClearingMath.TooManyParticipants.selector);
        this.clearExternal(o, 1); // 2 participants, cap 1
    }

    /// @notice Conservation, full clearing and no-inflation, over random obligation sets.
    function testFuzz_invariants(uint256 seed) public view {
        uint256 m = 1 + (seed % 8); // 1..8 obligations
        address[5] memory who = [address(0x1), address(0x2), address(0x3), address(0x4), address(0x5)];
        ClearingMath.Obligation[] memory o = new ClearingMath.Obligation[](m);
        uint256 gross;
        for (uint256 i; i < m; ++i) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            address d = who[seed % 5];
            address c = who[(seed >> 8) % 5];
            if (d == c) c = who[(seed % 5 + 1) % 5]; // avoid self-debt
            uint256 amt = 1 + (seed % 1_000_000);
            o[i] = _ob(d, c, amt);
            gross += amt;
        }

        ClearingMath.Payment[] memory p = ClearingMath.clear(o, MAX);

        // No inflation: total paid never exceeds gross.
        uint256 totalPaid;
        for (uint256 i; i < p.length; ++i) {
            totalPaid += p[i].amount;
            assertTrue(p[i].from != p[i].to, "no self-payment");
            assertGt(p[i].amount, 0, "no zero payment");
        }
        assertLe(totalPaid, gross, "netting never moves more than gross");

        _assertFullyCleared(o, p);
    }

    /// @dev Apply the payments to the gross net positions and assert everyone ends at exactly zero.
    function _assertFullyCleared(ClearingMath.Obligation[] memory o, ClearingMath.Payment[] memory p) internal view {
        (address[] memory parts, int256[] memory net) = ClearingMath.netPositions(o, MAX);
        // Sum of net positions is zero (conservation).
        int256 sum;
        for (uint256 i; i < net.length; ++i) {
            sum += net[i];
        }
        assertEq(sum, 0, "net positions sum to zero");

        // Applying each payment: payer's net rises, receiver's net falls. End state must be all zero.
        for (uint256 k; k < p.length; ++k) {
            net[_idx(parts, p[k].from)] += int256(p[k].amount);
            net[_idx(parts, p[k].to)] -= int256(p[k].amount);
        }
        for (uint256 i; i < net.length; ++i) {
            assertEq(net[i], 0, "every participant fully cleared after payments");
        }
    }

    function _idx(address[] memory arr, address a) internal pure returns (uint256) {
        for (uint256 i; i < arr.length; ++i) {
            if (arr[i] == a) return i;
        }
        revert("not found");
    }
}
