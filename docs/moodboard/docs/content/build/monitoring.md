---
title: Monitoring
kicker: Build
description: Every reactive contract here can go silent with no error. monitorAll, the diagnoses and preflight.sh are how you find out before it matters.
sources: packages/sdk/src/monitor.ts, packages/sdk/src/reactive.ts, docs/DEVELOPERS.md, script/preflight.sh
---

Nothing on-chain announces that a reactive contract stopped hearing events (Run E). Something has to look. Each tool
below reads the chains and reports a status; **a read that fails is `unknown`, never healthy**.

## `monitorAll`: one sweep {#monitor-all}

```ts
import { createClients, monitorAll } from "@wrackline/sdk";

const r = await monitorAll(createClients({ batch: true }));
r.overall;     // the worst status: ok < info < warning < unknown < critical
r.components;  // [{ id, slice, name, status, headline, metrics, findings, addresses, error?, errorCode? }]
```

| Component id | What it checks |
|---|---|
| `wrackline-live` | The release watch and gate: funding, debt, bindings, counters, released count |
| `breaker-decision` | The decision breaker's watch and receivers, its scope and the guarded vault |
| `breaker-detection` | The detector's watch and receivers, the latch, its rule, the guarded vault |
| `clearing` | The engine, ledger and settlement vault: bindings, funding, failed and unwindable epochs |
| `wrackline-failure-demo` | Only if your own deployment has a `failureDemo` section |

- Each component is read independently. One whose reads fail is `unknown` with a safe `error` (never the RPC URL) and a
  stable `errorCode`.
- `unknown` ranks **worse than `warning`**: silence is the failure this stack has to catch. An overall status is never
  OK because something was read.
- About 100 RPC calls for the recorded stack. Use `createClients({ batch: true })`: Base Sepolia's public RPC answers
  bursts with HTTP 429.
- The same sweep is `wrackline_monitor` in the MCP server and `GET /v1/monitor` (read cost 10) in the API.

## The diagnoses {#diagnoses}

| Function | Checks |
|---|---|
| `diagnoseWatch(clients, watch, gate?)` | A release watch and its gate. With no gate it checks the gate the watch is bound to; `gateChecked` says which (`given`, `bound`, `none`) |
| `breaker.diagnoseBreaker(clients, watch, kind)` | A breaker or detection watch and every Base Sepolia receiver it fans out to, including each receiver's debt at the callback proxy. At most 32 destinations are read |
| `clearing.diagnoseClearing(clients, engine, expected?)` | The engine on Lasna, the settlement vault at the callback proxy, the bindings both ways, and the most recent closed epochs |
| `getReactiveHealth(clients, address)` | Balance, reserves and debt of any reactive contract at the Lasna system contract. Every diagnosis uses it |

Each returns `{ severity, healthy, findings, limits }` plus what it read. `healthy` is true only if no finding is at
`warning` or above. It means "configured as intended and funded, as far as the SDK could read", not that the next event
will be delivered.

## Every finding code {#findings}

<!-- gen:findings -->

Read from the SDK source at {{source.commit}}. The codes that matter most:

- **`watch-in-debt`, `reactive-in-debt`:** owes REACT and receives no further events, with no error. Missed events are
  not replayed. Fix: `depositTo(address)` on the system contract (`prepareDepositToWatch` works for any reactive contract).
- **`watch-unfunded`, `reactive-unfunded`:** no REACT. It may still get one event, which puts it in debt. Observed live.
- **`gate-in-debt`, `receiver-in-debt`, `vault-in-debt`:** owes the callback proxy and receives no callbacks: no payout,
  no freeze, or no settlement. Fix: `depositTo` on the proxy (`prepareDepositToGate`), then `coverDebt()`.
- **`*-proxy-unverified`:** the debt or reserves at the proxy couldn't be read. Unverified is not healthy.
- **`watch-paused`:** receives nothing until resumed, and events meanwhile are not replayed.
- **`detector-latched`:** tripped, and won't trip again until the owner re-arms it.

## `script/preflight.sh` {#preflight}

Read-only: no key, no transaction.

| Command | Checks |
|---|---|
| `preflight.sh origins` | The chains' ids, the Reactive infrastructure, the `SettlementDesk` and `SagaDesk` (code, and that the bytecode contains each watched topic0), and TestUSD on Base Sepolia. Read from `deployments/origins.env`, before the watch and gate are deployed |
| `preflight.sh gate` | Your gate: code, immutables, and that the watch points back at it |
| `preflight.sh health` | Your watch and gate: balance, reserves, debt, counters, paused |
| `preflight.sh breaker` | A breaker or detection stack: watch active and funded, receiver bound, unfreeze delay at least 600 s, pending handovers, the metric emitter's owner |
| `preflight.sh clearing` | A clearing stack: `bindVault` done, vault, ledger and engine bound to each other, limits, settlement timeout, failed epochs, the last epoch's settlement deadline |
| `preflight.sh all` | `origins`, then every stack whose addresses are set |

Addresses come from the environment (`WATCH`, `GATE`, `BREAKER_WATCH`, `RECEIVER`, `CONTROLLER`, `METRIC_EMITTER`,
`LEDGER`, `VAULT`, `ENGINE`). Exit 0 means every check passed, 1 a check failed, 2 a usage or tooling error. A check that
can't run yet is `SKIP`, never `FAIL`; `WARN` is state to act on and does not fail the run. On the post-audit release
stack of 2026-12-04, `preflight.sh all` gave 22 passed, 0 failed.

## Reading the watch's counters {#counters}

| Observation | Meaning |
|---|---|
| `seen` is 0 after an origin event | The subscription was dead from the start: wrong address or topic, or never funded enough to run once |
| `seen` stops rising while a healthy watch's keeps rising | **The watch is in debt.** Observed live. Read `debt(address)` on the system contract |
| `seen` > 0, `requested` = 0 | Events arrived and were skipped. Read the `skipped*` counters |
| `skippedPaused` rising | The watch was paused when the node delivered the logs. They are not replayed |
| `requested` > 0 but no `Proven` | Requested, not delivered. Work the runbook's troubleshooting list |
| `Proven` but `releasedCount` unchanged | Delivered; nobody has released yet |

## The board {#board}

The [landing page's board](../../landing/index.html#board) reads four watchers straight from the public RPCs in your
browser, every 30 seconds, with a simplified version of these checks. The web app (`apps/web`) runs `monitorAll` itself
every 30 seconds: an overall banner and one tile per component, with findings, fixes and explorer links.
