---
title: SDK
kicker: Build
description: "@wrackline/sdk: TypeScript on viem. Read and diagnose the chains, prepare unsigned transactions, simulate them, and send what your own wallet signed."
sources: docs/DEVELOPERS.md, packages/sdk/README.md, packages/sdk/src/index.ts
---

The SDK **never creates a wallet, never reads a private key and never signs.** It reads the chains, diagnoses the silent
failures reactive contracts have, and returns unsigned transactions for your own wallet. Every function is listed with
its TSDoc in the [SDK API reference](page:reference/sdk).

## Install {#install}

Install it from npm, with viem:

```bash
npm install @wrackline/sdk viem
```

Version 0.2.0 targets the auto gate: a payout is paid by the same callback that records its proof. Version 0.1.0 targets
the earlier gate, where a separate release paid it. The 0.1.0 files are on the
[GitHub release](https://github.com/Jaydearcadian/Wrackline/releases/tag/v0.1.0), with checksums in
[`releases/v0.1.0/SHA256SUMS`](src:releases/v0.1.0/SHA256SUMS). To build it yourself instead, see the
[Quickstart](page:get-started/quickstart#build). viem `^2.21.0` is a peer dependency: the SDK's types are viem's
types. Node 20+ or a modern browser. ESM and CommonJS are both shipped, each with its own types, and
`sideEffects: false` lets a bundler drop what you don't import.

| Import | What |
|---|---|
| `@wrackline/sdk` | Everything. Release is exported at the root and as `wrackline`; the other slices are namespaces: `breaker`, `clearing`, `settlement`, `saga` |
| `@wrackline/sdk/breaker`, `/clearing`, `/settlement`, `/saga` | One slice each |
| `@wrackline/sdk/errors` | `WracklineError`, `isWracklineError`, `describeError`, the JSON helpers |
| `@wrackline/sdk/abis` | The generated contract ABIs |

## Clients {#clients}

Every reader takes one viem public client per chain. `createClients()` uses the public testnet RPCs.

```ts
import { createClients } from "@wrackline/sdk";

const clients = createClients();                                   // public RPCs, or WRACKLINE_RPC_* in Node
const mine = createClients({ rpc: { baseSepolia: "https://my-node.example" }, batch: true });
const ctl = new AbortController();
const scoped = createClients({ signal: ctl.signal });              // ctl.abort() stops every pending and later read
```

- `batch: true` groups concurrent reads into JSON-RPC batches. Base Sepolia's public RPC answers bursts with HTTP 429.
- `transports` takes your own viem transport per chain (`custom(window.ethereum)`, `fallback`, …).
- `signal` (or a function that returns one per request) cancels RPC work: later reads fail with `ABORTED`, or with the
  signal's reason if it is a `WracklineError` such as `DEADLINE_EXCEEDED`. `onRequest` sees each request's chain and
  method, for metering.

## Read and diagnose {#read}

```ts
import { createClients, diagnoseWatch, getCommitment, obligationIdOf, DEPLOYMENTS } from "@wrackline/sdk";

const clients = createClients();
const d = await diagnoseWatch(clients, DEPLOYMENTS.live.lasna.watch, DEPLOYMENTS.live.baseSepolia.gate);
d.healthy;                  // false if anything is warning or critical
d.findings;                 // [{ severity, code, message, fix? }]
d.estimatedEventsRemaining; // an estimate from live measurements, about 0.02 REACT per event

const desk = DEPLOYMENTS.live.sepolia.settlementDesk;
const c = await getCommitment(clients, {
  gate: DEPLOYMENTS.live.baseSepolia.gate,
  originChainId: 11155111,
  originContract: desk,
  key: obligationIdOf({ desk, debtor, creditor, token: testUsd, label: "n7" }),  // for a saga: sagaIdOf({ desk: sagaDesk, agent, label })
  sponsor,                             // the account that sent commit: ids are sponsor-bound
  requiredTopic0: 0n,                  // what it committed with (0 = any outcome)
});
c.status;       // "None" | "Funded" | "Released" | "Reclaimed"
c.reclaimable;  // judged by the chain's clock, never yours
c.createdSeq;   // only a proof with a larger seq (recorded after the commit) releases it
```

The [Monitoring](page:build/monitoring) page lists every finding code. `breaker.diagnoseBreaker`,
`clearing.diagnoseClearing` and `monitorAll` work the same way.

## Prepare unsigned transactions {#prepare}

Every `prepare*` function returns a `PreparedTx`: `{ chain, chainId, to, data, value, description, requires }`. The
`description` names the amounts, the token, the spender or recipients and the target. `requires` lists what must be true
for it to succeed.

```ts
import { TOPICS, commitmentIdForParams, prepareCommit, prepareReclaim, sagaIdOf, DEPLOYMENTS } from "@wrackline/sdk";

const gate = DEPLOYMENTS.live.baseSepolia.gate;
const sagaDesk = DEPLOYMENTS.live.baseSepolia.sagaDesk;
const key = sagaIdOf({ desk: sagaDesk, agent, label: "s1" });   // the origin event's topic1
const params = {
  originChainId: 84532,
  originContract: sagaDesk,
  key,
  sponsor: me,                 // the account that will SIGN the commit: the id is bound to it
  beneficiary,
  token: DEPLOYMENTS.live.baseSepolia.testUsd,         // the payout token (TestUSD, 6 decimals)
  amount: 1_500_000n,          // in the TOKEN's units, never the origin's reported amount
  reclaimAfter: BigInt(Math.floor(Date.now() / 1000) + 3600 + 60),  // >= chain time + the gate's minimum delay
  requiredTopic0: TOPICS.sagaRecovered,                // optional: only this outcome releases it
};
const [approve, commit] = prepareCommit(gate, params);
const id = commitmentIdForParams(params);
const reclaim = prepareReclaim(gate, id);
```

Releasing needs the proof first: `findProof` asks the gate (`releasingProofOf`) and falls back to a log scan, and
`prepareRelease(gate, id, eventId)` builds the transaction. [How release works](page:learn/release#release) explains
what the gate checks.

```ts
import { findProof, prepareRelease } from "@wrackline/sdk";

const s = await findProof(clients, gate, id);
s.match;       // a proof recorded after the commit, with originAmount >= minOriginAmount, or undefined
s.candidates;  // every Proven log seen, each with its blockers (WrongOutcome, ProvenBeforeCommit, BelowMinimum, ...)
s.complete;    // true if the answer is final
if (s.match) {
  const tx = prepareRelease(gate, id, s.match.proof.eventId);   // anyone may send it; it pays only the beneficiary
}
```

## Drive the origins {#origins}

The `settlement` and `saga` namespaces cover Wrackline's two origin desks. Each id is bound to the debtor or agent, so
only that account can produce its event. Reference: [Origins and TestUSD](page:reference/sdk/origins).

```ts
import { settlement, saga, DEPLOYMENTS } from "@wrackline/sdk";
const L = DEPLOYMENTS.live;

// Settlement (Ethereum Sepolia)
const obligationId = settlement.obligationIdOf({ desk: L.sepolia.settlementDesk, debtor, creditor, token: L.sepolia.testUsd, label: "n7" });
const o = await settlement.getObligation(clients, L.sepolia.settlementDesk, obligationId);   // { settled, settledAt }
const approve = settlement.prepareApproveSettlement(L.sepolia.testUsd, L.sepolia.settlementDesk, 2_500_000n);
const settle  = settlement.prepareSettle(L.sepolia.settlementDesk, { label: "n1", creditor, token: L.sepolia.testUsd, amount: 2_500_000n });

// Saga (Base Sepolia)
const sagaId = saga.sagaIdOf({ desk: L.baseSepolia.sagaDesk, agent, label: "s1" });
const g = await saga.getSaga(clients, L.baseSepolia.sagaDesk, sagaId);
g.status;    // one of saga.SAGA_STATUS: "NONE" | "OPEN" | "COMPLETED" | "RECOVERED" | "ROLLED_BACK"
saga.prepareOpenSaga(L.baseSepolia.sagaDesk, { label: "s1", token: L.baseSepolia.testUsd, amount: 3_000_000n, timeoutSeconds: 86_400n });
saga.prepareRecoverSaga(L.baseSepolia.sagaDesk, sagaId, "job failed, funds recovered");    // emits SagaRecovered
saga.prepareRollBackSaga(L.baseSepolia.sagaDesk, sagaId, "abandoned");                     // emits SagaRolledBack
saga.prepareCompleteSaga(L.baseSepolia.sagaDesk, sagaId, recipient);                       // SagaCompleted: releases nothing

// Test funds: the TestUSD faucet, on either chain (at most 10,000 tUSD per call)
import { prepareMintTestUsd, getTestUsdBalance, formatTestUsd } from "@wrackline/sdk";
const mint = prepareMintTestUsd({ chain: "sepolia", token: L.sepolia.testUsd, to: debtor, amount: 100_000_000n }); // 100 tUSD
formatTestUsd(await getTestUsdBalance(clients, "sepolia", L.sepolia.testUsd, debtor));     // "100.00"
```

A label is UTF-8, at most 31 bytes, right-padded to `bytes32`; `labelBytes` throws `INVALID_ARGUMENT` otherwise.
`obligationIdOf`, `sagaIdOf` and `labelBytes` are also exported at the root. `TOPICS.settlementExecuted`,
`TOPICS.sagaRecovered` and `TOPICS.sagaRolledBack` are the three watched topic0 values. After a saga's deadline anyone
may roll it back, so an escrow is never stuck.

**What the id binds.** A settlement's id binds the debtor, the creditor, the token and the label (audit O-01), so a
settlement to anyone else, or in another token, releases nothing. `obligationIdOf` throws `INVALID_ARGUMENT` without the
creditor and token. A saga payout still trusts its agent to report the outcome. [Security](page:learn/security#open).

## The write path: simulate, sign, send {#write}

```text
prepare  ->  simulate  ->  YOU sign in your own wallet  ->  send the signed bytes  ->  read the transaction
```

```ts
import { prepareReclaim, simulateTransaction, sendSignedTransaction, toTransactionRequest } from "@wrackline/sdk";

const tx = prepareReclaim(gate, commitmentId);

// 1. Would it work? A revert comes back decoded, before anyone signs.
const sim = await simulateTransaction(clients, { chain: tx.chain, from: myAddress, to: tx.to, data: tx.data });
if (!sim.ok) throw new Error(sim.revert?.message ?? sim.reasons.join()); // e.g. "ReclaimLocked(1796330859)"

// 2. Sign with YOUR wallet. toTransactionRequest(tx) is { to, data, value, chainId }.
//    Don't spread tx itself: its `chain` is a chain KEY ("baseSepolia"), and viem reads `chain` as a Chain object.
const signed = await myWallet.signTransaction({ ...toTransactionRequest(tx), nonce: sim.nonce /* , gas, fees */ });

// 3. Send the signed bytes. Refused unless it matches the allowlist.
const r = await sendSignedTransaction(clients, signed, { waitSeconds: 20 });
r.status.status; // "success" | "reverted" | "pending" | "not-found" | "unknown"   (only success is success)
```

`sendSignedTransaction` broadcasts only bytes you already signed, and only if they pass the relay policy:

- a signed, chain-id-protected transaction; the sender is recovered from the signature;
- only the contracts and functions of this stack, per chain. No transfers, no mint, no contract creation, no plain value
  sends, no gate `route`, no receiver `trip`, no vault `applyNetting`, no controller `setGuardian`, and no propose step
  of a handover;
- the right address on the right chain, no value on a non-payable function, canonical calldata only;
- legacy (EIP-155), EIP-2930 and EIP-1559 types only. EIP-7702 and EIP-4844 transactions are refused, and so is a
  high-s (malleable) signature;
- idempotent: the same bytes twice give the same hash.

A refused transaction throws `RelayRejected` (code `RELAY_REJECTED`) and never reaches the node.
`inspectSignedTransaction` checks without sending. Don't re-sign on `unknown`: the transaction may be in the pool, and a
second one with a new nonce would run the action twice. The full allowlist is in
[`docs/DEVELOPERS.md`](src:docs/DEVELOPERS.md).

## Verify a run {#verify}

`verifyRun` checks a whole release from its transaction hashes and trusts nothing you pass. The
[Quickstart](page:get-started/quickstart#verify) runs it on the native run settle-n1. `findWracklined` finds receipts without guessing
block windows: Base Sepolia makes about 5 blocks a second and its public RPC allows 200 blocks per query, so one query
covers about 40 seconds. Its result says whether the scan was `complete`, and if not, why (`truncated`).

## Bring your own deployment {#own-deployment}

Every function that needs an address it doesn't take as an argument (the system contract, the callback proxy, the
recorded origins, what `monitorAll` checks, the relay's allowlist) accepts `{ deployments }`. The default is
`DEPLOYMENTS`, the recorded testnet stack.

```ts
import { createClients, defineDeployment, diagnoseWatch, monitorAll, rulesFor, sendSignedTransaction, DEPLOYMENTS } from "@wrackline/sdk";

const mine = defineDeployment({                       // validates the addresses, then freezes the object
  infrastructure: DEPLOYMENTS.infrastructure,          // the Reactive system contract and callback proxies
  live: { baseSepolia: { gate: MY_GATE }, lasna: { watch: MY_WATCH } },
});
await diagnoseWatch(clients, MY_WATCH, MY_GATE, { deployments: mine });
await monitorAll(clients, { deployments: mine });                 // checks only the sections you have
await sendSignedTransaction(clients, signed, { rules: rulesFor({ deployments: mine }) });
```

Chains are still the three testnets: gates, receivers, ledgers and vaults are read on Base Sepolia and reactive contracts
on Lasna. `checkPreparedTarget(tx)` says whether a prepared transaction's target, and an approval's spender, belong to
the deployment. `DEPLOYMENTS` is deeply frozen, because the relay policy is built from it.

## Errors {#errors}

Everything the SDK throws on purpose is a `WracklineError` with a stable `code`. `READ_FAILED` means "could not read",
never "does not exist".

```ts
import { getTransactionStatus, isWracklineError, toJSONSafe } from "@wrackline/sdk";

try {
  await getTransactionStatus(clients, "baseSepolia", hash);
} catch (e) {
  if (isWracklineError(e, "READ_FAILED")) retryLater();
  else throw e;
}
toJSONSafe(diagnosis); // any SDK result as plain JSON: bigint becomes a decimal string
```

Use `isWracklineError` rather than `instanceof`: it also recognises errors from the other build. Errors the SDK puts into
results never contain the RPC URL or the request body; `describeError(e)` gives you the same treatment in your own code.
Every code: [Errors](page:reference/errors).
