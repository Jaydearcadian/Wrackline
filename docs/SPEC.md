# Technical specification

Describes the code as built. Where a statement is enforced by a test, the test is named. Solidity 0.8.30, EVM `cancun`,
`reactive-lib-omni` v0.1.0.

## 1. Components

| Contract | Chain | Base | Role |
|---|---|---|---|
| `WracklineWatch` | Reactive Lasna (5318007) | `AbstractReactive` | Subscribes, counts, filters, requests callbacks |
| `WracklineGate` | Base Sepolia (84532) | `AbstractCallback` | Escrows commitments, records proofs from authenticated callbacks, releases against a proof, emits the receipt |
| `WracklineEmitter` | any (default Sepolia) | none | **Mock origin.** Emits a `SettlementDesk`-shaped event. Owner-only. Test harness only, never in the same watch as real origins |

A contract cannot be both reactive and a callback receiver (`AbstractPayer` holds one immutable service provider), so
the split is structural, not a style choice.

## 2. Deployment order (a cycle that has to be broken)

The gate needs the watch's address at construction (`_CALLBACK_SENDER` is immutable). The watch needs the gate's address
to name a recipient. The cycle is broken on the reactive side:

1. Deploy `WracklineWatch` on Lasna, funded with REACT. It has no gate yet and counts events as `skippedNoGate`.
2. Deploy `WracklineGate` on Base Sepolia with `callbackSender_ = watch`, funded with ETH.
3. Call `watch.setGate(gate)`. One-shot.

A wrong `callbackSender_` or proxy in step 2 is unrecoverable. Redeploy the gate, then redeploy the watch, because
`setGate` cannot be called twice.

## 3. `WracklineWatch`

### 3.1 Configuration (constructor)

```solidity
struct Origin { uint256 chainId; address emitter; uint256 topic0; uint8 kind; uint128 minOriginAmount; }
constructor(Origin[] origins, uint256 destinationChainId, uint64 callbackGasLimit) payable
```

- 1 to 8 origins. Each `emitter` must be a specific address. A wildcard would react to any contract emitting the topic.
- `topic0` must not be `REACTIVE_IGNORE`. `kind` must be one of `OriginEvents.KIND_*`.
- `callbackGasLimit >= 100,000`. The network ignores requests below that. Test: `test_constructorRejectsBadConfig`.
- One `SYSTEM.subscribe(chainId, emitter, topic0, IGNORE, IGNORE, IGNORE)` per origin. Subscriptions are equality-only,
  and one call is one criteria set, so fan-in is one call per origin. Test: `test_subscribesOncePerOriginWithExactArguments`.

### 3.2 `react(LogRecord)`

Order of operations, fixed:

1. `onlySystem`. Test: `test_reactOnlyFromSystem`.
2. `seen += 1` and emit `Seen`. **Before any filtering**, so "no logs arrived" differs from "logs arrived and were skipped".
3. Paused (`active == false`, a log the node had queued before `pause()`): `skippedPaused`, return. Test:
   `test_queuedLogAfterPauseRequestsNothing`.
4. Match `(chainId, contractAddress, topic0)` against the configured origins. No match: `skippedUnrecognised`, return.
5. Gate unset: `skippedNoGate`, return.
6. Decode the origin amount, after checking `opCode` (topic count) and `data.length`. Bad shape: `skippedMalformed`, return.
7. `amount < minOriginAmount`: `skippedDust`, return.
8. Request one callback and emit `Requested`.

`react()` **never reverts**. A revert is caught by the system contract and billed in full. Tests:
`testFuzz_reactNeverReverts`, `testFuzz_reactNeverRevertsOnTrustedOrigins` (512 runs each), and the invariant
`seen == requested + skipped` in the second.

### 3.3 Decoding

| `kind` | Event | `opCode` | `key` (callback arg) | Amount |
|---|---|---|---|---|
| 1 settlement | `SettlementDesk.SettlementExecuted` | 4 | `topic1` = `obligationId` | data word 1 (byte offset 32) |
| 2 saga recovered | `SagaDesk.SagaRecovered` | 3 | `topic1` = `sagaId` | data word 0 |
| 3 saga rolled back | `SagaDesk.SagaRolledBack` | 3 | `topic1` = `sagaId` | data word 0 |

The origins are Wrackline's own contracts ([ORIGINS.md](ORIGINS.md)). Their ids are derived from the debtor or agent,
so only that account can produce an event for a given key.

### 3.4 Callback payload

```solidity
abi.encodeCall(IWracklineGate.route,
  (address(0), originChainId, originContract, key, originTopic0, originAmount, originTxHash, originLogIndex))
```

Slot 0 is the reserved placeholder. Reactive Network overwrites the first 160 bits of the payload with the requesting
reactive contract's address. `originTopic0` is the log's event signature, so a commitment can require one outcome (audit
C-13). Test: `test_settlementEventRequestsCallbackWithDecodedFields`.

### 3.5 Owner controls

`setGate` (once), `pause`, `resume`. `pause` unsubscribes and `react()` skips anything still queued. `resume` settles debt
before resubscribing. `coverDebt` is open to anyone. The owner
**cannot** move funds, change origins, or change the destination. Origins are fixed at construction.

### 3.6 Counters (public)

`seen`, `requested`, `skippedUnrecognised`, `skippedMalformed`, `skippedDust`, `skippedNoGate`, `skippedPaused`.

## 4. `WracklineGate`

Release is two steps since the audit fix for C-05: the callback records a **proof**, and anyone may then **release** any
funded commitment that the proof matches. Several sponsors can commit to the same origin key, and nobody can occupy
another sponsor's commitment id.

### 4.1 State

```solidity
enum Status { None, Funded, Released, Reclaimed }
struct Commitment { address sponsor; address beneficiary; address token; uint128 amount; uint128 minOriginAmount;
                    uint64 reclaimAfter; Status status; uint64 createdSeq; bytes32 keyId; uint256 requiredTopic0; }
struct Proof { bytes32 keyId; uint256 topic0; uint128 originAmount; uint64 seq; bytes32 originTxHash; }
mapping(bytes32 commitmentId => Commitment) _commitments;
mapping(bytes32 eventId => Proof) _proofs;               // routed(eventId) == (_proofs[eventId].seq != 0)
mapping(bytes32 keyId => bytes32[] eventIds) _keyProofs; // every proof for a key, oldest first (audit R-01)
mapping(address beneficiary => mapping(address token => uint256)) escrowed;
```

- `keyId = keccak256(abi.encode(originChainId, originContract, key))` (`keyIdOf`).
- `commitmentId = keccak256(abi.encode(originChainId, originContract, key, sponsor, requiredTopic0))` (`commitmentIdOf`),
  where `sponsor` is the `msg.sender` of `commit`.
- `eventId = keccak256(abi.encode(originChainId, originContract, txHash, logIndex))` (`eventIdOf`).
- `createdSeq` and `Proof.seq` come from one counter that every `commit` and every new proof increments, so "committed
  before the event was proven" is exact, even within one block.

### 4.2 `commit(CommitParams)` (anyone, becomes the sponsor)

`CommitParams` is `(originChainId, originContract, key, beneficiary, token, amount, minOriginAmount, reclaimAfter,
requiredTopic0)`. `requiredTopic0 = 0` accepts any watched event for the key (for a saga: `SagaRecovered` or
`SagaRolledBack`); a non-zero value accepts only that event signature. Pulls exactly `amount` of `token` and records the
terms. Reverts on: zero chain, contract, key, beneficiary or amount; a token without code; `reclaimAfter < now +
MIN_RECLAIM_DELAY`; an existing commitment with the same id (same sponsor, key and `requiredTopic0`); any transfer that does
not deliver exactly `amount` (fee-on-transfer and rebasing tokens are refused). Tests: `test_commitRejectsBadParams`,
`test_commitEnforcesMinimumReclaimDelay`, `test_commitCannotOverwriteAnExistingCommitment`,
`test_commitRejectsFeeOnTransferToken`, `test_C05_keySquattingBlocksRealSponsorForever`.

### 4.3 `route(...)` (the callback entry)

Modifiers, in this order: `nonReentrant`, `onlyServiceProvider`, `onlyCallbackSender(rvmId_)`.

- `onlyServiceProvider`: the caller is the callback proxy. Without it anyone can call `route` and pass any `rvmId_`.
- `onlyCallbackSender`: the injected address is our watch. Without it any reactive contract can drive the gate.

Test: `test_routeRejectsDirectCallerEvenWithCorrectRvmId`, `test_routeRejectsWrongReactiveContractThroughRealProxy`.

Body. O(1), touches no token, and **never reverts on a business miss**, because a reverting callback still bills the gate:

| Condition | Result | Event |
|---|---|---|
| a proof for `eventId` already exists | return, first proof kept | `Duplicate` |
| otherwise | store `Proof` (origin amount saturated at `uint128` max) and append `eventId` to `_keyProofs[keyId]` | `Proven(eventId, keyId, topic0, originAmount, originTxHash)` |

Only authenticated callbacks append, so a key's list holds only origin events the watch delivered.

### 4.4 `release(id, eventId)` (anyone)

Pays the commitment's beneficiary. Reverts with `NotFunded`, `NotProven`, `WrongKey` (proof is for another chain, contract
or key), `WrongOutcome` (`requiredTopic0` set and different), `ProvenBeforeCommit` (`Proof.seq < createdSeq`: commit before
the event), or `BelowMinimum` (`originAmount < minOriginAmount`; the commitment stays funded and a later, larger event can
release it). On success: status `Released`, pay, emit `Wracklined`.

Payout: a gas-capped (100,000) call to `token.transfer`, copying at most 32 bytes of return data. A token that reverts,
returns `false`, burns gas or returns a huge payload does not fail the release. The amount is credited to
`escrowed[beneficiary][token]` and `delivered = false` is reported. Tests: `test_tokenReturningFalseFallsBackToEscrow`,
`test_revertingTokenFallsBackToEscrow`, `test_gasBurningTokenCannotFailTheRelease`,
`test_returnBombTokenCannotFailTheRelease`.

### 4.5 `reclaim(id)`

Only the sponsor, only `Funded`, only at or after `reclaimAfter`, and only while **no recorded proof would release the
commitment** (audit R-01). Marks `Reclaimed` before transferring. A late proof cannot release a reclaimed commitment
(`test_eventAfterReclaimPaysNothing`).

The proof check reads `_keyProofs[keyId]` from the newest entry back, and stops at the first proof recorded before the
commit (seq only grows, so nothing older can qualify). If it meets a proof that `release` would accept (recorded after
the commit, the required outcome if one is set, origin amount at least `minOriginAmount`), `reclaim` reverts
`ReleasableByProof(id, eventId)`: the payout has been earned, and anyone can `release` it to the beneficiary. A proof
recorded before the commit, of another outcome, or below the minimum does not block the reclaim. Tests:
`test_R01_sponsorCannotReclaimAfterValidProofIsRecorded`, `test_R01_proofBeforeCommitDoesNotBlockReclaim`,
`test_R01_proofsOfKeyListsEveryProofInOrder` (`test/review/GateReview.t.sol`).

Views: `proofsOfKey(keyId)` returns every proof's event id for a key, oldest first. `releasingProofOf(id)` returns the
newest proof that would release a `Funded` commitment now, or zero (also zero for any other status).

**What is left of the reclaim race (audit C-14).** Before the proof lands, the sponsor can still reclaim from
`reclaimAfter`, even if the origin event has already been mined: the gate cannot see an event whose callback has not
arrived. `MIN_RECLAIM_DELAY` (at least 10 minutes, `MIN_RECLAIM_DELAY_FLOOR`) only protects events well before
`reclaimAfter`. Sponsors and beneficiaries should leave at least the delivery latency between the expected event and
`reclaimAfter`. Once the proof is on the gate, the race is over.

A commitment id is one-shot per sponsor, key and `requiredTopic0` (audit R-03): after a reclaim (or a release) the same
sponsor cannot commit to the same key with the same outcome filter again (`AlreadyCommitted`,
`test_R03_sponsorCannotRecommitSameKeyAfterReclaim`).

### 4.6 `claim(token)`

Withdraws the caller's escrowed payout. Zeroes the balance before transferring.

### 4.7 No admin

There is no owner, no pause, no rescue and no arbitrary call. The external surface is exactly 22 functions, pinned by
`test_externalSurfaceIsExactlyTheReviewedList`. A new function of any kind fails that test until reviewed.

## 5. Invariants

| # | Invariant | Enforced by |
|---|---|---|
| I1 | A commitment is paid at most once | status machine; `testFuzz_neverPaysMoreThanCommittedAndNeverTwice`, `test_releaseTwiceIsImpossible` |
| I2 | The same origin log is recorded once; a redelivery cannot change the proof | `test_secondDeliveryOfSameLogIsDuplicate` |
| I3 | Payout equals the committed amount, never the origin amount | `test_originAmountIsNeverThePayoutAmount` |
| I4 | Only the callback proxy, carrying our watch's address, can record a proof; only a matching proof releases | `test_routeRejects...`, `test_commitmentsAreScopedByOriginChainAndContract` |
| I5 | A failing payout token cannot fail the callback or the release | `route` touches no token; the four hostile-token tests |
| I6 | A reclaimed or released commitment cannot be reclaimed again | `test_reclaimTwiceOrAfterReleaseIsImpossible` |
| I7 | No re-entry into `claim`, `reclaim`, `release` or `commit` during a payout | `test_reentryInto*IsBlockedByTheLock` assert the `Reentrancy` selector |
| I10 | A proof never releases a commitment funded after it | `test_proofRecordedBeforeCommitCannotRelease` |
| I11 | Nobody can occupy another sponsor's commitment id | `test_C05_*` in `test/audit_poc/GateAuditPoC.t.sol` |
| I12 | A sponsor cannot reclaim a commitment that a recorded proof would release | `test_R01_*` in `test/review/GateReview.t.sol` |
| I8 | `react()` never reverts | the two fuzz tests |
| I9 | The gate's token balance equals the sum of `Funded` commitments plus unclaimed escrow | `Invariants.t.sol` (128 runs, 6,144 calls, mutation-tested) |

## 6. Errors

Gate: `InvalidParams`, `AlreadyCommitted`, `ReclaimTooSoon`, `TokenTransferFailed`, `NotFunded`, `NotSponsor`,
`ReclaimLocked`, `NothingToClaim`, `Reentrancy`, `NotProven`, `WrongKey`, `WrongOutcome`, `ProvenBeforeCommit`,
`BelowMinimum`, `ReleasableByProof(commitmentId, eventId)` (reclaim refused: a recorded proof releases it). Inherited: `NotAuthorized` (wrong caller), `CallbackNotAuthorized`
(wrong injected sender), `InsufficientFunds`, `TransferFailed`.
Watch: `InvalidConfig`, `NotOwner`, `GateAlreadySet`, `AlreadyPaused`, `NotPaused`. Inherited: `NotAuthorized`.

## 7. Operational constraints

- **Both contracts must hold funds.** The watch pays in REACT on Lasna, the gate pays in ETH on Base Sepolia. A
  contract in debt receives nothing, and nothing on-chain announces it. `script/preflight.sh health` reads debt.
- **A failed callback still costs the gate.** Hence the no-revert rule in section 4.3.
- **The callback gas limit is 400,000.** Measured: `route` about 166,000 for a fresh proof (it writes the proof, appends
  its event id to the key's list and touches no token), duplicate about 33,000. `release`, an ordinary transaction, is about 202,000 with a token that burns its whole
  100,000 allowance (`test/GasBudget.t.sol`).
- **Someone must call `release`.** The callback only records the proof. The beneficiary, the sponsor, or any keeper can
  release; `script/Release.s.sol` does it.
- **Testnets only.** Mainnets and testnets must not be mixed.

## 8. Known gaps in this specification

- Invariants are checked for one payout token at a time, with one failing mode (a token that can start returning `false`).
- The callback's real delivery path (Reactive's relayer through the proxy) was observed live twice. Its failure behaviour
  (debt, gas under 100,000, a reverting recipient) is modelled in the test harness, not observed live.
- The gate trusts the **proxy** to have verified that the origin event really happened. Wrackline adds no proof of its
  own. If the Reactive log feed were wrong, the gate would release.
