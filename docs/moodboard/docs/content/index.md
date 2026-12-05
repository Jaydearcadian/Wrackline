---
title: Wrackline docs
nav: Overview
kicker: When it happens there,
h1: it happens here.
description: Wrackline is one reactive stack on Reactive Network, used three ways. An event on one chain releases a payout, freezes a contract or nets a set of debts on another. There is no bot to run, and every result leaves a receipt you can check. Testnet only.
---

:::search
:::

A **wrack line** is the line a tide leaves on the beach: proof the water got there. Wrackline leaves one on-chain for each result.

## Choose a path {#paths}

:::cards
- [Get started](page:get-started/what-is-wrackline) What Wrackline is, a five-minute quickstart against the live testnet, and how to run your own stack.
- [Learn](page:learn/release) How release, freeze and net work, what Reactive Network does in the middle, and the {{limits.count}} limits.
- [Build](page:build/sdk) The SDK, the MCP server, the HTTP API, the agent skill, deploying your own stack, and monitoring it.
- [Reference](page:reference/contracts) Contracts, deployments, every SDK export, all {{mcp.total}} MCP tools, all {{api.operations}} API routes, every error.
- [Evidence](page:evidence/native) Every live testnet run, with each transaction linked to its explorer and the raw readback.
:::

## Release in six steps {#release-steps}

The same pattern runs all three uses: watch an event on one chain, act on another through an authenticated callback. Here it is for release, the first use. [How release works](page:learn/release) has the detail.

:::steps
1. **Commit.** A sponsor locks a payout in `WracklineGate` on Base Sepolia, against the key of an event that has not happened yet.
2. **The event happens there.** `SettlementExecuted` from `SettlementDesk` on Ethereum Sepolia, or `SagaRecovered` or `SagaRolledBack` from `SagaDesk` on Base Sepolia.
3. **The watch reacts.** `WracklineWatch.react()` on Reactive Lasna checks the origin and the amount, then asks Reactive Network for a callback.
4. **Proven.** The callback reaches the gate through Reactive's callback proxy. The gate checks the proxy and the watch, then records a proof (`Proven`). No money moves yet.
5. **Release.** Anyone sends `release(commitmentId, eventId)`. It can only pay the beneficiary, and it emits `Wracklined`: the receipt.
6. **Or reclaim.** If no event comes, the sponsor takes the payout back after `reclaimAfter`.
:::

## Read every component {#read}

Nothing below signs anything or needs a key. Each reads the same live components: the release stack, both breakers and the clearing engine.

:::tabs Read every component
@tab SDK
```ts
// from the repo until npm: see the Quickstart
import { createClients, monitorAll } from "@wrackline/sdk";

const report = await monitorAll(createClients());
report.overall;     // "ok" | "info" | "warning" | "unknown" | "critical"
report.components;  // one per component: status, headline, metrics, findings
```
@tab MCP
```json
{
  "mcpServers": {
    "wrackline": { "command": "node", "args": ["/absolute/path/to/Wrackline/packages/mcp/dist/cli.js"] }
  }
}
```

Build the repo first (`npm install && npm run build`), then ask your agent to call `wrackline_monitor`.
@tab HTTP API
```bash
npm install && npm run build            # in a clone of the repo, branch devtools-webapp
node packages/api/dist/cli.js &         # http://127.0.0.1:8787, loopback only
curl -s http://127.0.0.1:8787/v1/monitor | jq '.result.overall'
```
:::

`unknown` means a read failed. It ranks worse than `warning`, because silence is the failure this stack has to catch.

:::dark What it does not do
### What it does not do {#limits}

Every result from the SDK, the MCP server and the API carries these. [All {{limits.count}}, in full](page:learn/limits).

- Routed is not settled: a release proves an event happened, not that the obligation behind it is complete.
- It can't see an event that never happens. The sponsor's timelocked reclaim is the only remedy.
- There is no delivery confirmation. The receipt on the destination chain is the proof.
- Commit before the event. A proof only releases commitments funded before it was recorded.
- Leave time for delivery before `reclaimAfter`: until the proof lands, the sponsor can still reclaim.
- Debt is silent. A reactive contract that owes REACT hears nothing, and missed events are never replayed.
- The payout is the committed amount in the committed token, never the origin's own amount.
- Testnet only, and not independently audited. Not for real funds.
- Not independent: the origins, `SettlementDesk` and `SagaDesk`, are Wrackline's own demo contracts, and one operator deployed and drives every contract.
:::
