# Building on Wrackline

Developer tools for one reactive stack used three ways (release, freeze, net), plus the two origin systems it watches. Everything here is **testnet, unaudited**, and every example below was run
against the live deployments before being written down.

| Slice | What it is | Real contracts behind it |
|---|---|---|
| **`wrackline`** (full stack) | Lock a payout, watch an origin chain, release it when an event is proven, reclaim if none comes | `WracklineWatch` (Lasna) and `WracklineGate` (Base Sepolia) |
| **`talos`** (recoverability) | Escrow a saga, forward part of it, unwind the rest if a dependent leg fails | The owner's `TalosSagaVault`, unmodified |
| **`cleara`** (settlement) | Signed authorization, then a debtor-executed settlement that emits `SettlementExecuted` | The owner's `SettlementAdapterV2`, unmodified |
| **`breaker`** (freeze) | A guardian's decision, or a detector's rule breach, on one chain freezes guarded contracts on another. Unfreeze is local and timelocked | `GuardianController`, `BreakerWatch` / `DetectionWatch`, `BreakerReceiver`, `FreezableVault` |
| **`clearing`** (net) | Debtors register obligations, the clearer closes an epoch, the engine nets it on Lasna and the vault moves only the net | `ObligationLedger`, `ClearingEngine`, `SettlementVault` |
| **`monitorAll`** | One health sweep over every deployed component, for a dashboard, an alert job or an agent | all of the above |

Surfaces: the SDK, an MCP server, an HTTP API, an agent skill, a deploy script for your own stacks, and a web app with a
monitoring board (`apps/web`).

## Read this first: what the slices are not

- **`cleara` is the source-chain *settlement* adapter, not Cleara's clearing engine.** Cleara's own clearing runs on
  Creditcoin and is not part of anything here. The `clearing` slice is a separate engine designed on Reactive Network
  (`docs/CLEARING_DESIGN.md`), not Cleara's.
- **The live Cleara and Talos contracts are not independent.** They are the owner's unmodified code, freshly deployed for
  this buildathon by the same operator who runs Wrackline. Anything you demonstrate against them shows the pieces working
  together, not an unrelated party's event releasing a payout.
- **This is not a general financial toolkit.** It is a typed, tested way to use these three specific contracts.

## The limits (every surface returns them)

`LIMITS` is exported by the SDK, attached to every MCP and API result, and listed at `GET /v1/limits`. Repeat them in
your own product.

1. **ROUTED is not SETTLED.** A release proves an origin event, not that an obligation is economically complete.
2. **Missing events cannot be detected.** The sponsor's timelocked `reclaim` is the only remedy.
3. **No delivery acknowledgement.** `requested` means asked, not delivered. The gate's `Wracklined` receipt is the proof.
4. **Commit before the event.** An event with no funded commitment is consumed and never released retroactively.
5. **Debt is silent.** A watch or gate that owes money stops receiving events with no error. Observed live: the first event
   still arrived, then debt accrued and every later event was lost. Funding fixes new events only. Missed events are not
   replayed. See `docs/EVIDENCE.md` Run E.
6. **The payout is not the origin amount.** Cleara's mock token is 18 decimals, Talos' is 6.
7. **Testnet, unaudited.** An internal review found open contract issues, including a Critical one in clearing. See [`AUDIT.md`](AUDIT.md).
8. **The live origins are not independent.**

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
- allows only the **contracts and functions in this stack** (an allowlist per chain). The gate's `commit`, `reclaim`,
  `claim` and `coverDebt`; the watch's `coverDebt`, `pause`, `resume`, `setGate`; `depositTo` on the Reactive system
  contract and callback proxies; `approve` on the two demo tokens; the Talos vault's four lifecycle calls; Cleara's
  `authorizeSettlement` and `executeSettlement`; the breaker controller's `trip`; each receiver's `requestUnfreeze`,
  `executeUnfreeze`, `cancelUnfreeze`; the guarded vaults' `deposit` and `withdraw`; the detector's `rearm`; the ledger's
  `register` and `requestClearing`; the settlement vault's `deposit`, `withdraw`, `coverShortfall`; `coverDebt` on the
  reactive contracts. **No** transfers, no mint, no contract creation, no plain value sends, no gate `route`, no receiver
  `trip` (callback-proxy only), no vault `applyNetting`, no `setGuardian`, no ownership or upgrade functions;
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

The only signing helper in the SDK is `cleara.signAuthorization(account, ...)`, and it takes an account object *you* already
hold. The SDK does not store or log it.

Both servers refuse to accept an RPC URL from a caller. That would let a request point your server at an internal address.
RPC endpoints come from the operator's environment (`WRACKLINE_RPC_SEPOLIA`, `WRACKLINE_RPC_BASE_SEPOLIA`,
`WRACKLINE_RPC_LASNA`).

---

## SDK: `@wrackline/sdk`

TypeScript, ESM, built on [viem](https://viem.sh). Node 20+.

```bash
npm install            # from the repo root: it is an npm workspace
npm run build
```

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
watch is still `info` (`watch-paused`): `healthy` means "configured as intended", and a pause is deliberate.

### Read and prepare, without a wallet

```ts
import { getCommitment, prepareReclaim, clearaObligationKey, DEPLOYMENTS } from "@wrackline/sdk";

const c = await getCommitment(clients, {
  gate: DEPLOYMENTS.live.baseSepolia.gate,
  originChainId: 11155111,
  originContract: DEPLOYMENTS.live.sepolia.clearaSettlementAdapter,
  key: clearaObligationKey("live-1"),       // a Cleara obligationId; Talos uses talosSagaKey
});
c.status;        // "Released"
c.reclaimable;   // judged by the CHAIN's clock, never yours

const tx = prepareReclaim(DEPLOYMENTS.live.baseSepolia.gate, c.commitmentId);
// { chain, chainId, to, data, value, description, requires[] }  -> send with your own wallet
```

### Fund a commitment (commit BEFORE the event)

```ts
import { prepareCommit } from "@wrackline/sdk";

const [approve, commit] = prepareCommit(gate, {
  originChainId: 11155111,
  originContract: adapter,
  key,                       // the origin event's topic1
  beneficiary,
  token,                     // payout token
  amount: 1_500_000n,        // in the TOKEN's units, never the origin's reported amount
  reclaimAfter: BigInt(Math.floor(Date.now() / 1000) + 3600 + 60),   // >= chain time + the gate's MIN_RECLAIM_DELAY
});
```

### Verify a run from three transaction hashes

```ts
import { verifyRun } from "@wrackline/sdk";

const v = await verifyRun(clients, { originTx, originChain: "sepolia", reactiveTx, destTx, gate, watch });
v.verified;  // true only if no row is FAIL or UNVERIFIED
v.origin;    // "REAL ORIGIN" | "MOCK ORIGIN" | "UNVERIFIED ORIGIN", derived from the origin log's emitter
v.rows;      // [{ status: "OK" | "FAIL" | "UNVERIFIED" | "NOTE", hop, detail }]
```

Nothing you pass is trusted. It checks that the destination transaction was a delivery through the callback proxy (not a
direct call), that the receipt's `eventId` recomputes from the origin log, that the receipt names the origin transaction
you cited, and that the beneficiary's balance moved by exactly the payout. The origin event's emitter must be one of the
watch's configured origins, or the row is `FAIL`. The REAL/MOCK label comes from that emitter, not from you: `REAL ORIGIN`
if it is a Cleara or Talos contract recorded in `DEPLOYMENTS`, or a configured origin of the watch (a `NOTE` row says when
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
r.status.status;   // "success" | "reverted" | "pending" | "not-found"   (pending is NOT success)
```

`sendSignedTransaction` throws `RelayRejected` (with `.inspection.reasons`) for anything outside the policy, and a refused
transaction never reaches the node. Use `inspectSignedTransaction` to check without sending. `simulateTransaction` applies
the same call checks (allowed function, value, canonical calldata) through the shared `checkCall`. It cannot check the
transaction type, because a simulation has none; that check happens when the signed bytes are sent.

Errors the SDK puts into results (`monitorAll` component errors, a simulation failure without revert data, broadcast
failures) never contain the RPC URL or request body, because viem embeds both and a keyed URL carries your API key. Use
`describeError(e)` for the same treatment in your own code: it returns a stable `code` (`upstream_http`,
`upstream_timeout`, `upstream_rpc_error`, `contract_reverted`, `contract_no_data`, `invalid_argument`, …), a safe
`message`, and any revert reason separately as `untrusted`, cleaned and bounded.

### Talos and Cleara

```ts
import { talos, cleara } from "@wrackline/sdk";

const saga = await talos.getSaga(clients, vault, sagaId);   // state, escrowed, forwarded, fees, remaining
saga.emits;   // "SagaRecovered" | "SagaRolledBack" | "SagaContained" | "SagaConfirmed" | null

const auth = await cleara.getAuthorization(clients, adapter, obligationId); // status, parties, amount, canExecute
const sig  = await cleara.signAuthorization(signerAccount, adapter, authorization); // you supply the account
```

A Talos full unwind emits `SagaRecovered` (after a forward effect) or `SagaRolledBack` (with none). A partial unwind emits
`SagaContained`, which Wrackline deliberately does not act on, because its amount is what is still *unresolved*.

The locally computed EIP-712 digest equals the digest the live adapter computes (tested against the chain).

### Breaker: freeze, and check that a freeze would actually land

```ts
import { breaker, createClients, DEPLOYMENTS } from "@wrackline/sdk";
const B = DEPLOYMENTS.breaker;

const d = await breaker.diagnoseBreaker(clients, B.lasna.watch, "decision");     // or DEPLOYMENTS.detection..., "detection"
d.findings;   // reactive-in-debt, destinations-not-set, receiver-wrong-sender, global-frozen, detector-latched, ...

const s = await breaker.getScopeState(clients, B.baseSepolia.receiver, B.scope);
s.frozen;              // what a guarded contract sees (this scope OR global)
s.unfreezeExecutable;  // judged by the chain's clock

const trip = breaker.prepareTrip(B.sepolia.controller, B.scope, "suspected exploit");   // guardian only, no remote undo
const req  = breaker.prepareRequestUnfreeze(B.baseSepolia.receiver, B.scope);           // local guardian, then wait
const exec = breaker.prepareExecuteUnfreeze(B.baseSepolia.receiver, B.scope);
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
// { gross: 240n, moved: 40n, payments: [A->B 20, A->C 20], net }   the same greedy netting the engine runs on-chain

const ledger = await clearing.getLedgerState(clients, C.baseSepolia.ledger);   // open epoch, count, clearer, token
const obs = await clearing.getEpochObligations(clients, C.baseSepolia.ledger, 0n, { fromBlock: C.ledgerDeployedAtBlock });
const eng = await clearing.getEngineEpoch(clients, C.lasna.engine, 0n);        // closeSeen, obligationsSeen, cleared
const set = await clearing.getSettlement(clients, C.baseSepolia.vault, 0n, [A, B, C], [{ from: A, to: B }]);

clearing.prepareRegisterObligation(C.baseSepolia.ledger, creditor, amount);   // the SENDER is the debtor
clearing.prepareRequestClearing(C.baseSepolia.ledger);                        // clearer only
clearing.prepareSettlementDeposit(C.baseSepolia.vault, token, amount);        // approve + deposit
clearing.prepareCoverShortfall(C.baseSepolia.vault, epoch, from, to, amount);
```

`getEpochObligations` walks the ledger's logs backwards in 200-block windows (the Base public RPC's limit, about 40
seconds each). Pass `fromBlock`/`toBlock` for an old epoch; a time look-back alone misses events as they age. `complete`
compares the obligations found with the ledger's own count. The walk is capped at 2,000 windows with `fromBlock` and 600
without (or `maxWindows`); `truncated: "window-cap"` and `scannedFromBlock` say where a capped walk stopped.

`diagnoseClearing` checks the settlement vault at the callback proxy as well as the engine on Lasna: `vault-in-debt`
(critical: a cleared epoch would never settle), `vault-unfunded` and `vault-proxy-unverified` (warnings). The vault's
state is returned as `d.vault`.

### One health sweep: `monitorAll`

```ts
import { monitorAll } from "@wrackline/sdk";
const r = await monitorAll(clients);
r.overall;       // ok | info | warning | unknown | critical. `unknown` (reads failed) ranks WORSE than warning
r.components;    // wrackline-live, wrackline-failure-demo, breaker-decision, breaker-detection, clearing:
                 //   { status, headline, metrics, findings, addresses, error?, errorCode? }
```

Every component is read independently. One whose reads fail is reported `unknown`, never healthy: silence is the failure
this stack has to catch. Its `error` is a safe message (never the RPC URL) and `errorCode` a stable class. Receiver and
settlement-vault debt at the callback proxy show up on the breaker and clearing tiles. `getReactiveHealth(clients, address)` is the shared funding check behind every reactive contract.

`createClients({ batch: true })` groups concurrent reads into JSON-RPC batches. The web app uses it because a sweep sends
dozens of reads at once and Base Sepolia's public RPC answers bursts with HTTP 429.

### Contract ABIs

Generated from the compiled contracts, so they cannot drift: `forge build && origins/build.sh && npm run gen:abis`. A test
fails if the committed `abis.ts` is stale.

---

## MCP server: `@wrackline/mcp`

Thirty tools over stdio by default, plus one write tool that is **not even listed** unless the operator sets `WRACKLINE_ENABLE_WRITE=1`. The thirty are annotated `readOnlyHint: true`, `destructiveHint: false`. The write tool is annotated `readOnlyHint: false`, `destructiveHint: true` (a mined transaction cannot be undone), so a client that asks for confirmation will.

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

After `npm install && npm run build`. The `env` block is optional: public RPC defaults are built in.

| Tool | Kind | Purpose |
|---|---|---|
| `wrackline_get_deployments` | read | Live addresses, fresh vs pre-existing |
| `wrackline_diagnose_watch` | read | The silent-failure detector. Start here |
| `wrackline_get_watch_state`, `wrackline_get_gate_state` | read | Raw counters, balances, debt, bindings |
| `wrackline_get_commitment` | read | One commitment, with `reclaimable` by the chain's clock |
| `wrackline_find_receipts` | read | Recent `Wracklined` receipts |
| `wrackline_verify_run` | read | Verify a run from three hashes |
| `talos_get_saga` | read | A Talos saga |
| `cleara_get_authorization` | read | A Cleara settlement authorization |
| `wrackline_prepare_commit` | prepare | Unsigned approve + commit |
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
| `clearing_diagnose` | read | Engine funding and the engine/ledger/vault bindings |
| `clearing_get_epoch` | read | One epoch end to end: obligations, expected netting, engine progress, settlement |
| `clearing_preview` | read | Net a list of obligations offline |
| `clearing_prepare_register`, `_close`, `_deposit`, `_cover_shortfall` | prepare | Unsigned clearing writes |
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

It binds to **loopback** by default. Writes are **off** by default (`WRACKLINE_ENABLE_WRITE=1` to enable). To expose it, set `HOST=0.0.0.0` and put it behind your own proxy. CORS is closed by
default. Set `WRACKLINE_CORS_ORIGINS=https://app.example` to open it for specific origins. The OpenAPI 3.0.3 document is
[`packages/api/openapi.json`](../packages/api/openapi.json), generated from the same route table and schemas the server
uses, validated with an independent OpenAPI validator, and checked by a test against the routes the app serves.

| Method and path | Tool |
|---|---|
| `GET /v1/deployments` | `wrackline_get_deployments` |
| `GET /v1/watch/diagnose?watch=&gate=` | `wrackline_diagnose_watch` |
| `GET /v1/watch`, `GET /v1/gate` | raw state |
| `GET /v1/commitment?gate=&originChainId=&originContract=&key=` or `?origin=cleara&label=live-1` | `wrackline_get_commitment` |
| `GET /v1/receipts?gate=&lookbackSeconds=&limit=` | `wrackline_find_receipts` |
| `POST /v1/runs/verify` | `wrackline_verify_run` |
| `GET /v1/talos/saga?label=live-2` | `talos_get_saga` |
| `GET /v1/cleara/authorization?label=live-1` | `cleara_get_authorization` |
| `POST /v1/prepare/commit`, `/reclaim`, `/claim`, `/fund-watch`, `/fund-gate` | the prepare tools |
| `POST /v1/transactions/simulate` | `wrackline_simulate_transaction` |
| `GET /v1/transaction?chain=&hash=` | `wrackline_get_transaction` |
| `POST /v1/transactions/send` | **write.** `wrackline_send_signed_transaction`. `403 writes_disabled` unless enabled |
| `GET /v1/monitor` | `wrackline_monitor` |
| `GET /v1/breaker/diagnose?kind=`, `GET /v1/breaker/scope?breaker=&label=`, `GET /v1/breaker/vault?breaker=&account=` | the breaker reads |
| `POST /v1/breaker/prepare/trip`, `/unfreeze`, `/rearm` | the breaker prepare tools |
| `GET /v1/clearing/diagnose`, `GET /v1/clearing/epoch?epoch=`, `POST /v1/clearing/preview` | the clearing reads |
| `POST /v1/clearing/prepare/register`, `/close`, `/deposit`, `/cover-shortfall` | the clearing prepare tools |
| `GET /healthz`, `GET /v1/limits` | liveness (states `signs: false, holdsKeys: false`), the limits |

```bash
curl -s "http://127.0.0.1:8787/v1/watch/diagnose" | jq '.result | {healthy, findings: [.findings[] | {severity, code}]}'
curl -s "http://127.0.0.1:8787/v1/commitment?origin=cleara&label=live-1" | jq '.result | {status, amount}'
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
  `charset=utf-8` is allowed), `429` write rate limit (10 per minute per client, with `Retry-After`), `502` a chain call
  failed. A `400` lists at most 10 validation issues plus `issuesTruncated`.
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

---

## Deploy your own stack: `script/deploy.sh`

```bash
cp .env.example .env          # RPCs and options. Never a private key: sign with a Foundry keystore
script/deploy.sh breaker      # GuardianController (Sepolia), BreakerWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
script/deploy.sh detection    # MetricEmitter (Sepolia, demo), DetectionWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
script/deploy.sh clearing     # ObligationLedger + SettlementVault (Base Sepolia), ClearingEngine (Lasna)
```

Signing is `ACCOUNT=<keystore> PASSWORD_FILE=<file>`, or `LOCAL_ANVIL=1` (anvil's public dev key) for a local anvil only.
With `LOCAL_ANVIL=1`, every RPC must be exactly `http://127.0.0.1`, `http://localhost` or `http://[::1]` with an optional
port and trailing `/` (no user, path or query), must report an `anvil/` client version, and must be on chain id 31337
(start a fork with `anvil --fork-url <url> --chain-id 31337`) or on `LOCAL_ANVIL_CHAIN_ID` if set; otherwise the script
stops before signing. `test/scripts/test-deploy-guard.sh` tests these checks.
The script resolves the deploy cycles (`setDestinations` once for the watches; the clearing vault's address is predicted
from the nonce because the engine's vault is immutable), reads every binding back from the chain, stops at the first
mismatch, and writes addresses and hashes to `deployments/<stack>.env`. All three paths were run against the live testnets
on 2026-12-04 into a scratch directory; those test stacks are not the recorded deployments. Options are listed at the top
of the script and in `.env.example`. Fund the watch or engine generously, then watch it on the board.

---

## Web app: `apps/web`

A static React app that runs entirely in the browser. Reads go straight to the public RPCs through the SDK. Writes go
through **your own browser wallet** (any EIP-1193 provider, such as MetaMask). There is no server and no key.

```bash
npm install && npm run build -w @wrackline/sdk
npm run dev -w @wrackline/web       # local dev server
npm run build -w @wrackline/web     # static site in apps/web/dist (relative paths, hash routes: host it anywhere)
```

| Page | Reads | Writes (each through your wallet) |
|---|---|---|
| **Monitor** | `monitorAll` every 30 s: an overall banner and one tile per component, with findings, fixes and explorer links | none |
| **Release** | the watch and gate diagnosis, the origins it watches, any commitment by key, label or id | commit (approve + commit), reclaim, claim escrow, fund the watch or gate |
| **Freeze** | scope state, receiver guardian and delay, watch or detector state, the guarded vault and your balance | trip (behind a confirm, with a GLOBAL warning), request/execute/cancel unfreeze, re-arm, vault deposit/withdraw, fund the watch |
| **Net** | ledger, engine, one epoch's obligations, the expected netting, the settlement and open shortfalls; an offline netting scratchpad | register, close the epoch, deposit/withdraw, cover a shortfall, fund the engine |

Every write follows the same path. The form builds the SDK's prepared transactions and shows what each does and what must
be true. **Simulate and send** then simulates each step as your account (allowlist plus `eth_call`, revert decoded) and
stops if it would fail, so the wallet is never asked to sign a failing transaction. When the simulation passes, the app
switches the wallet's network (adding Reactive Lasna if the wallet does not know it), the wallet signs and sends, and the
app polls the receipt before simulating the next step.

The app adds two **demo-harness** writes to the SDK's allowlist, for this app only: `mint` on Talos' open-mint test USDC
(to get tokens to deposit) and `emitWithdrawal` on the detection demo's metric emitter. Anyone can already call both
on-chain. They are deliberately not in the relay's default policy, which still refuses every mint, so the HTTP API's
broadcast path stays narrower than the app.

RPCs can be overridden at build time with `VITE_WRACKLINE_RPC_SEPOLIA`, `VITE_WRACKLINE_RPC_BASE_SEPOLIA` and
`VITE_WRACKLINE_RPC_LASNA`. The styling is plain defaults meant to be replaced: class names are stable and colours are CSS
variables in `src/styles.css`.

---

## What was verified, and what was not

| Layer | Verified by |
|---|---|
| SDK ids, topics, ABIs, signatures | 22 offline tests anchored to values read from the live contracts (plus 20 for `diagnoseWatch`, below) |
| SDK reads | 20 live tests against the deployed contracts, including the EIP-712 digest equal to the chain's |
| `diagnoseWatch` | 20 stubbed-chain tests covering every branch, with 9 mutants all caught. The debt branch uses the exact figure from the live failure, because the one live watch that was in debt has since been funded and can no longer be read in that state |
| `verifyRun` | Reproduces `evidence.sh`'s verdicts on both live runs, and fails closed on a direct tx, a mismatched pair and invented hashes |
| Relay | 27 tests: signed transactions on every allowed path, 14 refusal reasons, a refused transaction never reaches the node, idempotency, simulate. 9 policy mutants all caught |
| MCP | 23 tests over an in-memory transport and the real stdio binary, including that no tool accepts a key-shaped input and that the write tool is hidden unless enabled |
| API | 48 tests in-process, over a real socket and through the real binary, including writes off by default, rate limiting and the 403 gate. OpenAPI validated independently |
| Live write | A real transaction, signed by the deployer keystore, sent through the shipped binary, mined and read back, resent idempotently, with a forbidden transaction refused and never sent (`docs/EVIDENCE.md` Run F) |
| Skill | 8 mechanical checks against the tool list and the limits |
| Breaker, clearing, monitor slices | 17 offline tests: netting properties on random sets (conservation, full clearing, at most n-1 payments), prepared calldata, the relay refusing receiver `trip`, `applyNetting` and guardian management, funding findings, and `unknown` never ranking healthy. 7 live tests against the deployed stacks, including that the TypeScript preview of epoch 0 equals what the vault settled |
| Web app | 41 offline tests (jsdom): the transaction runner stops at a simulated revert or at the allowlist and never reaches the wallet, sends exactly the prepared transaction, and gates guarded actions behind a confirm; a review goes stale and must be redone when the form changes, and a wallet, account or chain change between review and send stops the run; wallet chain switching adds Lasna; the board shows unread components as Unverified. 4 live tests render every page against the testnets. A headless-Chromium smoke test (`npm run smoke -w @wrackline/web`) loads the built site, reads all four pages, and drives two writes with a fake wallet that refuses to send: one stopped by a decoded revert (`InsufficientBalance`), one that passed simulation and reached the wallet on the right chain |

Totals, from the runs on 2026-12-04: **SDK, MCP, API and skill: 223 offline, 265 with `WRACKLINE_LIVE=1`** (after the
audit fixes; `packages/sdk/test/audit-fixes.test.ts` holds most of the new ones). **Web app: 41 offline, 45 live** (`npm test`, `npm run test:live`). The live tests only read public testnet RPCs and send nothing. The one real write (Run F) was a separate, recorded run, not part of the suite.

**Not verified:** the web app with a real wallet extension (the smoke test injects a fake EIP-1193 provider, so no
transaction has been sent from the app itself), mobile layouts, a client in the wild (I tested MCP with the SDK's own client and raw JSON-RPC, not a specific agent
product), the API behind a real proxy, load or rate behaviour, authentication (there is none: bind it to loopback or a trusted network, and keep writes off unless you need them), and anything on a network other than the three testnets.
