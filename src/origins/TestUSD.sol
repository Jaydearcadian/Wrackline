// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title TestUSD
/// @notice Wrackline's testnet dollar: a 6-decimal ERC-20 that anyone can mint, up to 10,000 per call. It pays every
///         Wrackline payout, guards the demo vaults and settles clearing epochs on Base Sepolia, and it is the
///         settlement token of the SettlementDesk origin on Ethereum Sepolia. It has no value and no owner.
contract TestUSD {
    string public constant name = "Wrackline Test USD";
    string public constant symbol = "tUSD";
    uint8 public constant decimals = 6;

    /// @notice Largest amount one `mint` call can create: 10,000 tUSD.
    uint256 public constant MAX_MINT = 10_000e6;

    uint256 public totalSupply;
    mapping(address account => uint256) public balanceOf;
    mapping(address owner => mapping(address spender => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    error MintTooLarge(uint256 amount, uint256 max);
    error InsufficientBalance(uint256 balance, uint256 needed);
    error InsufficientAllowance(uint256 allowance, uint256 needed);
    error ZeroAddress();

    /// @notice Create `amount` tUSD for `to`. Open to anyone: this is a test token.
    function mint(address to, uint256 amount) external {
        if (to == address(0)) revert ZeroAddress();
        if (amount > MAX_MINT) revert MintTooLarge(amount, MAX_MINT);
        totalSupply += amount;
        unchecked {
            balanceOf[to] += amount;
        }
        emit Transfer(address(0), to, amount);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            if (allowed < amount) revert InsufficientAllowance(allowed, amount);
            unchecked {
                allowance[from][msg.sender] = allowed - amount;
            }
        }
        _move(from, to, amount);
        return true;
    }

    function _move(address from, address to, uint256 amount) private {
        if (to == address(0)) revert ZeroAddress();
        uint256 bal = balanceOf[from];
        if (bal < amount) revert InsufficientBalance(bal, amount);
        unchecked {
            balanceOf[from] = bal - amount;
            balanceOf[to] += amount;
        }
        emit Transfer(from, to, amount);
    }
}
