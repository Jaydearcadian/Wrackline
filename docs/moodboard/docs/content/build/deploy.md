---
title: Deploy your own stack
kicker: Build
description: script/deploy.sh deploys a breaker, detection or clearing stack and reads every binding back. The release stack is deployed with Foundry scripts.
sources: script/deploy.sh, docs/DEVELOPERS.md, docs/RUNBOOK.md
---

```bash
cp .env.example .env          # RPCs and options. Never a private key: sign with a Foundry keystore
script/deploy.sh breaker      # GuardianController (Sepolia), BreakerWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
script/deploy.sh detection    # MetricEmitter (Sepolia, demo), DetectionWatch (Lasna), BreakerReceiver + FreezableVault (Base Sepolia)
script/deploy.sh clearing     # ObligationLedger + SettlementVault (Base Sepolia), ClearingEngine (Lasna), then ledger.bindVault(vault)
```

All three paths were run against the live testnets on 2026-12-04 into a scratch directory. Those test stacks are not
the recorded deployments. Every option is at the top of [`script/deploy.sh`](src:script/deploy.sh) and in `.env.example`.

## Signing {#signing}

- `ACCOUNT=<keystore> PASSWORD_FILE=<file>`: a Foundry keystore (`cast wallet import …`). Recommended.
  `PASSWORD_FILE` must be outside the repository with mode 600 or 400.
- `LOCAL_ANVIL=1`: anvil's well-known dev key, for a local anvil only. Before anything is signed, every RPC must be
  exactly `http://127.0.0.1`, `http://localhost` or `http://[::1]` (optional port and trailing `/`, nothing else), must
  answer with an `anvil/` client version, and must be on chain id 31337 or `LOCAL_ANVIL_CHAIN_ID`. Start a fork with
  `anvil --fork-url <url> --chain-id 31337`.
- A raw private key is never accepted.

## What it checks {#checks}

Before signing, every parameter is checked against the constructors' bounds:

| Parameter | Default | Allowed |
|---|---|---|
| `UNFREEZE_DELAY` (breaker, detection) | 3600 s | 600 s to 30 days |
| `SETTLEMENT_TIMEOUT` (clearing) | 3600 s | 600 s to 30 days |
| `MAX_PARTICIPANTS` (clearing: ledger and engine) | 8 | 2 to 8 |
| `MAX_OBLIGATIONS` (clearing) | 16 | 1 to 32 |
| `MIN_AMOUNT` (clearing) | 1 | 1 to 2^128 − 1 |
| `CALLBACK_GAS` (clearing) | 600,000 | at least 600,000 |
| `PER_EVENT_CAP` / `CUMULATIVE_CAP` / `WINDOW_SECONDS` (detection) | 1,000,000 / 0 / 0 | window at most 31,536,000 s with a cumulative cap |

After each deploy it reads every immutable back from the chain and stops at the first mismatch: destinations, the
unfreeze delay, no pending owner or guardian handover, the watch active, the demo metric emitter's `OWNER()`, vault scope
and token, the detector's topic and rule, the ledger's token, deployer and limits, the engine's chain ids, callback gas
and participant cap, the settlement vault's proxy, token, ledger and timeout, `vault.TOKEN() == ledger.TOKEN()`,
`ledger.vault()` after the bind, and the funding.

## The deploy cycles it resolves {#cycles}

- **Breaker and detection:** the watch is deployed first, the receiver trusts it as an immutable, then
  `watch.setDestinations([...])` is called once.
- **Clearing:** the engine's vault is immutable, so the vault's address is predicted from the deployer's Base Sepolia
  nonce. The ledger is bound with the one-shot `bindVault` **after** the vault deploy, so the bind doesn't use the
  predicted nonce. Until it lands, every `register` reverts `VaultNotBound`.

## The record, and resuming {#record}

- Addresses and transaction hashes go to `deployments/<stack>.env` (no keys). Nothing is truncated at start: the record is
  built in `<stack>.env.partial`, each write a temp file and a rename, and renamed to `<stack>.env` only after every
  read-back has passed.
- An existing record is refused unless `FORCE=1`.
- If a run fails part-way, it lists what it already deployed and funded. Re-run with `RESUME=1`: each recorded component
  is read back with the same parameters and reused, not redeployed. A changed parameter, deployer or chain refuses the
  resume.
- Transactions are sent with `--async`, so the hash is printed before the receipt wait. Exit status: 0 recorded,
  1 failed check or transaction, 2 usage or setup error, **3 sent but outcome unknown** (check that hash before resuming).

It runs on bash 3.2 (stock macOS), with `gtimeout` or perl for timeouts and `shasum` for hashes.
`test/scripts/test-script-guards.sh` exercises it offline with `cast` and `forge` stubbed.

## The release stack {#release-stack}

`deploy.sh` doesn't deploy the watch and gate. Use the Foundry scripts, in this order, as in
[Run it yourself](page:get-started/run-it-yourself#release-run):

| Script | Chain | Does |
|---|---|---|
| `script/drive.sh deploy-origins` (or `DeployOrigins.s.sol`) | Sepolia, Base Sepolia | `TestUSD` and `SettlementDesk` on Sepolia, `TestUSD` and `SagaDesk` on Base Sepolia. First: the watch's origins are immutable |
| `DeployWatch.s.sol` | Lasna | `WracklineWatch` with `ORIGIN_MODE=real` (or `mock` for a separate mock run; `both` no longer exists) |
| `DeployGate.s.sol` | Base Sepolia | `WracklineGate` with `CALLBACK_SENDER=<watch>` and `RECLAIM_DELAY` of at least 600 |
| `SetGate.s.sol` | Lasna | `watch.setGate(gate)`, once |
| `Commit.s.sol` | Base Sepolia | A commitment. Needs `TOKEN`, takes `REQUIRED_TOPIC0`, and adds a 120 s `RECLAIM_MARGIN` |
| `Release.s.sol` | Base Sepolia | `release(COMMITMENT_ID, EVENT_ID)`, after checking the commitment and the proof |
| `Reclaim.s.sol` | Base Sepolia | The sponsor's reclaim, after `reclaimAfter` |

## After deploying {#after}

Fund the watch or engine generously: a reactive contract that owes REACT goes silent with no error. Then check it:

```bash
BREAKER_WATCH=<watch> RECEIVER=<receiver> CONTROLLER=<controller> script/preflight.sh breaker
LEDGER=<ledger> VAULT=<vault> ENGINE=<engine> script/preflight.sh clearing
```

and point the tools at it: `defineDeployment` in the SDK, `WRACKLINE_DEPLOYMENTS_FILE` for the MCP server and the API
([Bring your own deployment](page:build/sdk#own-deployment)). Then watch it: [Monitoring](page:build/monitoring).
