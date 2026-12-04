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
/// @dev Order independence is the design point: an epoch is cleared only once the engine has seen exactly the count the
///      close event reports, so it does not matter whether the close log arrives before or after some obligations, and
///      a re-delivered log cannot double-clear (an epoch flips to cleared once). `react()` never reverts.
contract ClearingEngine is AbstractReactive {
    uint256 internal constant REGISTERED_TOPIC =
        uint256(keccak256("ObligationRegistered(uint256,uint256,address,address,uint256)"));
    uint256 internal constant CLEARING_TOPIC = uint256(keccak256("ClearingRequested(uint256,uint256)"));

    error InvalidConfig();

    event Seen(uint256 topic0, uint256 epoch);
    event EpochCleared(uint256 indexed epoch, uint256 obligations, uint256 payments);
    event ClearPending(uint256 indexed epoch, uint256 have, uint256 need);
    event AlreadyCleared(uint256 indexed epoch);

    uint256 public immutable ORIGIN_CHAIN_ID;
    address public immutable LEDGER;
    uint256 public immutable DESTINATION_CHAIN_ID;
    address public immutable VAULT;
    uint64 public immutable CALLBACK_GAS_LIMIT;
    uint256 public immutable MAX_PARTICIPANTS;

    // Per epoch: the obligations seen so far, and whether it has been cleared.
    mapping(uint256 => ClearingMath.Obligation[]) private _obligations;
    mapping(uint256 => bool) public cleared;
    /// @notice The count announced by a ClearingRequested for an epoch. Zero until the close log is seen.
    mapping(uint256 => uint256) public announcedCount;
    mapping(uint256 => bool) public closeSeen;

    uint256 public seen;
    uint256 public epochsCleared;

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
                || callbackGasLimit < 100_000 || maxParticipants < 2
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
            if (cleared[epoch]) return;
            address debtor = address(uint160(log_.topic3));
            (address creditor, uint256 amount) = abi.decode(log_.data, (address, uint256));
            _obligations[epoch].push(ClearingMath.Obligation({ debtor: debtor, creditor: creditor, amount: amount }));
            emit Seen(log_.topic0, epoch);
            _tryClear(epoch);
        } else if (log_.topic0 == CLEARING_TOPIC) {
            // ClearingRequested(epoch indexed, count). count is the only data word.
            if (log_.opCode != 2 || log_.data.length < 32) return;
            uint256 epoch = log_.topic1;
            if (cleared[epoch]) return;
            announcedCount[epoch] = abi.decode(log_.data, (uint256));
            closeSeen[epoch] = true;
            emit Seen(log_.topic0, epoch);
            _tryClear(epoch);
        }
    }

    /// @dev Clear only when the close has been seen AND every announced obligation has arrived. Guarantees correctness
    ///      regardless of log order.
    function _tryClear(uint256 epoch) private {
        if (!closeSeen[epoch] || cleared[epoch]) return;
        uint256 have = _obligations[epoch].length;
        uint256 need = announcedCount[epoch];
        if (have < need) {
            emit ClearPending(epoch, have, need);
            return;
        }

        cleared[epoch] = true;
        ++epochsCleared;

        ClearingMath.Payment[] memory payments = ClearingMath.clear(_obligations[epoch], MAX_PARTICIPANTS);
        emit EpochCleared(epoch, have, payments.length);
        if (payments.length == 0) return; // a perfectly balanced epoch needs no settlement

        address[] memory from = new address[](payments.length);
        address[] memory to = new address[](payments.length);
        uint256[] memory amount = new uint256[](payments.length);
        for (uint256 i = 0; i < payments.length; ++i) {
            from[i] = payments[i].from;
            to[i] = payments[i].to;
            amount[i] = payments[i].amount;
        }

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

    function obligationsSeen(uint256 epoch) external view returns (uint256) {
        return _obligations[epoch].length;
    }
}
