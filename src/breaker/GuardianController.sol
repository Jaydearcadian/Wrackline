// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title GuardianController
/// @notice The DECISION source, on an origin chain (Ethereum Sepolia here). A guardian trips the breaker for a scope,
///         which emits `BreakerTripped`. A `BreakerWatch` on Reactive Lasna reacts to that and freezes the matching
///         scope on every destination chain.
///
/// @dev This contract only decides and announces. It holds no funds and freezes nothing itself. Keep the right to trip
///      it narrow: in production point `guardian` at a multisig. Tripping is deliberately one-way here. There is no
///      "untrip": unfreezing is local to each destination chain and slow, by design (see BreakerReceiver), so that a
///      compromised guardian can freeze everything but can never remotely unfreeze it.
contract GuardianController {
    /// @notice A scope that, when tripped, freezes every guarded contract regardless of its own scope.
    bytes32 public constant GLOBAL_SCOPE = bytes32(0);

    address public owner;
    /// @notice Proposed next owner. Ownership moves only when this address calls `acceptOwnership`.
    address public pendingOwner;
    mapping(address => bool) public isGuardian;

    /// @notice How many times each scope has been tripped. A circuit breaker should be testable, so re-tripping is
    ///         allowed and simply emits again; the downstream freeze is idempotent.
    mapping(bytes32 => uint256) public tripCount;

    error NotOwner(address caller);
    error NotGuardian(address caller);
    error ZeroAddress();
    error NotPendingOwner(address caller);

    event OwnerChanged(address indexed previous, address indexed next);
    event OwnershipTransferStarted(address indexed previous, address indexed next);
    event GuardianSet(address indexed guardian, bool enabled);

    /// @notice The decision. Indexed `scope` and `guardian` so this arrives as LOG3 with only `reason` in data, which
    ///         is the shape BreakerWatch decodes.
    event BreakerTripped(bytes32 indexed scope, address indexed guardian, string reason);

    constructor(address owner_) {
        if (owner_ == address(0)) revert ZeroAddress();
        owner = owner_;
        isGuardian[owner_] = true;
        emit OwnerChanged(address(0), owner_);
        emit GuardianSet(owner_, true);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        _;
    }

    modifier onlyGuardian() {
        if (!isGuardian[msg.sender]) revert NotGuardian(msg.sender);
        _;
    }

    /// @notice Trip the breaker for `scope`. `GLOBAL_SCOPE` freezes everything. `reason` is for humans and is carried
    ///         to the destination chains in the event, not on-chain state.
    function trip(bytes32 scope, string calldata reason) external onlyGuardian {
        unchecked {
            ++tripCount[scope];
        }
        emit BreakerTripped(scope, msg.sender, reason);
    }

    function setGuardian(address guardian, bool enabled) external onlyOwner {
        if (guardian == address(0)) revert ZeroAddress();
        isGuardian[guardian] = enabled;
        emit GuardianSet(guardian, enabled);
    }

    /// @notice Step 1 of a two-step transfer (audit C-10): propose `next`. Nothing changes until `next` accepts, so a
    ///         typo cannot lose the contract. Calling again replaces the proposal.
    function transferOwnership(address next) external onlyOwner {
        if (next == address(0)) revert ZeroAddress();
        pendingOwner = next;
        emit OwnershipTransferStarted(owner, next);
    }

    /// @notice Step 2: the proposed owner takes over. The previous owner's guardian role is REVOKED, so rotating away
    ///         from a retired or compromised key also removes its ability to trip. The new owner becomes a guardian,
    ///         as the constructor does for the first owner.
    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotPendingOwner(msg.sender);
        address previous = owner;
        owner = msg.sender;
        pendingOwner = address(0);
        if (isGuardian[previous]) {
            isGuardian[previous] = false;
            emit GuardianSet(previous, false);
        }
        if (!isGuardian[msg.sender]) {
            isGuardian[msg.sender] = true;
            emit GuardianSet(msg.sender, true);
        }
        emit OwnerChanged(previous, msg.sender);
    }
}
