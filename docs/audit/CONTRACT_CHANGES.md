# Contract changes from the 2026-12 audit fixes (C-01 to C-16, X-12, R-01)

For the integrator who updates `packages/sdk`, `packages/mcp`, `packages/api`, `apps/web` and `script/deploy.sh`,
`script/evidence.sh`, `script/preflight.sh`. Findings are in [contracts.md](contracts.md). The generated ABIs in
`packages/sdk/src/abis.ts` were regenerated from these contracts (`npm run gen:abis`); nothing else under `packages/` or
`apps/` was edited.

**Every contract changed and must be redeployed.** None of the live deployments in `docs/EVIDENCE.md` can be reused: the
receivers, gate and vault bind their reactive sender as an immutable, and each reactive contract's destination is set once,
so changing either side of a pair means redeploying both. (Done on 2026-12-04: the new addresses are in
`deployments/*.env` and `packages/sdk/src/deployments.ts`; the old ones are `PRE_AUDIT_DEPLOYMENTS` there.)

No new contract was added on Lasna. The Lasna set is still `WracklineWatch`, `BreakerWatch`, `DetectionWatch`,
`ClearingEngine`. Base Sepolia gains no new contract either (the ledger and vault stay separate; see the clearing section).

Contents: [deploy cost](#deploy-cost) · [WracklineGate](#wracklinegate-base-sepolia) ·
[R-01: reclaim refused once a releasing proof exists](#r-01-reclaim-refused-once-a-releasing-proof-exists) ·
[WracklineWatch](#wracklinewatch-lasna) · [IWracklineGate](#iwracklinegate) · [ObligationLedger](#obligationledger-base-sepolia) ·
[SettlementVault](#settlementvault-base-sepolia) · [ClearingEngine](#clearingengine-lasna) ·
[GuardianController](#guardiancontroller-sepolia) · [BreakerReceiver](#breakerreceiver-base-sepolia) ·
[BreakerWatch](#breakerwatch-lasna) · [DetectionWatch](#detectionwatch-lasna) · [FreezableVault / Guardable](#freezablevault--guardable-base-sepolia) ·
[MetricEmitter / WracklineEmitter](#metricemitter--wracklineemitter-sepolia) · [Foundry scripts and Config](#foundry-scripts-and-configsol) ·
[deploy order](#deploy-order) · [integrator checklist](#integrator-checklist-function-by-function)

---

## Deploy cost

Measured by `test/DeployGas.t.sol` (the CREATE frame: constructor, 32,000 CREATE charge, 200 gas per runtime byte) plus
21,000 and the initcode calldata charge computed from the bytecode (4 per zero byte, 16 per non-zero byte, 2 per word). The
system contract is a no-op in that test, so **Lasna's own `subscribe` cost is not included** (one call per subscription:
WracklineWatch 3 with real origins, BreakerWatch 1, DetectionWatch 1, ClearingEngine 2). At 112 gwei, 1,000,000 gas costs
0.112 REACT. Funding sent with the deploy (`WATCH_FUNDING`, `ENGINE_FUNDING`) is extra.

| Contract | Chain | Runtime bytes before → after | Est. deploy gas before → after | Lasna cost at 112 gwei, after |
|---|---|---|---|---|
| WracklineWatch (3 origins) | Lasna | 4,999 → 5,108 | 1,633,527 → 1,658,997 | 0.186 REACT |
| BreakerWatch | Lasna | 3,413 → 4,262 | 912,460 → 1,130,180 | 0.127 REACT |
| DetectionWatch | Lasna | 4,649 → 5,587 | 1,272,907 → 1,511,715 | 0.169 REACT |
| ClearingEngine | Lasna | 6,276 → 8,869 | 1,587,211 → 2,190,255 | 0.245 REACT |
| WracklineGate | Base Sepolia | 6,110 → 7,755 | 1,554,574 → 1,937,775 | |
| BreakerReceiver | Base Sepolia | 3,489 → 3,756 | 949,337 → 1,014,153 | |
| FreezableVault | Base Sepolia | 2,400 → 2,415 | 663,224 → 698,537 | |
| ObligationLedger | Base Sepolia | 1,048 → 3,344 | 356,310 → 890,786 (+ about 55k for `bindVault`) | |
| SettlementVault | Base Sepolia | 4,539 → 6,723 | 1,164,580 → 1,709,951 | |
| GuardianController | Sepolia | 1,181 → 1,566 | 438,661 → 527,995 | |
| MetricEmitter (demo) | Sepolia | 234 → 401 | 161,722 → 199,516 | |
| WracklineEmitter (mock) | Sepolia | 760 → 909 | 283,325 → 317,049 | |

All four Lasna contracts together: about 6.49M gas, about **0.727 REACT** before funding and subscriptions (was about
5.41M, 0.605 REACT). The largest increase is the engine (+0.068 REACT), from the de-duplication storage, the self-call that
makes the clearing math non-reverting, and the `obligationAt` view (305 bytes, about 0.007 REACT, removable if the SDK
does not need it). The breaker watches' increase is the new `pause`/`resume` (C-16).

---

## WracklineGate (Base Sepolia)

**Model change (C-05).** The callback no longer pays. `route` records a **proof** of the origin log; anyone then calls
`release(commitmentId, eventId)` to pay a matching funded commitment. Any number of sponsors can commit to one key.

### Constructor

Unchanged signature `(IPayable callbackProxy_, address callbackSender_, uint64 minReclaimDelay_) payable`.
New check (C-14): `minReclaimDelay_ >= MIN_RECLAIM_DELAY_FLOOR` (600 seconds), otherwise `InvalidParams()`.

### Id derivations (exact Solidity)

```solidity
keyId        = keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key));
commitmentId = keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key,
                                    address sponsor /* msg.sender of commit */, uint256 requiredTopic0));
eventId      = keccak256(abi.encode(uint256 originChainId, address originContract, uint256 txHash, uint256 logIndex)); // unchanged
```

Pure helpers: `commitmentIdOf(uint256,address,bytes32,address,uint256)`, `keyIdOf(uint256,address,bytes32)`,
`eventIdOf(uint256,address,uint256,uint256)` (unchanged). The old 3-argument `commitmentIdOf` is removed.

### Functions

| Change | Signature | Notes |
|---|---|---|
| changed | `commit((uint256 originChainId,address originContract,bytes32 key,address beneficiary,address token,uint128 amount,uint128 minOriginAmount,uint64 reclaimAfter,uint256 requiredTopic0))` | New last field `requiredTopic0` (C-13): 0 = any watched event for the key (old behaviour), else only that origin event signature releases it. New selector |
| changed | `route(address rvmId_,uint256 originChainId_,address originContract_,bytes32 key_,uint256 originTopic0_,uint256 originAmount_,uint256 originTxHash_,uint256 originLogIndex_)` | New `originTopic0_` (5th). Records a proof only; moves no token. New selector |
| new | `release(bytes32 id_, bytes32 eventId_)` | Anyone. Pays `beneficiary` (or escrows on a failed transfer) and emits `Wracklined` |
| new | `proofOf(bytes32 eventId) view returns (Proof)` | `Proof = (bytes32 keyId, uint256 topic0, uint128 originAmount, uint64 seq, bytes32 originTxHash)`; `seq == 0` means none |
| changed (same selector) | `routed(bytes32) view returns (bool)` | Now a function: `proofOf(eventId).seq != 0` |
| changed (same selector, new return shape) | `commitmentOf(bytes32) view returns (Commitment)` | `Commitment` gains `uint64 createdSeq, bytes32 keyId, uint256 requiredTopic0` after `status`. Decoders must use the new ABI |
| new | `commitmentIdOf(uint256,address,bytes32,address,uint256)`, `keyIdOf(uint256,address,bytes32)`, `MIN_RECLAIM_DELAY_FLOOR()` | |
| removed | `commitmentIdOf(uint256,address,bytes32)` | |

### Events and errors

- New `Proven(bytes32 indexed eventId, bytes32 indexed keyId, uint256 indexed topic0, uint256 originAmount, bytes32 originTxHash)`,
  topic0 = `keccak256("Proven(bytes32,bytes32,uint256,uint256,bytes32)")`. Emitted in the **callback** transaction.
- `Wracklined(...)` signature unchanged, but now emitted in the **release** transaction, not the callback.
- `Committed` gains a trailing `uint256 requiredTopic0` (new topic0:
  `Committed(bytes32,address,address,uint256,address,bytes32,address,uint128,uint128,uint64,uint256)`).
- Removed events `Unmatched`, `BelowMinimum` (route no longer checks commitments).
- New errors: `NotProven(bytes32 eventId)`, `WrongKey(bytes32 commitmentId, bytes32 eventId)`,
  `WrongOutcome(uint256 requiredTopic0, uint256 topic0)`, `ProvenBeforeCommit(bytes32 commitmentId, bytes32 eventId)`,
  `BelowMinimum(uint128 originAmount, uint128 minimum)`.

### Semantics to preserve in clients

- "Commit before the event" is now exact: `release` requires `proof.seq > commitment.createdSeq` (one counter shared by
  commits and proofs). A proof recorded before the commit reverts `ProvenBeforeCommit`.
- A proof whose amount is below a commitment's minimum reverts `BelowMinimum` and leaves it funded; a later, larger
  event for the same key can release it (same as before).
- Reclaim-vs-release race at `reclaimAfter` (C-14): since R-01 (below) it only exists before the proof lands. Once a
  releasing proof is on the gate, `reclaim` reverts `ReleasableByProof`.
- Gas: `route` about 166k for a fresh proof since R-01 (about 122k before; the extra cost is the append to the key's
  proof list); duplicate about 33k; `release` up to about 202k with a gas-burning token (`test/GasBudget.t.sol`).
  `Config.CALLBACK_GAS_LIMIT` (400k) is unchanged.

---

## R-01: reclaim refused once a releasing proof exists

Found by the review of the fixes ([AUDIT.md](../AUDIT.md#independent-review-of-the-fixes)), Medium. With proof and
payout in separate transactions (C-05), `reclaim` ignored recorded proofs: from `reclaimAfter` the sponsor could take
back a commitment whose origin event had been proven, if nobody had released it yet. `test/review/GateReview.t.sol`
pins the fix.

**State.** New `mapping(bytes32 keyId => bytes32[] eventIds) _keyProofs`. `route` appends the event id of every new
proof (not of a duplicate) to its key's list. Only authenticated callbacks append.

**Functions.**

| Change | Signature | Notes |
|---|---|---|
| changed (same selector) | `reclaim(bytes32 id_)` | After the sponsor, status and `reclaimAfter` checks, reads the key's list from the newest proof back, stopping at the first proof recorded before the commit. If one would pass `release` (seq after the commit, `requiredTopic0` if set, `originAmount >= minOriginAmount`), reverts `ReleasableByProof(id_, eventId)` |
| new | `proofsOfKey(bytes32 keyId_) view returns (bytes32[])` | Every proof's event id for the key, oldest first |
| new | `releasingProofOf(bytes32 id_) view returns (bytes32)` | The newest proof that would release a `Funded` commitment now; zero if none or not `Funded` |

**Errors.** New `ReleasableByProof(bytes32 commitmentId, bytes32 eventId)`.

**Unchanged.** A proof recorded before the commit, of another outcome, or below the minimum does not block a reclaim. The
race before the proof lands remains (C-14): leave the delivery latency between the expected event and `reclaimAfter`.
The external surface is 22 functions (`test_externalSurfaceIsExactlyTheReviewedList`). Gas: see the gate's semantics
above.

**Clients.**

- SDK: `getReleasingProof(clients, gate, commitmentId)` (one `releasingProofOf` read, `null` if none). `findProof` asks
  it first and returns that proof with no log scan (`match.txHash` is `0x`, `windows` 0); otherwise, or if the read
  fails, it walks the `Proven` logs as before. `prepareReclaim` lists the new requirement; the ABIs carry the views and
  the error. The `release-race` limit text says the race ends when the proof lands.
- MCP / API: `wrackline_prepare_release` (`POST /v1/prepare/release`) goes through `findProof`; the reclaim tool's
  description names `ReleasableByProof`.
- Web app: the Release page says a recorded proof blocks the reclaim, and shows a proof the gate named directly without a
  transaction link.

---

## WracklineWatch (Lasna)

- Constructor unchanged.
- Callback payload now `route(address(0), chainId, emitter, key, log.topic0, amount, txHash, logIndex)`.
- `react()` skips with `SkipReason.Paused` when `active == false` (logs the node queued before `pause()`), C-15. New
  counter `skippedPaused()`.
- Must be redeployed with the new gate (the gate's callback sender is immutable, `setGate` is one-shot).

## IWracklineGate

`route` gains `uint256 originTopic0_` as the 5th parameter (after `key_`).

---

## Clearing: design decision

Kept the preferred design: **ObligationLedger and SettlementVault stay separate contracts on Base Sepolia**, bound once.
Merging the ledger into the vault would save the `bindVault` transaction and two cross-contract calls per registration,
but would move `register`/`requestClearing` to a new address and ABI, change the engine's subscription target, and
change every SDK/MCP/web call site. Separate contracts keep the ledger's address role, events and `register` signature.

Binding: the vault takes the ledger in its constructor (immutable `LEDGER`); the ledger is bound to the vault once with
`bindVault(vault)`, callable only by the ledger's deployer (`DEPLOYER`), which checks `vault.LEDGER() == ledger` and
`vault.TOKEN() == ledger.TOKEN()`. Until bound, `register` reverts `VaultNotBound()`. I chose the one-shot setter over a
predicted address in the ledger constructor because `deploy.sh` already predicts the vault address once (for the engine);
a second prediction across the engine's Lasna deploy would add another failure point.

## ObligationLedger (Base Sepolia)

### Constructor

`(address token, address clearer, uint256 maxObligationsPerEpoch, uint256 maxParticipants, uint256 minAmount)`
(was `(address token, address clearer, uint256 maxObligationsPerEpoch)`).

- `maxObligationsPerEpoch` in 1..32 (`MAX_OBLIGATIONS_LIMIT`), `maxParticipants` in 2..8 (`MAX_PARTICIPANTS_LIMIT`),
  `minAmount` in 1..2^128-1, else `InvalidConfig()`.
- `maxParticipants` must not exceed the engine's `MAX_PARTICIPANTS` (use the same value, default 8).

### Functions

| Change | Signature | Notes |
|---|---|---|
| unchanged signature, new behaviour | `register(address creditor, uint256 amount) returns (uint256 seq)` | Reverts `VaultNotBound`, `AmountTooSmall(amount,min)`, `AmountTooLarge(amount)` (> 2^128-1, C-01), `TooManyParticipants()` (C-02), and the vault's `InsufficientBalance()` if the debtor's FREE vault balance is short (C-03). **The debtor must `vault.deposit` at least `amount` first.** The amount is locked for the epoch |
| unchanged signature, new behaviour | `requestClearing() returns (uint256 closedEpoch, uint256 count)` | Clearer-only, except anyone may call once `block.timestamp >= openedAt[epoch] + vault.SETTLEMENT_TIMEOUT()` (C-11). Calls `vault.close(epoch)` |
| new | `bindVault(address vault)` | One-shot, deployer-only |
| new views | `vault()`, `DEPLOYER()`, `MAX_PARTICIPANTS()`, `MIN_AMOUNT()`, `MAX_AMOUNT()`, `MAX_OBLIGATIONS_LIMIT()`, `MAX_PARTICIPANTS_LIMIT()`, `participantCount(uint256 epoch)`, `isParticipant(uint256 epoch, address)`, `openedAt(uint256 epoch)`, `openClosableAt()` | `openClosableAt()` = when anyone may close the current epoch (0 if empty) |

Events: `ObligationRegistered` and `ClearingRequested` unchanged (the engine's subscriptions are unchanged). New
`VaultBound(address indexed vault)`. New errors: `NotDeployer`, `AmountTooSmall`, `AmountTooLarge`,
`TooManyParticipants`, `InvalidConfig`, `VaultNotBound`, `VaultAlreadyBound`.

## SettlementVault (Base Sepolia)

### Constructor

`(IPayable callbackProxy_, address engine_, IERC20Minimal token_, address ledger_, uint64 settlementTimeout_) payable`
(was `(callbackProxy_, engine_, token_)`). Requires the ledger to be deployed first (it reads `ledger.TOKEN()` and must
match `token_`), `settlementTimeout_` in 600..2,592,000 seconds (10 minutes to 30 days). Suggested default: 3600.

### Functions

| Change | Signature | Notes |
|---|---|---|
| changed behaviour | `deposit(uint256)`, `withdraw(uint256)` | `nonReentrant` (C-08). Token calls accept no-return tokens (C-16). `withdraw` only spends the FREE balance |
| changed behaviour | `applyNetting(address,uint256 epoch,address[] from,address[] to,uint256[] amount)` | Pays each `amount[i]` from `lockedOf(epoch, from[i])` to `balanceOf[to[i]]`, then returns every locker's remaining lock (`Unlocked`). Empty arrays settle with no payments (releases all locks). A payload asking any payer for more than it locked, naming a zero receiver, or for an epoch not closed is rejected whole: `NettingRejected(epoch)`, nothing moves. Settled or unwound epoch: `AlreadySettled(epoch)` |
| new | `unwind(uint256 epoch)` | Anyone, once `block.timestamp >= closedAt[epoch] + SETTLEMENT_TIMEOUT` and the epoch is neither settled nor unwound. Returns every lock; a later callback is ignored (C-11, C-12). Errors `NotClosed`, `AlreadyFinal`, `TooEarly(epoch, unwindableAt)` |
| new (ledger-only) | `lock(uint256 epoch, address account, uint256 amount)`, `close(uint256 epoch)` | Not for clients. `NotLedger(caller)` otherwise |
| new views | `LEDGER()`, `SETTLEMENT_TIMEOUT()`, `MIN_SETTLEMENT_TIMEOUT()`, `MAX_SETTLEMENT_TIMEOUT()`, `lockedOf(uint256 epoch, address)`, `lockersOf(uint256 epoch) returns (address[])`, `closedAt(uint256 epoch)`, `unwound(uint256 epoch)`, `unwindableAt(uint256 epoch)` | |
| changed type only | `TOKEN()` | Still returns an address (declared `address` now, was `IERC20Minimal`; ABI identical) |
| **removed** | `coverShortfall(uint256,address,address,uint256)`, `shortfall(uint256,address,address)` | Shortfalls cannot occur any more |

Events: `Settled(uint256 indexed epoch, uint256 payments, uint256 unlocked)` keeps the same topic0; the third word is now
the number of participants whose lock was returned (was `shortfalls`). New `Locked`, `Unlocked`, `EpochClosed(epoch,
unwindableAt)`, `NettingRejected(epoch)`, `Unwound(epoch, unlocked)`. **Removed** `Shortfall`, `ShortfallCovered`. New
errors `InvalidConfig`, `NotLedger`, `EpochNotOpen`, `NotClosed`, `AlreadyFinal`, `TooEarly`, `Reentrancy`; removed
`NoShortfall`.

Balance semantics for UIs: total held for an account = `balanceOf(a)` (free, withdrawable) + sum over open/unsettled
epochs of `lockedOf(epoch, a)`. There is no per-account total-locked getter (it would cost gas inside the callback).

Gas: realistic worst case (8 participants, every one a locker with zero free balance, 7 payments) 361,744 for the vault
body; synthetic 15-fresh-slot overestimate 515,032. Keep `CALLBACK_GAS >= 600000` (deploy.sh default); 700,000 gives more
room for the proxy's withheld overhead if budget allows.

## ClearingEngine (Lasna)

- Constructor signature unchanged `(originChainId, ledger, destinationChainId, vault, callbackGasLimit, maxParticipants)`;
  `maxParticipants` must now be 2..16 (use 8, the ledger's hard limit).
- Obligations are stored per `(epoch, seq)`; a redelivered seq emits `DuplicateObligation(epoch, seq)` and is ignored
  (C-04). Once the close is seen, seq >= count is `ObligationRejected(epoch, seq, 2)`.
- Amount 0 or > 2^128-1 is `ObligationRejected(epoch, seq, 1)`; zero/self party is reason 3. A rejected obligation fails
  the epoch when it clears.
- Clearing math runs in `this.computePayments(...)` under try/catch; any revert sets `failed[epoch]`, emits
  `EpochFailed(epoch, revertData)` and requests an **empty** settlement so the vault releases the locks (C-01, C-02).
  An announced count of 0 or > 32 also fails the epoch.
- **Every finalised epoch requests exactly one callback**, including a balanced epoch with no payments (previously no
  callback). Budget one callback per epoch.
- A redelivered close is ignored (`AlreadyCleared`); it no longer overwrites `announcedCount`.
- New views: `failed(uint256)`, `epochsFailed()`, `obligationAt(uint256 epoch, uint256 seq) returns (Stored)` with
  `Stored = (address debtor, bool present, bool rejected, address creditor, uint256 amount)`, `MAX_AMOUNT()`,
  `MAX_OBLIGATIONS()`, `computePayments((address,address,uint256)[],uint256) pure`.
- `cleared(epoch)` now means "finalised" (cleared or failed); check `failed(epoch)` to tell them apart.
  `obligationsSeen(epoch)` counts distinct seqs.
- Gas (no-op system): register `react()` worst 143,245; close `react()` 314,338 at 16 obligations / 8 participants
  (was 291,986) and 471,076 at the new hard limit of 32 / 8. Cap 900,000.

---

## GuardianController (Sepolia)

- Constructor unchanged `(address owner_)`.
- `transferOwnership(address next)` now only sets `pendingOwner` and emits
  `OwnershipTransferStarted(address indexed previous, address indexed next)`. Owner unchanged.
- New `acceptOwnership()` (only `pendingOwner`): sets owner, clears pending, **revokes the previous owner's guardian role**
  (`GuardianSet(prev, false)`), grants the new owner guardian (`GuardianSet(new, true)`), emits `OwnerChanged`.
- New view `pendingOwner()`, new error `NotPendingOwner(address)`.

## BreakerReceiver (Base Sepolia)

- Constructor unchanged signature; `unfreezeDelay_` must be in 600..2,592,000 seconds (`MIN_UNFREEZE_DELAY`,
  `MAX_UNFREEZE_DELAY`), else `InvalidDelay(uint64)` (C-14). deploy.sh default 3600 is fine.
- `setGuardian(address next)` now only proposes (`pendingGuardian`, event `GuardianTransferStarted(previous, next)`).
- New `acceptGuardian()` (only `pendingGuardian`) moves the role and emits `GuardianChanged`. New error
  `NotPendingGuardian(address)`, new view `pendingGuardian()`.
- `trip`, `requestUnfreeze`, `executeUnfreeze`, `cancelUnfreeze`, `isFrozen`, `frozenInfo` unchanged.

## BreakerWatch (Lasna)

- Constructor and `setDestinations` unchanged.
- New owner-only `pause()` (unsubscribes; `AlreadyPaused`) and `resume()` (covers debt, resubscribes; `NotPaused`),
  event `SubscriptionsChanged(bool)`, view `active()`. `react()` skips while paused (counted in `skipped`).
- Gas: `react()` with 8 destinations 142,173 (was 141,987).

## DetectionWatch (Lasna)

- Constructor unchanged signature; rejects `rule.windowSeconds > 365 days` when a cumulative cap is set
  (`MAX_WINDOW_SECONDS`), C-07. Window arithmetic widened to uint256, so `react()` cannot overflow.
- New owner-only `pause()` / `resume()`, event `SubscriptionsChanged(bool)`, view `active()`, errors `AlreadyPaused`,
  `NotPaused`. `react()` skips while paused.
- No setter for the rule (docs corrected, C-15). Latch/rearm unchanged.
- Gas: `react()` window reset + trip with 8 destinations 195,657 (was 195,448).

## FreezableVault / Guardable (Base Sepolia)

- Constructor unchanged signature `(IBreakerReceiver breaker_, bytes32 scope_, address token_)`.
- `Guardable` now requires `breaker_` to be a deployed contract (`InvalidBreaker(address)`); address(0) is no longer
  accepted as "unguarded" (C-16). `FreezableVault` requires `token_` to have code (`ZeroAddress()`).
- `deposit` and `withdraw` share a `nonReentrant` lock (C-08), error `Reentrancy()`.

## MetricEmitter / WracklineEmitter (Sepolia)

- Both now have `OWNER()` (the deployer) and revert `NotOwner(address)` for any other caller of `emitWithdrawal` /
  `emitSettlement` (C-06, C-09). The demo pages and scripts must send these from the deploying account.

## Foundry scripts and Config.sol

- `Config.realPlusMock` removed. `DeployWatch` accepts `ORIGIN_MODE=real|mock` only; `both` reverts with an explanation
  (C-06). A mock run needs its own watch and gate.
- `DeployWatch` checks the two per-origin dust floors (settlement and saga) fit uint128; `DeployGate` checks `RECLAIM_DELAY` in 600..2^64-1;
  `Commit` checks `AMOUNT`, `MIN_ORIGIN_AMOUNT` and `reclaimAt` before narrowing, and takes `REQUIRED_TOPIC0` (default 0);
  `DeployEmitter` and `EmitMock` require `block.chainid == MOCK_EMITTER_CHAIN_ID` (default Sepolia) (X-12). Tests:
  `test/scripts/ScriptGuards.t.sol`.
- New `script/Release.s.sol` (env `GATE`, `COMMITMENT_ID`, `EVENT_ID`, Base Sepolia only).

---

## Deploy order

### Wrackline (unchanged order, new step at the end)

1. Origins (or `DeployEmitter` for a **separate** mock run; the emitter's deployer is the only account that can emit).
2. `DeployWatch` on Lasna (`ORIGIN_MODE=real` or `mock`).
3. `DeployGate` on Base Sepolia with `CALLBACK_SENDER=<watch>`, `RECLAIM_DELAY >= 600`.
4. `SetGate` on Lasna.
5. Sponsors `commit` (with `requiredTopic0`); after the callback, anyone `release`s (`script/Release.s.sol`).

### Breaker / detection (unchanged order)

GuardianController (Sepolia) → BreakerWatch or DetectionWatch (Lasna) → BreakerReceiver (Base Sepolia, delay >= 600)
→ `watch.setDestinations` → FreezableVault (breaker = receiver). For `detection`, the demo `MetricEmitter` must be
deployed by the account that will drive it.

### Clearing (one new constructor argument each, one new binding step)

1. `ObligationLedger(token, clearer, MAX_OBLIGATIONS [16, max 32], MAX_PARTICIPANTS [8, max 8], MIN_AMOUNT [e.g. 1])`
   on Base Sepolia.
2. Predict the vault address from the deployer's Base Sepolia nonce (as now).
3. `ClearingEngine(84532, ledger, 84532, predictedVault, CALLBACK_GAS [600000], MAX_PARTICIPANTS [8])` on Lasna.
4. `SettlementVault(proxy, engine, token, ledger, SETTLEMENT_TIMEOUT [3600])` on Base Sepolia. Must land at the
   predicted address (readback as now).
5. **New:** `ledger.bindVault(vault)` from the same deployer (one-shot). Read back `ledger.vault() == vault`,
   `vault.LEDGER() == ledger`, `vault.TOKEN() == ledger.TOKEN()`.
6. Participants `vault.deposit(...)` **before** registering obligations.

Note that the bind in step 5 is a Base Sepolia transaction from the deployer, so it must come **after** step 4 (otherwise
it consumes the predicted nonce).

---

## Integrator checklist (function by function)

### SDK `packages/sdk`

- `ids.ts`: `commitmentIdOf(originChainId, originContract, key)` must become
  `commitmentIdOf(originChainId, originContract, key, sponsor, requiredTopic0 = 0n)` with the encoding above. Add
  `keyIdOf(originChainId, originContract, key)`. `eventIdOf` unchanged.
- `wrackline.ts`: `prepareCommit` adds `requiredTopic0` to the tuple and must compute the id with the sponsor (the
  connected account). Add `prepareRelease(gate, commitmentId, eventId)` and a helper that finds the `Proven` event for a
  commitment (`getLogs` on the gate with `keyId` = `commitment.keyId`, optionally `topic0` = `requiredTopic0`) and picks a
  proof with `seq > createdSeq` and `originAmount >= minOriginAmount`. `commitmentOf` decoding gains `createdSeq`,
  `keyId`, `requiredTopic0`. Add `proofOf(eventId)`.
- `events.ts` / `evidence.ts`: the callback transaction now contains `Proven`, not `Wracklined`. Evidence should check
  `Proven` in the callback tx and `Wracklined` in the release tx (`findWracklined` still works, but receipts appear only
  after a release). Update the `Committed` event signature.
- `clearing.ts`: remove `prepareCoverShortfall` and `shortfall` reads. Add `prepareUnwind(vault, epoch)`, reads of
  `lockedOf`, `lockersOf`, `closedAt`, `unwindableAt`, `unwound`, `SETTLEMENT_TIMEOUT`, ledger `participantCount`,
  `MIN_AMOUNT`, `MAX_PARTICIPANTS`, `openClosableAt`, engine `failed`. `prepareRegister` must first ensure
  `vault.balanceOf(debtor) >= amount` (deposit if needed). A balanced epoch now produces one settlement callback.
- `breaker.ts`: ownership transfer is `transferOwnership` + `acceptOwnership` (from the new owner); receiver guardian
  handover is `setGuardian` + `acceptGuardian`. Optional `pause`/`resume` for watches. Read `pendingOwner` /
  `pendingGuardian`.
- `relay.ts` allow-list: settlement vault functions become `deposit`, `withdraw`, `unwind`, `coverDebt` (drop
  `coverShortfall`); gate gains `release`; controller gains `acceptOwnership`; receiver gains `acceptGuardian`.
- `limits.ts`: the "Wracklined is the proof" text should say the callback's proof is `Proven`, and payout needs a
  `release` transaction.
- `deployments.ts`: new addresses for every contract; clearing entries gain the vault's `SETTLEMENT_TIMEOUT` if shown.
- R-01: `getReleasingProof` (reads `releasingProofOf`) and `findProof` using it before any log scan; `reclaim` can
  revert `ReleasableByProof`.

### MCP / API

- `wrackline_commit` / `POST /v1/wrackline/commit`: add optional `requiredTopic0`; return the sponsor-bound id.
- New `wrackline_release` / `POST /v1/wrackline/release` taking `commitmentId` and optionally `eventId` (else
  auto-find the proof).
- `clearing_cover_shortfall` / its route: remove. Add `clearing_unwind` (`epoch`) and lock/participant reads in the
  epoch status tool.
- Breaker tools: accept-ownership / accept-guardian steps.
- Mock-emit tools: must use the emitter's owner account; a non-owner gets `NotOwner`.

### Web app

- Release page: commit form gets an optional "only this outcome" selector (saga `SagaRecovered` / `SagaRolledBack` topic0,
  or any); after the callback show the `Proven` proof and a **Release** button (`release(id, eventId)`).
- Net page: show free vs locked balance per epoch; registration needs a prior deposit of at least the amount; replace
  "cover shortfall" with "unwind" after `unwindableAt`; show `failed` epochs.
- Freeze page: two-step guardian/ownership handover; harness `emitWithdrawal` only from the MetricEmitter owner.

### Shell scripts (other worker)

- `deploy.sh clearing`: new ledger args (`MAX_PARTICIPANTS`, `MIN_AMOUNT`), new vault args (`LEDGER`,
  `SETTLEMENT_TIMEOUT`), new `bindVault` step after the vault, and read-backs listed above. Engine `MAX_PARTICIPANTS`
  must be <= 16 and >= the ledger's.
- `deploy.sh breaker|detection`: `UNFREEZE_DELAY >= 600`. Detection: the `MetricEmitter` deployer is the only emitter.
- `deploy.sh` / `preflight.sh`: `ORIGIN_MODE=both` no longer exists; gate `RECLAIM_DELAY >= 600`.
- `evidence.sh`: find `Proven(bytes32,bytes32,uint256,uint256,bytes32)` in the callback tx; `Wracklined` is in the
  release tx. `test/EvidenceSelector.t.sol` pins both layouts (`Proven`: topics eventId, keyId, topic0; data
  originAmount, originTxHash).
