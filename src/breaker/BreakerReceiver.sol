// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { AbstractCallback } from "@reactive/src/base/AbstractCallback.sol";
import { IBreakerReceiver } from "./IBreakerReceiver.sol";

/// @title BreakerReceiver
/// @notice One per protected chain. It holds the frozen state and is the single source of truth every `Guardable`
///         contract on that chain reads. A decision on the origin chain reaches here as an authenticated callback and
///         flips a scope to frozen. Freezing is instant and protects every guarded contract on this chain at once,
///         because they read this one flag rather than each receiving a message.
///
/// @dev Asymmetry is the whole design:
///      - FREEZE is fast, automatic and cross-chain. It arrives via the callback proxy from the one reactive watch this
///        receiver trusts. It never reverts (a reverting callback still bills this contract and leaves no reason), so a
///        miss is an event, and a re-trip is a no-op.
///      - UNFREEZE is slow and LOCAL. A local guardian requests it, a timelock passes, then a local guardian executes
///        it. There is no cross-chain unfreeze, so a compromised origin guardian can freeze this chain but can never
///        unfreeze it. In production point `guardian` at a multisig.
///
///      Authority is immutable at deployment: the callback proxy (`_SERVICE_PROVIDER`) and the one reactive contract
///      allowed to trip (`_CALLBACK_SENDER`). Both are unrecoverable if wrong; redeploy rather than patch.
///
///      `frozenInfo` keeps the FIRST trip of a freeze. A re-trip while frozen emits `AlreadyFrozen` and leaves
///      `since` and `originTxHash` unchanged, so monitoring that needs the latest trip should read events.
contract BreakerReceiver is AbstractCallback, IBreakerReceiver {
    bytes32 public constant GLOBAL_SCOPE = bytes32(0);

    struct FrozenInfo {
        bool frozen;
        uint64 since;
        uint256 originChainId;
        address originController;
        uint256 originTxHash;
    }

    /// @notice Local authority that may request and execute an unfreeze. Not the cross-chain trigger.
    address public guardian;
    /// @notice Proposed next guardian. The role moves only when this address calls `acceptGuardian`.
    address public pendingGuardian;

    /// @notice Bounds on UNFREEZE_DELAY (audit C-14). Zero would let request and execute run in one block.
    uint64 public constant MIN_UNFREEZE_DELAY = 10 minutes;
    uint64 public constant MAX_UNFREEZE_DELAY = 30 days;

    /// @notice Shortest time between requesting and executing an unfreeze. A pause for humans to look before unfreezing.
    uint64 public immutable UNFREEZE_DELAY;

    mapping(bytes32 scope => FrozenInfo) private _frozen;
    /// @notice When an unfreeze for a scope becomes executable. Zero means none is pending.
    mapping(bytes32 scope => uint64 readyAt) public unfreezeReadyAt;

    uint256 public tripsReceived;

    error NotGuardian(address caller);
    error ZeroAddress();
    error NotFrozen(bytes32 scope);
    error NoUnfreezePending(bytes32 scope);
    error UnfreezeNotReady(bytes32 scope, uint64 readyAt);
    error InvalidDelay(uint64 delay);
    error NotPendingGuardian(address caller);

    /// @notice A scope was frozen by an authenticated cross-chain decision.
    event Frozen(bytes32 indexed scope, uint256 originChainId, address originController, uint256 originTxHash);
    /// @notice A trip arrived for a scope already frozen. Ignored, recorded.
    event AlreadyFrozen(bytes32 indexed scope);
    event UnfreezeRequested(bytes32 indexed scope, uint64 readyAt);
    event UnfreezeCancelled(bytes32 indexed scope);
    event Unfrozen(bytes32 indexed scope);
    event GuardianChanged(address indexed previous, address indexed next);
    event GuardianTransferStarted(address indexed previous, address indexed next);

    /// @param callbackProxy_ Callback proxy on this chain, from Reactive's "Origins & Destinations" table.
    /// @param callbackSender_ The BreakerWatch address. Immutable; a wrong value means redeploying.
    /// @param guardian_ Local authority for unfreezing. Point at a multisig in production.
    /// @param unfreezeDelay_ Seconds between requesting and executing an unfreeze. MIN_UNFREEZE_DELAY to
    ///        MAX_UNFREEZE_DELAY.
    constructor(IPayable callbackProxy_, address callbackSender_, address guardian_, uint64 unfreezeDelay_)
        payable
        AbstractCallback(callbackProxy_, callbackSender_)
    {
        if (address(callbackProxy_) == address(0) || callbackSender_ == address(0) || guardian_ == address(0)) {
            revert ZeroAddress();
        }
        if (unfreezeDelay_ < MIN_UNFREEZE_DELAY || unfreezeDelay_ > MAX_UNFREEZE_DELAY) {
            revert InvalidDelay(unfreezeDelay_);
        }
        guardian = guardian_;
        UNFREEZE_DELAY = unfreezeDelay_;
        emit GuardianChanged(address(0), guardian_);
    }

    modifier onlyGuardian() {
        if (msg.sender != guardian) revert NotGuardian(msg.sender);
        _;
    }

    /*//////////////////////////////////////////////////////////////
                              CALLBACK: FREEZE
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IBreakerReceiver
    /// @dev Two guards, both required. `onlyServiceProvider`: the caller is the callback proxy. `onlyCallbackSender`:
    ///      the injected address is the one watch this receiver trusts. Does not revert on a repeat: freezing twice is
    ///      harmless and a revert would be billed with no reason. A pending unfreeze is cancelled, because a fresh trip
    ///      means the danger is back.
    function trip(address rvmId_, bytes32 scope, uint256 originChainId, address originController, uint256 originTxHash)
        external
        override
        onlyServiceProvider
        onlyCallbackSender(rvmId_)
    {
        unchecked {
            ++tripsReceived;
        }
        // Any fresh trip means the danger is back, so a pending unfreeze is cancelled whether or not the scope was
        // already frozen. This runs before the already-frozen short-circuit on purpose.
        if (unfreezeReadyAt[scope] != 0) {
            unfreezeReadyAt[scope] = 0;
            emit UnfreezeCancelled(scope);
        }
        if (_frozen[scope].frozen) {
            emit AlreadyFrozen(scope);
            return;
        }
        _frozen[scope] = FrozenInfo({
            frozen: true,
            since: uint64(block.timestamp),
            originChainId: originChainId,
            originController: originController,
            originTxHash: originTxHash
        });
        emit Frozen(scope, originChainId, originController, originTxHash);
    }

    /*//////////////////////////////////////////////////////////////
                           LOCAL, SLOW UNFREEZE
    //////////////////////////////////////////////////////////////*/

    /// @notice Step 1 of unfreezing: the local guardian starts the timer. Not callable cross-chain.
    function requestUnfreeze(bytes32 scope) external onlyGuardian {
        if (!_frozen[scope].frozen) revert NotFrozen(scope);
        uint64 readyAt = uint64(block.timestamp) + UNFREEZE_DELAY;
        unfreezeReadyAt[scope] = readyAt;
        emit UnfreezeRequested(scope, readyAt);
    }

    /// @notice Step 2: after the delay, the local guardian lifts the freeze.
    function executeUnfreeze(bytes32 scope) external onlyGuardian {
        uint64 readyAt = unfreezeReadyAt[scope];
        if (readyAt == 0) revert NoUnfreezePending(scope);
        if (block.timestamp < readyAt) revert UnfreezeNotReady(scope, readyAt);
        delete _frozen[scope];
        unfreezeReadyAt[scope] = 0;
        emit Unfrozen(scope);
    }

    /// @notice Abandon a pending unfreeze without lifting the freeze.
    function cancelUnfreeze(bytes32 scope) external onlyGuardian {
        if (unfreezeReadyAt[scope] == 0) revert NoUnfreezePending(scope);
        unfreezeReadyAt[scope] = 0;
        emit UnfreezeCancelled(scope);
    }

    /// @notice Step 1 of a two-step handover (audit C-10): propose `next`. The current guardian keeps the role until
    ///         `next` calls `acceptGuardian`, so a typo cannot strand the unfreeze path. Calling again replaces the
    ///         proposal.
    function setGuardian(address next) external onlyGuardian {
        if (next == address(0)) revert ZeroAddress();
        pendingGuardian = next;
        emit GuardianTransferStarted(guardian, next);
    }

    /// @notice Step 2: the proposed guardian takes the role.
    function acceptGuardian() external {
        if (msg.sender != pendingGuardian) revert NotPendingGuardian(msg.sender);
        emit GuardianChanged(guardian, msg.sender);
        guardian = msg.sender;
        pendingGuardian = address(0);
    }

    /// @notice Settle this contract's debt to the callback proxy from its own balance, so a trip is never lost to debt.
    ///         Open to anyone, so a third party can keep the breaker alive.
    function coverDebt() external {
        _coverDebt();
    }

    /*//////////////////////////////////////////////////////////////
                                  VIEWS
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IBreakerReceiver
    function isFrozen(bytes32 scope) public view returns (bool) {
        if (_frozen[GLOBAL_SCOPE].frozen) return true;
        return _frozen[scope].frozen;
    }

    function frozenInfo(bytes32 scope) external view returns (FrozenInfo memory) {
        return _frozen[scope];
    }
}
