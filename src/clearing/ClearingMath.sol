// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title ClearingMath  (EXPERIMENT)
/// @notice The heart of multilateral netting: turn a set of gross obligations (debtor owes creditor `amount`) into the
///         smallest set of payments that leaves every participant's net position settled. If A owes B 100, B owes C 80
///         and C owes A 60, the gross is 240 but the net is just A->B 20 and A->C 20: 40 moved instead of 240.
///
/// @dev Pure and self-contained so it can be exercised exhaustively off-chain. The engine calls this through an
///      external self-call inside `react()`, so any revert here (too many participants, an amount that does not fit
///      int256, an overflowing sum) marks the epoch failed instead of reverting `react()`. Bounded by the caller (the
///      ledger caps participants and obligations) because this loops.
library ClearingMath {
    struct Obligation {
        address debtor;
        address creditor;
        uint256 amount;
    }

    struct Payment {
        address from;
        address to;
        uint256 amount;
    }

    error TooManyParticipants();
    /// @notice An amount does not fit in int256. The ledger caps amounts at uint128, so this is defence in depth.
    error AmountTooLarge();

    /// @param maxParticipants Hard cap the caller enforces, so the arrays here are bounded.
    /// @return participants The distinct addresses involved.
    /// @return net Signed net position per participant, in the same order. Positive = owed to them, negative = they owe.
    function netPositions(Obligation[] memory obligations, uint256 maxParticipants)
        internal
        pure
        returns (address[] memory participants, int256[] memory net)
    {
        address[] memory tmp = new address[](maxParticipants);
        int256[] memory tmpNet = new int256[](maxParticipants);
        uint256 count;

        for (uint256 i = 0; i < obligations.length; ++i) {
            Obligation memory o = obligations[i];
            uint256 di = _indexOf(tmp, count, o.debtor);
            if (di == type(uint256).max) {
                if (count == maxParticipants) revert TooManyParticipants();
                tmp[count] = o.debtor;
                di = count++;
            }
            uint256 ci = _indexOf(tmp, count, o.creditor);
            if (ci == type(uint256).max) {
                if (count == maxParticipants) revert TooManyParticipants();
                tmp[count] = o.creditor;
                ci = count++;
            }
            // A debtor's net falls by what they owe; a creditor's rises by what they are owed. The cast is checked:
            // a plain int256(x) reinterprets the bits, so 2^256 - X would become -X (audit C-01). The sums are
            // checked arithmetic, so a set of huge amounts reverts instead of wrapping.
            if (o.amount > uint256(type(int256).max)) revert AmountTooLarge();
            int256 a = int256(o.amount);
            tmpNet[di] -= a;
            tmpNet[ci] += a;
        }

        participants = new address[](count);
        net = new int256[](count);
        for (uint256 i = 0; i < count; ++i) {
            participants[i] = tmp[i];
            net[i] = tmpNet[i];
        }
    }

    /// @notice The minimal payment set. Greedy largest-payer-to-largest-receiver, which yields at most
    ///         (participants - 1) payments and never more total value than the gross.
    function clear(Obligation[] memory obligations, uint256 maxParticipants)
        internal
        pure
        returns (Payment[] memory payments)
    {
        (address[] memory participants, int256[] memory net) = netPositions(obligations, maxParticipants);
        uint256 n = participants.length;

        // At most n-1 payments are ever needed. Over-allocate and trim.
        Payment[] memory buf = new Payment[](n == 0 ? 0 : n - 1);
        uint256 p;

        // Work on a mutable copy of net.
        int256[] memory bal = new int256[](n);
        for (uint256 i = 0; i < n; ++i) {
            bal[i] = net[i];
        }

        while (true) {
            (uint256 payer, uint256 receiver) = _extremes(bal);
            if (payer == type(uint256).max || receiver == type(uint256).max) break;
            int256 owe = -bal[payer]; // positive
            int256 due = bal[receiver]; // positive
            int256 pay = owe < due ? owe : due;
            if (pay == 0) break;
            buf[p++] = Payment({ from: participants[payer], to: participants[receiver], amount: uint256(pay) });
            bal[payer] += pay;
            bal[receiver] -= pay;
        }

        payments = new Payment[](p);
        for (uint256 i = 0; i < p; ++i) {
            payments[i] = buf[i];
        }
    }

    function _indexOf(address[] memory arr, uint256 len, address a) private pure returns (uint256) {
        for (uint256 i = 0; i < len; ++i) {
            if (arr[i] == a) return i;
        }
        return type(uint256).max;
    }

    /// @return payer Index of the most-negative balance, or max if none is negative.
    /// @return receiver Index of the most-positive balance, or max if none is positive.
    function _extremes(int256[] memory bal) private pure returns (uint256 payer, uint256 receiver) {
        payer = type(uint256).max;
        receiver = type(uint256).max;
        int256 lowest;
        int256 highest;
        for (uint256 i = 0; i < bal.length; ++i) {
            if (bal[i] < lowest) {
                lowest = bal[i];
                payer = i;
            }
            if (bal[i] > highest) {
                highest = bal[i];
                receiver = i;
            }
        }
    }
}
