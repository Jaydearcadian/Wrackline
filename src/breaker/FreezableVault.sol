// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IBreakerReceiver } from "./IBreakerReceiver.sol";
import { Guardable } from "./Guardable.sol";
import { IERC20Minimal } from "../interfaces/IERC20Minimal.sol";

/// @title FreezableVault
/// @notice A minimal example of a contract that OPTS IN to the breaker. Deposits are always allowed; withdrawals stop
///         the instant the breaker trips the vault's scope (or GLOBAL). It exists to demonstrate the pattern and to be
///         the target in the live breaker run. Testnet, unaudited, not a product.
///
/// @dev The deliberate choices mirror the honest story of the breaker:
///      - Only the dangerous direction is guarded. `deposit` stays open while frozen, so a freeze traps nothing that
///        was not already here; `withdraw` is blocked. Guard the functions that move value out, not reads or inflows.
///      - The guard is a pull from the on-chain breaker, so freezing is instant and needs no call to this contract.
contract FreezableVault is Guardable {
    mapping(address => uint256) public balanceOf;

    error ZeroAmount();
    error InsufficientBalance();
    error TransferFailed();
    error ZeroAddress();
    error Reentrancy();

    event Deposited(address indexed account, address indexed token, uint256 amount);
    event Withdrawn(address indexed account, address indexed token, uint256 amount);

    /// @notice The single token this example vault holds, for simplicity.
    address public immutable TOKEN;

    uint256 private _lock = 1;

    constructor(IBreakerReceiver breaker_, bytes32 scope_, address token_) Guardable(breaker_, scope_) {
        if (token_.code.length == 0) revert ZeroAddress();
        TOKEN = token_;
    }

    /// @dev `deposit` credits a measured balance delta, so a token with a pre-transfer hook (ERC-777 style) could
    ///      re-enter it and be credited twice (audit C-08). One lock covers both entry points.
    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    /// @notice Always allowed, even while frozen: a freeze should never trap new value that could have stayed out.
    function deposit(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 before = IERC20Minimal(TOKEN).balanceOf(address(this));
        if (!_safeTransferFrom(TOKEN, msg.sender, address(this), amount)) revert TransferFailed();
        uint256 received = IERC20Minimal(TOKEN).balanceOf(address(this)) - before;
        balanceOf[msg.sender] += received;
        emit Deposited(msg.sender, TOKEN, received);
    }

    /// @notice Blocked the moment the breaker freezes this scope. This is the point of the whole system.
    function withdraw(uint256 amount) external whenNotFrozen nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[msg.sender] < amount) revert InsufficientBalance();
        balanceOf[msg.sender] -= amount;
        if (!_safeTransfer(TOKEN, msg.sender, amount)) revert TransferFailed();
        emit Withdrawn(msg.sender, TOKEN, amount);
    }

    function _safeTransfer(address token, address to, uint256 amount) private returns (bool) {
        (bool ok, bytes memory ret) = token.call(abi.encodeCall(IERC20Minimal.transfer, (to, amount)));
        return ok && (ret.length == 0 || (ret.length >= 32 && abi.decode(ret, (bool))));
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) private returns (bool) {
        (bool ok, bytes memory ret) = token.call(abi.encodeCall(IERC20Minimal.transferFrom, (from, to, amount)));
        return ok && (ret.length == 0 || (ret.length >= 32 && abi.decode(ret, (bool))));
    }
}
