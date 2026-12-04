// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { AbstractReactive } from "@reactive/src/base/AbstractReactive.sol";
import { IBreakerReceiver } from "./IBreakerReceiver.sol";

/// @title DetectionWatch  (EXPERIMENT)
/// @notice The automatic-trigger half of the circuit breaker. Instead of a human guardian deciding to freeze, this
///         reactive contract watches a metric event on an origin chain and trips the breaker itself when a rule is
///         breached. On breach it fans out the same authenticated freeze callback a `BreakerReceiver` expects, so the
///         receiver, `Guardable` and the rest are reused unchanged.
///
/// @dev This is the risky half, and the honesty boundaries are the point:
///      - Reactive subscriptions match EXACT values only. The threshold cannot live in the subscription, so it is
///        evaluated in `react()`. The subscription is to the event type; the rule is code.
///      - It cannot detect ABSENCE. A price that stops updating, a heartbeat that stops, a withdrawal that never
///        happens: none of these is an event, so none can trip this. Only events that occur are seen.
///      - It CONTAINS, it does not PREVENT. It reacts after the metric event is mined and delivered (seconds later), so
///        the triggering transaction itself already happened. What it stops is what comes next on the destination.
///      - A wrong threshold trips spuriously, and a spurious freeze is self-griefing. Detection removes the human but
///        adds that risk, so the thresholds are owner-settable and it latches after one trip to avoid repeated cost and
///        repeated freezes. Re-arming is a deliberate owner action after the alert is handled.
///      - The cumulative window is TUMBLING, not sliding: it resets when the window elapses. Simpler and honest; a
///        sliding window would need per-event history this does not keep.
///      - Like every watch here, a contract in debt stops receiving events silently (see docs/EVIDENCE.md Run E), which
///        for a detector means it goes blind with no error. Keep it funded and diagnosed.
///
///      The metric event must carry the observed amount as its first non-indexed 32-byte word (for example
///      `Withdrawal(address indexed account, uint256 amount)` or an ERC-20 `Transfer`'s value).
contract DetectionWatch is AbstractReactive {
    struct Destination {
        uint256 chainId;
        IBreakerReceiver receiver;
    }

    struct Rule {
        /// @notice Trip if a single event's amount exceeds this. Zero disables the per-event rule.
        uint256 perEventCap;
        /// @notice Trip if the amount summed over the current window exceeds this. Zero disables the cumulative rule.
        uint256 cumulativeCap;
        /// @notice Tumbling window length in seconds for the cumulative rule.
        uint64 windowSeconds;
    }

    error InvalidConfig();
    error NotOwner(address caller);
    error NotLatched();

    event Seen(uint256 indexed count, uint256 amount, uint256 windowSum, uint256 originTxHash);
    event Tripped(bytes32 indexed scope, uint8 reasonCode, uint256 amount, uint256 windowSum, uint256 originTxHash);
    event FreezeRequested(bytes32 indexed scope, uint256 indexed destinationChainId, address receiver);
    event Skipped(uint256 originChainId, address emitter, uint256 topic0);
    event Rearmed(address indexed by);
    event WindowReset(uint64 windowStart);

    /// @dev reasonCode in Tripped: 1 = per-event cap, 2 = cumulative cap.
    uint8 internal constant REASON_PER_EVENT = 1;
    uint8 internal constant REASON_CUMULATIVE = 2;

    uint64 public constant MIN_CALLBACK_GAS = 100_000;
    uint256 public constant MAX_DESTINATIONS = 8;

    address public immutable OWNER;
    uint256 public immutable ORIGIN_CHAIN_ID;
    address public immutable METRIC_EMITTER;
    uint256 public immutable METRIC_TOPIC0;
    /// @notice The scope this detector freezes when it trips.
    bytes32 public immutable SCOPE;
    uint64 public immutable CALLBACK_GAS_LIMIT;

    Rule public rule;
    Destination[] private _destinations;
    bool public destinationsSet;

    /// @notice Once true, no further trips fire until the owner re-arms. Stops repeated freezes and repeated cost.
    bool public latched;

    uint256 public seen;
    uint256 public tripped;
    uint256 public skipped;

    // Tumbling-window accounting for the cumulative rule.
    uint64 public windowStart;
    uint256 public windowSum;

    constructor(
        uint256 originChainId,
        address metricEmitter,
        uint256 metricTopic0,
        bytes32 scope,
        Rule memory rule_,
        uint64 callbackGasLimit
    ) payable {
        if (
            originChainId == 0 || metricEmitter == address(0) || metricTopic0 == 0 || metricTopic0 == REACTIVE_IGNORE
                || callbackGasLimit < MIN_CALLBACK_GAS || (rule_.perEventCap == 0 && rule_.cumulativeCap == 0)
                || (rule_.cumulativeCap != 0 && rule_.windowSeconds == 0)
        ) revert InvalidConfig();

        OWNER = msg.sender;
        ORIGIN_CHAIN_ID = originChainId;
        METRIC_EMITTER = metricEmitter;
        METRIC_TOPIC0 = metricTopic0;
        SCOPE = scope;
        rule = rule_;
        CALLBACK_GAS_LIMIT = callbackGasLimit;

        SYSTEM.subscribe(originChainId, metricEmitter, metricTopic0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    modifier onlyOwner() {
        if (msg.sender != OWNER) revert NotOwner(msg.sender);
        _;
    }

    function setDestinations(Destination[] calldata destinations) external onlyOwner {
        if (destinationsSet) revert InvalidConfig();
        if (destinations.length == 0 || destinations.length > MAX_DESTINATIONS) revert InvalidConfig();
        for (uint256 i = 0; i < destinations.length; ++i) {
            if (destinations[i].chainId == 0 || address(destinations[i].receiver) == address(0)) {
                revert InvalidConfig();
            }
            _destinations.push(destinations[i]);
        }
        destinationsSet = true;
    }

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external override onlySystem {
        uint256 count = ++seen;

        if (
            !destinationsSet || latched || log_.chainId != ORIGIN_CHAIN_ID || log_.contractAddress != METRIC_EMITTER
                || log_.topic0 != METRIC_TOPIC0 || log_.data.length < 32
        ) {
            ++skipped;
            emit Skipped(log_.chainId, log_.contractAddress, log_.topic0);
            return;
        }

        uint256 amount = abi.decode(log_.data[:32], (uint256));

        // Tumbling window: reset if the current window has elapsed, then add this event.
        Rule memory r = rule;
        if (r.cumulativeCap != 0) {
            if (windowStart == 0 || block.timestamp >= windowStart + r.windowSeconds) {
                windowStart = uint64(block.timestamp);
                windowSum = 0;
                emit WindowReset(windowStart);
            }
            // Saturating add: an amount large enough to overflow is, by definition, over any cap. Saturating keeps
            // react() from reverting (a reverting reactive transaction is billed and keeps paying) and still trips.
            unchecked {
                uint256 s = windowSum + amount;
                windowSum = s < windowSum ? type(uint256).max : s;
            }
        }
        emit Seen(count, amount, windowSum, log_.txHash);

        uint8 reason = 0;
        if (r.perEventCap != 0 && amount > r.perEventCap) reason = REASON_PER_EVENT;
        else if (r.cumulativeCap != 0 && windowSum > r.cumulativeCap) reason = REASON_CUMULATIVE;
        if (reason == 0) return;

        latched = true;
        ++tripped;
        emit Tripped(SCOPE, reason, amount, windowSum, log_.txHash);

        uint256 n = _destinations.length;
        for (uint256 i = 0; i < n; ++i) {
            Destination storage d = _destinations[i];
            bytes memory payload = abi.encodeCall(
                IBreakerReceiver.trip, (address(0), SCOPE, log_.chainId, log_.contractAddress, log_.txHash)
            );
            // forge-lint: disable-next-line(calls-loop)
            SYSTEM.requestCallbackV_1_0(
                ISystemContract.CallbackConfiguration_V_1_0({
                    chainId: d.chainId, recipient: address(d.receiver), gasLimit: CALLBACK_GAS_LIMIT, payload: payload
                })
            );
            emit FreezeRequested(SCOPE, d.chainId, address(d.receiver));
        }
    }

    /// @notice Re-arm after a trip has been handled. Deliberately manual: an automatic re-arm would let a persistent
    ///         condition freeze, unfreeze and re-freeze in a loop, paying each time.
    function rearm() external onlyOwner {
        if (!latched) revert NotLatched();
        latched = false;
        windowStart = 0;
        windowSum = 0;
        emit Rearmed(msg.sender);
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
