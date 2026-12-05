# Release

> SDK reference: wrackline.ts.

Exported at the root (`import { prepareCommit } from "@wrackline/sdk"`) and as the `wrackline` namespace.

39 documented exports. Generated from [`packages/sdk/src/wrackline.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts) at [`76cd8e2`](https://github.com/Jaydearcadian/Wrackline/tree/76cd8e2bbb2164bd1984a449b2588cd4160e5780) (devtools-webapp, 2026-12-05).

## wrackline.ts

### systemContractAbi

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L14)

```ts
const systemContractAbi = [ … ]
```

Minimal ABI for the Reactive system contract. `debt` and `reserves` are the failure detector's two reads.

### callbackProxyAbi

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L21)

```ts
const callbackProxyAbi = [ … ]
```

Minimal ABI for the callback proxy on the destination chain.

### COMMITMENT_STATUS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L28)

```ts
const COMMITMENT_STATUS = ["None", "Funded", "Released", "Reclaimed"]
```

The gate's commitment statuses, indexed by the on-chain enum value.

### CommitmentStatus

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L30)

```ts
type CommitmentStatus = (typeof COMMITMENT_STATUS)[number]
```

One of [`COMMITMENT_STATUS`](release.md#COMMITMENT_STATUS).

### ANY_OUTCOME

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L33)

```ts
const ANY_OUTCOME: Hex
```

`requiredTopic0` meaning "any watched event for the key releases this commitment".

### Commitment

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L36)

```ts
interface Commitment
```

One commitment on a gate, as `getCommitment` reads it. Amounts are in the payout token's base units.

| Member | Description |
|---|---|
| `commitmentId: Hex` |   |
| `exists: boolean` |   |
| `status: CommitmentStatus` |   |
| `sponsor: Address` |   |
| `beneficiary: Address` |   |
| `token: Address` |   |
| `amount: bigint` |   |
| `minOriginAmount: bigint` | Release only if the proof reports at least this, in the ORIGIN's own units. |
| `reclaimAfter: bigint` | Unix seconds. The sponsor may reclaim at or after this chain time. |
| `createdSeq: bigint` | The commitment's position in the gate's commit/proof sequence. Only a proof with a LARGER `seq` (recorded after this commit) can release it. |
| `keyId: Hex` | `keyIdOf(originChainId, originContract, key)`: which proofs can release it. |
| `requiredTopic0: Hex` | The one origin event signature that may release it, or [`ANY_OUTCOME`](release.md#ANY_OUTCOME). 32-byte hex. |
| `chainTime: bigint` | Chain time read at the same moment, so `reclaimable` is not judged against the caller's clock. |
| `reclaimable: boolean` | True only if the commitment is Funded and the chain's own clock has passed `reclaimAfter`. |

### getCommitment

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L68)

```ts
async function getCommitment(
  clients: Clients,
  args: { gate: Address; originChainId: number | bigint; originContract: Address; key: Hex; sponsor: Address; requiredTopic0?: bigint | Hex },
): Promise<Commitment>
```

Read one commitment from the gate by its origin key and sponsor. `key` is the origin event's topic1: a SettlementDesk
obligation id or a SagaDesk saga id. `sponsor` is the account that sent `commit`; `requiredTopic0` is what it committed
with (default 0, any outcome).

### getCommitmentById

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L77)

```ts
async function getCommitmentById(clients: Clients, gate: Address, commitmentId: Hex): Promise<Commitment>
```

Read one commitment by its id (see `commitmentIdOf`). A commitment that was never made reads as `status: "None"`.

### GateState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L104)

```ts
interface GateState
```

A gate's configuration and callback funding, as `getGateState` reads it.

| Member | Description |
|---|---|
| `gate: Address` |   |
| `hasCode: boolean` |   |
| `callbackSender: Address` |   |
| `serviceProvider: Address` |   |
| `minReclaimDelaySeconds: bigint` |   |
| `releasedCount: bigint` |   |
| `ethBalance: bigint` | ETH the gate holds to pay for callbacks. |
| `proxyDebt: bigint \| null` | What the gate owes the callback proxy. Non-zero means it receives no callbacks. `null`: the read failed (unverified). |
| `proxyReserves: bigint \| null` |   |

### MAX_ENUMERATED

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L119)

```ts
const MAX_ENUMERATED = 32
```

How many entries of an on-chain list (origins, destinations) are read at most. The count comes from a contract the caller names.

### ProxyFunding

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L126)

```ts
interface ProxyFunding
```

Callback funding of any destination-side reactive callback contract (a gate, a breaker receiver, a settlement vault).
They all extend AbstractCallback and pay the Base Sepolia callback proxy for every callback. One that owes the proxy
receives no callbacks, with no error anywhere.

| Member | Description |
|---|---|
| `ethBalance: bigint` | ETH the contract holds. |
| `proxyDebt: bigint \| null` | What it owes the callback proxy. `null` if the read failed: unverified, never "zero". |
| `proxyReserves: bigint \| null` | Its reserves at the callback proxy. `null` if the read failed. |

### getProxyFunding

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L136)

```ts
async function getProxyFunding(clients: Clients, contract: Address, opts?: DeploymentOptions): Promise<ProxyFunding>
```

Read a contract's ETH balance and its debt and reserves at the Base Sepolia callback proxy. A failed proxy read is `null`.

### proxyFundingFindings

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L155)

```ts
function proxyFundingFindings(role: string, label: string, p: ProxyFunding, silentMeaning: string): Finding[]
```

Findings for a callback contract's funding at the proxy. Codes are `<role>-in-debt` (critical), `<role>-unfunded`
(warning: no ETH and no reserves) and `<role>-proxy-unverified` (warning: the debt or reserves could not be read, so
the contract is not known to be able to receive callbacks).

### getGateState

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L188)

```ts
async function getGateState(clients: Clients, gate: Address, opts?: DeploymentOptions): Promise<GateState>
```

Read a gate on Base Sepolia: its trusted callback sender, service provider, minimum reclaim delay, released count, ETH
balance and its debt and reserves at the callback proxy. A contract with no code reads as `hasCode: false`.

### WatchOriginInfo

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L206)

```ts
interface WatchOriginInfo
```

One configured origin of a watch: which (chain, emitter, topic0) it reacts to.

| Member | Description |
|---|---|
| `chainId: bigint` |   |
| `emitter: Address` |   |
| `topic0: Hex` |   |
| `kind: number` |   |
| `minOriginAmount: bigint` |   |

### WatchState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L215)

```ts
interface WatchState
```

A watch's configuration, counters and REACT funding, as `getWatchState` reads it.

| Member | Description |
|---|---|
| `watch: Address` |   |
| `hasCode: boolean` |   |
| `active: boolean` |   |
| `gate: Address` |   |
| `origins: WatchOriginInfo[]` | The configured origins, at most MAX_ENUMERATED of them. |
| `originCount: bigint` | The count the contract reports. |
| `originsTruncated: boolean` | True if `originCount` exceeds MAX_ENUMERATED and only the first MAX_ENUMERATED origins were read. |
| `counters: { seen: bigint; requested: bigint; skippedUnrecognised: bigint; skippedMalformed: bigint; skippedDust: bigint; skippedNoGate: bigint; /** Logs the node had queued when the watch was paused, skipped by `react()` (audit C-15). */ skippedPaused: bigint; }` |   |
| `balance: bigint` | REACT held by the contract itself. |
| `reserves: bigint` | REACT credited to the contract at the system contract. This, not `balance`, pays for `react()` after a deposit. |
| `debt: bigint` | REACT owed to the system contract. Non-zero means the watch receives NO further events. |

### getWatchState

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L248)

```ts
async function getWatchState(clients: Clients, watch: Address, opts?: DeploymentOptions): Promise<WatchState>
```

Read a watch on Lasna: active flag, bound gate, configured origins (at most [`MAX_ENUMERATED`](release.md#MAX_ENUMERATED)), counters, and its
REACT balance, reserves and debt at the system contract.

### Diagnosis

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L280)

```ts
interface Diagnosis extends DiagnosisBase
```

The result of [`diagnoseWatch`](release.md#diagnoseWatch).

| Member | Description |
|---|---|
| `watch: WatchState` |   |
| `gate?: GateState` |   |
| `gateChecked: "given" \| "bound" \| "none"` | Which gate was checked: the one passed in, the one the watch is bound to (no gate passed), or none. |
| `estimatedEventsRemaining: bigint` | Rough count of further events the watch can pay for. An estimate from live measurements, not a quote. |

### diagnoseWatch

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L299)

```ts
async function diagnoseWatch(clients: Clients, watch: Address, gate?: Address, opts?: DeploymentOptions): Promise<Diagnosis>
```

Diagnose a watch, and optionally the gate it should be bound to. This is the detector for the failure the primitive
hides: a contract that owes money silently stops receiving events, with no error anywhere.

Observed live (docs/EVIDENCE.md Run E): a watch with 0 REACT still received its FIRST event, ran, and then owed
0.0188 REACT. Every later event was lost without any error. A watch "funded just enough for one event" therefore
looks healthy until the second. This function flags both the debt and the empty-funds precursor.

### CommitParams

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L385)

```ts
interface CommitParams
```

Parameters of [`prepareCommit`](release.md#prepareCommit).

| Member | Description |
|---|---|
| `originChainId: number \| bigint` |   |
| `originContract: Address` |   |
| `key: Hex` | The origin event's topic1: a SettlementDesk obligation id or a SagaDesk saga id. |
| `sponsor: Address` | The account that will SIGN and send the commit (the connected wallet). The gate binds the commitment id to it, so a different sender creates a different commitment than the id this returns. |
| `beneficiary: Address` |   |
| `token: Address` |   |
| `amount: bigint` | Payout in the token's own units. NOT the origin's reported amount. |
| `minOriginAmount?: bigint` | Release only if the origin event reports at least this, in the ORIGIN's own units. Default 0. |
| `reclaimAfter: bigint` | Unix seconds. Must be at least now + the gate's MIN_RECLAIM_DELAY, or the commit reverts. |
| `requiredTopic0?: bigint \| Hex` | Only this origin event signature may release the commitment, for example `TOPICS.sagaRecovered` so a rolled-back saga cannot pay. 0 (default) accepts any event the watch delivers for the key. |

### outcomeLabel

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L414)

```ts
function outcomeLabel(topic0: Hex | bigint): string
```

A human name for a topic0, when it is one of the origin events this stack knows.

### commitmentIdForParams

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L424)

```ts
function commitmentIdForParams(p: Pick<CommitParams, "originChainId" | "originContract" | "key" | "sponsor" | "requiredTopic0">): Hex
```

The id `commit` will assign for these parameters: bound to `p.sponsor` and `p.requiredTopic0`.

### prepareCommit

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L435)

```ts
function prepareCommit(gate: Address, p: CommitParams): PreparedTx[]
```

Two transactions: approve the token for the gate, then commit. COMMIT BEFORE THE ORIGIN EVENT. Both must be sent by
`p.sponsor`: the commitment id (in the commit's description; also [`commitmentIdForParams`](release.md#commitmentIdForParams)) is bound to it.

**Throws:** [`WracklineError`](types-errors.md#WracklineError) `INVALID_ARGUMENT` for an amount outside uint128, a negative minimum, a `reclaimAfter`
outside uint64, a missing sponsor or a malformed `requiredTopic0`.

### Proof

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L476)

```ts
interface Proof
```

A proof the gate recorded for one delivered origin log, as [`getProof`](release.md#getProof) reads it (`proofOf(eventId)`).

| Member | Description |
|---|---|
| `eventId: Hex` |   |
| `exists: boolean` | False if no callback has delivered this origin log (the gate's `seq` is 0). |
| `keyId: Hex` | `keyIdOf(originChainId, originContract, key)` of the origin log. |
| `topic0: Hex` | The origin log's topic0 (which outcome it is), 32-byte hex. |
| `originAmount: bigint` | The origin's reported amount, in the ORIGIN's units, saturated at 2^128-1. |
| `seq: bigint` | Position in the gate's commit/proof sequence. Releases only commitments with a smaller `createdSeq`. |
| `originTxHash: Hex` |   |

### getProof

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L492)

```ts
async function getProof(clients: Clients, gate: Address, eventId: Hex): Promise<Proof>
```

Read the proof the gate holds for an origin log (`proofOf`). One that was never delivered reads `exists: false`.

### ReleaseBlocker

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L499)

```ts
type ReleaseBlocker = "NotFunded" | "NotProven" | "WrongKey" | "WrongOutcome" | "ProvenBeforeCommit" | "BelowMinimum"
```

Why `release(commitment, proof)` would revert, by the gate's error name. Same order as the contract checks them.

### ReleaseCheck

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L502)

```ts
interface ReleaseCheck
```

The result of [`checkRelease`](release.md#checkRelease).

| Member | Description |
|---|---|
| `ok: boolean` |   |
| `blockers: { code: ReleaseBlocker; message: string }[]` | Empty when `ok`. |

### checkRelease

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L512)

```ts
function checkRelease(c: Pick<Commitment, "status" | "keyId" | "requiredTopic0" | "createdSeq" | "minOriginAmount">, p: Pick<Proof, "exists" | "keyId" | "topic0" | "seq" | "originAmount">): ReleaseCheck
```

Would `release(commitment.commitmentId, proof.eventId)` succeed? Offline: the same checks, in the same order, as
`WracklineGate.release`. Reads nothing. A passing check is not a promise: a reclaim can still land first.

### ProofCandidate

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L526)

```ts
interface ProofCandidate
```

One `Proven` log found by [`findProof`](release.md#findProof), with the stored proof it refers to.

| Member | Description |
|---|---|
| `proof: Proof` |   |
| `txHash: Hex` | The callback transaction that recorded it. `0x` when the proof was found by the gate's direct lookup. |
| `blockNumber: bigint` | Block of that transaction. `0n` when the proof was found by the gate's direct lookup. |
| `blockers: ReleaseCheck["blockers"]` | Why this proof cannot release the commitment. Empty: it can. |

### ProofSearch

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L537)

```ts
interface ProofSearch
```

The result of [`findProof`](release.md#findProof).

| Member | Description |
|---|---|
| `commitment: Commitment` |   |
| `match?: ProofCandidate` | The proof to release with: the first candidate found (newest first) with no blockers. Absent if none was found. |
| `candidates: ProofCandidate[]` | Every `Proven` log for the commitment's key (and outcome) seen in the scanned range, newest first. |
| `scannedFromBlock: bigint` |   |
| `scannedToBlock: bigint` |   |
| `requestedFromBlock: bigint` |   |
| `windows: number` |   |
| `complete: boolean` | True if the answer is final: a match was found, or the scan reached a proof recorded before the commit (nothing older can match) or the requested floor. Only then does "no match" mean there is none in that range. |
| `truncated: "window-cap" \| "limit" \| null` | "window-cap": stopped at `maxWindows`. "limit": stopped after `limit` candidates. null: not cut short. |

### PROOF_SCAN_MAX_WINDOWS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L557)

```ts
const PROOF_SCAN_MAX_WINDOWS = 400
```

Default cap on `eth_getLogs` calls per findProof scan (400 windows of 200 blocks, about 4.4 hours of Base Sepolia).

### getReleasingProof

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L563)

```ts
async function getReleasingProof(clients: Clients, gate: Address, commitmentId: Hex): Promise<Hex | null>
```

The newest proof already on the gate that would release `commitmentId` now, read with one `releasingProofOf` call
(audit R-01: the gate keeps a per-key proof list). `null` if none, or if the commitment is not Funded.

### findProof

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L580)

```ts
async function findProof(
  clients: Clients,
  gate: Address,
  commitmentOrId: Hex | Commitment,
  opts: { lookbackSeconds?: number; fromBlock?: bigint; toBlock?: bigint; maxWindows?: number; limit?: number; signal?: AbortSignal } = {},
): Promise<ProofSearch>
```

Find the `Proven` event that can release a commitment. First asks the gate directly ([`getReleasingProof`](release.md#getReleasingProof)); if
it names a proof, that is the match and no logs are scanned. Otherwise falls back to `getLogs` on the gate filtered by the commitment's `keyId`
(and by its `requiredTopic0`, when set), walking back from the head in windows the RPC accepts. Each candidate's
stored proof is read and checked with [`checkRelease`](release.md#checkRelease): `match` is a proof with `seq > createdSeq` and
`originAmount >= minOriginAmount` (and the right outcome). The walk stops at the first match, at a proof older than
the commit (seq only grows, so nothing further back can match), at the floor (`fromBlock`, or `lookbackSeconds`,
default 6 h), after `limit` candidates (default 20) or after `maxWindows` windows (default 400).

**Throws:** [`WracklineError`](types-errors.md#WracklineError) `INVALID_ARGUMENT` if the commitment does not exist or an option is malformed.

### prepareRelease

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L654)

```ts
function prepareRelease(gate: Address, commitmentId: Hex, eventId: Hex): PreparedTx
```

An unsigned `release(commitmentId, eventId)`: pay a funded commitment's beneficiary against a recorded proof. Anyone
may send it; it can only pay the commitment's beneficiary. Find `eventId` with [`findProof`](release.md#findProof).

### prepareReclaim

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L671)

```ts
function prepareReclaim(gate: Address, commitmentId: Hex): PreparedTx
```

An unsigned `reclaim(commitmentId)`: return an unreleased commitment to its sponsor after `reclaimAfter`.

### prepareClaim

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L681)

```ts
function prepareClaim(gate: Address, token: Address): PreparedTx
```

An unsigned `claim(token)`: withdraw a payout that was credited to escrow because the direct transfer failed.

### prepareDepositToWatch

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L695)

```ts
function prepareDepositToWatch(watch: Address, valueWei: bigint, opts?: DeploymentOptions): PreparedTx
```

Fund a watch on Reactive Lasna through the system contract's `depositTo`. It repays debt first and credits the rest to
reserves, which is what pays for later events. Verified live: depositing 1 REACT on a watch owing 0.0188 REACT left
debt 0 and reserves 0.9812 REACT, exactly.

### prepareDepositToGate

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L707)

```ts
function prepareDepositToGate(gate: Address, valueWei: bigint, opts?: DeploymentOptions): PreparedTx
```

Fund a gate at the Base Sepolia callback proxy. It pays for every callback in ETH.

### prepareCoverDebt

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/wrackline.ts#L722)

```ts
function prepareCoverDebt(chain: "lasna" | "baseSepolia", contract: Address): PreparedTx
```

An unsigned `coverDebt()` on a reactive contract (Lasna) or a callback contract (Base Sepolia): settle its debt from its
own balance. Note the argument order: chain first, unlike the other `prepare*` functions.
