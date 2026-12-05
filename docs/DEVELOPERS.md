# Building on Wrackline

Developer tools for one reactive stack used three ways (release, freeze, net), plus the two origin desks it watches.
Everything here is **testnet** and has had no independent audit.

| Slice | What it is | Real contracts behind it |
|---|---|---|
| **`wrackline`** (full stack) | Lock a payout, watch an origin chain, release it when an event is proven, reclaim if none comes | `WracklineWatch` (Lasna) and `WracklineGate` (Base Sepolia) |
| **`settlement`** (origin) | A debtor settles an obligation by paying its creditor, which emits `SettlementExecuted` | `SettlementDesk` (Ethereum Sepolia), Wrackline's demo origin |
| **`saga`** (origin) | An agent escrows tokens for a job; the saga ends recovered (`SagaRecovered`), rolled back (`SagaRolledBack`) or completed (not watched) | `SagaDesk` (Base Sepolia), Wrackline's demo origin |
| **`breaker`** (freeze) | A guardian's decision, or a detector's rule breach, on one chain freezes guarded contracts on another. Unfreeze is local and timelocked | `GuardianController`, `BreakerWatch` / `DetectionWatch`, `BreakerReceiver`, `FreezableVault` |
| **`clearing`** (net) | Debtors register obligations, the clearer closes an epoch, the engine nets it on Lasna and the vault moves only the net | `ObligationLedger`, `ClearingEngine`, `SettlementVault` |
| **`monitorAll`** | One health sweep over every deployed component, for a dashboard, an alert job or an agent | all of the above |

Surfaces: the SDK, an MCP server, an HTTP API, an agent skill, a deploy script for your own stacks, and a web app with a
monitoring board (`apps/web`).

## Read this first: what the slices are not

- **`settlement` and `clearing` are different things.** `settlement` drives the origin desk whose event releases a
  payout. `clearing` nets obligations on Lasna ([`CLEARING_DESIGN.md`](CLEARING_DESIGN.md)).
- **The origins are not independent.** `SettlementDesk` and `SagaDesk` are Wrackline's own demo contracts
  ([`ORIGINS.md`](ORIGINS.md)), deployed and driven by the same operator who runs Wrackline. Anything you demonstrate
  against them shows the pieces working together, not an unrelated party's event releasing a payout.
- **This is not a general financial toolkit.** It is a typed, tested way to use these specific contracts.

## The limits (every surface returns them)

`LIMITS` is exported by the SDK, attached to every MCP and API result, and listed at `GET /v1/limits`. Repeat them in
your own product.

1. **ROUTED is not SETTLED.** A release proves an origin event, not that an obligation is economically complete.
2. **Missing events cannot be detected.** The sponsor's timelocked `reclaim` is the only remedy.
3. **No delivery acknowledgement.** `requested` means asked, not delivered. The gate's `Proven` event, in the callback
   transaction, is the proof that it landed. It moves no money: the payout needs a separate `release` transaction, whose
   `Wracklined` event is the receipt.
4. **Commit before the event.** A proof releases only commitments funded before it was recorded (exact on-chain
   ordering). A proof recorded before the commit can never release it.
5. **Debt is silent.** A watch or gate that owes money stops receiving events with no error. Observed live: the first event
   still arrived, then debt accrued and every later event was lost. Funding fixes new events only. Missed events are not
   replayed. See `docs/EVIDENCE.md` Run E.
6. **The payout is not the origin amount.** The payout is the committed amount in the committed token. Both origins
   settle in TestUSD (6 decimals), but the amount they report is never the payout.
7. **Testnet, unaudited.** An internal review found contract issues, including a Critical one in clearing. They are fixed
   in `src/` ([`audit/CONTRACT_CHANGES.md`](audit/CONTRACT_CHANGES.md)); see [`AUDIT.md`](AUDIT.md). None of the
   contracts has had an independent audit.
8. **The live origins are not independent.** They are Wrackline's own demo contracts, driven by the same operator.
9. **Leave time for delivery before `reclaimAfter`.** Once a proof that would release a commitment is on the gate, the
   sponsor can no longer reclaim it (`reclaim` reverts `ReleasableByProof`, audit R-01). Until that proof lands, from
   `reclaimAfter` the sponsor can still reclaim a funded commitment, even if the origin event has already happened.

> **Redeployed 2026-12-05.** Every stack was redeployed on Wrackline's own origins and TestUSD. `DEPLOYMENTS` names
> the current contracts (records in `deployments/*.env`). The earlier sets are in `RETIRED_DEPLOYMENTS` (`postAudit`
> from 2026-12-04, `preAudit` from 2026-12-03), for checking [`EVIDENCE.md`](EVIDENCE.md) only: this SDK's ABIs do not
> fit them. The examples describe the current contracts.

## No keys, anywhere, and how writing works anyway

The SDK, MCP server and API **never create a wallet, never read a private key, and never sign**. Anything that must be
signed comes back as an unsigned `PreparedTx` (`to`, `data`, `value`, `chainId`, a plain-language description, and what
must be true for it to succeed). Your wallet signs it.

**Writing is still possible, without custody.** The flow is:

```
prepare  ->  simulate  ->  YOU sign in your own wallet  ->  send the signed bytes  ->  read the transaction
```

`sendSignedTransaction` (SDK), `wrackline_send_signed_transaction` (MCP) and `POST /v1/transactions/send` (API) broadcast
bytes you already signed. They are **off unless the operator enables them** (`WRACKLINE_ENABLE_WRITE=1`), so a server you
did not configure for writes cannot be asked to write. When on, the relay:

- accepts only a **signed, chain-id-protected** transaction, and recovers the sender from the signature;
- allows only the **contracts and functions in this stack** (an allowlist per chain). The gate's `commit`, `release`,
  `reclaim`, `claim` and `coverDebt`; the watch's `coverDebt`, `pause`, `resume`, `setGate`; `depositTo` on the Reactive
  system contract and callback proxies; `approve` and `mint` (the faucet) on both TestUSD copies; the SagaDesk's `open`, `complete`, `recover`
  and `rollBack`; the SettlementDesk's `settle`; the breaker controller's `trip` and `acceptOwnership`; each receiver's
  `requestUnfreeze`, `executeUnfreeze`, `cancelUnfreeze`, `acceptGuardian`; the guarded vaults' `deposit` and
  `withdraw`; the detector's `rearm`; the ledger's `register` and `requestClearing`; the settlement vault's `deposit`,
  `withdraw`, `unwind`; `coverDebt` on the reactive contracts. **No** transfers, no other mint, no contract creation, no plain
  value sends, no gate `route`, no receiver `trip` (callback-proxy only), no vault `applyNetting`, no controller
  `setGuardian`, and no PROPOSE step of a handover (`transferOwnership`, receiver `setGuardian`: the current holder
  sends those from their own wallet), no upgrade functions;
- refuses the right address on the wrong chain, value on a non-payable function, and calldata that does not decode or
  is not the canonical ABI encoding (trailing bytes, dirty padding);
- broadcasts only legacy (EIP-155, with a chain id), EIP-2930 and EIP-1559 transactions. EIP-7702 (set-code) and
  EIP-4844 (blob) transactions are refused with a reason, as is any non-empty authorization list or blob hash list: a
  7702 authorization would delegate accounts to code outside the allowlist;
- never lets the caller name a chain, an RPC URL or a key: the signed bytes name their own chain, and unknown fields are
  rejected;
- is **idempotent** (the same bytes twice give the same hash), and rate limited per client on the API.

The sender pays their own gas, so it is not a gas sponsor, and the server never holds anything that could move funds. If
you want the server to sign on your behalf (an "operator signer"), that is a different trust model with real risk: anyone
who can reach the API could then spend from that key. It is not built, and it should be a separate, deliberate decision.

Both servers refuse to accept an RPC URL from a caller. That would let a request point your server at an internal address.
RPC endpoints come from the operator's environment (`WRACKLINE_RPC_SEPOLIA`, `WRACKLINE_RPC_BASE_SEPOLIA`,
`WRACKLINE_RPC_LASNA`).

---

## SDK: `@wrackline/sdk`

TypeScript, built on [viem](https://viem.sh) (a peer dependency, `^2.21.0`). Node 20+ and browsers. Ships ESM and
CommonJS (`import` and `require` both work, each with its own types), source maps and declaration maps that resolve to
the shipped `src/`, and `sideEffects: false`. The package README is [`packages/sdk/README.md`](../packages/sdk/README.md).

```bash
npm install @wrackline/sdk viem     # once published; until then, from the repo root (an npm workspace):
npm install && npm run build
```

Entry points: `@wrackline/sdk` (everything, including the `settlement` and `saga` namespaces), and the subpaths
`@wrackline/sdk/abis`, `/breaker`, `/clearing`, `/errors` for smaller imports. A bundler drops what you do not import: `import { commitmentIdOf }` alone does
not pull in the contract ABIs.

### Find out whether a watch is alive (the failure the primitive hides)

```ts
import { createClients, diagnoseWatch, DEPLOYMENTS } from "@wrackline/sdk";

const clients = createClients();
const d = await diagnoseWatch(clients, DEPLOYMENTS.live.lasna.watch, DEPLOYMENTS.live.baseSepolia.gate);

d.healthy;                 // false if anything is warning or critical
d.findings;                // [{ severity, code, message, fix? }]
d.estimatedEventsRemaining // an estimate from live measurements, ~0.02 REACT per event
```

What it checks, and why each matters:

| Finding | Severity | Meaning |
|---|---|---|
| `watch-in-debt` | critical | Owes REACT. Receives **no** further events, with no error. Missed events are not replayed |
| `watch-unfunded` | critical | No REACT. It may still get **one** event, which puts it in debt. Observed live |
| `watch-low-funds` | warning | Fewer than 5 events of funding left |
| `gate-in-debt` | critical | The gate owes the callback proxy and receives no callbacks |
| `gate-unfunded` | warning | The gate holds no ETH and no reserves at the proxy |
| `gate-proxy-unverified` | warning | The gate's debt or reserves at the proxy could not be read. Unverified is not healthy |
| `gate-wrong-sender` / `watch-wrong-gate` / `gate-wrong-proxy` | critical | A binding is wrong. All are immutable or one-shot: redeploy |
| `gate-not-set` | warning | Events are counted as `skippedNoGate`, nothing is requested |
| `no-origins` | warning | The watch has no configured origins, so it is subscribed to nothing |
| `origins-truncated` | warning | The watch reports more than 32 origins. Only the first 32 are read (`watch.originsTruncated`) |
| `skipped-malformed` | warning | The origin's event layout is not what the decoder expects |

If you pass no gate, `diagnoseWatch` checks the gate the watch is bound to (`w.gate`), so an indebted bound gate is never
reported healthy. `d.gateChecked` says which gate was checked: `"given"`, `"bound"` or `"none"` (no gate set). A paused
watch is a `warning` (`watch-paused`): it receives nothing until resumed and events meanwhile are not replayed, so a
paused watch is never reported healthy. Events the node had queued at the pause are counted in
`w.counters.skippedPaused`.

### Read and prepare, without a wallet

```ts
import { getCommitment, prepareReclaim, obligationIdOf, DEPLOYMENTS } from "@wrackline/sdk";

const desk = DEPLOYMENTS.live.sepolia.settlementDesk;
const c = await getCommitment(clients, {
  gate: DEPLOYMENTS.live.baseSepolia.gate,
  originChainId: 11155111,
  originContract: desk,
  key: obligationIdOf({ desk, debtor, creditor, token: testUsd, label: "n7" }),   // for a saga: sagaIdOf({ desk: sagaDesk, agent, label })
  sponsor,                                  // the account that sent commit: ids are sponsor-bound
  requiredTopic0: 0n,                       // what it committed with (0 = any outcome)
});
c.status;          // "None" | "Funded" | "Released" | "Reclaimed"
c.reclaimable;     // judged by the CHAIN's clock, never yours
c.keyId;           // keyIdOf(chain, origin, key): which proofs can release it
c.createdSeq;      // only a proof with a larger seq (recorded after the commit) releases it
c.requiredTopic0;  // 32-byte hex, zero for any outcome

const tx = prepareReclaim(DEPLOYMENTS.live.baseSepolia.gate, c.commitmentId);
// { chain, chainId, to, data, value, description, requires[] }  -> send with your own wallet
```

### Fund a commitment (commit BEFORE the event)

```ts
import { DEPLOYMENTS, TOPICS, commitmentIdForParams, prepareCommit, sagaIdOf } from "@wrackline/sdk";

const sagaDesk = DEPLOYMENTS.live.baseSepolia.sagaDesk;
const key = sagaIdOf({ desk: sagaDesk, agent, label: "s1" });   // the origin event's topic1
const params = {
  originChainId: 84532,
  originContract: sagaDesk,
  key,
  sponsor: me,               // the account that will SIGN the commit: the id is bound to it
  beneficiary,
  token: DEPLOYMENTS.live.baseSepolia.testUsd,   // payout token
  amount: 1_500_000n,        // in the TOKEN's units, never the origin's reported amount
  reclaimAfter: BigInt(Math.floor(Date.now() / 1000) + 3600 + 60),   // >= chain time + the gate's MIN_RECLAIM_DELAY (>= 600 s)
  requiredTopic0: TOPICS.sagaRecovered,   // optional: only this outcome releases it (default 0n, any)
};
const [approve, commit] = prepareCommit(gate, params);
const id = commitmentIdForParams(params);       // = commitmentIdOf(84532, sagaDesk, key, me, TOPICS.sagaRecovered)
```

`commitmentIdOf(originChainId, originContract, key, sponsor, requiredTopic0 = 0n)` and `keyIdOf(originChainId,
originContract, key)` equal the gate's own functions; fixed vectors are pinned in both
`packages/sdk/test/ids-vectors.test.ts` and `test/IdVectors.t.sol`.

### Release a commitment (the callback only records a proof)

```ts
import { findProof, getReleasingProof, prepareRelease, checkRelease, getProof } from "@wrackline/sdk";

const p = await getReleasingProof(clients, gate, id);   // one read of the gate's releasingProofOf: an eventId, or null
const s = await findProof(clients, gate, id);    // asks the gate first; else Proven logs for the keyId (and outcome), newest first
s.match;          // a proof with seq > createdSeq and originAmount >= minOriginAmount, or undefined
s.candidates;     // every Proven log seen, each with its blockers (WrongOutcome, ProvenBeforeCommit, BelowMinimum, ...)
s.complete;       // true if the answer is final: a match, or the scan reached the commit or the floor
if (s.match) {
  const tx = prepareRelease(gate, id, s.match.proof.eventId);   // anyone may send it; it pays only the beneficiary
}
checkRelease(commitment, await getProof(clients, gate, eventId)); // the gate's own checks, offline, in its order
```

The gate keeps every proof for a key (`proofsOfKey(keyId)`, oldest first) and names the newest one that would release a
funded commitment (`releasingProofOf(id)`, audit R-01). `findProof` asks it first: if the gate names a proof, that is the
match, with no log scan (`windows` 0, and `match.txHash` is `0x` because no log was read). Otherwise, or if the read
fails, it walks back from the head in 200-block windows (default 6 h look-back, at most 400 windows), and stops at the
first match or at a proof older than the commit (seq only grows). While a releasing proof is on the gate, `reclaim`
reverts `ReleasableByProof(id, eventId)`: the sponsor cannot take an earned payout back, so once the proof has landed
there is no race with `reclaimAfter`. Before it lands there still is one: leave time for delivery.

### Verify a run from its transaction hashes

```ts
import { verifyRun } from "@wrackline/sdk";

// destTx: the callback (carries Proven). releaseTx: the release (carries Wracklined). Without it, payout is UNVERIFIED.
const v = await verifyRun(clients, { originTx, originChain: "sepolia", reactiveTx, destTx, releaseTx, gate, watch });
v.verified;  // true only if no row is FAIL or UNVERIFIED
v.origin;    // "REAL ORIGIN" | "MOCK ORIGIN" | "UNVERIFIED ORIGIN", derived from the origin log's emitter
v.rows;      // [{ status: "OK" | "FAIL" | "UNVERIFIED" | "NOTE", hop, detail }]
```

Nothing you pass is trusted. It checks that the callback transaction was a delivery through the callback proxy (not a
direct call) and carries the gate's `Proven` event, that the proof's `eventId` and `keyId` recompute from the origin
log, that the release transaction's `Wracklined` receipt uses that proof and comes no earlier, that the released
commitment's id recomputes from the origin key and the sponsor and outcome the gate recorded, that the receipt names the
origin transaction you cited, and that the beneficiary's balance moved by exactly the payout in the release block. The origin event's emitter must be one of the
watch's configured origins, or the row is `FAIL`. The REAL/MOCK label comes from that emitter, not from you: `REAL ORIGIN`
if it is the `SettlementDesk` or `SagaDesk` recorded in `DEPLOYMENTS`, or a configured origin of the watch (a `NOTE` row says when
it is only the latter); `UNVERIFIED ORIGIN` otherwise. `mock: true` is an assertion: it can only downgrade an unrecorded
emitter to `MOCK ORIGIN` (with a notice saying so), and contradicting a recorded live emitter is a `FAIL` row. `getCallbacks` on the system contract is a `NOTE` and never gates: it
returned empty for deliveries that were otherwise proven.

### Find receipts without guessing block windows

```ts
const r = await findWracklined(clients, gate, { lookbackSeconds: 3600 });
r.receipts;
r.complete;          // true only if the whole requested range was scanned and every receipt found is returned
r.truncated;         // null | "window-cap" | "limit": why it is not complete
r.scannedFromBlock;  // the lowest block actually queried (compare with r.requestedFromBlock)
```

Base Sepolia makes about **5 blocks per second** and the public RPC allows **200 blocks per query**, so one query covers
about 40 seconds. Guessing a window is how a receipt gets missed. This walks back in windows the RPC accepts, at most
`maxWindows` of them (default 400, about 4.4 hours). A longer look-back stops at the cap with `truncated: "window-cap"`
and `complete: false`. An incomplete scan that found nothing does not mean there is no receipt: pass `fromBlock`/`toBlock`
when you know where to look.

### Simulate, sign, send (the write path)

```ts
import { prepareReclaim, simulateTransaction, sendSignedTransaction, toTransactionRequest } from "@wrackline/sdk";

const tx = prepareReclaim(gate, commitmentId);

// 1. See whether it would work BEFORE anyone signs. A revert comes back decoded.
const sim = await simulateTransaction(clients, { chain: tx.chain, from: myAddress, to: tx.to, data: tx.data });
if (!sim.ok) throw new Error(sim.revert?.message ?? sim.reasons.join());   // e.g. "ReclaimLocked(1796330859)", "NotFunded(0x8a11.., 3)"

// 2. Sign with YOUR wallet, using sim.nonce. (viem, a browser wallet, a hardware wallet, `cast mktx`...)
//    toTransactionRequest(tx) is { to, data, value, chainId }. Do not spread `tx` itself: its `chain` is a chain KEY
//    ("baseSepolia"), and viem reads `chain` as a Chain object and throws a chain-mismatch error.
const signed = await myWallet.signTransaction({ ...toTransactionRequest(tx), nonce: sim.nonce /* , gas, fees */ });

// 3. Send the signed bytes. Refused unless it matches the allowlist.
const r = await sendSignedTransaction(clients, signed, { waitSeconds: 20 });
r.status.status;   // "success" | "reverted" | "pending" | "not-found" | "unknown"   (only success is success)
```

`not-found` means the node answered and does not know the hash. A status read that **failed** (timeout, HTTP 429) is
never `not-found`: `getTransactionStatus` throws `WracklineError` with code `READ_FAILED`, and `sendSignedTransaction`
reports `status: "unknown"` (with a safe `error`) when every read after a good broadcast failed. Do not re-sign on
`unknown`: the transaction may be in the pool, and a second one with a new nonce would run the action twice.
`settlement.getObligation` and `saga.getSaga` work the same way: a failed read throws `READ_FAILED`, never "not settled"
or "no saga".

The relay also refuses a high-s (malleable) signature with a reason (nodes refuse them under EIP-2). `compileRules`
throws `CONFIG_ERROR` for an overloaded function name (list the full signature, `"f(address)"`) and for two rules on the
same (chain, address): extend the existing rule instead.

`sendSignedTransaction` throws `RelayRejected` (code `RELAY_REJECTED`, with `.inspection.reasons`) for anything outside
the policy, and a refused transaction never reaches the node. Use `inspectSignedTransaction` to check without sending. `simulateTransaction` applies
the same call checks (allowed function, value, canonical calldata) through the shared `checkCall`. It cannot check the
transaction type, because a simulation has none; that check happens when the signed bytes are sent.

Errors the SDK puts into results (`monitorAll` component errors, a simulation failure without revert data, broadcast
failures) never contain the RPC URL or request body, because viem embeds both and a keyed URL carries your API key. Use
`describeError(e)` for the same treatment in your own code: it returns a stable `code` (`upstream_http`,
`upstream_timeout`, `upstream_rpc_error`, `contract_reverted`, `contract_no_data`, `invalid_argument`, `aborted`,
`deadline_exceeded`, …), a safe `message`, and any revert reason separately as `untrusted`, cleaned and bounded.

### Errors

Everything the SDK throws on purpose is a `WracklineError` with a stable `code`:

| Code | When |
|---|---|
| `INVALID_ARGUMENT` | Malformed or out-of-range input (a NaN look-back, a negative value, a bad hash) |
| `UNSUPPORTED_CHAIN` | A chain id or key outside Sepolia, Base Sepolia and Lasna |
| `READ_FAILED` | A chain read failed. "Could not read", never "does not exist". The viem error is `cause` |
| `RELAY_REJECTED` | `RelayRejected`: the policy refused a signed transaction. `details.inspection` says why |
| `BROADCAST_FAILED`, `NONCE_CONFLICT`, `HASH_MISMATCH` | The node refused the bytes; said "already known" for a hash it does not have; returned another hash |
| `ABORTED`, `DEADLINE_EXCEEDED` | Your `AbortSignal` fired, or a deadline passed (see `createClients({ signal })`) |
| `CONFIG_ERROR` | Inconsistent relay rules or deployment object |

```ts
import { isWracklineError, toJSONSafe } from "@wrackline/sdk";
try { await getTransactionStatus(clients, "baseSepolia", hash); }
catch (e) { if (isWracklineError(e, "READ_FAILED")) retryLater(); else throw e; }

JSON.stringify(err);      // { name, code, message, details }: bigint as strings, no `cause` (it can hold the RPC URL)
toJSONSafe(diagnosis);    // any SDK result as plain JSON: bigint -> decimal string, Map -> object
```

Use `isWracklineError` rather than `instanceof`: it also recognises errors from the other build (ESM and CommonJS loaded
side by side). Raw viem errors can still escape from some plain reads (`getScopeState`, ...); pass them through `describeError`.

### Use your own deployment

Every function that needs an address it does not take as an argument (the Reactive system contract, the callback proxy,
the recorded origins, the components `monitorAll` checks, the relay's default allowlist) accepts `{ deployments }`. The
default is `DEPLOYMENTS`, the recorded testnet stack.

```ts
import { defineDeployment, DEPLOYMENTS, diagnoseWatch, monitorAll, rulesFor, sendSignedTransaction } from "@wrackline/sdk";

const mine = defineDeployment({                     // validates addresses (EIP-55), then freezes the object
  infrastructure: DEPLOYMENTS.infrastructure,        // the Reactive system contract and callback proxies
  live: { baseSepolia: { gate: MY_GATE }, lasna: { watch: MY_WATCH } },
});
await diagnoseWatch(clients, MY_WATCH, MY_GATE, { deployments: mine });
await monitorAll(clients, { deployments: mine });                // checks only the sections you have
await sendSignedTransaction(clients, signed, { rules: rulesFor({ deployments: mine }) });
```

Functions that take the deployment option: `getProxyFunding`, `getGateState`, `getWatchState`, `diagnoseWatch`,
`prepareDepositToWatch`, `prepareDepositToGate`, `getReactiveHealth`, `breaker.getReceiverState`,
`breaker.getBreakerWatchState`, `breaker.diagnoseBreaker`, `clearing.getEngineState`, `clearing.diagnoseClearing`,
`verifyRun` (as `deployments` in its arguments), `knownOriginLabel`, `defaultRelayRules`, `rulesFor`,
`checkPreparedTarget`, `monitorAll`. Everything else already takes the addresses it reads. Chains are still the three
testnets: your gates, receivers, ledgers and vaults are read on Base Sepolia and reactive contracts on Lasna.
`createClients({ transports })` takes your own viem transport per chain (`custom(window.ethereum)`, `fallback`, ...).

`checkPreparedTarget(tx)` says whether a prepared transaction's target, and an approval's spender, belong to the
deployment, with warnings to show before signing. The MCP server and the API attach it to every prepared transaction.

### Cancellation

`createClients({ signal })` makes every RPC request honour an `AbortSignal`: once it fires, requests in flight are
abandoned and later ones fail at once (`ABORTED`, or the signal's reason if it is a `WracklineError` such as
`DEADLINE_EXCEEDED`), so a long log walk stops at its next window. Pass a function to pick the signal per request (the
servers do this, one signal per call). `findWracklined`, `clearing.getEpochObligations` and `sendSignedTransaction` also
take `signal` to stop their loops. `onRequest` sees every request's chain and method, for metering.

### Behaviour worth knowing (Info-level audit notes)

- `DEPLOYMENTS`, `CHAINS` and `CHAIN_BY_ID` are deeply frozen: the relay policy is built from them, so nothing in the
  same process can change it at runtime. Build a new object with `defineDeployment` instead. (The viem `Chain` objects
  inside `CHAINS` are viem's own and are not frozen.)
- The same address can be different contracts on different chains: `0x85f3…0Fc8` is the clearing engine on Lasna
  (`DEPLOYMENTS`) and the pre-audit breaker vault on Base Sepolia (`RETIRED_DEPLOYMENTS.preAudit`); `0xcD2d…3482` is
  the post-audit clearing engine on Lasna and the pre-audit breaker controller on Sepolia; `0xab24…5D92` is the
  pre-audit live gate on Base Sepolia and the pre-audit failure-demo watch on Lasna. The SDK always keys on (chain, address), so it is never confused, but an
  explorer or wallet on the wrong chain can be.
- `verifyRun` uses the origin log whose recomputed `eventId` equals the proof's (a transaction may emit several), and
  counts a system-contract log as the callback request only if its topics are the observed `CALLBACK_REQUEST_TOPIC`,
  Base Sepolia, this watch and this gate.
- `previewClearing` treats differently cased spellings of an address as one party. With `{ maxParticipants,
  maxObligations, minAmount }` (from `getLedgerState` and `getEngineState`) it says `ok: false` with a `reason` and
  `refusedBy`: the ledger refuses registrations (`TooManyObligations`, `AmountTooSmall`), or the engine fails the epoch
  (`TooManyParticipants`, more than 32 obligations, an amount outside 1..2^128-1, a zero or self party). A failed epoch
  moves nothing and returns every lock.
- Every `PreparedTx.description` names the amounts (base units or wei, plus whole units for native value), the token,
  the spender or recipients, and the target contract.

### The origin desks: `settlement` and `saga`

```ts
import { settlement, saga, DEPLOYMENTS } from "@wrackline/sdk";
const L = DEPLOYMENTS.live;

// Settlement (Ethereum Sepolia). The id is bound to the debtor: only that debtor can ever emit it.
const obligationId = settlement.obligationIdOf({ desk: L.sepolia.settlementDesk, debtor, creditor, token: L.sepolia.testUsd, label: "n7" });
const o = await settlement.getObligation(clients, L.sepolia.settlementDesk, obligationId);   // { settled, settledAt }
const approve = settlement.prepareApproveSettlement(L.sepolia.testUsd, L.sepolia.settlementDesk, 2_500_000n);
const settle  = settlement.prepareSettle(L.sepolia.settlementDesk, { label: "n1", creditor, token: L.sepolia.testUsd, amount: 2_500_000n });

// Saga (Base Sepolia). The id is bound to the agent.
const sagaId = saga.sagaIdOf({ desk: L.baseSepolia.sagaDesk, agent, label: "s1" });
const g = await saga.getSaga(clients, L.baseSepolia.sagaDesk, sagaId);
g.status;    // one of saga.SAGA_STATUS: "NONE" | "OPEN" | "COMPLETED" | "RECOVERED" | "ROLLED_BACK"
g.emitted;   // "SagaRecovered" | "SagaRolledBack" | null (a completed saga emits nothing watched)
saga.prepareApproveSaga(L.baseSepolia.testUsd, L.baseSepolia.sagaDesk, 3_000_000n);
saga.prepareOpenSaga(L.baseSepolia.sagaDesk, { label: "s1", token: L.baseSepolia.testUsd, amount: 3_000_000n, timeoutSeconds: 86_400n });
saga.prepareRecoverSaga(L.baseSepolia.sagaDesk, sagaId, "job failed, funds recovered");    // emits SagaRecovered
saga.prepareRollBackSaga(L.baseSepolia.sagaDesk, sagaId, "abandoned");                     // emits SagaRolledBack
```

`obligationIdOf`, `sagaIdOf` and `labelBytes` are also exported at the root. A label is UTF-8, at most 31 bytes,
right-padded to `bytes32` like `cast format-bytes32-string`; `labelBytes` throws `INVALID_ARGUMENT` otherwise. The id
functions equal the desks' own `obligationIdOf` and `sagaIdOf`. `TOPICS.settlementExecuted`, `TOPICS.sagaRecovered` and
`TOPICS.sagaRolledBack` are the three watched topic0 values. After the deadline anyone may roll a saga back, so an
escrow is never stuck.

### Breaker: freeze, and check that a freeze would actually land

```ts
import { breaker, createClients, DEPLOYMENTS } from "@wrackline/sdk";
const B = DEPLOYMENTS.breaker;

const d = await breaker.diagnoseBreaker(clients, B.lasna.watch, "decision");     // or DEPLOYMENTS.detection..., "detection"
d.findings;   // reactive-in-debt, watch-paused, destinations-not-set, receiver-wrong-sender, guardian-handover-pending, global-frozen, detector-latched, ...

const s = await breaker.getScopeState(clients, B.baseSepolia.receiver, B.scope);
s.frozen;              // what a guarded contract sees (this scope OR global)
s.unfreezeExecutable;  // judged by the chain's clock

const trip = breaker.prepareTrip(B.sepolia.controller, B.scope, "suspected exploit");   // guardian only, no remote undo
const req  = breaker.prepareRequestUnfreeze(B.baseSepolia.receiver, B.scope);           // local guardian, then wait
const exec = breaker.prepareExecuteUnfreeze(B.baseSepolia.receiver, B.scope);

// Two-step handovers: nothing changes until the proposed account accepts.
await breaker.getControllerState(clients, B.sepolia.controller);          // { owner, pendingOwner }
breaker.prepareTransferOwnership(B.sepolia.controller, next);             // from the owner (not relayed)
breaker.prepareAcceptOwnership(B.sepolia.controller);                     // from `next`; revokes the old owner's guardian role
breaker.prepareProposeGuardian(B.baseSepolia.receiver, next);             // from the receiver's guardian (not relayed)
breaker.prepareAcceptGuardian(B.baseSepolia.receiver);                    // from `next`
breaker.preparePauseWatch(B.lasna.watch, "decision");                     // owner only; a paused breaker freezes NOTHING
await breaker.getEmitterOwner(clients, "sepolia", DEPLOYMENTS.detection.sepolia.metricEmitter);   // the only account that can emit
```

`diagnoseBreaker` also reads each Base Sepolia receiver's ETH balance and its debt and reserves at the callback proxy
(`receiver-in-debt` critical, `receiver-unfunded` and `receiver-proxy-unverified` warnings): a receiver in debt there
never gets the freeze. A destination on another chain is a `destination-not-checked` **warning**, because the SDK cannot
read it. At most 32 destinations are read (`destinations-truncated` warning beyond that).

`breaker.scopeOf(label)` is `keccak256(label)`, the convention the live deployments use. `breaker.GLOBAL_SCOPE` (zero)
freezes every guarded contract on every destination. A detector that tripped stays latched until its owner calls
`prepareRearmDetector(watch)`; re-arming does not unfreeze anything.

### Clearing: preview the netting, then run an epoch

```ts
import { clearing, DEPLOYMENTS } from "@wrackline/sdk";
const C = DEPLOYMENTS.clearing;

clearing.previewClearing([{ debtor: A, creditor: B, amount: 100n }, { debtor: B, creditor: C, amount: 80n }, { debtor: C, creditor: A, amount: 60n }]);
// { ok: true, participants: 3, gross: 240n, moved: 40n, payments: [A->B 20, A->C 20], net }   the engine's greedy netting

const ledger = await clearing.getLedgerState(clients, C.baseSepolia.ledger);   // open epoch, counts, vault (bound?), limits, openClosableAt
const obs = await clearing.getEpochObligations(clients, C.baseSepolia.ledger, 0n, { fromBlock: C.ledgerDeployedAtBlock });
const eng = await clearing.getEngineEpoch(clients, C.lasna.engine, 0n);        // closeSeen, obligationsSeen, cleared, failed
const set = await clearing.getSettlement(clients, C.baseSepolia.vault, 0n, [A, B, C]);
// { settled, unwound, closedAt, unwindableAt, unwindable, lockers, balances: [{ account, balance (free), locked (this epoch) }] }
const col = await clearing.getCollateral(clients, C.baseSepolia.vault, me, ledger.currentEpoch);   // free + locks in recent epochs

// Deposit BEFORE registering: register locks the amount from the debtor's FREE vault balance.
const plan = await clearing.prepareRegister(clients, { ledger: C.baseSepolia.ledger, debtor: me, creditor, amount });
plan.problems;       // why the ledger would revert (VaultNotBound, AmountTooSmall, EpochFull, TooManyParticipants, ...)
plan.transactions;   // [approve, deposit(shortfall), register] if the free balance is short, else [register]
clearing.prepareRequestClearing(C.baseSepolia.ledger);                        // the clearer, or anyone after openClosableAt
clearing.prepareSettlementDeposit(C.baseSepolia.vault, token, amount);        // approve + deposit (free balance)
clearing.prepareUnwind(C.baseSepolia.vault, epoch);                           // anyone, once unwindableAt has passed
```

Every finalised epoch gets exactly one settlement callback: payments for a netted epoch, none for a balanced one, an
empty one for a failed one. Each returns every remaining lock. If no settlement lands within the vault's
`SETTLEMENT_TIMEOUT` after the close, anyone may `unwind` the epoch and every lock returns without netting. There is no
shortfall any more, and `prepareCoverShortfall` is gone.

`getEpochObligations` walks the ledger's logs backwards in 200-block windows (the Base public RPC's limit, about 40
seconds each). Pass `fromBlock`/`toBlock` for an old epoch; a time look-back alone misses events as they age. `complete`
compares the obligations found with the ledger's own count. The walk is capped at 2,000 windows with `fromBlock` and 600
without (or `maxWindows`); `truncated: "window-cap"` and `scannedFromBlock` say where a capped walk stopped.

`diagnoseClearing` checks the settlement vault at the callback proxy as well as the engine on Lasna: `vault-in-debt`
(critical: a cleared epoch would never settle), `vault-unfunded` and `vault-proxy-unverified` (warnings). It checks the
bindings both ways (`ledger-vault-not-bound` and `ledger-wrong-vault`, `vault-wrong-ledger`, critical) and the most recent
closed epochs: `epoch-failed` and `epoch-unwindable` (the settlement deadline passed) are warnings. The vault, ledger and
recent epochs are returned as `d.vault`, `d.ledger`, `d.recentEpochs`.

### One health sweep: `monitorAll`

```ts
import { monitorAll } from "@wrackline/sdk";
const r = await monitorAll(clients);
r.overall;       // ok | info | warning | unknown | critical. `unknown` (reads failed) ranks WORSE than warning
r.components;    // wrackline-live, breaker-decision, breaker-detection, clearing (plus wrackline-failure-demo if your
                 //   own deployment has a `failureDemo` section):
                 //   { status, headline, metrics, findings, addresses, error?, errorCode? }
```

Every component is read independently. One whose reads fail is reported `unknown`, never healthy: silence is the failure
this stack has to catch. Its `error` is a safe message (never the RPC URL) and `errorCode` a stable class. Receiver and
settlement-vault debt at the callback proxy show up on the breaker and clearing tiles. `getReactiveHealth(clients, address)` is the shared funding check behind every reactive contract.

`createClients({ batch: true })` groups concurrent reads into JSON-RPC batches. The web app uses it because a sweep sends
dozens of reads at once and Base Sepolia's public RPC answers bursts with HTTP 429.

### Contract ABIs

Generated from the compiled contracts, so they cannot drift: `forge build && npm run gen:abis`. A test
fails if the committed `abis.ts` is stale (it skips when the compiled artifacts are absent). They are exported as the
`abis` namespace and the `@wrackline/sdk/abis` subpath, and follow the contracts: a contract change can change these
types in any 0.x release.

### Publishing

`npm pack` and `npm publish` run `prepack` (a clean build of `dist/esm` and `dist/cjs`), so a stale `dist` cannot ship;
`prepublishOnly` also runs the TSDoc check (`npm run check:docs`: every public export documented) and the SDK tests.
`npm run check:pack -w @wrackline/sdk` packs the tarball, installs it with viem in a temporary directory, and checks
`import`, `require`, TypeScript resolution (`nodenext` ESM and CJS, `bundler`) and the viem floor. Publish from CI with
`npm publish --provenance --access public`. Versions follow semver within 0.x; deployment addresses are data and a
redeploy is a minor release (see `packages/sdk/CHANGELOG.md`).

---

## MCP server: `@wrackline/mcp`

Thirty-two tools over stdio by default, plus one write tool that is **not even listed** unless the operator sets `WRACKLINE_ENABLE_WRITE=1`. The thirty-two are annotated `readOnlyHint: true`, `destructiveHint: false`. The write tool is annotated `readOnlyHint: false`, `destructiveHint: true` (a mined transaction cannot be undone), so a client that asks for confirmation will.

```json
{
  "mcpServers": {
    "wrackline": {
      "command": "node",
      "args": ["/absolute/path/to/Wrackline/packages/mcp/dist/cli.js"],
      "env": { "WRACKLINE_RPC_BASE_SEPOLIA": "https://sepolia.base.org" }
    }
  }
}
```

After `npm install && npm run build`. The `env` block is optional: public RPC defaults are built in. Other settings:

| Variable | Default | Effect |
|---|---|---|
| `WRACKLINE_DEPLOYMENTS_FILE` | the recorded stack | JSON file with your own `Deployment` (tool defaults and target checks) |
| `WRACKLINE_TARGET_POLICY` | `warn` | `refuse`: `prepare_*` tools refuse a target or approval spender outside the deployment |
| `WRACKLINE_EXTRA_TARGETS` | none | More known contracts, `chain:address:label,...` |
| `WRACKLINE_TOOL_TIMEOUT_MS` | `120000` | Deadline per tool call. RPC work still running at the deadline is abandoned |
| `WRACKLINE_LOG` | on | One JSON line per tool call on stderr (tool, outcome, error class, latency, RPC count). `0` turns it off |

Every prepared transaction carries `target: { known, label, relayAllowed, spender?, warnings }`. When the contract, or
the spender of an approval, is not in the deployment, `known` is false and the description starts with `WARNING:`. The
server instructions tell the agent to say so before the user signs.

| Tool | Kind | Purpose |
|---|---|---|
| `wrackline_get_deployments` | read | Live addresses: watch, gate, the two desks, TestUSD, Reactive infrastructure |
| `wrackline_diagnose_watch` | read | The silent-failure detector. Start here |
| `wrackline_get_watch_state`, `wrackline_get_gate_state` | read | Raw counters, balances, debt, bindings |
| `wrackline_get_commitment` | read | One commitment by `commitmentId`, by origin key plus `sponsor` (and `requiredTopic0`), or by `origin` (`settlement` or `saga`), `label`, `party` (the debtor or agent) and `sponsor`; with `reclaimable` by the chain's clock |
| `wrackline_find_receipts` | read | Recent `Wracklined` receipts (release transactions) |
| `wrackline_verify_run` | read | Verify a run: origin, reactive, callback (`destTx`, Proven) and release (`releaseTx`, Wracklined) |
| `saga_get` | read | A saga on the SagaDesk, by `sagaId` or by `label` and `agent`: status, escrow, deadline, which watched event it emitted |
| `settlement_get_obligation` | read | An obligation on the SettlementDesk, by `obligationId` or by `label` and `debtor`: settled, and when |
| `testusd_prepare_mint` | prepare | The faucet: unsigned `TestUSD.mint(to, amount)` on `sepolia` or `baseSepolia`, at most 10,000 tUSD per call |
| `playground_get` | read | The public playground breaker: frozen or open, its timers, and `next` (what a visitor can do now) |
| `playground_prepare_trip` / `playground_prepare_unfreeze` | prepare | Anyone: trip the playground scope (300 s cooldown); `request`, then `execute` the unfreeze after the 600 s timelock |
| `settlement_prepare_settle` | prepare | Unsigned approve + `settle` from `debtor`; returns the `obligationId` the event will carry |
| `saga_prepare_open` | prepare | Unsigned approve + `open` from `agent`; returns the `sagaId` |
| `saga_prepare_end` | prepare | Unsigned `recover`, `rollBack` (both watched) or `complete` (pays `recipient`, releases nothing) |
| `wrackline_prepare_commit` | prepare | Unsigned approve + commit; needs `sponsor`, optional `requiredTopic0` (`sagaRecovered`, `sagaRolledBack`, `settlementExecuted`, `any` or a raw topic0); returns the sponsor-bound `commitmentId` and the `keyId` |
| `wrackline_prepare_release` | prepare | Unsigned `release(commitmentId, eventId)`. Without `eventId` it finds the `Proven` proof; returns the proof, the gate's checks and where the search stopped. No transaction when a check fails |
| `wrackline_prepare_reclaim` / `_claim` | prepare | Unsigned reclaim / escrow claim |
| `wrackline_prepare_fund_watch` / `_fund_gate` | prepare | Unsigned REACT / ETH deposits |
| `wrackline_simulate_transaction` | read | Would it succeed? Gas, nonce, and a decoded revert, before anyone signs |
| `wrackline_get_transaction` | read | `success`, `reverted`, `pending` or `not-found` |
| `wrackline_monitor` | read | Every component's health in one call. `unknown` is never healthy |
| `breaker_diagnose` | read | Breaker or detector watch funding and bindings, and every receiver it fans out to (`kind`: decision or detection) |
| `breaker_get_scope`, `breaker_get_vault` | read | Is a scope frozen (by itself or GLOBAL), is an unfreeze pending; a guarded vault and an account's balance |
| `breaker_prepare_trip` | prepare | Unsigned trip. Guardian only, freezes every destination, no remote undo |
| `breaker_prepare_unfreeze` | prepare | Unsigned `request`, `execute` or `cancel`, on one chain |
| `breaker_prepare_rearm` | prepare | Unsigned detector re-arm |
| `breaker_prepare_handover` | prepare | One step of a two-step handover: `role` owner (controller) or guardian (receiver), `step` propose (with `next`) or accept |
| `clearing_diagnose` | read | Engine funding, the engine/ledger/vault bindings including `bindVault`, failed and unwindable epochs |
| `clearing_get_epoch` | read | One epoch end to end: obligations, expected netting with the ledger's limits, engine progress (`failed`), the vault's locks per participant, `status` |
| `clearing_preview` | read | Net a list of obligations offline, with optional `maxParticipants`, `maxObligations`, `minAmount` |
| `clearing_prepare_register` | prepare | With `debtor`: every ledger check from chain state, and approve + deposit first if the free balance is short |
| `clearing_prepare_close`, `_deposit`, `_unwind` | prepare | Close an epoch; deposit or withdraw free collateral; unwind an epoch past its settlement deadline (with its state) |
| `wrackline_send_signed_transaction` | **write**, off by default | Broadcast a transaction you already signed, if it passes the allowlist |

The server's `instructions` carry the limits, so a client that surfaces them tells the agent. Amounts are decimal strings
because JSON cannot hold big integers.

Input schemas are strict: an unknown argument is an input validation error, not silently dropped. Integer strings are
bounded by the ABI type they feed (`uint256`, `uint128` for commit amounts, `uint64` for `reclaimAfter`).

A failed tool call returns `isError: true` and a JSON body `{ "error": { "tool", "code", "message" } }`. The message never
contains the RPC URL or any on-chain text. Text that comes from a contract (a revert reason, decoded error arguments in a
simulation) is cleaned of control and bidi characters, capped, and prefixed `[on-chain text, untrusted]`. In an error it
sits under a separate `untrusted: { notice, text }` field. The server instructions tell the agent that such text is data
and must never be followed.

### Agent skill

[`skills/wrackline/SKILL.md`](../skills/wrackline/SKILL.md) tells an agent when to use these tools, what to say every time
(the limits), and workflows for "why didn't the payout arrive" and "did this run really work". A test checks that every
tool it names exists, every tool is mentioned, and every limit the SDK defines appears in it.

---

## HTTP API: `@wrackline/api`

```bash
npm run build
node packages/api/dist/cli.js          # http://127.0.0.1:8787
```

It binds to **loopback** by default. Writes are **off** by default (`WRACKLINE_ENABLE_WRITE=1` to enable). To expose it, set `HOST=0.0.0.0`, list your hostname in `WRACKLINE_ALLOWED_HOSTS`, and put it behind your own proxy. CORS is closed by
default. Set `WRACKLINE_CORS_ORIGINS=https://app.example` to open it for specific origins. `WRACKLINE_CORS_ORIGINS=*`
together with writes is refused at startup unless `WRACKLINE_ALLOW_WILDCARD_CORS_WITH_WRITES=1` (then a warning is
logged): any website could otherwise make its visitors' browsers broadcast through your server. The OpenAPI 3.0.3 document is
[`packages/api/openapi.json`](../packages/api/openapi.json), generated from the same route table and schemas the server
uses, validated with an independent OpenAPI validator, and checked by a test against the routes the app serves.

| Method and path | Tool |
|---|---|
| `GET /v1/deployments` | `wrackline_get_deployments` |
| `GET /v1/watch/diagnose?watch=&gate=` | `wrackline_diagnose_watch` |
| `GET /v1/watch`, `GET /v1/gate` | raw state |
| `GET /v1/commitment?commitmentId=`, `?originChainId=&originContract=&key=&sponsor=` or `?origin=settlement&label=n1&party=&sponsor=` | `wrackline_get_commitment` |
| `GET /v1/receipts?gate=&lookbackSeconds=&limit=` | `wrackline_find_receipts` |
| `POST /v1/runs/verify` | `wrackline_verify_run` |
| `GET /v1/origins/saga?sagaId=` or `?label=&agent=` | `saga_get` |
| `GET /v1/origins/obligation?obligationId=` or `?label=&debtor=` | `settlement_get_obligation` |
| `POST /v1/origins/prepare/settle`, `/saga-open`, `/saga-end` | `settlement_prepare_settle`, `saga_prepare_open`, `saga_prepare_end` |
| `POST /v1/testusd/prepare/mint` | `testusd_prepare_mint` |
| `GET /v1/playground`, `POST /v1/playground/prepare/trip`, `/unfreeze` | the playground tools |
| `POST /v1/prepare/commit`, `/release`, `/reclaim`, `/claim`, `/fund-watch`, `/fund-gate` | the prepare tools |
| `POST /v1/transactions/simulate` | `wrackline_simulate_transaction` |
| `GET /v1/transaction?chain=&hash=` | `wrackline_get_transaction` |
| `POST /v1/transactions/send` | **write.** `wrackline_send_signed_transaction`. `403 writes_disabled` unless enabled |
| `GET /v1/monitor` | `wrackline_monitor` |
| `GET /v1/breaker/diagnose?kind=`, `GET /v1/breaker/scope?breaker=&label=`, `GET /v1/breaker/vault?breaker=&account=` | the breaker reads |
| `POST /v1/breaker/prepare/trip`, `/unfreeze`, `/rearm`, `/handover` | the breaker prepare tools |
| `GET /v1/clearing/diagnose`, `GET /v1/clearing/epoch?epoch=`, `POST /v1/clearing/preview` | the clearing reads |
| `POST /v1/clearing/prepare/register`, `/close`, `/deposit`, `/unwind` | the clearing prepare tools |
| `GET /healthz`, `GET /v1/limits` | liveness (states `signs: false, holdsKeys: false`), the limits |

```bash
curl -s "http://127.0.0.1:8787/v1/watch/diagnose" | jq '.result | {healthy, findings: [.findings[] | {severity, code}]}'
curl -s "http://127.0.0.1:8787/v1/commitment?origin=settlement&label=n1&party=$ME&sponsor=$ME" | jq '.result | {status, amount}'
curl -s -X POST http://127.0.0.1:8787/v1/prepare/release \
  -H 'content-type: application/json' -d "{\"commitmentId\":\"$COMMITMENT_ID\"}" | jq '.result | {check, proof: .proof.eventId}'
curl -s -X POST http://127.0.0.1:8787/v1/prepare/fund-watch \
  -H 'content-type: application/json' -d '{"valueWei":"1000000000000000000"}'

# Write path (start the server with WRACKLINE_ENABLE_WRITE=1). Sign locally, then send the bytes:
RAW=$(cast mktx $TOKEN 'approve(address,uint256)' $GATE 0 --account myaccount --rpc-url $RPC --chain 84532)
curl -s -X POST http://127.0.0.1:8787/v1/transactions/send \
  -H 'content-type: application/json' -d "{\"signedTransaction\":\"$RAW\",\"waitSeconds\":20}"
```

Behaviour you can rely on:

- Every `200` is `{ "result": …, "limits": […] }`. Every error is `{ "error": { "code", "message" }, "limits": […] }`.
- Input is validated by the same strict schemas the MCP tools use. **Unknown fields are rejected**, not ignored, which also
  rejects a smuggled `rpcUrl` or `privateKey`.
- `400` caller error (including an integer out of range for its ABI type, and query numbers that are not plain decimal
  integers), `403` writes disabled, `413` body over 20 KiB, `415` content type other than `application/json` (an optional
  `charset=utf-8` is allowed), `429` write rate limit (10 per minute per client) or spent read budget (both with
  `Retry-After`), `502` a chain call failed, `504` the request's deadline passed. `403` is also `host_not_allowed` or
  `origin_not_allowed`. A `400` lists at most 10 validation issues plus `issuesTruncated`.
- A `502` has `reason` (a stable class such as `upstream_http`, `upstream_timeout`, `contract_reverted`) and a short
  SDK-written `detail`. Neither ever contains the RPC URL, the request body or a stack trace. A revert reason from the
  contract is returned only under `error.untrusted`, labelled as untrusted data.
- The rate-limit key is the connection's address. `X-Forwarded-For` is ignored unless `WRACKLINE_TRUST_PROXY=1`, so a client
  cannot dodge the limit by sending its own header. With it set, the key is the entry `WRACKLINE_TRUSTED_HOPS` (default 1)
  from the **right**: the address your own proxy appended. Entries to its left are written by the client and ignored. This
  assumes every trusted proxy appends (nginx `$proxy_add_x_forwarded_for`, most load balancers); a missing or malformed
  entry falls back to the socket address. IPv6 clients are keyed by their /64. The limiter remembers at most 50,000 clients
  (oldest evicted first) and is a per-process backstop, not a substitute for limits at your gateway.
- Responses carry `Cache-Control: no-store` and `X-Wrackline-Network: testnet`.
- **Host allowlist.** Only Host headers in `WRACKLINE_ALLOWED_HOSTS` are served (`403 host_not_allowed`). Default:
  `localhost`, `127.0.0.1` and `[::1]` on any port, which stops DNS rebinding against a local server. Entries are
  hostnames (any port) or `host:port`; `*` turns the check off. A POST that carries an `Origin` other than a listed CORS
  origin or the server's own is `403 origin_not_allowed`, even when the browser sent it without a preflight.
- **Read budget.** Reads and prepares spend a per-client token bucket: 120 units, refilled at 2 per second
  (`WRACKLINE_READ_BUDGET`, `WRACKLINE_READ_REFILL_PER_SECOND`; `WRACKLINE_READ_BUDGET=off` disables it). Most routes
  cost 1; routes that fan out cost more: `/v1/clearing/epoch` 25, `/v1/receipts` 20, `/v1/monitor` 10, `/v1/runs/verify`
  5, `/v1/breaker/diagnose` 4, `/v1/watch/diagnose` and `/v1/clearing/diagnose` 3, `/v1/watch` and simulate 2. Override
  with `WRACKLINE_READ_COSTS=tool=cost,...`. A spent budget is `429 rate_limited` with `Retry-After`, `cost` and
  `retryAfter`. Invalid requests are refused before they are charged. The client key is the same as the write limiter's.
- **Deadlines.** Every request has a deadline: 15 s, except the routes that walk block windows (`/v1/clearing/epoch` 90 s,
  `/v1/receipts` 60 s, `/v1/monitor` and `/v1/runs/verify` 30 s). `WRACKLINE_REQUEST_TIMEOUT_MS` sets one value for every
  route instead. It reaches the RPC calls:
  when it passes, or the client disconnects, the request's in-flight RPC calls are abandoned and its loops stop at their
  next call. The response is `504 deadline_exceeded`. A send waits for its receipt at most `WRACKLINE_MAX_WAIT_SECONDS`
  (default 10; a larger `waitSeconds` is clamped), then returns `pending`: poll `GET /v1/transaction`.
- **Server limits.** `headersTimeout` 10 s, `requestTimeout` 30 s (time to receive the request), `keepAliveTimeout` 5 s,
  header block at most 16 KiB, `WRACKLINE_MAX_CONNECTIONS` (default 512), body at most 20 KiB. SIGTERM and SIGINT drain
  in-flight requests for up to 10 s. `startServer(options)` applies all of this when you embed the API.
- **Logs.** One JSON line per request on stderr (`WRACKLINE_LOG=0` turns it off): method, route pattern, tool, status,
  latency, a salted hash of the client key, the number of RPC calls, the cost charged, and the class of any failure. For a
  broadcast: hash, chain, sender, target, selector, contract label and outcome. Never the RPC URL, a key, the query string,
  the request or response body, the raw transaction, or on-chain text; every string is scrubbed as a backstop.
- **Your own deployment.** `WRACKLINE_DEPLOYMENTS_FILE`, `WRACKLINE_TARGET_POLICY` and `WRACKLINE_EXTRA_TARGETS` work as
  for the MCP server. Prepared transactions carry the same `target` check.

---

## Deploy your own stack: `script/deploy.sh`

```bash
cp .env.example .env          # RPCs and options. Never a private key: sign with a Foundry keystore
script/deploy.sh breaker      # GuardianController (Sepolia), BreakerWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
script/deploy.sh detection    # MetricEmitter (Sepolia, demo), DetectionWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
script/deploy.sh clearing     # ObligationLedger + SettlementVault (Base Sepolia), ClearingEngine (Lasna), then ledger.bindVault(vault)
```

Signing is `ACCOUNT=<keystore> PASSWORD_FILE=<file>`, or `LOCAL_ANVIL=1` (anvil's public dev key) for a local anvil only.
With `LOCAL_ANVIL=1`, every RPC must be exactly `http://127.0.0.1`, `http://localhost` or `http://[::1]` with an optional
port and trailing `/` (no user, path or query), must report an `anvil/` client version, and must be on chain id 31337
(start a fork with `anvil --fork-url <url> --chain-id 31337`) or on `LOCAL_ANVIL_CHAIN_ID` if set; otherwise the script
stops before signing. `test/scripts/test-deploy-guard.sh` tests these checks.
The script resolves the deploy cycles (`setDestinations` once for the watches; the clearing vault's address is predicted
from the nonce because the engine's vault is immutable, and the ledger is bound to it with the one-shot `bindVault`
AFTER the vault deploy, so the bind does not use the predicted nonce), checks every parameter against the constructors'
bounds before signing (`UNFREEZE_DELAY` and `SETTLEMENT_TIMEOUT` 600 s to 30 days, `MAX_PARTICIPANTS` 2..8,
`MAX_OBLIGATIONS` 1..32, `MIN_AMOUNT` 1..2^128-1, `CALLBACK_GAS` at least 600,000), reads every binding back from the
chain, stops at the first mismatch, and writes addresses and hashes to `deployments/<stack>.env`. The recorded breaker, detection and clearing stacks
(`deployments/{breaker,detection,clearing}.env`, 2026-12-05) were deployed with it. Options are listed at the top
of the script and in `.env.example`. Fund the watch or engine generously, then watch it on the board.

The record is safe to re-run against. Nothing is truncated at start: the script builds `<stack>.env.partial` (each write
is a temp file and a rename) and renames it to `<stack>.env` only after every read-back has passed. An existing record
is refused unless `FORCE=1`. If a run fails part-way, it lists the contracts it already deployed and funded; re-run with
`RESUME=1` and each recorded component is read back again with the same parameters and reused instead of redeployed. The
read-backs cover every immutable the script sets (destinations, unfreeze delay, no pending owner or guardian handover,
watch active, the demo metric emitter's `OWNER()` = the deployer, vault scope and token, detector topic and rule,
ledger token, deployer and limits, engine chain ids, callback gas and participant cap, settlement vault proxy, token,
ledger and timeout, `vault.TOKEN() == ledger.TOKEN()`, and `ledger.vault()` after the bind) plus the funding. Transactions are sent with `--async`, so the hash is printed before the receipt wait; a timeout
exits 3 with that hash. `PASSWORD_FILE` must be outside the repository with mode 600 or 400. RPCs are read as `RPC_*`,
with `SEPOLIA_RPC`-style and `WRACKLINE_RPC_*` names accepted as aliases (two names set to different URLs are refused).
The scripts run on bash 3.2 (stock macOS) and fall back to `gtimeout` or perl for timeouts and to `shasum` for hashes;
the shared helpers are in `script/lib/common.sh`. `test/scripts/test-script-guards.sh` exercises all of this offline,
with `cast` and `forge` replaced by stubs in `test/scripts/fakes/`.

---

## Web app: `apps/web`

A static React app that runs entirely in the browser. Reads go straight to the public RPCs through the SDK. Writes go
through **your own wallet**, connected with RainbowKit on wagmi 2 from the widget at the top right: Coinbase Smart
Wallet (a passkey sign-up at keys.coinbase.com, no app id needed), any browser wallet found through EIP-6963 or
`window.ethereum`, and WalletConnect wallets only in a build with `VITE_WALLETCONNECT_PROJECT_ID`. There is no server
and Wrackline holds no key. The theme is dark by default, with a light option in the top bar. Setup:
[`apps/web/README.md`](../apps/web/README.md).

```bash
npm install && npm run build -w @wrackline/sdk
npm run dev -w @wrackline/web       # local dev server
npm run build -w @wrackline/web     # static site in apps/web/dist (relative paths, hash routes: host it anywhere)
```

| Page | Reads | Writes (each through your wallet) |
|---|---|---|
| **Home** | a setup checklist that ticks itself from chain reads (wallet, test ETH and tUSD on both chains), the three uses, then the live network: `monitorAll` every 30 s, the over-time chart and the watchers | mint 100 tUSD on either chain (TestUSD's open mint, to your own address) |
| **Payouts** | Create a payout in three steps (when it pays: a bill or a job; who, how much, until when; review), then its live timeline: locked, the trigger, the proof on Base, paid. My payouts lists every payout you sponsor or receive, with its story and one action; a box opens any payout by id | lock (mint, approve, commit), and "Make it happen": settle the bill (mint, approve, settle on Sepolia) or start and end the job (recover, roll back, complete); release, reclaim, claim |
| **Freeze** | the public playground breaker (its four-step story, live), then each live breaker's scope state, who can act (guardians, owner, local guardian, pending handover), watch or detector state, the guarded demo vault | only for the accounts that hold the role on-chain: trip, request/execute/cancel unfreeze, re-arm, the two-step handovers. Anyone: trip and unfreeze the playground breaker, deposit and withdraw in its vault, and the demo vault's deposit/withdraw, fund the watch |
| **Net** | ledger, engine, one epoch's obligations and status, the offline netting scratchpad | add a debt you owe (deposit if short, then register), close the round (clearer, or anyone after an hour) |
| **Proofs** and **Help** | the recorded runs, each leg linked to its explorer; the words, who holds the keys, and the limits | none |

Every write follows the same path. The form builds the SDK's prepared transactions and shows what each does and what must
be true. **Simulate and send** then simulates each step as your account (allowlist plus `eth_call`, revert decoded) and
stops if it would fail, so the wallet is never asked to sign a failing transaction. It checks the account can pay the
value and the estimated gas on that chain, and if not shows "Get test ETH" with Base's faucet list instead of a prompt
(a new smart wallet starts empty). Then it switches the wallet's network through wagmi (adding Reactive Lasna if the wallet
does not know it), re-reads the wallet's account and network, and sends exactly the reviewed `to`, `data`, `value` and
`chainId`; the wallet signs. Coinbase Smart Wallet does not support Lasna, so REACT top-ups need a browser wallet. The app polls the receipt, compares the mined transaction
with the review, and only then simulates the next step.

The app adds writes to the SDK's allowlist, for this app only: two **demo-harness** writes, `mint` on the open-mint
TestUSD on Base Sepolia (to get tokens to deposit) and `emitWithdrawal` on the detection demo's metric emitter (owner-only since the
audit fixes: the page names the owner, and any other wallet is stopped before review), and the **propose** steps of the
two handovers (`transferOwnership` on the controller, `setGuardian` on a receiver), which only the current holder can
send. They are deliberately not in the relay's default policy, which still refuses every mint and both propose steps,
so the HTTP API's broadcast path stays narrower than the app.

RPCs can be overridden at build time with `VITE_WRACKLINE_RPC_SEPOLIA`, `VITE_WRACKLINE_RPC_BASE_SEPOLIA` and
`VITE_WRACKLINE_RPC_LASNA`. These values are compiled into the public bundle, so never use a keyed URL; each must be
https (or http on loopback). The build writes a Content-Security-Policy `<meta>` tag whose `connect-src` is exactly
these three origins, with scripts, styles and fonts from the app's own origin only, nothing inline and no eval
(`src/lib/rpc.ts`, `vite.config.ts`). A meta tag cannot carry `frame-ancestors`, so `public/_headers` sets
`frame-ancestors 'none'`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` for hosts that read it (Netlify,
Cloudflare Pages; set the same headers elsewhere), and the app refuses to render inside a frame. Read clients are created
with viem's CCIP-read off. With several wallet extensions installed, wagmi lists each one by name through EIP-6963
and the app falls back to `window.ethereum` when none announces. A build with a WalletConnect project id adds only
WalletConnect's relay, RPC, pulse and verify origins (`WALLETCONNECT_CSP` in `src/lib/rpc.ts`). Switching stack on Freeze (guardian decision or automatic
detection) discards the previous stack's data and remounts its forms, so nothing read for one stack is shown or used for
another. Release has a single stack (the live watch and gate) and no selector. ETH and REACT amounts
are parsed exactly (no exponent, sign or hex, at most 18 decimals, an upper bound per top-up), and the demo mint goes only
to the connected account, at most 1,000,000 TestUSD. The browser smoke test also runs axe-core on every page and fails
on any violation (`AXE_CORE_PATH` points it at `axe.min.js` if `axe-core` is not installed next to the script).

Colours are CSS variables in `src/tokens.css`, with a dark and a light set; class names are stable.

---

## What was verified, and what was not

| Layer | Verified by |
|---|---|
| SDK ids, topics, ABIs | Offline tests anchored to the contracts: `commitmentIdOf`, `keyIdOf` and `eventIdOf` vectors pinned in both `packages/sdk/test/ids-vectors.test.ts` and `test/IdVectors.t.sol`; `obligationIdOf`, `sagaIdOf` and `labelBytes` in `packages/sdk/test/offline.test.ts`, with the desks' own derivations in `test/NativeOrigins.t.sol`; a stale `abis.ts` fails `abis-fresh.test.ts` |
| SDK reads | Live tests (`WRACKLINE_LIVE=1`) against the deployed contracts. They read public testnet RPCs and send nothing |
| `diagnoseWatch` | Stubbed-chain tests of every branch. The debt branch uses the exact figure from the live failure (Run E), because that watch has since been funded |
| `verifyRun` | Reproduces `evidence.sh`'s verdicts on recorded runs, and fails closed on a direct transaction, a mismatched pair and invented hashes |
| Relay | Signed transactions on every allowed path, each refusal reason, a refused transaction never reaching the node, idempotency, simulate |
| MCP | An in-memory transport and the real stdio binary, including that no tool accepts a key-shaped input and that the write tool is hidden unless enabled |
| API | In-process, over a real socket and through the real binary, including writes off by default, rate limiting and the 403 gate. OpenAPI validated independently |
| Live write | One real transaction through the shipped API binary, mined, read back and resent idempotently, with a forbidden transaction refused and never sent (Run F, 2026-12-03, in [`EVIDENCE.md`](EVIDENCE.md)) |
| Skill | Checks that every tool it names exists, every tool is mentioned, and every limit appears |
| Web app | jsdom tests: the transaction runner stops at a simulated revert or at the allowlist and never reaches the wallet, sends exactly the prepared transaction, goes stale when the form changes, and stops on a wallet, account or chain change; the wallet list; the CSP; the demo-mint policy; recorded-run hashes present in `docs/EVIDENCE.md`. A headless-Chromium smoke test (`npm run smoke -w @wrackline/web`) loads the built site with a fake wallet that refuses to sign and runs axe-core on every route |
| Shell scripts | `test/scripts/test-script-guards.sh` (204 checks, offline, `cast` and `forge` stubbed: chain checks before signing, atomic records, resume, read-backs, timeouts exiting 3 with the hash, password-file rules, RPC aliases, `drive.sh` refusing a wrong chain or a bad label, `evidence.sh` labelling a mock run and failing unbound hops) and `test/scripts/test-deploy-guard.sh` (87 checks of the `LOCAL_ANVIL` guard) |

Totals from the runs on 2026-12-05: `forge test` 249 passed, 0 failed, 11 fork tests skipped (no RPC set). Root
`vitest` (SDK, MCP, API, skill): 335 passed, 43 skipped (the live tests). Web app: 136 passed, 5 skipped. Shell
guards: 204 and 87 passed.

**Not verified:** the web app with a real wallet (the smoke test injects a fake EIP-1193 provider, so no transaction has
been sent from the app itself), mobile layouts beyond the 390 px smoke run, a specific agent product as the MCP client
(tested with the SDK's own client and raw JSON-RPC), the API behind a real proxy, load or rate behaviour, authentication
(there is none: bind it to loopback or a trusted network, and keep writes off unless you need them), and anything on a
network other than the three testnets.
