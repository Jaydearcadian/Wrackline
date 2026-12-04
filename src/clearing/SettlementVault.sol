// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { AbstractCallback } from "@reactive/src/base/AbstractCallback.sol";
import { ISettlementVault } from "./ISettlementVault.sol";
import { IERC20Minimal } from "../interfaces/IERC20Minimal.sol";

/// @title SettlementVault  (EXPERIMENT)
/// @notice One per chain. Participants deposit the ledger's token. When the clearing engine delivers a cleared epoch's
///         net payments, the vault moves balances INTERNALLY (a payer's credited balance to a receiver's). Receivers
///         withdraw when they choose. Internal moves cannot fail the callback the way an external token transfer can.
///
/// @dev Honest limits, enforced:
///      - A net payer who has not deposited enough is a recorded `Shortfall`, not a revert. A reverting callback is
///        billed and leaves no reason; a stored shortfall can be retried locally once the payer funds, with no engine
///        or cross-chain step. The matching receiver credit is reduced by the unpaid part, so the vault never credits
///        value it did not move.
///      - An epoch settles once. A redelivered callback is ignored.
///      - Authority is two immutables: the callback proxy and the one engine allowed to drive settlement.
contract SettlementVault is AbstractCallback, ISettlementVault {
    IERC20Minimal public immutable TOKEN;

    mapping(address => uint256) public balanceOf;
    mapping(uint256 => bool) public settled;
    /// @notice Unpaid net obligation recorded when a payer was short at settlement time, keyed by the exact
    ///         (epoch, payer, receiver) so a retry can only ever move funds to the receiver the engine named.
    mapping(uint256 => mapping(address => mapping(address => uint256))) public shortfall;

    error ZeroAmount();
    error InsufficientBalance();
    error TokenCallFailed();
    error ZeroAddress();
    error LengthMismatch();
    error NoShortfall();

    event Deposited(address indexed account, uint256 amount);
    event Withdrawn(address indexed account, uint256 amount);
    event Settled(uint256 indexed epoch, uint256 payments, uint256 shortfalls);
    event Netted(uint256 indexed epoch, address indexed from, address indexed to, uint256 amount);
    event Shortfall(uint256 indexed epoch, address indexed from, address indexed to, uint256 shortBy);
    event AlreadySettled(uint256 indexed epoch);
    event ShortfallCovered(uint256 indexed epoch, address indexed from, address indexed to, uint256 amount);

    constructor(IPayable callbackProxy_, address engine_, IERC20Minimal token_)
        payable
        AbstractCallback(callbackProxy_, engine_)
    {
        if (address(callbackProxy_) == address(0) || engine_ == address(0) || address(token_) == address(0)) {
            revert ZeroAddress();
        }
        TOKEN = token_;
    }

    function deposit(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        uint256 before = TOKEN.balanceOf(address(this));
        if (!TOKEN.transferFrom(msg.sender, address(this), amount)) revert TokenCallFailed();
        uint256 received = TOKEN.balanceOf(address(this)) - before;
        balanceOf[msg.sender] += received;
        emit Deposited(msg.sender, received);
    }

    function withdraw(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[msg.sender] < amount) revert InsufficientBalance();
        balanceOf[msg.sender] -= amount;
        if (!TOKEN.transfer(msg.sender, amount)) revert TokenCallFailed();
        emit Withdrawn(msg.sender, amount);
    }

    /// @inheritdoc ISettlementVault
    /// @dev Two guards: the proxy, and the one engine. Never reverts on a business miss (billing). A payer short of
    ///      funds is recorded and the receiver is credited only for what actually moved.
    function applyNetting(
        address rvmId_,
        uint256 epoch,
        address[] calldata from,
        address[] calldata to,
        uint256[] calldata amount
    ) external override onlyServiceProvider onlyCallbackSender(rvmId_) {
        if (from.length != to.length || from.length != amount.length) revert LengthMismatch();
        if (settled[epoch]) {
            emit AlreadySettled(epoch);
            return;
        }
        settled[epoch] = true;

        uint256 shortfalls;
        for (uint256 i = 0; i < from.length; ++i) {
            uint256 bal = balanceOf[from[i]];
            uint256 pay = amount[i] <= bal ? amount[i] : bal;
            if (pay > 0) {
                balanceOf[from[i]] = bal - pay;
                balanceOf[to[i]] += pay;
                emit Netted(epoch, from[i], to[i], pay);
            }
            if (pay < amount[i]) {
                uint256 shortBy = amount[i] - pay;
                shortfall[epoch][from[i]][to[i]] += shortBy;
                ++shortfalls;
                emit Shortfall(epoch, from[i], to[i], shortBy);
            }
        }
        emit Settled(epoch, from.length, shortfalls);
    }

    /// @notice Retry a recorded shortfall once the payer has deposited. Anyone can call it; it only moves the payer's
    ///         own funds to the receiver. Local, no engine involved.
    function coverShortfall(uint256 epoch, address from, address to, uint256 amount) external {
        uint256 owed = shortfall[epoch][from][to];
        if (owed == 0 || amount == 0 || amount > owed) revert NoShortfall();
        if (balanceOf[from] < amount) revert InsufficientBalance();
        shortfall[epoch][from][to] = owed - amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit ShortfallCovered(epoch, from, to, amount);
    }

    function coverDebt() external {
        _coverDebt();
    }
}
