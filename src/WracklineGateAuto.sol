// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "@reactive/src/interfaces/IPayable.sol";
import { AbstractCallback } from "@reactive/src/base/AbstractCallback.sol";
import { IWracklineGate } from "./interfaces/IWracklineGate.sol";
import { IERC20Minimal } from "./interfaces/IERC20Minimal.sol";

/// @title WracklineGateAuto
/// @notice WracklineGate with automatic release. Destination-chain receiver for Wrackline. A sponsor pre-funds a commitment bound to an origin event key.
///         An authenticated callback records a PROOF that the origin event happened. Anyone may then `release` a
///         funded commitment against a matching proof, which pays the beneficiary and emits `Wracklined` as the
///         receipt.
///
/// @dev WHAT IS DIFFERENT FROM WracklineGate (v2). The callback that records a proof also pays the funded commitments
///      that proof releases, in the same transaction, so nobody has to send a `release`. It is bounded: at most
///      MAX_AUTO_RELEASES payouts and MAX_SCAN commitments looked at per callback, newest first, and it stops while
///      enough gas remains to finish. Anything it did not reach stays Funded and `release` still pays it, so nothing
///      can get stuck. The payout transfer is gas-capped and falls back to escrow (`claim`), so a hostile token cannot
///      make the callback fail. Only the callback proxy can trigger an automatic payout, and it can only pay the
///      commitment's own beneficiary.
///
///      What this contract does NOT do, and why every document repeats it:
///      - ROUTED is not SETTLED. Releasing a commitment moves money here. It proves nothing about whether the
///        origin's obligation is economically complete.
///      - It cannot detect an origin event that never happened. The reactive primitive has no absence-of-event
///        trigger, so unmatched commitments are recovered by the sponsor through `reclaim`, never by the network.
///      - It cannot acknowledge delivery. Reactive Network has no acknowledgement for callbacks. `routed`, the
///        `Proven` event and the `Wracklined` event are the only on-chain evidence that a callback landed.
///      - Commit before the event. A proof only releases commitments funded BEFORE the proof was recorded. Ordering
///        is exact: commits and proofs share one on-chain sequence counter (`createdSeq` vs `Proof.seq`).
///      - Reclaim vs release is a race at `reclaimAfter` (audit C-14). From `reclaimAfter` on, the sponsor can reclaim
///        a commitment that is still Funded, even if the origin event has happened and its callback is in flight.
///        Beneficiaries should treat `reclaimAfter` minus the delivery latency as the real deadline, and release as
///        soon as the proof lands.
///
///      Commitment ids include the sponsor (audit C-05), so any number of sponsors can commit to the same origin key
///      and nobody can occupy another sponsor's id:
///        keyId        = keccak256(abi.encode(originChainId, originContract, key))
///        commitmentId = keccak256(abi.encode(originChainId, originContract, key, sponsor, requiredTopic0))
///        eventId      = keccak256(abi.encode(originChainId, originContract, txHash, logIndex))
///      `requiredTopic0 = 0` means any watched event for the key releases the commitment (the earlier behaviour);
///      a non-zero value accepts only that event signature, for example `SagaRecovered` but not
///      `SagaRolledBack` (audit C-13).
///
///      There is no owner and no admin path that can move funds. Authority is two immutables set at deployment:
///      the callback proxy (`_SERVICE_PROVIDER`) and the one reactive contract allowed to drive callbacks
///      (`_CALLBACK_SENDER`). Both are unrecoverable if wrong, so redeploy instead of patching.
contract WracklineGateAuto is AbstractCallback, IWracklineGate {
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
        /// @dev Position in the gate's commit/proof sequence. Only proofs with a larger `seq` can release it.
        uint64 createdSeq;
        /// @dev keccak256(abi.encode(originChainId, originContract, key)).
        bytes32 keyId;
        /// @dev Origin event signature that may release this commitment. Zero means any watched event for the key.
        uint256 requiredTopic0;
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
        /// @dev Zero = any watched event for the key (backwards compatible).
        uint256 requiredTopic0;
    }

    /// @notice What a delivered origin event proved. Keyed by `eventId`.
    struct Proof {
        bytes32 keyId;
        uint256 topic0;
        /// @dev Saturated at type(uint128).max. Compared against `minOriginAmount`, which is uint128.
        uint128 originAmount;
        /// @dev Zero means no proof. Strictly increasing across commits and proofs.
        uint64 seq;
        bytes32 originTxHash;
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
    error NotProven(bytes32 eventId);
    error WrongKey(bytes32 commitmentId, bytes32 eventId);
    error WrongOutcome(uint256 requiredTopic0, uint256 topic0);
    error ProvenBeforeCommit(bytes32 commitmentId, bytes32 eventId);
    error BelowMinimum(uint128 originAmount, uint128 minimum);
    /// @notice Reclaim refused: a recorded proof already releases this commitment (audit R-01). Call `release`.
    error ReleasableByProof(bytes32 commitmentId, bytes32 eventId);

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
        uint64 reclaimAfter,
        uint256 requiredTopic0
    );

    /// @notice An authenticated callback proved an origin event. Release matching commitments with `release`.
    event Proven(
        bytes32 indexed eventId,
        bytes32 indexed keyId,
        uint256 indexed topic0,
        uint256 originAmount,
        bytes32 originTxHash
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

    /// @notice Summary of one callback's automatic payouts. `more` is true when matching commitments may remain that
    ///         this callback did not reach (a bound or the gas guard); `release` pays them.
    event AutoRelease(bytes32 indexed eventId, bytes32 indexed keyId, uint256 released, uint256 scanned, bool more);

    /// @notice The same origin log was delivered twice. The second delivery is ignored.
    event Duplicate(bytes32 indexed eventId);

    event Reclaimed(bytes32 indexed commitmentId, address indexed sponsor, address token, uint128 amount);
    event Claimed(address indexed beneficiary, address indexed token, uint256 amount);

    /*//////////////////////////////////////////////////////////////
                               CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Gas forwarded to the payout token transfer. A token that needs more falls back to escrow, so a hostile
    ///         or heavy token cannot make a release fail.
    uint256 public constant TRANSFER_GAS_CAP = 100_000;

    /// @notice Most payouts one callback makes. The rest stay Funded and `release` pays them.
    uint256 public constant MAX_AUTO_RELEASES = 4;

    /// @notice Most commitments one callback looks at, newest first, so the loop is bounded whatever the list holds.
    uint256 public constant MAX_SCAN = 16;

    /// @notice Gas that must remain before starting one more automatic payout: the capped token transfer, the
    ///         bookkeeping and the receipt, with headroom. Below it the callback stops and leaves the rest to `release`.
    uint256 public constant GAS_PER_AUTO_RELEASE = 160_000;

    /// @notice Floor for MIN_RECLAIM_DELAY (audit C-14). Zero would let a sponsor reclaim in the commit block.
    uint64 public constant MIN_RECLAIM_DELAY_FLOOR = 10 minutes;

    /*//////////////////////////////////////////////////////////////
                                STORAGE
    //////////////////////////////////////////////////////////////*/

    /// @notice Shortest allowed gap between funding and reclaim. Protects a beneficiary from a sponsor pulling the
    ///         commitment back at the moment the origin event is in flight.
    uint64 public immutable MIN_RECLAIM_DELAY;

    mapping(bytes32 commitmentId => Commitment) private _commitments;

    /// @notice Proofs recorded by authenticated callbacks. Keyed by `eventIdOf`.
    mapping(bytes32 eventId => Proof) private _proofs;

    /// @notice Every proof recorded for a key, in the order recorded (so in increasing `seq`). Only authenticated
    ///         callbacks append, so a list holds only real origin events for that key (audit R-01).
    mapping(bytes32 keyId => bytes32[]) private _keyProofs;

    /// @notice Every commitment funded for a key, oldest first. Lets a callback find what a proof pays.
    mapping(bytes32 keyId => bytes32[]) private _keyCommitments;

    /// @notice Payouts whose direct transfer failed, claimable by the beneficiary with `claim`.
    mapping(address beneficiary => mapping(address token => uint256)) public escrowed;

    /// @notice Number of commitments released by proven origin events.
    uint256 public releasedCount;

    /// @dev Reentrancy lock and the commit/proof sequence share one slot, which every entry point already writes.
    uint128 private _lock = 1;
    uint64 private _seq;

    /*//////////////////////////////////////////////////////////////
                              CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @param callbackProxy_ Callback proxy of this chain, from the Reactive "Origins & Destinations" table.
    /// @param callbackSender_ The WracklineWatch address. Immutable. A wrong value means redeploying this contract.
    /// @param minReclaimDelay_ Minimum seconds between funding and reclaim. At least MIN_RECLAIM_DELAY_FLOOR.
    constructor(IPayable callbackProxy_, address callbackSender_, uint64 minReclaimDelay_)
        payable
        AbstractCallback(callbackProxy_, callbackSender_)
    {
        if (
            address(callbackProxy_) == address(0) || callbackSender_ == address(0)
                || minReclaimDelay_ < MIN_RECLAIM_DELAY_FLOOR
        ) revert InvalidParams();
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
    ///      because the gate promises exactly `amount` to the beneficiary. The id includes `msg.sender`.
    function commit(CommitParams calldata p_) external nonReentrant returns (bytes32 id) {
        if (
            p_.originChainId == 0 || p_.originContract == address(0) || p_.key == bytes32(0)
                || p_.beneficiary == address(0) || p_.amount == 0 || p_.token.code.length == 0
        ) revert InvalidParams();

        // uint64 holds timestamps until the year 584 billion. The truncation cannot occur.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint64 minimum = uint64(block.timestamp) + MIN_RECLAIM_DELAY;
        if (p_.reclaimAfter < minimum) revert ReclaimTooSoon(p_.reclaimAfter, minimum);

        id = commitmentIdOf(p_.originChainId, p_.originContract, p_.key, msg.sender, p_.requiredTopic0);
        Commitment storage c = _commitments[id];
        if (c.status != Status.None) revert AlreadyCommitted(id);

        c.sponsor = msg.sender;
        c.beneficiary = p_.beneficiary;
        c.token = p_.token;
        c.amount = p_.amount;
        c.minOriginAmount = p_.minOriginAmount;
        c.reclaimAfter = p_.reclaimAfter;
        c.status = Status.Funded;
        c.createdSeq = ++_seq;
        c.keyId = keyIdOf(p_.originChainId, p_.originContract, p_.key);
        if (p_.requiredTopic0 != 0) c.requiredTopic0 = p_.requiredTopic0;
        _keyCommitments[c.keyId].push(id);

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
            p_.reclaimAfter,
            p_.requiredTopic0
        );
    }

    /// @notice Sponsor recovers an unreleased commitment after `reclaimAfter`. This is the only recovery path for an
    ///         origin event that never happened or whose callback never landed.
    function reclaim(bytes32 id_) external nonReentrant {
        Commitment storage c = _commitments[id_];
        if (c.status != Status.Funded) revert NotFunded(id_, c.status);
        if (msg.sender != c.sponsor) revert NotSponsor(msg.sender, c.sponsor);
        // Validator timestamp drift is seconds. The reclaim delay is at least ten minutes, so drift does not matter.
        // forge-lint: disable-next-line(block-timestamp)
        if (block.timestamp < c.reclaimAfter) revert ReclaimLocked(c.reclaimAfter);
        // Audit R-01: once a proof that releases this commitment is on the gate, the beneficiary has been earned the
        // payout, so the sponsor may not take it back. Proofs are appended in increasing seq, so scanning from the
        // newest and stopping at the commit's position only reads proofs recorded after the commit.
        bytes32 releasing = _releasingProof(c);
        if (releasing != bytes32(0)) revert ReleasableByProof(id_, releasing);

        c.status = Status.Reclaimed;
        _pushOrRevert(c.token, c.sponsor, c.amount);
        emit Reclaimed(id_, c.sponsor, c.token, c.amount);
    }

    /*//////////////////////////////////////////////////////////////
                              CALLBACK ENTRY
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IWracklineGate
    /// @dev Records the proof, then pays the funded commitments it releases (`_autoRelease`).
    ///      Two guards, both required. `onlyServiceProvider` proves the caller is the callback proxy. Without it
    ///      anyone could call this and pass any `rvmId_`. `onlyCallbackSender` proves the injected address is the one
    ///      reactive contract this gate trusts. Without it any reactive contract could drive this gate.
    ///
    ///      Bounded by MAX_AUTO_RELEASES, MAX_SCAN and the gas guard. Nothing here reverts on a business-logic miss,
    ///      because a reverting callback still bills this contract and leaves no on-chain reason.
    function route(
        address rvmId_,
        uint256 originChainId_,
        address originContract_,
        bytes32 key_,
        uint256 originTopic0_,
        uint256 originAmount_,
        uint256 originTxHash_,
        uint256 originLogIndex_
    ) external override nonReentrant onlyServiceProvider onlyCallbackSender(rvmId_) {
        bytes32 eventId = eventIdOf(originChainId_, originContract_, originTxHash_, originLogIndex_);
        Proof storage p = _proofs[eventId];
        if (p.seq != 0) {
            emit Duplicate(eventId);
            return;
        }
        bytes32 keyId = keyIdOf(originChainId_, originContract_, key_);
        p.keyId = keyId;
        p.topic0 = originTopic0_;
        // forge-lint: disable-next-line(unsafe-typecast)
        p.originAmount = originAmount_ > type(uint128).max ? type(uint128).max : uint128(originAmount_);
        p.seq = ++_seq;
        p.originTxHash = bytes32(originTxHash_);
        _keyProofs[keyId].push(eventId);
        emit Proven(eventId, keyId, originTopic0_, originAmount_, bytes32(originTxHash_));
        _autoRelease(eventId, keyId, p);
    }

    /*//////////////////////////////////////////////////////////////
                                 RELEASE
    //////////////////////////////////////////////////////////////*/

    /// @notice Release a funded commitment against a recorded proof. Anyone may call it; it can only pay the
    ///         commitment's beneficiary. Find `eventId_` in the `Proven` events for the commitment's `keyId`.
    function release(bytes32 id_, bytes32 eventId_) external nonReentrant {
        Commitment storage c = _commitments[id_];
        if (c.status != Status.Funded) revert NotFunded(id_, c.status);
        Proof storage p = _proofs[eventId_];
        if (p.seq == 0) revert NotProven(eventId_);
        if (p.keyId != c.keyId) revert WrongKey(id_, eventId_);
        uint256 required = c.requiredTopic0;
        if (required != 0 && p.topic0 != required) revert WrongOutcome(required, p.topic0);
        if (p.seq < c.createdSeq) revert ProvenBeforeCommit(id_, eventId_);
        uint128 originAmount = p.originAmount;
        if (originAmount < c.minOriginAmount) revert BelowMinimum(originAmount, c.minOriginAmount);

        c.status = Status.Released;
        unchecked {
            ++releasedCount;
        }

        bool delivered = _tryPush(c.token, c.beneficiary, c.amount);
        if (!delivered) escrowed[c.beneficiary][c.token] += c.amount;

        emit Wracklined(id_, eventId_, c.beneficiary, c.token, c.amount, originAmount, p.originTxHash, delivered);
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

    /// @notice Event ids of every proof recorded for `keyId_`, oldest first.
    function proofsOfKey(bytes32 keyId_) external view returns (bytes32[] memory) {
        return _keyProofs[keyId_];
    }

    /// @notice The newest recorded proof that would release commitment `id_` now, or zero if there is none.
    function releasingProofOf(bytes32 id_) external view returns (bytes32) {
        Commitment storage c = _commitments[id_];
        if (c.status != Status.Funded) return bytes32(0);
        return _releasingProof(c);
    }

    /// @notice Commitment ids funded for `keyId_`, oldest first.
    function commitmentsOfKey(bytes32 keyId_) external view returns (bytes32[] memory) {
        return _keyCommitments[keyId_];
    }

    function proofOf(bytes32 eventId_) external view returns (Proof memory) {
        return _proofs[eventId_];
    }

    /// @notice True once an origin log has been delivered and recorded as a proof.
    function routed(bytes32 eventId_) external view returns (bool) {
        return _proofs[eventId_].seq != 0;
    }

    /// @notice The id `commit` assigns.
    /// @dev Exact derivation: keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key,
    ///      address sponsor, uint256 requiredTopic0)). `sponsor` is the `msg.sender` of `commit`.
    function commitmentIdOf(
        uint256 originChainId_,
        address originContract_,
        bytes32 key_,
        address sponsor_,
        uint256 requiredTopic0_
    ) public pure returns (bytes32) {
        return keccak256(abi.encode(originChainId_, originContract_, key_, sponsor_, requiredTopic0_));
    }

    /// @dev Exact derivation: keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key)).
    function keyIdOf(uint256 originChainId_, address originContract_, bytes32 key_) public pure returns (bytes32) {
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

    /// @dev Pay the funded commitments for `keyId_` that proof `p` releases. Newest first. Never reverts: a commitment
    ///      that does not match is skipped, the payout transfer is capped and falls back to escrow, and the loop stops
    ///      on its bounds or when gas runs low.
    function _autoRelease(bytes32 eventId_, bytes32 keyId_, Proof storage p) private {
        bytes32[] storage list = _keyCommitments[keyId_];
        uint256 released;
        uint256 scanned;
        bool more;
        for (uint256 i = list.length; i > 0; --i) {
            if (scanned == MAX_SCAN || released == MAX_AUTO_RELEASES) {
                more = true;
                break;
            }
            ++scanned;
            bytes32 id = list[i - 1];
            if (!_matches(_commitments[id], p)) continue;
            if (gasleft() < GAS_PER_AUTO_RELEASE) {
                more = true;
                break;
            }
            _payOut(id, eventId_, p);
            unchecked {
                ++released;
            }
        }
        emit AutoRelease(eventId_, keyId_, released, scanned, more);
    }

    /// @dev True when `c` is still funded and proof `p` releases it: recorded after the commit, right outcome,
    ///      at least the minimum amount. The same rules `release` enforces, as a yes or no.
    function _matches(Commitment storage c, Proof storage p) private view returns (bool) {
        if (c.status != Status.Funded || c.createdSeq > p.seq) return false;
        uint256 required = c.requiredTopic0;
        if (required != 0 && p.topic0 != required) return false;
        return p.originAmount >= c.minOriginAmount;
    }

    /// @dev Mark released, push the payout (escrow on failure) and emit the receipt.
    function _payOut(bytes32 id_, bytes32 eventId_, Proof storage p) private {
        Commitment storage c = _commitments[id_];
        c.status = Status.Released;
        unchecked {
            ++releasedCount;
        }
        bool delivered = _tryPush(c.token, c.beneficiary, c.amount);
        if (!delivered) escrowed[c.beneficiary][c.token] += c.amount;
        emit Wracklined(id_, eventId_, c.beneficiary, c.token, c.amount, p.originAmount, p.originTxHash, delivered);
    }

    /// @dev Newest proof recorded after the commit that satisfies its outcome and minimum, or zero.
    function _releasingProof(Commitment storage c) private view returns (bytes32) {
        bytes32[] storage list = _keyProofs[c.keyId];
        uint64 created = c.createdSeq;
        uint256 required = c.requiredTopic0;
        uint128 minimum = c.minOriginAmount;
        for (uint256 i = list.length; i > 0; --i) {
            bytes32 eventId = list[i - 1];
            Proof storage p = _proofs[eventId];
            if (p.seq < created) break;
            if ((required == 0 || p.topic0 == required) && p.originAmount >= minimum) return eventId;
        }
        return bytes32(0);
    }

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
