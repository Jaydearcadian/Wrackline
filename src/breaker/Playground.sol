// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @dev The two GuardianController and BreakerReceiver functions the playground calls.
interface IGuardianControllerTrip {
    function trip(bytes32 scope, string calldata reason) external;
}

interface IBreakerReceiverGuardian {
    function requestUnfreeze(bytes32 scope) external;
    function executeUnfreeze(bytes32 scope) external;
    function cancelUnfreeze(bytes32 scope) external;
    function setGuardian(address next) external;
    function acceptGuardian() external;
    function isFrozen(bytes32 scope) external view returns (bool);
    function unfreezeReadyAt(bytes32 scope) external view returns (uint64);
}

/// @title PlaygroundTripper
/// @notice A public trip button for ONE scope, so anyone can try the circuit breaker. It is a guardian of its own
///         GuardianController (the owner adds it with `setGuardian(tripper, true)`), and it only ever trips `SCOPE`:
///         never GLOBAL, never another scope. A cooldown limits how often it can trip, which bounds the REACT and the
///         callback ETH a spammer can make the playground stack spend. Testnet demo; it guards nothing of value.
contract PlaygroundTripper {
    IGuardianControllerTrip public immutable CONTROLLER;
    bytes32 public immutable SCOPE;
    uint64 public immutable COOLDOWN;
    /// @notice When the last trip was sent (0 = never).
    uint64 public lastTripAt;
    uint256 public trips;

    event PlaygroundTripped(address indexed by, uint256 indexed n, string reason);

    error CoolingDown(uint64 nextTripAt);
    error ReasonTooLong();
    error InvalidConfig();

    constructor(IGuardianControllerTrip controller_, bytes32 scope_, uint64 cooldown_) {
        if (address(controller_) == address(0) || scope_ == bytes32(0) || cooldown_ == 0) revert InvalidConfig();
        CONTROLLER = controller_;
        SCOPE = scope_;
        COOLDOWN = cooldown_;
    }

    /// @notice When the next trip is allowed.
    function nextTripAt() public view returns (uint64) {
        return lastTripAt == 0 ? 0 : lastTripAt + COOLDOWN;
    }

    /// @notice Trip the playground scope. Anyone may call it, at most once per `COOLDOWN`.
    function trip(string calldata reason) external {
        if (bytes(reason).length > 120) revert ReasonTooLong();
        uint64 next = nextTripAt();
        if (block.timestamp < next) revert CoolingDown(next);
        // forge-lint: disable-next-line(unsafe-typecast)
        lastTripAt = uint64(block.timestamp);
        unchecked {
            ++trips;
        }
        emit PlaygroundTripped(msg.sender, trips, reason);
        CONTROLLER.trip(SCOPE, reason);
    }
}

/// @title PlaygroundGuardian
/// @notice Holds the guardian role of a BreakerReceiver so that anyone can unfreeze the playground scope, still through
///         the receiver's own timelock: `requestUnfreeze`, then `executeUnfreeze` once the delay has passed. Every other
///         scope, cancelling, and handing the role on stay with `OWNER`. Become the guardian with the receiver's
///         two-step handover: the current guardian calls `receiver.setGuardian(this)`, then anyone calls `accept()`.
contract PlaygroundGuardian {
    IBreakerReceiverGuardian public immutable RECEIVER;
    bytes32 public immutable SCOPE;
    address public immutable OWNER;

    error NotOwner(address caller);
    error InvalidConfig();

    constructor(IBreakerReceiverGuardian receiver_, bytes32 scope_, address owner_) {
        if (address(receiver_) == address(0) || scope_ == bytes32(0) || owner_ == address(0)) revert InvalidConfig();
        RECEIVER = receiver_;
        SCOPE = scope_;
        OWNER = owner_;
    }

    modifier onlyOwner() {
        if (msg.sender != OWNER) revert NotOwner(msg.sender);
        _;
    }

    /// @notice Take the guardian role once the current guardian has proposed this contract.
    function accept() external {
        RECEIVER.acceptGuardian();
    }

    /// @notice Anyone: start the receiver's unfreeze timer for the playground scope (reverts NotFrozen if it is open).
    function requestUnfreeze() external {
        RECEIVER.requestUnfreeze(SCOPE);
    }

    /// @notice Anyone: lift the playground freeze once the timer has run (reverts UnfreezeNotReady before).
    function executeUnfreeze() external {
        RECEIVER.executeUnfreeze(SCOPE);
    }

    /// @notice Owner: the same steps for any scope, and cancelling.
    function requestUnfreezeOf(bytes32 scope) external onlyOwner {
        RECEIVER.requestUnfreeze(scope);
    }

    function executeUnfreezeOf(bytes32 scope) external onlyOwner {
        RECEIVER.executeUnfreeze(scope);
    }

    function cancelUnfreeze(bytes32 scope) external onlyOwner {
        RECEIVER.cancelUnfreeze(scope);
    }

    /// @notice Owner: propose a new guardian for the receiver (step 1 of its handover).
    function handOver(address next) external onlyOwner {
        RECEIVER.setGuardian(next);
    }
}
