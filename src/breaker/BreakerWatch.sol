// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { AbstractReactive } from "@reactive/src/base/AbstractReactive.sol";
import { IBreakerReceiver } from "./IBreakerReceiver.sol";
import { BreakerEvents } from "./BreakerEvents.sol";

/// @title BreakerWatch
/// @notice Reactive contract (Reactive Lasna). It watches one `GuardianController` for `BreakerTripped` and, for each
///         configured destination chain, requests a callback that freezes the same scope on that chain's
///         `BreakerReceiver`. One decision fans out to every destination.
///
/// @dev Like WracklineWatch:
///      - `react()` never reverts. A revert is caught and billed with no reason. A miss is an event.
///      - `seen` increments before any work, so "no decision arrived" differs from "arrived and was skipped".
///      - A contract in debt receives nothing, silently. For a breaker that means a decision that never freezes, so
///        keep it funded and watch `SYSTEM.debt(address(this))`. This is the Run E failure, and it matters most here.
///      Unlike WracklineWatch it decodes no amount: the scope is topic1 and that is all a freeze needs.
contract BreakerWatch is AbstractReactive {
    struct Destination {
        uint256 chainId;
        IBreakerReceiver receiver;
    }

    error InvalidConfig();
    error NotOwner(address caller);
    error DestinationsAlreadySet();
    error DestinationsNotSet();
    error AlreadyPaused();
    error NotPaused();

    /// @notice One per decision delivered, before any filtering.
    event Seen(uint256 indexed count, bytes32 indexed scope, uint256 originChainId, uint256 originTxHash);
    /// @notice A freeze callback was requested for one destination. A request, not a confirmed freeze.
    event FreezeRequested(
        uint256 indexed count, bytes32 indexed scope, uint256 indexed destinationChainId, address receiver
    );
    event Skipped(uint256 originChainId, address emitter, uint256 topic0);
    event DestinationsSet(uint256 count);
    event SubscriptionsChanged(bool active);

    uint64 public constant MIN_CALLBACK_GAS = 100_000;
    uint256 public constant MAX_DESTINATIONS = 8;

    address public immutable OWNER;
    uint256 public immutable ORIGIN_CHAIN_ID;
    address public immutable CONTROLLER;
    uint64 public immutable CALLBACK_GAS_LIMIT;

    Destination[] private _destinations;
    /// @notice True once the destinations are set. Set-once, like the watch/gate binding in Wrackline, so that the
    ///         deploy cycle (watch needs receivers, receivers need the watch) can be broken: deploy the watch, deploy
    ///         the receivers trusting it, then call setDestinations here.
    bool public destinationsSet;
    /// @notice False after `pause()`: the subscription is removed and queued logs are skipped.
    bool public active;

    uint256 public seen;
    uint256 public requested;
    uint256 public skipped;

    /// @param originChainId Chain the GuardianController is on.
    /// @param controller The GuardianController address. Pinned, never a wildcard.
    /// @param callbackGasLimit Gas to request per freeze callback, at least MIN_CALLBACK_GAS.
    /// @dev Subscribing needs only the origin and the controller, so it happens here. Destinations are set once after
    ///      the receivers exist. Until then a decision is counted and skipped as `DestinationsNotSet`.
    constructor(uint256 originChainId, address controller, uint64 callbackGasLimit) payable {
        if (originChainId == 0 || controller == address(0) || callbackGasLimit < MIN_CALLBACK_GAS) {
            revert InvalidConfig();
        }

        OWNER = msg.sender;
        ORIGIN_CHAIN_ID = originChainId;
        CONTROLLER = controller;
        CALLBACK_GAS_LIMIT = callbackGasLimit;

        active = true;
        SYSTEM.subscribe(
            originChainId, controller, BreakerEvents.BREAKER_TRIPPED, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE
        );
    }

    modifier onlyOwner() {
        if (msg.sender != OWNER) revert NotOwner(msg.sender);
        _;
    }

    /// @notice Bind the destination receivers. Callable once, by the owner, after the receivers are deployed with this
    ///         contract as their immutable callback sender.
    function setDestinations(Destination[] calldata destinations) external onlyOwner {
        if (destinationsSet) revert DestinationsAlreadySet();
        if (destinations.length == 0 || destinations.length > MAX_DESTINATIONS) revert InvalidConfig();
        for (uint256 i = 0; i < destinations.length; ++i) {
            if (destinations[i].chainId == 0 || address(destinations[i].receiver) == address(0)) {
                revert InvalidConfig();
            }
            _destinations.push(destinations[i]);
        }
        destinationsSet = true;
        emit DestinationsSet(destinations.length);
    }

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external override onlySystem {
        uint256 count = ++seen;
        bytes32 scope = bytes32(log_.topic1);
        emit Seen(count, scope, log_.chainId, log_.txHash);

        // Pin chain, emitter and topic0. A lookalike controller or a different event cannot trip the breaker.
        if (
            !active || !destinationsSet || log_.chainId != ORIGIN_CHAIN_ID || log_.contractAddress != CONTROLLER
                || log_.topic0 != BreakerEvents.BREAKER_TRIPPED
        ) {
            ++skipped;
            emit Skipped(log_.chainId, log_.contractAddress, log_.topic0);
            return;
        }

        uint256 n = _destinations.length;
        for (uint256 i = 0; i < n; ++i) {
            Destination storage d = _destinations[i];
            // Slot 0 is reserved: Reactive Network overwrites it with this contract's address for authentication.
            bytes memory payload = abi.encodeCall(
                IBreakerReceiver.trip, (address(0), scope, log_.chainId, log_.contractAddress, log_.txHash)
            );
            // forge-lint: disable-next-line(calls-loop)
            SYSTEM.requestCallbackV_1_0(
                ISystemContract.CallbackConfiguration_V_1_0({
                    chainId: d.chainId, recipient: address(d.receiver), gasLimit: CALLBACK_GAS_LIMIT, payload: payload
                })
            );
            uint256 r = ++requested;
            emit FreezeRequested(r, scope, d.chainId, address(d.receiver));
        }
    }

    /// @notice Stop receiving decisions, for a planned wind-down (audit C-16). While paused NOTHING trips the breaker
    ///         through this watch, so pause only when the breaker is being retired or replaced.
    function pause() external onlyOwner {
        if (!active) revert AlreadyPaused();
        _setActive(false);
    }

    /// @notice Settle any debt, then resubscribe.
    function resume() external onlyOwner {
        if (active) revert NotPaused();
        _coverDebt();
        _setActive(true);
    }

    function _setActive(bool on) private {
        active = on;
        // subscribe and unsubscribe share one argument list; unsubscribe only removes an exact match.
        bytes memory call_ = abi.encodeWithSelector(
            on ? SYSTEM.subscribe.selector : SYSTEM.unsubscribe.selector,
            ORIGIN_CHAIN_ID,
            CONTROLLER,
            BreakerEvents.BREAKER_TRIPPED,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE,
            REACTIVE_IGNORE
        );
        (bool ok,) = address(SYSTEM).call(call_);
        if (!ok) revert InvalidConfig();
        emit SubscriptionsChanged(on);
    }

    function coverDebt() external {
        _coverDebt();
    }

    function destinationCount() external view returns (uint256) {
        return _destinations.length;
    }

    function destinationAt(uint256 index_) external view returns (Destination memory) {
        return _destinations[index_];
    }
}
