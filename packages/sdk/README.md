# @wrackline/sdk

TypeScript SDK for [Wrackline](https://github.com/Jaydearcadian/Wrackline): one Reactive Network stack used three ways
(release a pre-funded payout when an event is proven on another chain, freeze guarded contracts cross-chain, net
obligations multilaterally), plus the two origin desks it watches: `SettlementDesk` (Ethereum Sepolia) and `SagaDesk`
(Base Sepolia).

> **Testnet only. Not audited. Not for real funds.** An internal review found contract issues, including a Critical one
> in clearing ([docs/AUDIT.md](https://github.com/Jaydearcadian/Wrackline/blob/main/docs/AUDIT.md)). They are fixed in
> the contracts this SDK's ABIs follow. None has had an independent audit. Every stack was redeployed on 2026-12-05 on
> Wrackline's own origins and TestUSD, and `DEPLOYMENTS` names those contracts.
> The origins are Wrackline's own demo contracts, deployed and driven by the same operator: runs against them are not
> an independent party's events.

The SDK **never creates a wallet, never reads a private key and never signs.** It reads chains, diagnoses the silent
failures reactive contracts have (a contract that owes the network stops receiving events with no error), and returns
unsigned transactions for your own wallet.

## Install

```bash
npm install @wrackline/sdk viem
```

`viem` (`^2.21.0`) is a peer dependency: the SDK's types are viem's types. Node 20+ or any modern browser. ESM and
CommonJS are both shipped, each with its own types.

## Quick start

```ts
import { createClients, diagnoseWatch, prepareDepositToWatch, toTransactionRequest, DEPLOYMENTS } from "@wrackline/sdk";

const clients = createClients();                    // public testnet RPCs; override with { rpc } or WRACKLINE_RPC_*
const d = await diagnoseWatch(clients, DEPLOYMENTS.live.lasna.watch, DEPLOYMENTS.live.baseSepolia.gate);
console.log(d.healthy, d.findings.map((f) => `${f.severity} ${f.code}`));

if (!d.healthy) {
  const tx = prepareDepositToWatch(DEPLOYMENTS.live.lasna.watch, 10n ** 18n);   // unsigned; read tx.description first
  await myWallet.sendTransaction(toTransactionRequest(tx));                      // your wallet signs, never the SDK
}
```

## What is in it

| Import | What |
|---|---|
| `diagnoseWatch`, `getWatchState`, `getGateState`, `getCommitment`, `prepareCommit`, `getReleasingProof`, `findProof`, `prepareRelease`, `prepareReclaim`, ... (also as `wrackline.*`) | Release: commit (sponsor-bound id, optional required outcome), find the `Proven` proof (the gate names it directly with `releasingProofOf`; `findProof` asks it first, then scans logs), release, reclaim. Once a releasing proof is on the gate, `reclaim` reverts `ReleasableByProof` |
| `verifyRun`, `findWracklined` | Check a run hop by hop from chain state (callback with `Proven`, release with `Wracklined`); find receipts without guessing block windows |
| `breaker.*` (`@wrackline/sdk/breaker`) | Cross-chain circuit breaker: diagnose, scope state, trip, local unfreeze |
| `clearing.*` (`@wrackline/sdk/clearing`) | Multilateral clearing: preview netting offline, read an epoch, register, close, settle |
| `settlement.*` | The settlement origin: `labelBytes`, `obligationIdOf`, `getObligation`, `prepareApproveSettlement`, `prepareSettle` |
| `saga.*` | The saga origin: `sagaIdOf`, `getSaga`, `SAGA_STATUS`, `prepareApproveSaga`, `prepareOpenSaga`, `prepareRecoverSaga`, `prepareRollBackSaga` |
| `obligationIdOf`, `sagaIdOf`, `labelBytes`, `TOPICS` | The origin ids, also at the root. An id is bound to the debtor or agent, so only that account can produce its event. `TOPICS.settlementExecuted`, `sagaRecovered`, `sagaRolledBack` are the watched topic0 values |
| `monitorAll` | One health sweep over every component; a component whose reads fail is `unknown`, never healthy |
| `simulateTransaction`, `inspectSignedTransaction`, `sendSignedTransaction` | Simulate before signing; broadcast bytes you signed, only to an allowlist of this stack's functions |
| `abis.*` (`@wrackline/sdk/abis`) | Generated contract ABIs |
| `LIMITS` | What Wrackline does not guarantee. Repeat these in your product |

Every `PreparedTx` has `{ chain, chainId, to, data, value, description, requires }`. Pass `toTransactionRequest(tx)` to
a wallet; do not spread the `PreparedTx` itself (viem reads `chain` as a Chain object).

## Use your own deployment

Every function that needs an address it does not take as an argument accepts `{ deployments }` (default: the recorded
testnet stack, `DEPLOYMENTS`):

```ts
import { defineDeployment, DEPLOYMENTS, monitorAll, rulesFor } from "@wrackline/sdk";
const mine = defineDeployment({ infrastructure: DEPLOYMENTS.infrastructure, live: { baseSepolia: { gate: MY_GATE }, lasna: { watch: MY_WATCH } } });
await monitorAll(clients, { deployments: mine });
const rules = rulesFor({ deployments: mine });   // the relay allowlist for your contracts
```

Chains are Ethereum Sepolia, Base Sepolia and Reactive Lasna. The same address can be different contracts on different
chains (for example `0x85f3…0Fc8` is the clearing engine on Lasna in `DEPLOYMENTS` and the pre-audit breaker vault on
Base Sepolia in `RETIRED_DEPLOYMENTS.preAudit`); the SDK keys on (chain, address), but an explorer on the wrong chain
will mislead you.

`DEPLOYMENTS` is the stack deployed on 2026-12-05 (`live.sepolia.{testUsd, settlementDesk}`,
`live.baseSepolia.{testUsd, sagaDesk, gate}`, `live.lasna.watch`, `live.gateDeployedAtBlock`, and the `breaker`,
`detection` and `clearing` stacks). `RETIRED_DEPLOYMENTS` keeps the earlier sets (`postAudit` from 2026-12-04, `preAudit`
from 2026-12-03) so their evidence stays checkable on an explorer; this SDK's ABIs do not fit them, so do not drive them
with it.

## Errors

The SDK throws `WracklineError` with a stable `code` (`INVALID_ARGUMENT`, `UNSUPPORTED_CHAIN`, `READ_FAILED`,
`RELAY_REJECTED`, `BROADCAST_FAILED`, `NONCE_CONFLICT`, `HASH_MISMATCH`, `ABORTED`, `DEADLINE_EXCEEDED`,
`CONFIG_ERROR`). `READ_FAILED` means "could not read", never "does not exist". Errors serialise with `JSON.stringify`
(no `cause`, which can contain your RPC URL); `toJSONSafe(result)` turns any result's bigints into strings. Use
`isWracklineError(e, code)` rather than `instanceof`, and `describeError(e)` to get a message that is safe to show
(no RPC URL, no request body, revert text kept apart as untrusted).

## Cancellation

`createClients({ signal })` makes every RPC request honour an `AbortSignal`; a function `() => signal` picks one per
request. Long walks (`findWracklined`, `clearing.getEpochObligations`) stop at their next window.

## Versioning

0.x: minor versions may change the API; patch versions do not. The recorded deployment addresses are data in the
package: a redeploy ships as a new minor version. See [CHANGELOG.md](./CHANGELOG.md).

## More

Full guide: [docs/DEVELOPERS.md](https://github.com/Jaydearcadian/Wrackline/blob/main/docs/DEVELOPERS.md). The same
tools are exposed to agents by `@wrackline/mcp` and over HTTP by `@wrackline/api`.

MIT licensed.
