// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice The three ERC-20 methods Wrackline needs. Kept minimal so the gate has no external dependencies.
interface IERC20Minimal {
    function transfer(address to_, uint256 amount_) external returns (bool);
    function transferFrom(address from_, address to_, uint256 amount_) external returns (bool);
    function balanceOf(address account_) external view returns (uint256);
}
