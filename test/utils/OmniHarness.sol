// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";
import { IPayable } from "@reactive/src/interfaces/IPayable.sol";

/// @notice Omni-era stand-in for the Reactive system contract, placed at 0x8888... with `vm.etch`.
/// @dev `reactive-test-lib` only simulates the deprecated `Callback` event, so it cannot observe
///      `requestCallbackV_1_0`. This mock records both subscriptions and callback requests.
///      It models the documented behaviour that matters to Wrackline and nothing else.
contract MockSystem {
    struct Sub {
        address subscriber;
        uint256 chainId;
        address emitter;
        uint256 topic0;
        uint256 topic1;
        uint256 topic2;
        uint256 topic3;
    }

    struct Request {
        address requester;
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
        bool delivered;
    }

    Sub[] public subs;
    Request[] internal _requests;
    mapping(address => uint256) public debt;

    function subscribe(uint256 c, address e, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        subs.push(Sub(msg.sender, c, e, t0, t1, t2, t3));
    }

    /// @dev Matches the six criteria exactly. A non-matching call is a silent no-op, as on the real network.
    function unsubscribe(uint256 c, address e, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        for (uint256 i = 0; i < subs.length; ++i) {
            Sub memory s = subs[i];
            if (
                s.subscriber == msg.sender && s.chainId == c && s.emitter == e && s.topic0 == t0 && s.topic1 == t1
                    && s.topic2 == t2 && s.topic3 == t3
            ) {
                subs[i] = subs[subs.length - 1];
                subs.pop();
                return;
            }
        }
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory cfg) external {
        _requests.push(Request(msg.sender, cfg.chainId, cfg.recipient, cfg.gasLimit, cfg.payload, false));
    }

    function subCount() external view returns (uint256) {
        return subs.length;
    }

    function requestCount() external view returns (uint256) {
        return _requests.length;
    }

    function requestAt(uint256 i) external view returns (Request memory) {
        return _requests[i];
    }

    function markDelivered(uint256 i) external {
        _requests[i].delivered = true;
    }

    function setDebt(address who, uint256 amount) external {
        debt[who] = amount;
    }

    receive() external payable { }
}

/// @notice Destination-chain callback proxy stand-in. Injects the requester into the first argument slot exactly as
///         the network does, and ignores requests below the 100,000 gas minimum.
contract MockCallbackProxy {
    mapping(address => uint256) public debt;

    function setDebt(address who, uint256 amount) external {
        debt[who] = amount;
    }

    /// @return delivered False when the request was dropped before reaching the target (gas below minimum, target in
    ///         debt, or target has no code). `ok` is the target call result.
    function execute(address target, bytes memory payload, uint64 gasLimit, address rvmId)
        external
        returns (bool delivered, bool ok, bytes memory ret)
    {
        if (gasLimit < 100_000) return (false, false, "");
        if (debt[target] != 0) return (false, false, "");
        if (target.code.length == 0) return (false, false, "");

        // Overwrite the first 160 bits of the first argument word, whatever the payload held there.
        assembly {
            mstore(add(payload, 36), rvmId)
        }
        (ok, ret) = target.call{ gas: gasLimit }(payload);
        return (true, ok, ret);
    }

    receive() external payable { }
}

/// @notice Base test: one reactive chain mock, one destination proxy mock, helpers to build logs and run callbacks.
abstract contract OmniTest is Test {
    address internal constant SYSTEM_ADDR = 0x8888888888888888888888888888888888888888;

    uint256 internal constant SEPOLIA = 11_155_111;
    uint256 internal constant BASE_SEPOLIA = 84_532;
    uint256 internal constant LASNA = 5_318_007;

    MockSystem internal system;
    MockCallbackProxy internal proxy;

    function setUp() public virtual {
        MockSystem impl = new MockSystem();
        vm.etch(SYSTEM_ADDR, address(impl).code);
        system = MockSystem(payable(SYSTEM_ADDR));
        proxy = new MockCallbackProxy();
    }

    /// @notice Deliver a log to a reactive contract the way the network does: a call from the system contract.
    function deliver(address reactive, IReactive.LogRecord memory log_) internal {
        vm.prank(SYSTEM_ADDR);
        IReactive(payable(reactive)).react(log_);
    }

    /// @notice Run every undelivered callback request through the destination proxy. Returns how many were handled.
    function pump() internal returns (uint256 handled) {
        uint256 n = system.requestCount();
        for (uint256 i = 0; i < n; ++i) {
            MockSystem.Request memory r = system.requestAt(i);
            if (r.delivered) continue;
            system.markDelivered(i);
            proxy.execute(r.recipient, r.payload, r.gasLimit, r.requester);
            ++handled;
        }
    }

    function blank(uint256 chainId, address emitter, uint256 topic0)
        internal
        pure
        returns (IReactive.LogRecord memory l)
    {
        l.chainId = chainId;
        l.contractAddress = emitter;
        l.topic0 = topic0;
    }
}
