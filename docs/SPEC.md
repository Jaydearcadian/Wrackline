# Technical specification

Describes the code as built. Where a statement is enforced by a test, the test is named. Solidity 0.8.30, EVM `cancun`,
`reactive-lib-omni` v0.1.0.

## 1. Components

| Contract | Chain | Base | Role |
|---|---|---|---|
| `WracklineWatch` | Reactive Lasna (5318007) | `AbstractReactive` | Subscribes, counts, filters, requests callbacks |
| `WracklineGate` | Base Sepolia (84532) | `AbstractCallback` | Escrows commitments, authenticates callbacks, releases, emits the receipt |
| `WracklineEmitter` | any (default Sepolia) | none | **Mock origin.** Emits a Cleara-shaped event. Test harness only |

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
3. Match `(chainId, contractAddress, topic0)` against the configured origins. No match: `skippedUnrecognised`, return.
4. Gate unset: `skippedNoGate`, return.
5. Decode the origin amount, after checking `opCode` (topic count) and `data.length`. Bad shape: `skippedMalformed`, return.
6. `amount < minOriginAmount`: `skippedDust`, return.
7. Request one callback and emit `Requested`.

`react()` **never reverts**. A revert is caught by the system contract and billed in full. Tests:
`testFuzz_reactNeverReverts`, `testFuzz_reactNeverRevertsOnTrustedOrigins` (512 runs each), and the invariant
`seen == requested + skipped` in the second.

### 3.3 Decoding

| `kind` | Event | `opCode` | `key` (callback arg) | Amount |
|---|---|---|---|---|
| 1 Cleara settlement | `SettlementExecuted` V2 | 4 | `topic1` = `obligationId` | data word 5 (byte offset 128) |
| 2 Talos recovered | `SagaRecovered` | 3 | `topic1` = `sagaId` | data word 0 |
| 3 Talos rolled back | `SagaRolledBack` | 3 | `topic1` = `sagaId` | data word 0 |

### 3.4 Callback payload

```solidity
abi.encodeCall(IWracklineGate.route,
  (address(0), originChainId, originContract, key, originAmount, originTxHash, originLogIndex))
```

Slot 0 is the reserved placeholder. Reactive Network overwrites the first 160 bits of the payload with the requesting
reactive contract's address. Test: `test_clearaEventRequestsCallbackWithDecodedFields`.

### 3.5 Owner controls

`setGate` (once), `pause`, `resume`. `resume` settles debt before resubscribing. `coverDebt` is open to anyone. The owner
**cannot** move funds, change origins, or change the destination. Origins are fixed at construction.

### 3.6 Counters (public)

`seen`, `requested`, `skippedUnrecognised`, `skippedMalformed`, `skippedDust`, `skippedNoGate`.

## 4. `WracklineGate`

### 4.1 State

```solidity
enum Status { None, Funded, Released, Reclaimed }
struct Commitment { address sponsor; address beneficiary; address token; uint128 amount;
                    uint128 minOriginAmount; uint64 reclaimAfter; Status status; }
mapping(bytes32 commitmentId => Commitment) _commitments;
mapping(bytes32 eventId => bool) routed;
mapping(address beneficiary => mapping(address token => uint256)) escrowed;
```

- `commitmentId = keccak256(abi.encode(originChainId, originContract, key))`.
- `eventId = keccak256(abi.encode(originChainId, originContract, txHash, logIndex))`.

### 4.2 `commit(CommitParams)` (anyone, becomes the sponsor)

Pulls exactly `amount` of `token` and records the terms. Reverts on: zero chain, contract, key, beneficiary or amount; a
token without code; `reclaimAfter < now + MIN_RECLAIM_DELAY`; an existing commitment for the key; any transfer that does
not deliver exactly `amount` (fee-on-transfer and rebasing tokens are refused). Tests: `test_commitRejectsBadParams`,
`test_commitEnforcesMinimumReclaimDelay`, `test_commitCannotOverwriteAnExistingCommitment`,
`test_commitRejectsFeeOnTransferToken`.

### 4.3 `route(...)` (the callback entry)

Modifiers, in this order: `nonReentrant`, `onlyServiceProvider`, `onlyCallbackSender(rvmId_)`.

- `onlyServiceProvider`: the caller is the callback proxy. Without it anyone can call `route` and pass any `rvmId_`.
- `onlyCallbackSender`: the injected address is our watch. Without it any reactive contract can drive the gate.

Test: `test_routeRejectsDirectCallerEvenWithCorrectRvmId`, `test_routeRejectsWrongReactiveContractThroughRealProxy`, plus
mutation checks that removing either guard fails the suite.

Body. **Nothing here reverts on a business miss**, because a reverting callback still bills the gate:

| Condition | Result | Event |
|---|---|---|
| `routed[eventId]` already true | return | `Duplicate` |
| no `Funded` commitment | event consumed, return | `Unmatched` |
| `originAmount < minOriginAmount` | return, commitment stays `Funded` | `BelowMinimum` |
| otherwise | status `Released`, pay | `Wracklined` |

Payout: a gas-capped (100,000) call to `token.transfer`, copying at most 32 bytes of return data. A token that reverts,
returns `false`, burns gas or returns a huge payload does not fail the callback. The amount is credited to
`escrowed[beneficiary][token]` and `delivered = false` is reported. Tests: `test_tokenReturningFalseFallsBackToEscrow`,
`test_revertingTokenFallsBackToEscrow`, `test_gasBurningTokenCannotFailTheCallback`,
`test_returnBombTokenCannotFailTheCallback`.

### 4.4 `reclaim(id)`

Only the sponsor, only `Funded`, only at or after `reclaimAfter`. Marks `Reclaimed` before transferring. A late callback
for a reclaimed commitment pays nothing (`test_eventAfterReclaimPaysNothing`).

### 4.5 `claim(token)`

Withdraws the caller's escrowed payout. Zeroes the balance before transferring.

### 4.6 No admin

There is no owner, no pause, no rescue and no arbitrary call. The external surface is exactly 16 functions, pinned by
`test_externalSurfaceIsExactlyTheReviewedList`. A new function of any kind fails that test until reviewed.

## 5. Invariants

| # | Invariant | Enforced by |
|---|---|---|
| I1 | A commitment is paid at most once | status machine; `testFuzz_neverPaysMoreThanCommittedAndNeverTwice` |
| I2 | The same origin log never releases twice | `routed[eventId]`; `test_secondDeliveryOfSameLogPaysNothing` |
| I3 | Payout equals the committed amount, never the origin amount | `test_originAmountIsNeverThePayoutAmount` |
| I4 | Only the callback proxy, carrying our watch's address, can release | `test_routeRejects...` |
| I5 | A failing payout token cannot fail the callback | the four hostile-token tests |
| I6 | A reclaimed or released commitment cannot be reclaimed again | `test_reclaimTwiceOrAfterReleaseIsImpossible` |
| I7 | No re-entry into `claim`, `reclaim` or `commit` during a payout | `test_reentryInto*IsBlockedByTheLock` assert the `Reentrancy` selector |
| I8 | `react()` never reverts | the two fuzz tests |
| I9 | The gate's token balance equals the sum of `Funded` commitments plus unclaimed escrow | `Invariants.t.sol` (128 runs, 6,144 calls, mutation-tested) |

## 6. Errors

Gate: `InvalidParams`, `AlreadyCommitted`, `ReclaimTooSoon`, `TokenTransferFailed`, `NotFunded`, `NotSponsor`,
`ReclaimLocked`, `NothingToClaim`, `Reentrancy`. Inherited: `NotAuthorized` (wrong caller), `CallbackNotAuthorized`
(wrong injected sender), `InsufficientFunds`, `TransferFailed`.
Watch: `InvalidConfig`, `NotOwner`, `GateAlreadySet`, `AlreadyPaused`, `NotPaused`. Inherited: `NotAuthorized`.

## 7. Operational constraints

- **Both contracts must hold funds.** The watch pays in REACT on Lasna, the gate pays in ETH on Base Sepolia. A
  contract in debt receives nothing, and nothing on-chain announces it. `script/preflight.sh health` reads debt.
- **A failed callback still costs the gate.** Hence the no-revert rule in section 4.3.
- **The callback gas limit is 400,000.** Measured: happy path about 120,000, worst case (token burns its whole
  allowance) about 215,000, duplicate about 32,000 (`test/GasBudget.t.sol`).
- **Testnets only.** Mainnets and testnets must not be mixed.

## 8. Known gaps in this specification

- Invariants are checked for one payout token at a time, with one failing mode (a token that can start returning `false`).
- The callback's real delivery path (Reactive's relayer through the proxy) was observed live twice. Its failure behaviour
  (debt, gas under 100,000, a reverting recipient) is modelled in the test harness, not observed live.
- The gate trusts the **proxy** to have verified that the origin event really happened. Wrackline adds no proof of its
  own. If the Reactive log feed were wrong, the gate would release.
