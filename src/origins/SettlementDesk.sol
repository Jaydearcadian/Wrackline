// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IERC20Minimal } from "../interfaces/IERC20Minimal.sol";

/// @title SettlementDesk
/// @notice Wrackline's settlement origin on Ethereum Sepolia. A debtor settles an obligation by paying its creditor
///         through this contract, which emits `SettlementExecuted`. A Wrackline watch on Reactive Lasna hears that event
///         and proves it on Base Sepolia, where it releases any payout committed to the obligation.
///
///         The obligation id is derived from everything a payout committed to it relies on: the debtor, the creditor,
///         the token and a label, `obligationIdOf(debtor, creditor, token, label)`. Only that debtor can produce an
///         event with that id, and only by paying that creditor in that token, so a sponsor's `minOriginAmount` is in a
///         token the sponsor chose (audit O-01: an id of the debtor and label alone let a debtor settle in a token of its
///         own, paid to itself). Each id settles once.
contract SettlementDesk {
    /// @notice The origin event Wrackline watches. topic1 (the obligation id) is the key a payout commitment names.
    /// @dev LOG4. Data: token, amount (two static words; amount at byte offset 32).
    event SettlementExecuted(
        bytes32 indexed obligationId, address indexed debtor, address indexed creditor, address token, uint256 amount
    );

    /// @notice Settlement time of each obligation id (0 = not settled).
    mapping(bytes32 obligationId => uint256 settledAt) public settledAt;

    /// @notice Number of settlements executed.
    uint256 public settlements;

    error AlreadySettled(bytes32 obligationId);
    error InvalidSettlement();
    error TransferFailed();

    /// @notice The obligation id `debtor` settles by paying `creditor` in `token` under `label`, on this contract and
    ///         chain.
    function obligationIdOf(address debtor, address creditor, address token, bytes32 label) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), debtor, creditor, token, label));
    }

    /// @notice Pay `amount` of `token` to `creditor`, settling the sender's obligation `label`. The sender must have
    ///         approved this contract for `amount`. Exactly `amount` must arrive (fee-on-transfer tokens are refused).
    /// @return obligationId The id the event carries, `obligationIdOf(msg.sender, creditor, token, label)`.
    function settle(bytes32 label, address creditor, address token, uint256 amount)
        external
        returns (bytes32 obligationId)
    {
        if (amount == 0 || creditor == address(0) || creditor == msg.sender || token.code.length == 0) {
            revert InvalidSettlement();
        }
        obligationId = obligationIdOf(msg.sender, creditor, token, label);
        if (settledAt[obligationId] != 0) revert AlreadySettled(obligationId);
        settledAt[obligationId] = block.timestamp;
        unchecked {
            ++settlements;
        }

        uint256 before = IERC20Minimal(token).balanceOf(creditor);
        (bool ok, bytes memory ret) =
            token.call(abi.encodeCall(IERC20Minimal.transferFrom, (msg.sender, creditor, amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
        if (IERC20Minimal(token).balanceOf(creditor) - before != amount) revert TransferFailed();

        emit SettlementExecuted(obligationId, msg.sender, creditor, token, amount);
    }
}
