# Release stack

> WracklineWatch on Reactive Lasna and WracklineGate on Base Sepolia. Functions, events, errors and structs from the generated ABIs.

How the two fit together is on [How release works](../../learn/release.md). Addresses:
[Deployments](../deployments.md#live).

## WracklineGateAuto

Base Sepolia. Escrows commitments, records proofs from authenticated callbacks, **pays the commitments a proof releases in
the same callback**, and emits the receipt. No owner, no pause, no rescue: the external surface is exactly 26 functions,
pinned by the SDK's ABI test. They are the 22 of the earlier gate plus `commitmentsOfKey` and three limits.

Limits per callback: `MAX_AUTO_RELEASES` = 4 payouts, `MAX_SCAN` = 16 commitments looked at (newest first), and the loop
stops when less than `GAS_PER_AUTO_RELEASE` = 160,000 gas remains. A commitment it did not reach stays Funded, and `release`
pays it.

- `commit(CommitParams)`: anyone; the sender becomes the sponsor. Pulls exactly `amount`; refuses fee-on-transfer and
  rebasing tokens, a token without code, and `reclaimAfter` earlier than now plus `MIN_RECLAIM_DELAY`.
- `route(…)`: the callback entry, `nonReentrant`, `onlyServiceProvider`, `onlyCallbackSender`. Records a proof (`Proven`)
  or a `Duplicate`, then pays the matching funded commitments (`Wracklined` for each) and emits `AutoRelease(eventId, keyId,
  released, scanned, more)`. `more` is true when matching commitments may remain. Never reverts on a business miss; the
  payout transfer is gas-capped and falls back to escrow.
- `release(id, eventId)`: anyone; the fallback for what the automatic payout did not reach. Pays only the beneficiary, or
  escrows on a failed transfer. Emits `Wracklined`.
- `reclaim(id)`: the sponsor, from `reclaimAfter`, while no recorded proof would release it (`ReleasableByProof`).
- `claim(token)`: the beneficiary withdraws an escrowed payout.
- Views: `commitmentOf`, `proofOf`, `routed`, `proofsOfKey(keyId)` (oldest first), `commitmentsOfKey(keyId)` (oldest first),
  `releasingProofOf(id)`, the id helpers `commitmentIdOf`, `keyIdOf`, `eventIdOf`, and `MIN_RECLAIM_DELAY_FLOOR` (600).

Gas, measured in `test/AutoGas.t.sol`: `route` with one payout about 258,000; with four honest payouts about 394,000; and
with four tokens that each burn their whole 100,000 allowance about 787,000, the worst case. The watch requests 1,000,000 for
the callback. The live callback `auto-n1` used 273,522.

Generated from `wracklineGateAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/main/packages/sdk/src/abis.ts) at [`19ac5a0`](https://github.com/Jaydearcadian/Wrackline/tree/19ac5a0e590633e05c01ede3a654b24613b292eb).

**Constructor:** `constructor(address callbackProxy_, address callbackSender_, uint64 minReclaimDelay_)` payable. Accepts plain ETH (`receive`).

**Functions (26)**

| Function | Mutability | Returns |
|---|---|---|
| `_CALLBACK_SENDER()` | view | `address` |
| `_SERVICE_PROVIDER()` | view | `address` |
| `claim(address token_)` | nonpayable |   |
| `commit(CommitParams p_)` | nonpayable | `bytes32 id` |
| `commitmentIdOf(uint256 originChainId_, address originContract_, bytes32 key_, address sponsor_, uint256 requiredTopic0_)` | pure | `bytes32` |
| `commitmentOf(bytes32 id_)` | view | `Commitment` |
| `commitmentsOfKey(bytes32 keyId_)` | view | `bytes32[]` |
| `coverDebt()` | nonpayable |   |
| `escrowed(address beneficiary, address token)` | view | `uint256` |
| `eventIdOf(uint256 originChainId_, address originContract_, uint256 txHash_, uint256 logIndex_)` | pure | `bytes32` |
| `GAS_PER_AUTO_RELEASE()` | view | `uint256` |
| `keyIdOf(uint256 originChainId_, address originContract_, bytes32 key_)` | pure | `bytes32` |
| `MAX_AUTO_RELEASES()` | view | `uint256` |
| `MAX_SCAN()` | view | `uint256` |
| `MIN_RECLAIM_DELAY()` | view | `uint64` |
| `MIN_RECLAIM_DELAY_FLOOR()` | view | `uint64` |
| `pay(uint256 amount_)` | nonpayable |   |
| `proofOf(bytes32 eventId_)` | view | `Proof` |
| `proofsOfKey(bytes32 keyId_)` | view | `bytes32[]` |
| `reclaim(bytes32 id_)` | nonpayable |   |
| `release(bytes32 id_, bytes32 eventId_)` | nonpayable |   |
| `releasedCount()` | view | `uint256` |
| `releasingProofOf(bytes32 id_)` | view | `bytes32` |
| `route(address rvmId_, uint256 originChainId_, address originContract_, bytes32 key_, uint256 originTopic0_, uint256 originAmount_, uint256 originTxHash_, uint256 originLogIndex_)` | nonpayable |   |
| `routed(bytes32 eventId_)` | view | `bool` |
| `TRANSFER_GAS_CAP()` | view | `uint256` |

**Events (7)**

| Event |
|---|
| `AutoRelease(bytes32 indexed eventId, bytes32 indexed keyId, uint256 released, uint256 scanned, bool more)` |
| `Claimed(address indexed beneficiary, address indexed token, uint256 amount)` |
| `Committed(bytes32 indexed commitmentId, address indexed sponsor, address indexed beneficiary, uint256 originChainId, address originContract, bytes32 key, address token, uint128 amount, uint128 minOriginAmount, uint64 reclaimAfter, uint256 requiredTopic0)` |
| `Duplicate(bytes32 indexed eventId)` |
| `Proven(bytes32 indexed eventId, bytes32 indexed keyId, uint256 indexed topic0, uint256 originAmount, bytes32 originTxHash)` |
| `Reclaimed(bytes32 indexed commitmentId, address indexed sponsor, address token, uint128 amount)` |
| `Wracklined(bytes32 indexed commitmentId, bytes32 indexed eventId, address indexed beneficiary, address token, uint128 amount, uint256 originAmount, bytes32 originTxHash, bool delivered)` |

**Errors (19)**

| Error |
|---|
| `AlreadyCommitted(bytes32 commitmentId)` |
| `BelowMinimum(uint128 originAmount, uint128 minimum)` |
| `CallbackNotAuthorized(address sender_, address expectedSender_)` |
| `InsufficientFunds(uint256 required_, uint256 available_)` |
| `InvalidParams()` |
| `NotAuthorized(address sender_, address provider_)` |
| `NotFunded(bytes32 commitmentId, uint8 status)` |
| `NothingToClaim()` |
| `NotProven(bytes32 eventId)` |
| `NotSponsor(address caller, address sponsor)` |
| `ProvenBeforeCommit(bytes32 commitmentId, bytes32 eventId)` |
| `ReclaimLocked(uint64 reclaimAfter)` |
| `ReclaimTooSoon(uint64 reclaimAfter, uint64 minimum)` |
| `Reentrancy()` |
| `ReleasableByProof(bytes32 commitmentId, bytes32 eventId)` |
| `TokenTransferFailed()` |
| `TransferFailed()` |
| `WrongKey(bytes32 commitmentId, bytes32 eventId)` |
| `WrongOutcome(uint256 requiredTopic0, uint256 topic0)` |

**Structs**

| Struct | Fields |
|---|---|
| `CommitParams` | `uint256 originChainId, address originContract, bytes32 key, address beneficiary, address token, uint128 amount, uint128 minOriginAmount, uint64 reclaimAfter, uint256 requiredTopic0` |
| `Commitment` | `address sponsor, address beneficiary, address token, uint128 amount, uint128 minOriginAmount, uint64 reclaimAfter, uint8 status, uint64 createdSeq, bytes32 keyId, uint256 requiredTopic0` |
| `Proof` | `bytes32 keyId, uint256 topic0, uint128 originAmount, uint64 seq, bytes32 originTxHash` |

## WracklineWatch

Reactive Lasna. Subscribes to 1 to 8 origins fixed at construction, counts every log, filters, and requests one
callback to the gate per accepted event. `react()` never reverts.

- Constructor: `(Origin[] origins, uint256 destinationChainId, uint64 callbackGasLimit) payable`, with
  `Origin = (chainId, emitter, topic0, kind, minOriginAmount)` and `callbackGasLimit` at least 100,000.
- Owner: `setGate` once, `pause` (unsubscribes; queued logs are skipped as `skippedPaused`), `resume` (settles debt, then
  resubscribes). The owner can't move funds, change origins or change the destination. `coverDebt` is open to anyone.
- Counters: `seen`, `requested`, `skippedUnrecognised`, `skippedMalformed`, `skippedDust`, `skippedNoGate`,
  `skippedPaused`.
- Callback payload: `route(address(0), chainId, emitter, key, log.topic0, amount, txHash, logIndex)`. Reactive Network
  overwrites the first slot with the watch's address.

Generated from `wracklineWatchAbi` in [`packages/sdk/src/abis.ts`](https://github.com/Jaydearcadian/Wrackline/blob/main/packages/sdk/src/abis.ts) at [`19ac5a0`](https://github.com/Jaydearcadian/Wrackline/tree/19ac5a0e590633e05c01ede3a654b24613b292eb).

**Constructor:** `constructor(Origin[] origins_, uint256 destinationChainId_, uint64 callbackGasLimit_)` payable. Accepts plain ETH (`receive`).

**Functions (23)**

| Function | Mutability | Returns |
|---|---|---|
| `_SERVICE_PROVIDER()` | view | `address` |
| `active()` | view | `bool` |
| `CALLBACK_GAS_LIMIT()` | view | `uint64` |
| `coverDebt()` | nonpayable |   |
| `DESTINATION_CHAIN_ID()` | view | `uint256` |
| `gate()` | view | `address` |
| `MAX_ORIGINS()` | view | `uint256` |
| `MIN_CALLBACK_GAS()` | view | `uint64` |
| `originAt(uint256 index_)` | view | `Origin` |
| `originCount()` | view | `uint256` |
| `OWNER()` | view | `address` |
| `pause()` | nonpayable |   |
| `pay(uint256 amount_)` | nonpayable |   |
| `react(LogRecord log_)` | nonpayable |   |
| `requested()` | view | `uint256` |
| `resume()` | nonpayable |   |
| `seen()` | view | `uint256` |
| `setGate(address gate_)` | nonpayable |   |
| `skippedDust()` | view | `uint256` |
| `skippedMalformed()` | view | `uint256` |
| `skippedNoGate()` | view | `uint256` |
| `skippedPaused()` | view | `uint256` |
| `skippedUnrecognised()` | view | `uint256` |

**Events (6)**

| Event |
|---|
| `Callback(uint256 indexed chainId_, address indexed contract_, uint64 indexed gasLimit_, bytes payload_)` |
| `GateSet(address indexed gate)` |
| `Requested(uint256 indexed count, bytes32 indexed key, uint256 indexed originChainId, uint256 originAmount, uint256 originTxHash, uint256 originLogIndex)` |
| `Seen(uint256 indexed count, uint256 indexed chainId, address indexed emitter, uint256 topic0, uint256 txHash)` |
| `Skipped(uint8 indexed reason, uint256 chainId, address emitter, uint256 topic0)` |
| `SubscriptionsChanged(bool active)` |

**Errors (8)**

| Error |
|---|
| `AlreadyPaused()` |
| `GateAlreadySet(address gate)` |
| `InsufficientFunds(uint256 required_, uint256 available_)` |
| `InvalidConfig()` |
| `NotAuthorized(address sender_, address provider_)` |
| `NotOwner(address caller)` |
| `NotPaused()` |
| `TransferFailed()` |

**Structs**

| Struct | Fields |
|---|---|
| `LogRecord` | `uint256 chainId, address contractAddress, uint256 topic0, uint256 topic1, uint256 topic2, uint256 topic3, bytes data, uint256 blockNumber, uint256 opCode, uint256 blockHash, uint256 txHash, uint256 logIndex` |
| `Origin` | `uint256 chainId, address emitter, uint256 topic0, uint8 kind, uint128 minOriginAmount` |
