---
title: Run it yourself
kicker: Get started
description: Deploy your own stack on the three testnets and drive a live end-to-end run. The runbook has every command; this page is the map.
sources: docs/RUNBOOK.md, docs/ORIGINS.md, script/drive.sh, script/deploy.sh, script/preflight.sh
---

The full procedure is [`docs/RUNBOOK.md`](src:docs/RUNBOOK.md). Every step there has a check, and you don't move on until
it passes. These are the steps behind the 2026-12-05 [native runs](page:evidence/native). This page says what each part is for and which tool
deploys it.

:::warning Testnet keys only
Use a throwaway wallet in an encrypted Foundry keystore. Never put a private key in a file, a shell history or a chat.
The scripts refuse a raw private key, and password files must live outside the repository with mode 600 or 400.
:::

## What you need {#needs}

- Foundry (tested with 1.10.1), Node 22.12 or later, `bash` (3.2 works), `python3` (for `evidence.sh` only).
- Sepolia ETH, Base Sepolia ETH and REACT on Lasna. REACT comes from sending Sepolia ETH to the Reactive faucet
  contract (address on [Deployments](page:reference/deployments#infrastructure)). **Never send more than 5 ETH in one
  transaction: the excess is lost.** The runbook gives the documented rate as 100 REACT per ETH.
- RPCs: `RPC_SEPOLIA`, `RPC_BASE_SEPOLIA`, `RPC_LASNA` (the older `SEPOLIA_RPC`-style names and the SDK's
  `WRACKLINE_RPC_*` are accepted; two names set to different URLs are refused).

## Which stack, which tool {#which}

| Stack | Deployed with | Contracts |
|---|---|---|
| Origins | `script/drive.sh deploy-origins` | `TestUSD` and `SettlementDesk` (Sepolia), `TestUSD` and `SagaDesk` (Base Sepolia) |
| Release (watch and gate) | Foundry scripts, in order: `DeployWatch.s.sol`, `DeployGate.s.sol`, `SetGate.s.sol` | `WracklineWatch` on Lasna, `WracklineGate` on Base Sepolia |
| Breaker (decision) | `script/deploy.sh breaker` | `GuardianController` (Sepolia), `BreakerWatch` (Lasna), `BreakerReceiver` and `FreezableVault` (Base Sepolia) |
| Breaker (detection) | `script/deploy.sh detection` | the demo `MetricEmitter` (Sepolia), `DetectionWatch` (Lasna), `BreakerReceiver` and `FreezableVault` (Base Sepolia) |
| Clearing | `script/deploy.sh clearing` | `ObligationLedger` and `SettlementVault` (Base Sepolia), `ClearingEngine` (Lasna), then `ledger.bindVault(vault)` |

[Deploy your own stack](page:build/deploy) covers `deploy.sh`: signing, options, the record it writes and how to resume.

## A release run, end to end {#release-run}

The runbook's sections, in order:

:::steps
1. **Setup and funding** (runbook 0 and 1). Keystore, RPCs, and ETH or REACT on each chain.
2. **Origins first** (2). `script/drive.sh deploy-origins` deploys TestUSD and `SettlementDesk` on Sepolia and TestUSD and `SagaDesk` on Base Sepolia, and records them in `deployments/origins.env`. `script/drive.sh status` must show four addresses with code. The watch's origins are immutable, so they must exist before it.
3. **The watch on Lasna** (3). `DeployWatch.s.sol` with `ORIGIN_MODE=real`. Until the gate is set it counts events as `skippedNoGate`.
4. **The gate on Base Sepolia** (4). `DeployGate.s.sol` with `CALLBACK_SENDER` set to the watch and `RECLAIM_DELAY` of at least 600. The callback sender and the proxy are immutable: read them back.
5. **Bind** (5). `SetGate.s.sol`, one-shot. Then `script/preflight.sh all`: every check passes and debt is 0.
6. **Commit before the event** (6). `script/drive.sh ids <label>` prints the obligation id and saga id your account gets for a label. `Commit.s.sol` with that key and, optionally, `REQUIRED_TOPIC0` for one outcome.
7. **Drive a real origin event** (7). `CREDITOR=0x… script/drive.sh settle <label> 2500000` emits `SettlementExecuted`; `script/drive.sh saga-open <label> 3000000` then `saga-end <label> recovered` (or `rolledback`) emits `SagaRecovered` or `SagaRolledBack`.
8. **Watch it travel** (8). `seen` rises on the watch; the callback carries the gate's `Proven` log.
9. **Release** (9). `Release.s.sol` (anyone may send it). The `Wracklined` receipt is in that transaction.
10. **Read it back** (10). `script/evidence.sh` must exit 0 and print `ORIGIN: REAL ORIGIN`.
11. **Reclaim** (11). On a commitment no event will match, after `reclaimAfter`, with `Reclaim.s.sol`.
:::

`script/campaign.py` automates steps 6 to 10 and appends every step to `deployments/campaign.jsonl`; that is how the
native runs were made.

If the callback does not arrive, work the runbook's troubleshooting list in order. Do not redeploy before the gate is set:
`setGate` is one-shot.

## Then watch it {#watch}

A reactive contract that owes REACT stops hearing events with no error (Run E). Fund the watch generously, then keep
reading it: [Monitoring](page:build/monitoring) covers `monitorAll`, `diagnoseWatch` and `script/preflight.sh health`.
To point the SDK, the MCP server or the API at your own addresses, see
[Bring your own deployment](page:build/sdk#own-deployment).
