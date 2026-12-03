# Building on Wrackline

Developer tools for three pieces of one stack. Everything here is **testnet, unaudited**, and every example below was run
against the live deployments before being written down.

| Slice | What it is | Real contracts behind it |
|---|---|---|
| **`wrackline`** (full stack) | Lock a payout, watch an origin chain, release it when an event is proven, reclaim if none comes | `WracklineWatch` (Lasna) and `WracklineGate` (Base Sepolia) |
| **`talos`** (recoverability) | Escrow a saga, forward part of it, unwind the rest if a dependent leg fails | The owner's `TalosSagaVault`, unmodified |
| **`cleara`** (settlement) | Signed authorization, then a debtor-executed settlement that emits `SettlementExecuted` | The owner's `SettlementAdapterV2`, unmodified |

## Read this first: what the slices are not

- **`cleara` is the source-chain *settlement* adapter, not Cleara's clearing engine.** Cleara's clearing, which nets
  reciprocal obligations, runs on Creditcoin and is not part of anything here. The slice is named `cleara`, never
  "clearing".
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
7. **Testnet, unaudited.**
8. **The live origins are not independent.**

## No keys, anywhere

The SDK, MCP server and API **never create a wallet, never read a private key, and never sign or send**. Anything that
must be signed comes back as an unsigned `PreparedTx` (`to`, `data`, `value`, `chainId`, a plain-language description, and
what must be true for it to succeed). Your wallet signs it.

The only signing helper is `cleara.signAuthorization(account, …)`, and it takes an account object *you* already hold. The
SDK does not store or log it.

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
| `gate-wrong-sender` / `watch-wrong-gate` / `gate-wrong-proxy` | critical | A binding is wrong. All are immutable or one-shot: redeploy |
| `gate-not-set` | warning | Events are counted as `skippedNoGate`, nothing is requested |
| `skipped-malformed` | warning | The origin's event layout is not what the decoder expects |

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
v.rows;      // [{ status: "OK" | "FAIL" | "UNVERIFIED" | "NOTE", hop, detail }]
```

Nothing you pass is trusted. It checks that the destination transaction was a delivery through the callback proxy (not a
direct call), that the receipt's `eventId` recomputes from the origin log, that the receipt names the origin transaction
you cited, and that the beneficiary's balance moved by exactly the payout. Pass `mock: true` if the origin was the mock
emitter and the result carries a notice saying so. `getCallbacks` on the system contract is a `NOTE` and never gates: it
returned empty for deliveries that were otherwise proven.

### Find receipts without guessing block windows

```ts
const { receipts } = await findWracklined(clients, gate, { lookbackSeconds: 3600 });
```

Base Sepolia makes about **5 blocks per second** and the public RPC allows **200 blocks per query**, so one query covers
about 40 seconds. Guessing a window is how a receipt gets missed. This walks back in windows the RPC accepts.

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

### Contract ABIs

Generated from the compiled contracts, so they cannot drift: `forge build && origins/build.sh && npm run gen:abis`. A test
fails if the committed `abis.ts` is stale.

---

## MCP server: `@wrackline/mcp`

Thirteen tools over stdio. Every tool is annotated `readOnlyHint: true`, `destructiveHint: false`. Eight read, five prepare.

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

The server's `instructions` carry the limits, so a client that surfaces them tells the agent. Amounts are decimal strings
because JSON cannot hold big integers.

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

It binds to **loopback** by default. To expose it, set `HOST=0.0.0.0` and put it behind your own proxy. CORS is closed by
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
| `GET /healthz`, `GET /v1/limits` | liveness (states `signs: false, holdsKeys: false`), the limits |

```bash
curl -s "http://127.0.0.1:8787/v1/watch/diagnose" | jq '.result | {healthy, findings: [.findings[] | {severity, code}]}'
curl -s "http://127.0.0.1:8787/v1/commitment?origin=cleara&label=live-1" | jq '.result | {status, amount}'
curl -s -X POST http://127.0.0.1:8787/v1/prepare/fund-watch \
  -H 'content-type: application/json' -d '{"valueWei":"1000000000000000000"}'
```

Behaviour you can rely on:

- Every `200` is `{ "result": …, "limits": […] }`. Every error is `{ "error": { "code", "message" }, "limits": […] }`.
- Input is validated by the same strict schemas the MCP tools use. **Unknown fields are rejected**, not ignored, which also
  rejects a smuggled `rpcUrl` or `privateKey`.
- `400` caller error, `413` body over 8 KiB, `415` wrong content type, `502` a chain call failed (detail capped at 300
  characters, never a stack trace).
- Responses carry `Cache-Control: no-store` and `X-Wrackline-Network: testnet`.

---

## What was verified, and what was not

| Layer | Verified by |
|---|---|
| SDK ids, topics, ABIs, signatures | 22 offline tests anchored to values read from the live contracts (plus 20 for `diagnoseWatch`, below) |
| SDK reads | 20 live tests against the deployed contracts, including the EIP-712 digest equal to the chain's |
| `diagnoseWatch` | 20 stubbed-chain tests covering every branch, with 9 mutants all caught. The debt branch uses the exact figure from the live failure, because the one live watch that was in debt has since been funded and can no longer be read in that state |
| `verifyRun` | Reproduces `evidence.sh`'s verdicts on both live runs, and fails closed on a direct tx, a mismatched pair and invented hashes |
| MCP | 18 tests over an in-memory transport and the real stdio binary, including that no tool accepts a key-shaped input |
| API | 30 tests in-process, over a real socket and through the real binary. OpenAPI validated independently |
| Skill | 7 mechanical checks against the tool list and the limits |

Totals: **88 tests offline, 117 with `WRACKLINE_LIVE=1`** (`npm test`, `npm run test:live`). Live tests only read public testnet RPCs. None sends a transaction.

**Not verified:** a client in the wild (I tested MCP with the SDK's own client and raw JSON-RPC, not a specific agent
product), the API behind a real proxy, load or rate behaviour, authentication (there is none: it is read-only and meant for
loopback or a trusted network), and anything on a network other than the three testnets.
