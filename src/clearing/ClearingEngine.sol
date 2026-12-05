// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ISystemContract } from "@reactive/src/interfaces/ISystemContract.sol";
import { IReactive } from "@reactive/src/interfaces/IReactive.sol";
import { AbstractReactive } from "@reactive/src/base/AbstractReactive.sol";
import { ClearingMath } from "./ClearingMath.sol";
import { ISettlementVault } from "./ISettlementVault.sol";

/// @title ClearingEngine  (EXPERIMENT)
/// @notice Reactive contract (Reactive Lasna). It watches one ObligationLedger: it accumulates obligations as they are
///         registered, and when the ledger closes an epoch it nets them and requests a callback that applies the net
///         payments in the SettlementVault. The netting runs on Lasna; only the result crosses to the destination.
///
/// @dev Order independence and redelivery safety are the design points:
///      - Obligations are stored by their ledger sequence number. A redelivered `ObligationRegistered` with a seq
///        already seen is ignored (`DuplicateObligation`) and never displaces the first delivery (audit C-04).
///      - An epoch is cleared only once the close has been seen AND every seq in [0, count) is present, so it does not
///        matter in which order the logs arrive.
///      - An epoch is finalised once (`cleared`), either cleared or failed.
///      - `react()` does not revert on any payload. Out-of-range amounts are rejected with an event and fail the
///        epoch; the clearing math runs in an external self-call, so an unexpected failure marks the epoch `failed`
///        and emits `EpochFailed` instead of reverting (audit C-01, C-02).
///      - Every finalised epoch requests a settlement callback, including a balanced or failed one (with no
///        payments), because the vault must release the collateral the ledger locked.
contract ClearingEngine is AbstractReactive {
    uint256 internal constant REGISTERED_TOPIC =
        uint256(keccak256("ObligationRegistered(uint256,uint256,address,address,uint256)"));
    uint256 internal constant CLEARING_TOPIC = uint256(keccak256("ClearingRequested(uint256,uint256)"));

    /// @notice Largest amount the engine accepts. Matches ObligationLedger.MAX_AMOUNT.
    uint256 public constant MAX_AMOUNT = type(uint128).max;
    /// @notice Largest announced count the engine will clear. Matches ObligationLedger.MAX_OBLIGATIONS_LIMIT.
    uint256 public constant MAX_OBLIGATIONS = 32;

    /// @dev `ObligationRejected.reason` codes.
    uint8 internal constant REJECT_AMOUNT = 1;
    uint8 internal constant REJECT_SEQ = 2;
    uint8 internal constant REJECT_PARTY = 3;

    error InvalidConfig();

    event Seen(uint256 topic0, uint256 epoch);
    event EpochCleared(uint256 indexed epoch, uint256 obligations, uint256 payments);
    event ClearPending(uint256 indexed epoch, uint256 have, uint256 need);
    event AlreadyCleared(uint256 indexed epoch);
    event DuplicateObligation(uint256 indexed epoch, uint256 indexed seq);
    event ObligationRejected(uint256 indexed epoch, uint256 indexed seq, uint8 reason);
    /// @notice The epoch cannot be cleared. `reason` is the revert data of the clearing math, or empty when an
    ///         obligation was rejected or the announced count is out of range. Collateral is released with an empty
    ///         settlement.
    event EpochFailed(uint256 indexed epoch, bytes reason);

    struct Stored {
        address debtor;
        bool present;
        bool rejected;
        address creditor;
        uint256 amount;
    }

    uint256 public immutable ORIGIN_CHAIN_ID;
    address public immutable LEDGER;
    uint256 public immutable DESTINATION_CHAIN_ID;
    address public immutable VAULT;
    uint64 public immutable CALLBACK_GAS_LIMIT;
    uint256 public immutable MAX_PARTICIPANTS;

    // Per epoch: the obligations seen so far by seq, how many distinct seqs, and whether it is finalised.
    mapping(uint256 epoch => mapping(uint256 seq => Stored)) private _obligations;
    mapping(uint256 => uint256) private _distinct;
    /// @notice True once the epoch is finalised: cleared, or failed (see `failed`).
    mapping(uint256 => bool) public cleared;
    mapping(uint256 => bool) public failed;
    /// @notice The count announced by a ClearingRequested for an epoch. Zero until the close log is seen.
    mapping(uint256 => uint256) public announcedCount;
    mapping(uint256 => bool) public closeSeen;

    uint256 public seen;
    uint256 public epochsCleared;
    uint256 public epochsFailed;

    constructor(
        uint256 originChainId,
        address ledger,
        uint256 destinationChainId,
        address vault,
        uint64 callbackGasLimit,
        uint256 maxParticipants
    ) payable {
        if (
            originChainId == 0 || ledger == address(0) || destinationChainId == 0 || vault == address(0)
                || callbackGasLimit < 100_000 || maxParticipants < 2 || maxParticipants > 16
        ) revert InvalidConfig();
        ORIGIN_CHAIN_ID = originChainId;
        LEDGER = ledger;
        DESTINATION_CHAIN_ID = destinationChainId;
        VAULT = vault;
        CALLBACK_GAS_LIMIT = callbackGasLimit;
        MAX_PARTICIPANTS = maxParticipants;

        SYSTEM.subscribe(originChainId, ledger, REGISTERED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(originChainId, ledger, CLEARING_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external override onlySystem {
        ++seen;
        if (log_.chainId != ORIGIN_CHAIN_ID || log_.contractAddress != LEDGER) return;

        if (log_.topic0 == REGISTERED_TOPIC) {
            // ObligationRegistered(epoch indexed, seq indexed, debtor indexed, creditor, amount). Three indexed topics,
            // so debtor is topic3 and (creditor, amount) are the data.
            if (log_.opCode != 4 || log_.data.length < 64) return;
            uint256 epoch = log_.topic1;
            uint256 seq = log_.topic2;
            if (cleared[epoch]) {
                emit AlreadyCleared(epoch);
                return;
            }
            if (closeSeen[epoch] && seq >= announcedCount[epoch]) {
                emit ObligationRejected(epoch, seq, REJECT_SEQ);
                return;
            }
            Stored storage s = _obligations[epoch][seq];
            if (s.present) {
                emit DuplicateObligation(epoch, seq);
                return;
            }
            // Decode by slicing words, not abi.decode, so a dirty address word cannot revert react().
            address debtor = address(uint160(log_.topic3));
            address creditor = address(uint160(uint256(bytes32(log_.data[:32]))));
            uint256 amount = uint256(bytes32(log_.data[32:64]));
            s.present = true;
            ++_distinct[epoch];
            if (amount == 0 || amount > MAX_AMOUNT) {
                s.rejected = true;
                emit ObligationRejected(epoch, seq, REJECT_AMOUNT);
            } else if (debtor == address(0) || creditor == address(0) || debtor == creditor) {
                s.rejected = true;
                emit ObligationRejected(epoch, seq, REJECT_PARTY);
            } else {
                s.debtor = debtor;
                s.creditor = creditor;
                s.amount = amount;
            }
            emit Seen(log_.topic0, epoch);
            _tryClear(epoch);
        } else if (log_.topic0 == CLEARING_TOPIC) {
            // ClearingRequested(epoch indexed, count). count is the only data word.
            if (log_.opCode != 2 || log_.data.length < 32) return;
            uint256 epoch = log_.topic1;
            if (cleared[epoch] || closeSeen[epoch]) {
                emit AlreadyCleared(epoch);
                return;
            }
            announcedCount[epoch] = uint256(bytes32(log_.data[:32]));
            closeSeen[epoch] = true;
            emit Seen(log_.topic0, epoch);
            _tryClear(epoch);
        }
    }

    /// @notice The clearing math, exposed so `react()` can run it in a self-call and survive any revert. Pure, so
    ///         calling it directly changes nothing.
    function computePayments(ClearingMath.Obligation[] memory obligations, uint256 maxParticipants)
        external
        pure
        returns (ClearingMath.Payment[] memory)
    {
        return ClearingMath.clear(obligations, maxParticipants);
    }

    /// @dev Clear only when the close has been seen AND every announced seq has arrived.
    function _tryClear(uint256 epoch) private {
        if (!closeSeen[epoch] || cleared[epoch]) return;
        uint256 need = announcedCount[epoch];
        if (need == 0 || need > MAX_OBLIGATIONS) {
            _fail(epoch, "");
            return;
        }
        uint256 have = _distinct[epoch];
        if (have < need) {
            emit ClearPending(epoch, have, need);
            return;
        }

        ClearingMath.Obligation[] memory obs = new ClearingMath.Obligation[](need);
        bool poisoned;
        for (uint256 i = 0; i < need; ++i) {
            Stored storage s = _obligations[epoch][i];
            // Only reachable with seqs outside [0, need) delivered before the close: wait for the real ones.
            if (!s.present) {
                emit ClearPending(epoch, have, need);
                return;
            }
            if (s.rejected) poisoned = true;
            obs[i] = ClearingMath.Obligation({ debtor: s.debtor, creditor: s.creditor, amount: s.amount });
        }
        if (poisoned) {
            _fail(epoch, "");
            return;
        }

        ClearingMath.Payment[] memory payments;
        try this.computePayments(obs, MAX_PARTICIPANTS) returns (ClearingMath.Payment[] memory p) {
            payments = p;
        } catch (bytes memory reason) {
            _fail(epoch, reason);
            return;
        }

        cleared[epoch] = true;
        ++epochsCleared;
        emit EpochCleared(epoch, need, payments.length);

        address[] memory from = new address[](payments.length);
        address[] memory to = new address[](payments.length);
        uint256[] memory amount = new uint256[](payments.length);
        for (uint256 i = 0; i < payments.length; ++i) {
            from[i] = payments[i].from;
            to[i] = payments[i].to;
            amount[i] = payments[i].amount;
        }
        _requestSettlement(epoch, from, to, amount);
    }

    function _fail(uint256 epoch, bytes memory reason) private {
        cleared[epoch] = true;
        failed[epoch] = true;
        ++epochsFailed;
        emit EpochFailed(epoch, reason);
        // An empty settlement releases every lock now instead of after the vault's deadline.
        _requestSettlement(epoch, new address[](0), new address[](0), new uint256[](0));
    }

    function _requestSettlement(uint256 epoch, address[] memory from, address[] memory to, uint256[] memory amount)
        private
    {
        bytes memory payload = abi.encodeCall(ISettlementVault.applyNetting, (address(0), epoch, from, to, amount));
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: DESTINATION_CHAIN_ID, recipient: VAULT, gasLimit: CALLBACK_GAS_LIMIT, payload: payload
            })
        );
    }

    function coverDebt() external {
        _coverDebt();
    }

    /// @notice Distinct obligations (by seq) seen for an epoch, including rejected ones.
    function obligationsSeen(uint256 epoch) external view returns (uint256) {
        return _distinct[epoch];
    }

    /// @notice The obligation stored for (epoch, seq). `present` is false if it has not arrived.
    function obligationAt(uint256 epoch, uint256 seq) external view returns (Stored memory) {
        return _obligations[epoch][seq];
    }
}
