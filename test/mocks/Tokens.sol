// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice Well-behaved six-decimal token, shaped like Talos' TestUsdc.
contract MockToken {
    string public name = "Mock USDC";
    uint8 public decimals = 6;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        totalSupply += amount;
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external virtual returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external virtual returns (bool) {
        uint256 a = allowance[from][msg.sender];
        require(a >= amount, "allowance");
        allowance[from][msg.sender] = a - amount;
        _move(from, to, amount);
        return true;
    }

    function _move(address from, address to, uint256 amount) internal virtual {
        require(balanceOf[from] >= amount, "balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}

/// @notice USDT-style: `transfer` and `transferFrom` return nothing.
contract NoReturnToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external {
        allowance[msg.sender][spender] = amount;
    }

    function transfer(address to, uint256 amount) external {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
    }

    function transferFrom(address from, address to, uint256 amount) external {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}

/// @notice Funds in, nothing out: `transfer` returns false.
contract ReturnsFalseOnTransferToken is MockToken {
    function transfer(address, uint256) external pure override returns (bool) {
        return false;
    }
}

/// @notice `transfer` reverts.
contract RevertingTransferToken is MockToken {
    function transfer(address, uint256) external pure override returns (bool) {
        revert("nope");
    }
}

/// @notice `transfer` consumes all forwarded gas. Models a heavy or hostile token.
contract GasBurnToken is MockToken {
    function transfer(address, uint256) external pure override returns (bool) {
        while (true) { }
        return true;
    }
}

/// @notice `transfer` returns a huge payload. Models a return bomb aimed at the caller's gas.
contract ReturnBombToken is MockToken {
    function transfer(address, uint256) external pure override returns (bool) {
        assembly {
            // True as the first word, then ~512 KiB of zeros.
            mstore(0, 1)
            return(0, 0x80000)
        }
    }
}

/// @notice Takes a 1% fee on every move, so the receiver gets less than it asked for.
contract FeeOnTransferToken is MockToken {
    function _move(address from, address to, uint256 amount) internal override {
        require(balanceOf[from] >= amount, "balance");
        uint256 fee = amount / 100;
        balanceOf[from] -= amount;
        balanceOf[to] += amount - fee;
    }
}

/// @notice On `transfer`, calls back into a target. Used to prove the gate's reentrancy guard.
contract ReentrantToken is MockToken {
    address public target;
    bytes public attack;
    bool public attacked;
    bool public attackSucceeded;
    bytes public attackReturn;

    function arm(address target_, bytes calldata attack_) external {
        target = target_;
        attack = attack_;
    }

    function transfer(address to, uint256 amount) external override returns (bool) {
        if (target != address(0) && !attacked) {
            attacked = true;
            (bool ok, bytes memory ret) = target.call(attack);
            attackSucceeded = ok;
            attackReturn = ret;
        }
        _move(msg.sender, to, amount);
        return true;
    }
}

/// @notice Token whose `transfer` can be switched to fail, to test the escrow-then-claim path.
contract ToggleToken is MockToken {
    bool public failing;

    function setFailing(bool f) external {
        failing = f;
    }

    function transfer(address to, uint256 amount) external override returns (bool) {
        if (failing) return false;
        _move(msg.sender, to, amount);
        return true;
    }
}
