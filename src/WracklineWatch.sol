// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { AbstractReactive } from "@reactive/src/base/AbstractReactive.sol";
import { IWracklineGate } from "./interfaces/IWracklineGate.sol";
import { OriginEvents } from "./libraries/OriginEvents.sol";

/// @title WracklineWatch
/// @notice Reactive contract (Reactive Lasna / Mainnet). Subscribes to origin events on one or more chains and, for
///         each decodable event above the dust floor, requests a callback into `WracklineGate` on the destination
///         chain.
///
/// @dev Behaviour that matters:
///      - `react()` never reverts on a log it does not like. A revert is caught by the system contract, logged as
///        `ReactiveContractReverted`, and billed in full. Misses are counted and emitted instead.
///      - `seen` increments and `Seen` is emitted before any early return, so "no logs arrived" is distinguishable
///        from "logs arrived and were skipped". This is the cheapest protection against the silent-zero failure.
///      - Subscriptions are equality-only and each call is one criteria set. Fan-in (several origins, or two event
///        types on one origin) is one `subscribe` per origin entry.
///      - A contract in debt receives nothing. Subscriptions keep existing, `react()` simply stops being called, and
///        nothing here can observe that. Fund it, check `SYSTEM.debt(address(this))`, and call `coverDebt()`.
///      - Requesting a callback does not mean one was delivered. There is no acknowledgement. Read the
///        destination-side `Proven` event (and `Wracklined` once someone releases).
contract WracklineWatch is AbstractReactive {
    /*//////////////////////////////////////////////////////////////
                                 TYPES
    //////////////////////////////////////////////////////////////*/

    /// @param chainId Origin chain ID.
    /// @param emitter Origin contract address. Must be specific. A wildcard here would make the watch react to any
    ///        contract that emits a matching topic0.
    /// @param topic0 Event signature hash.
    /// @param kind One of `OriginEvents.KIND_*`. Selects how the log is decoded.
    /// @param minOriginAmount Dust floor in the ORIGIN's own token units. Cleara's mock is 18 decimals, Talos' is 6.
    struct Origin {
        uint256 chainId;
        address emitter;
        uint256 topic0;
        uint8 kind;
        uint128 minOriginAmount;
    }

    enum SkipReason {
        Unrecognised,
        Malformed,
        BelowDust,
        GateNotSet,
        Paused
    }

    /*//////////////////////////////////////////////////////////////
                                ERRORS
    //////////////////////////////////////////////////////////////*/

    error InvalidConfig();
    error NotOwner(address caller);
    error GateAlreadySet(address gate);
    error AlreadyPaused();
    error NotPaused();

    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/

    /// @notice One per log delivered to `react()`, emitted before any filtering.
    event Seen(uint256 indexed count, uint256 indexed chainId, address indexed emitter, uint256 topic0, uint256 txHash);

    /// @notice A callback was requested. This is a request, not a delivery.
    event Requested(
        uint256 indexed count,
        bytes32 indexed key,
        uint256 indexed originChainId,
        uint256 originAmount,
        uint256 originTxHash,
        uint256 originLogIndex
    );

    event Skipped(SkipReason indexed reason, uint256 chainId, address emitter, uint256 topic0);
    event GateSet(address indexed gate);
    event SubscriptionsChanged(bool active);

    /*//////////////////////////////////////////////////////////////
                               CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Callback requests below this gas limit are ignored by the network and never delivered.
    uint64 public constant MIN_CALLBACK_GAS = 100_000;
    uint256 public constant MAX_ORIGINS = 8;

    /*//////////////////////////////////////////////////////////////
                                STORAGE
    //////////////////////////////////////////////////////////////*/

    address public immutable OWNER;

    /// @notice Chain the gate lives on. Mainnets and testnets must not be mixed.
    uint256 public immutable DESTINATION_CHAIN_ID;

    /// @notice Gas limit requested for the destination call. Set above the callback overhead the proxy withholds.
    uint64 public immutable CALLBACK_GAS_LIMIT;

    Origin[] private _origins;

    /// @notice Destination receiver. Set once, after the gate is deployed with this contract's address.
    address public gate;

    /// @notice True while subscriptions are live. Tracked here because subscriptions live in the node, not in storage.
    bool public active;

    uint256 public seen;
    uint256 public requested;
    uint256 public skippedUnrecognised;
    uint256 public skippedMalformed;
    uint256 public skippedDust;
    uint256 public skippedNoGate;
    uint256 public skippedPaused;

    /*//////////////////////////////////////////////////////////////
                              CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @param origins_ Origins to watch. At most `MAX_ORIGINS`.
    /// @param destinationChainId_ Chain the gate lives on.
    /// @param callbackGasLimit_ Gas limit to request, at least `MIN_CALLBACK_GAS`.
    /// @dev Payable so the contract is funded at deployment. It must hold funds before the first event arrives.
    constructor(Origin[] memory origins_, uint256 destinationChainId_, uint64 callbackGasLimit_) payable {
        if (
            origins_.length == 0 || origins_.length > MAX_ORIGINS || destinationChainId_ == 0
                || callbackGasLimit_ < MIN_CALLBACK_GAS
        ) revert InvalidConfig();

        OWNER = msg.sender;
        DESTINATION_CHAIN_ID = destinationChainId_;
        CALLBACK_GAS_LIMIT = callbackGasLimit_;

        for (uint256 i = 0; i < origins_.length; ++i) {
            Origin memory o = origins_[i];
            if (
                o.chainId == 0 || o.emitter == address(0) || o.topic0 == 0 || o.topic0 == REACTIVE_IGNORE
                    || o.kind == OriginEvents.KIND_NONE || o.kind > OriginEvents.KIND_TALOS_ROLLED_BACK
            ) revert InvalidConfig();
            _origins.push(o);
        }

        active = true;
        _subscribeAll();
        emit SubscriptionsChanged(true);
    }

    modifier onlyOwner() {
        if (msg.sender != OWNER) revert NotOwner(msg.sender);
        _;
    }

    /*//////////////////////////////////////////////////////////////
                                 REACT
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external override onlySystem {
        uint256 count = ++seen;
        emit Seen(count, log_.chainId, log_.contractAddress, log_.topic0, log_.txHash);

        // A log the node had already queued when `pause()` unsubscribed is still delivered. Drop it here, so paused
        // means no callback is requested (audit C-15).
        if (!active) {
            _skip(SkipReason.Paused, log_);
            return;
        }

        (bool found, Origin memory o) = _match(log_);
        if (!found) {
            _skip(SkipReason.Unrecognised, log_);
            return;
        }

        // The gate must exist before anything is requested. Requesting a callback to address(0) wastes the request.
        address gate_ = gate;
        if (gate_ == address(0)) {
            _skip(SkipReason.GateNotSet, log_);
            return;
        }

        (bool ok, uint256 amount) = _decodeAmount(o.kind, log_);
        if (!ok) {
            _skip(SkipReason.Malformed, log_);
            return;
        }
        if (amount < o.minOriginAmount) {
            _skip(SkipReason.BelowDust, log_);
            return;
        }

        bytes32 key = bytes32(log_.topic1);

        // Slot 0 is reserved. Reactive Network overwrites the first 160 bits of the payload with this contract's
        // address, so the gate can authenticate who asked. Whatever is passed in that slot is discarded.
        bytes memory payload = abi.encodeCall(
            IWracklineGate.route,
            (address(0), log_.chainId, log_.contractAddress, key, log_.topic0, amount, log_.txHash, log_.logIndex)
        );

        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: DESTINATION_CHAIN_ID, recipient: gate_, gasLimit: CALLBACK_GAS_LIMIT, payload: payload
            })
        );

        uint256 n = ++requested;
        emit Requested(n, key, log_.chainId, amount, log_.txHash, log_.logIndex);
    }

    /*//////////////////////////////////////////////////////////////
                              OWNER CONTROLS
    //////////////////////////////////////////////////////////////*/

    /// @notice Bind the gate. Callable once. The gate's own `callbackSender_` is immutable and must already equal
    ///         this contract, so the order is: deploy watch, deploy gate with the watch address, call `setGate`.
    function setGate(address gate_) external onlyOwner {
        if (gate != address(0)) revert GateAlreadySet(gate);
        // The gate lives on another chain, so its code cannot be checked from here. Verify it on the destination
        // chain before calling this (script/Verify.s.sol does).
        if (gate_ == address(0) || gate_ == address(this)) revert InvalidConfig();
        gate = gate_;
        emit GateSet(gate_);
    }

    /// @notice Stop receiving events. Use before a planned wind-down, since subscriptions are billed per event. Logs
    ///         already queued are still delivered after this, and `react()` skips them as `Paused`.
    function pause() external onlyOwner {
        if (!active) revert AlreadyPaused();
        active = false;
        _unsubscribeAll();
        emit SubscriptionsChanged(false);
    }

    /// @notice Settle any debt from this contract's balance, then resubscribe. A contract in debt receives nothing.
    function resume() external onlyOwner {
        if (active) revert NotPaused();
        active = true;
        _coverDebt();
        _subscribeAll();
        emit SubscriptionsChanged(true);
    }

    /// @notice Settle outstanding debt from this contract's own balance. Open to any caller, so a third party can
    ///         fund the contract and restart delivery.
    function coverDebt() external {
        _coverDebt();
    }

    /*//////////////////////////////////////////////////////////////
                                  VIEWS
    //////////////////////////////////////////////////////////////*/

    function originCount() external view returns (uint256) {
        return _origins.length;
    }

    function originAt(uint256 index_) external view returns (Origin memory) {
        return _origins[index_];
    }

    /*//////////////////////////////////////////////////////////////
                                INTERNALS
    //////////////////////////////////////////////////////////////*/

    function _match(LogRecord calldata log_) private view returns (bool, Origin memory found) {
        uint256 n = _origins.length;
        for (uint256 i = 0; i < n; ++i) {
            Origin storage o = _origins[i];
            if (o.chainId == log_.chainId && o.emitter == log_.contractAddress && o.topic0 == log_.topic0) {
                return (true, o);
            }
        }
        return (false, found);
    }

    /// @dev Shape is checked through `opCode` (topic count) and data length before decoding. A zero in a topic slot
    ///      does not prove the log had fewer topics, so `opCode` is the reliable count.
    function _decodeAmount(uint8 kind_, LogRecord calldata log_) private pure returns (bool, uint256) {
        if (kind_ == OriginEvents.KIND_CLEARA_SETTLEMENT) {
            if (log_.opCode != OriginEvents.CLEARA_OPCODE || log_.data.length < OriginEvents.CLEARA_DATA_LENGTH) {
                return (false, 0);
            }
            return (true, abi.decode(log_.data[OriginEvents.CLEARA_AMOUNT_OFFSET:], (uint256)));
        }
        // Talos SagaRecovered / SagaRolledBack: amount is the first data word. The reason string is ignored.
        if (log_.opCode != OriginEvents.TALOS_OPCODE || log_.data.length < OriginEvents.TALOS_MIN_DATA_LENGTH) {
            return (false, 0);
        }
        return (true, abi.decode(log_.data[:32], (uint256)));
    }

    function _skip(SkipReason reason_, LogRecord calldata log_) private {
        if (reason_ == SkipReason.Unrecognised) ++skippedUnrecognised;
        else if (reason_ == SkipReason.Malformed) ++skippedMalformed;
        else if (reason_ == SkipReason.BelowDust) ++skippedDust;
        else if (reason_ == SkipReason.GateNotSet) ++skippedNoGate;
        else if (reason_ == SkipReason.Paused) ++skippedPaused;
        emit Skipped(reason_, log_.chainId, log_.contractAddress, log_.topic0);
    }

    /// @dev `subscribe` and `unsubscribe` share one argument list. `unsubscribe` removes only a subscription matching
    ///      all six arguments exactly, and drift fails silently, so both go through the same loop.
    function _subscribeAll() private {
        uint256 n = _origins.length;
        for (uint256 i = 0; i < n; ++i) {
            Origin storage o = _origins[i];
            // One criteria set per subscription is a protocol rule, so fan-in means one call per origin.
            // forge-lint: disable-next-line(calls-loop)
            SYSTEM.subscribe(o.chainId, o.emitter, o.topic0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        }
    }

    function _unsubscribeAll() private {
        uint256 n = _origins.length;
        for (uint256 i = 0; i < n; ++i) {
            Origin storage o = _origins[i];
            // forge-lint: disable-next-line(calls-loop)
            SYSTEM.unsubscribe(o.chainId, o.emitter, o.topic0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        }
    }
}
