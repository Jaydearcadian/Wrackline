// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { AbstractCallback } from "@reactive/src/base/AbstractCallback.sol";
import { IWracklineGate } from "./interfaces/IWracklineGate.sol";
import { IERC20Minimal } from "./interfaces/IERC20Minimal.sol";

/// @title WracklineGate
/// @notice Destination-chain receiver for Wrackline. A sponsor pre-funds a commitment bound to an origin event key.
///         When an authenticated callback proves the matching origin event happened, the gate releases the commitment
///         to the beneficiary and emits `Wracklined` as its receipt.
///
/// @dev What this contract does NOT do, and why every document repeats it:
///      - ROUTED is not SETTLED. Releasing a commitment moves money here. It proves nothing about whether the
///        origin's obligation is economically complete.
///      - It cannot detect an origin event that never happened. The reactive primitive has no absence-of-event
///        trigger, so unmatched commitments are recovered by the sponsor through `reclaim`, never by the network.
///      - It cannot acknowledge delivery. Reactive Network has no acknowledgement for callbacks. `routed` and the
///        `Wracklined` event are the only on-chain evidence that a callback landed.
///      - Commit before the event. An event that arrives with no funded commitment is recorded as `Unmatched` and
///        consumed. A commitment funded afterwards is not retroactively released.
///
///      There is no owner and no admin path that can move funds. Authority is two immutables set at deployment:
///      the callback proxy (`_SERVICE_PROVIDER`) and the one reactive contract allowed to drive callbacks
///      (`_CALLBACK_SENDER`). Both are unrecoverable if wrong, so redeploy instead of patching.
contract WracklineGate is AbstractCallback, IWracklineGate {
    /*//////////////////////////////////////////////////////////////
                                 TYPES
    //////////////////////////////////////////////////////////////*/

    enum Status {
        None,
        Funded,
        Released,
        Reclaimed
    }

    struct Commitment {
        address sponsor;
        address beneficiary;
        address token;
        uint128 amount;
        /// @dev Release only if the origin event reports at least this much, in the ORIGIN's own token units.
        uint128 minOriginAmount;
        uint64 reclaimAfter;
        Status status;
    }

    struct CommitParams {
        uint256 originChainId;
        address originContract;
        bytes32 key;
        address beneficiary;
        address token;
        uint128 amount;
        uint128 minOriginAmount;
        uint64 reclaimAfter;
    }

    /*//////////////////////////////////////////////////////////////
                                ERRORS
    //////////////////////////////////////////////////////////////*/

    error InvalidParams();
    error AlreadyCommitted(bytes32 commitmentId);
    error ReclaimTooSoon(uint64 reclaimAfter, uint64 minimum);
    error TokenTransferFailed();
    error NotFunded(bytes32 commitmentId, Status status);
    error NotSponsor(address caller, address sponsor);
    error ReclaimLocked(uint64 reclaimAfter);
    error NothingToClaim();
    error Reentrancy();

    /*//////////////////////////////////////////////////////////////
                                EVENTS
    //////////////////////////////////////////////////////////////*/

    event Committed(
        bytes32 indexed commitmentId,
        address indexed sponsor,
        address indexed beneficiary,
        uint256 originChainId,
        address originContract,
        bytes32 key,
        address token,
        uint128 amount,
        uint128 minOriginAmount,
        uint64 reclaimAfter
    );

    /// @notice The receipt. Emitted when a funded commitment is released by a proven origin event.
    /// @dev `delivered` is false when the direct token transfer failed and the amount was credited to `escrowed`.
    event Wracklined(
        bytes32 indexed commitmentId,
        bytes32 indexed eventId,
        address indexed beneficiary,
        address token,
        uint128 amount,
        uint256 originAmount,
        bytes32 originTxHash,
        bool delivered
    );

    /// @notice A callback arrived for a key with no funded commitment. The event is consumed.
    event Unmatched(bytes32 indexed commitmentId, bytes32 indexed eventId, uint256 originAmount, Status status);

    /// @notice The origin event reported less than the commitment's minimum. The commitment stays funded.
    event BelowMinimum(bytes32 indexed commitmentId, bytes32 indexed eventId, uint256 originAmount, uint128 minimum);

    /// @notice The same origin log was delivered twice. The second delivery is ignored.
    event Duplicate(bytes32 indexed eventId);

    event Reclaimed(bytes32 indexed commitmentId, address indexed sponsor, address token, uint128 amount);
    event Claimed(address indexed beneficiary, address indexed token, uint256 amount);

    /*//////////////////////////////////////////////////////////////
                               CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Gas forwarded to the payout token transfer. A token that needs more falls back to escrow, so a hostile
    ///         or heavy token cannot make the callback itself fail.
    uint256 public constant TRANSFER_GAS_CAP = 100_000;

    /*//////////////////////////////////////////////////////////////
                                STORAGE
    //////////////////////////////////////////////////////////////*/

    /// @notice Shortest allowed gap between funding and reclaim. Protects a beneficiary from a sponsor pulling the
    ///         commitment back at the moment the origin event is in flight.
    uint64 public immutable MIN_RECLAIM_DELAY;

    mapping(bytes32 commitmentId => Commitment) private _commitments;

    /// @notice True once an origin log has been delivered. Keyed by `eventIdOf`.
    mapping(bytes32 eventId => bool) public routed;

    /// @notice Payouts whose direct transfer failed, claimable by the beneficiary with `claim`.
    mapping(address beneficiary => mapping(address token => uint256)) public escrowed;

    /// @notice Number of commitments released by proven origin events.
    uint256 public releasedCount;

    uint256 private _lock = 1;

    /*//////////////////////////////////////////////////////////////
                              CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @param callbackProxy_ Callback proxy of this chain, from the Reactive "Origins & Destinations" table.
    /// @param callbackSender_ The WracklineWatch address. Immutable. A wrong value means redeploying this contract.
    /// @param minReclaimDelay_ Minimum seconds between funding and reclaim.
    constructor(IPayable callbackProxy_, address callbackSender_, uint64 minReclaimDelay_)
        payable
        AbstractCallback(callbackProxy_, callbackSender_)
    {
        if (address(callbackProxy_) == address(0) || callbackSender_ == address(0)) revert InvalidParams();
        MIN_RECLAIM_DELAY = minReclaimDelay_;
    }

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    /*//////////////////////////////////////////////////////////////
                           SPONSOR: COMMIT / RECLAIM
    //////////////////////////////////////////////////////////////*/

    /// @notice Fund a commitment that a proven origin event can release to `beneficiary`.
    /// @dev Caller must have approved this contract for `amount` of `token`. Fee-on-transfer tokens are rejected
    ///      because the gate promises exactly `amount` to the beneficiary.
    function commit(CommitParams calldata p_) external nonReentrant returns (bytes32 id) {
        if (
            p_.originChainId == 0 || p_.originContract == address(0) || p_.key == bytes32(0)
                || p_.beneficiary == address(0) || p_.amount == 0 || p_.token.code.length == 0
        ) revert InvalidParams();

        // uint64 holds timestamps until the year 584 billion. The truncation cannot occur.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 minimum = uint64(block.timestamp) + MIN_RECLAIM_DELAY;
        if (p_.reclaimAfter < minimum) revert ReclaimTooSoon(p_.reclaimAfter, minimum);

        id = commitmentIdOf(p_.originChainId, p_.originContract, p_.key);
        Commitment storage c = _commitments[id];
        if (c.status != Status.None) revert AlreadyCommitted(id);

        c.sponsor = msg.sender;
        c.beneficiary = p_.beneficiary;
        c.token = p_.token;
        c.amount = p_.amount;
        c.minOriginAmount = p_.minOriginAmount;
        c.reclaimAfter = p_.reclaimAfter;
        c.status = Status.Funded;

        uint256 before = IERC20Minimal(p_.token).balanceOf(address(this));
        _pullFrom(p_.token, msg.sender, p_.amount);
        // Strict equality is intentional: the gate promises the beneficiary exactly `amount`, so any token that
        // delivers a different amount (fee-on-transfer, rebasing) is refused.
        // forge-lint: disable-next-line(incorrect-strict-equality)
        if (IERC20Minimal(p_.token).balanceOf(address(this)) - before != p_.amount) revert TokenTransferFailed();

        emit Committed(
            id,
            msg.sender,
            p_.beneficiary,
            p_.originChainId,
            p_.originContract,
            p_.key,
            p_.token,
            p_.amount,
            p_.minOriginAmount,
            p_.reclaimAfter
        );
    }

    /// @notice Sponsor recovers an unreleased commitment after `reclaimAfter`. This is the only recovery path for an
    ///         origin event that never happened or whose callback never landed.
    function reclaim(bytes32 id_) external nonReentrant {
        Commitment storage c = _commitments[id_];
        if (c.status != Status.Funded) revert NotFunded(id_, c.status);
        if (msg.sender != c.sponsor) revert NotSponsor(msg.sender, c.sponsor);
        // Validator timestamp drift is seconds. The reclaim delay is hours to days, so drift does not matter.
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp < c.reclaimAfter) revert ReclaimLocked(c.reclaimAfter);

        c.status = Status.Reclaimed;
        _pushOrRevert(c.token, c.sponsor, c.amount);
        emit Reclaimed(id_, c.sponsor, c.token, c.amount);
    }

    /*//////////////////////////////////////////////////////////////
                              CALLBACK ENTRY
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IWracklineGate
    /// @dev Two guards, both required. `onlyServiceProvider` proves the caller is the callback proxy. Without it
    ///      anyone could call this and pass any `rvmId_`. `onlyCallbackSender` proves the injected address is the one
    ///      reactive contract this gate trusts. Without it any reactive contract could drive this gate.
    ///
    ///      Nothing here reverts on a business-logic miss. A reverting callback still bills this contract, emits
    ///      `CallbackFailure` on the proxy, and leaves no on-chain reason. Misses are events instead.
    function route(
        address rvmId_,
        uint256 originChainId_,
        address originContract_,
        bytes32 key_,
        uint256 originAmount_,
        uint256 originTxHash_,
        uint256 originLogIndex_
    ) external override nonReentrant onlyServiceProvider onlyCallbackSender(rvmId_) {
        bytes32 eventId = eventIdOf(originChainId_, originContract_, originTxHash_, originLogIndex_);
        if (routed[eventId]) {
            emit Duplicate(eventId);
            return;
        }
        routed[eventId] = true;

        bytes32 id = commitmentIdOf(originChainId_, originContract_, key_);
        Commitment storage c = _commitments[id];

        if (c.status != Status.Funded) {
            emit Unmatched(id, eventId, originAmount_, c.status);
            return;
        }
        if (originAmount_ < c.minOriginAmount) {
            emit BelowMinimum(id, eventId, originAmount_, c.minOriginAmount);
            return;
        }

        c.status = Status.Released;
        unchecked {
            ++releasedCount;
        }

        bool delivered = _tryPush(c.token, c.beneficiary, c.amount);
        if (!delivered) escrowed[c.beneficiary][c.token] += c.amount;

        emit Wracklined(id, eventId, c.beneficiary, c.token, c.amount, originAmount_, bytes32(originTxHash_), delivered);
    }

    /*//////////////////////////////////////////////////////////////
                           BENEFICIARY / OPERATIONS
    //////////////////////////////////////////////////////////////*/

    /// @notice Withdraw a payout whose direct transfer failed.
    function claim(address token_) external nonReentrant {
        uint256 amount = escrowed[msg.sender][token_];
        if (amount == 0) revert NothingToClaim();
        escrowed[msg.sender][token_] = 0;
        _pushOrRevert(token_, msg.sender, amount);
        emit Claimed(msg.sender, token_, amount);
    }

    /// @notice Settle this contract's debt to the callback proxy from its own balance. Callable by anyone, so a third
    ///         party can fund this contract and restart delivery. A contract in debt receives no callbacks.
    function coverDebt() external {
        _coverDebt();
    }

    /*//////////////////////////////////////////////////////////////
                                  VIEWS
    //////////////////////////////////////////////////////////////*/

    function commitmentOf(bytes32 id_) external view returns (Commitment memory) {
        return _commitments[id_];
    }

    function commitmentIdOf(uint256 originChainId_, address originContract_, bytes32 key_)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(originChainId_, originContract_, key_));
    }

    function eventIdOf(uint256 originChainId_, address originContract_, uint256 txHash_, uint256 logIndex_)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(originChainId_, originContract_, txHash_, logIndex_));
    }

    /*//////////////////////////////////////////////////////////////
                              TOKEN HELPERS
    //////////////////////////////////////////////////////////////*/

    function _pullFrom(address token_, address from_, uint256 amount_) private {
        (bool ok, bytes memory ret) =
            token_.call(abi.encodeCall(IERC20Minimal.transferFrom, (from_, address(this), amount_)));
        if (!_succeeded(ok, ret)) revert TokenTransferFailed();
    }

    function _pushOrRevert(address token_, address to_, uint256 amount_) private {
        (bool ok, bytes memory ret) = token_.call(abi.encodeCall(IERC20Minimal.transfer, (to_, amount_)));
        if (!_succeeded(ok, ret)) revert TokenTransferFailed();
    }

    /// @dev Gas-capped, non-reverting, and return-data-bounded, so a hostile token chosen by a sponsor can neither
    ///      fail the callback nor burn the gate's gas by returning a huge payload (a "return bomb"). At most 32 bytes
    ///      are ever copied. The gate pays for every callback, so this path must stay cheap.
    function _tryPush(address token_, address to_, uint256 amount_) private returns (bool success) {
        bytes memory data = abi.encodeCall(IERC20Minimal.transfer, (to_, amount_));
        uint256 gasCap = TRANSFER_GAS_CAP;
        assembly ("memory-safe") {
            let out := mload(0x40)
            mstore(out, 0)
            success := call(gasCap, token_, 0, add(data, 0x20), mload(data), out, 0x20)
            if success {
                // No return data is allowed (non-standard tokens). Otherwise it must be exactly a true bool.
                switch returndatasize()
                case 0 { }
                default {
                    success := and(iszero(lt(returndatasize(), 0x20)), eq(mload(out), 1))
                }
            }
        }
    }

    /// @dev Accepts tokens that return nothing and tokens that return `true`. Rejects `false`.
    function _succeeded(bool ok_, bytes memory ret_) private pure returns (bool) {
        if (!ok_) return false;
        if (ret_.length == 0) return true;
        if (ret_.length < 32) return false;
        return abi.decode(ret_, (bool));
    }
}
