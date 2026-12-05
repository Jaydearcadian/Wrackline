# Wrackline

A contract on one chain reacts to an event on another, in seconds, with no bot in between. Reactive Network does the watching.

> Something trips on Ethereum Sepolia. A reactive contract on Lasna sees it. One to two seconds after the origin block, a vault on Base Sepolia stops withdrawals.

**Track:** Every Second Counts (Reactive Omni Buildathon)
**Chains:** Reactive Lasna, Base Sepolia, Ethereum Sepolia. Testnet only.
**Site:** https://wrackline-rosy.vercel.app · **App:** [`/app/`](https://wrackline-rosy.vercel.app/app/) · **Docs:** [`/docs/`](https://wrackline-rosy.vercel.app/docs/)
**Demo video:** [`wrackline-demo.mp4`](https://github.com/Jaydearcadian/Wrackline/raw/demo-video/wrackline-demo.mp4) (1 min 45 s)
**npm:** [`@wrackline/sdk`](https://www.npmjs.com/package/@wrackline/sdk) · [`@wrackline/mcp`](https://www.npmjs.com/package/@wrackline/mcp) · [`@wrackline/api`](https://www.npmjs.com/package/@wrackline/api)

**The fastest way to judge this project needs no keys and no wallet.** Run the three commands below. They test the contracts, then re-read a recorded loop from the live chains and check every hop.

## Verify it in five minutes

```bash
git clone --recurse-submodules https://github.com/Jaydearcadian/Wrackline.git && cd Wrackline

forge test            # 278 tests, about 10 seconds, no network

# a payout that paid itself: the callback tx is also the release (auto-n1, one payment on Sepolia, no release call)
script/evidence.sh --origin-chain sepolia \
  --origin-tx   0x0ccb0cb9d8bf37041baafa6b570daa37cc340814800081a39430d5bb0bcc49a6 \
  --reactive-tx 0x0a03ac04e3971f8315093c8695a72382071cce75919476cb6995fab0d510ff30 \
  --dest-tx     0x15ecc48c8869622ed1d63c3659df61d114ac3d3e0f4b6caa9b0064c3885f3f8e \
  --release-tx  0x15ecc48c8869622ed1d63c3659df61d114ac3d3e0f4b6caa9b0064c3885f3f8e \
  --gate 0x4336d78a59D69e6C2E0A261c6442409A8422C78d --watch 0xfD20D96F36D6c7E3b1D2cf0d39F446aaB1bFFc50
                      # about 10 seconds. Reads the chains. "RESULT: every hop verified from chain state" and exit 0 mean it passed

script/preflight.sh all   # about 2 seconds. Read-only check of the live bindings
```

You need [Foundry](https://getfoundry.sh) (tested with 1.10.1), `bash`, `python3` and `timeout`. `evidence.sh` needs an RPC that serves archive state, and the public endpoints worked on 2026-12-05. Last checked on 2026-12-05: `forge test` gave 275 passed (278 with the gas measurements), 0 failed, 11 fork tests skipped; `evidence.sh` and `preflight.sh all` exited 0.

To see the live health of every component from your own code, with the published SDK:

```bash
npm i @wrackline/sdk viem
node --input-type=module -e 'import {createClients,monitorAll} from "@wrackline/sdk"; console.log((await monitorAll(createClients())).overall)'
# prints: ok
```

## The problem

Cross-chain things that must happen quickly usually depend on something that has to stay up: a bot that watches one chain and sends a transaction on another, a server that holds a key, or a relayer you trust. When it is late or down, a vault that should have frozen keeps paying out and a payout waits for a human. Wrackline moves the watching into reactive contracts, so the reaction is on-chain and automatic.

## How it works

```mermaid
graph LR
  O["Origin event<br/>Ethereum Sepolia or Base Sepolia"] --> W["Reactive contract<br/>Reactive Lasna<br/>subscribed, no signature"]
  W --> C["Callback through the proxy<br/>Base Sepolia<br/>sender checked"]
  C --> F["Freeze a vault"]
  C --> P["Record a proof,<br/>then release a payout"]
  C --> N["Settle a netting round"]
```

The one thing a person signs is the origin action. After that, in the freeze, nothing needs a signature.

| Job | What happens | Recorded origin block to callback block |
|---|---|---|
| **Freeze** | A guardian's decision, or a detector seeing a number over its limit, freezes a vault on another chain. Withdrawals then revert. Unfreezing is local and timelocked, so a stolen key can't undo it from afar. Any contract can opt in by inheriting `Guardable`. | 1 to 2 s |
| **Net** | People who owe each other register debts with collateral locked. When the round closes, the engine on Lasna works out the net positions and the vault settles only the differences: 240 tUSD of debts settled by moving 40. | 1 s |
| **Payout** | A sponsor locks money. The callback records the proof that the event happened and pays the recipient in the same transaction: nobody sends a release (up to four payouts per callback; `release` pays the rest). The proof is bound to the debtor, creditor, token and label, so a fake payment in the wrong token was proven and its release still reverted (`WrongKey`, on the earlier gate). If the event never comes, the sponsor reclaims after a deadline. | 1 to 2 s |

The time is the destination block's timestamp minus the origin block's timestamp, read from the chains, at 1 second resolution. It starts when the origin transaction is mined, so it leaves out the time to get that transaction into a block (an Ethereum Sepolia block takes about 12 s). Base Sepolia has 200 ms blocks, so every timer uses timestamps in seconds, not block counts.

## One full loop: a detector freezes a vault with no human decision

The run `detection-d2`, recorded on 2026-12-05. Every hop is read back from the chains.

1. **Origin.** The owner of a demo metric contract emits a withdrawal metric of 3,000,000 units, over the detector's cap of 1,000,000, on Ethereum Sepolia: [`0xb3b32fca…`](https://sepolia.etherscan.io/tx/0xb3b32fca61586e705134c0d0875c788f2236242184eb70eba610f50f8b0dcdb5).
2. **Reactive.** The detector on Lasna sees the event, finds it over the cap and trips: [`0x7634b9ab…`](https://lasna.reactscan.net/tx/0x7634b9ab729b4c0e7ab7302648876a10d1918ad3c701728d7c7f40e7ec5e069f).
3. **Callback.** The callback reaches Base Sepolia through the proxy and freezes the vault, 2 s after the origin block: [`0xb65107ee…`](https://sepolia.basescan.org/tx/0xb65107ee6b0e27d38b144d6463d0afc984e3a7be0d5ee6c40f1b27e2802e25eb).
4. **Control.** Before that, a metric of 500,000, under the cap, froze nothing. The detector stayed unlatched and the vault stayed open 75 s later: [`0x3eacfa0c…`](https://sepolia.etherscan.io/tx/0x3eacfa0c6a1e7dd9d7641bc36f3d7b6649cfff20a5520319dbab5d89a2f24647).

Other recorded loops: the public playground breaker (1 s), the netting epoch, and two payouts. All are in [`docs/EVIDENCE.md`](docs/EVIDENCE.md) with explorer links and the raw output of each check.

## The contracts on testnet

| Contract | Chain | Address |
|---|---|---|
| `SettlementDesk` (payout origin) | Ethereum Sepolia | `0x2e8Df9faa9Ba703fa63fCF055c53E36105718376` |
| `WracklineWatch` (payout, 1,000,000 callback gas) | Reactive Lasna | `0xfD20D96F36D6c7E3b1D2cf0d39F446aaB1bFFc50` |
| `WracklineGateAuto` (payout) | Base Sepolia | `0x4336d78a59D69e6C2E0A261c6442409A8422C78d` |
| `MetricEmitter` (detector origin) | Ethereum Sepolia | `0x4AF51cC98162507c5Af86Cd743027f62A07242Ad` |
| `DetectionWatch` | Reactive Lasna | `0xe5327f254394a0BDC40C3E29490387b3549A1Fc4` |
| `BreakerReceiver` / `FreezableVault` (detector) | Base Sepolia | `0x8Df786e15ce39a30B82bF032aA028B9D10941D42` / `0x290f531E4094Df1E888d2dC996dAcabB69DaEb6d` |
| `GuardianController` | Ethereum Sepolia | `0x82011457639FB52Ca248239F01EdAAe3DccF5693` |
| `BreakerWatch` | Reactive Lasna | `0xA5548e66c29Bc0A900fbb2EaAe6d18B5124cEdd6` |
| `BreakerReceiver` / `FreezableVault` (guardian) | Base Sepolia | `0x04584825dccA685a75878D50a8a6E456862d8d01` / `0xBB546d8626549c93977a046543596835fe311e31` |
| `PlaygroundTripper` | Ethereum Sepolia | `0x4c377C7fB8dfF1f9a0ADA54eD58C5FF251F6c09A` |
| `PlaygroundGuardian` | Base Sepolia | `0x71BCfe083D0A932B1536d6aeDb418a3533f802c7` |
| `ClearingEngine` | Reactive Lasna | `0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8` |
| `ObligationLedger` / `SettlementVault` | Base Sepolia | `0x1954AFBDAd9e39FE71B5d3E2A8C0fDDAFC8f4A0D` / `0xB431eA3223aeccd0DDbC8B526EFce2F5A4f2004E` |

The same table is in `DEPLOYMENTS` in [`packages/sdk/src/deployments.ts`](packages/sdk/src/deployments.ts) and in [`deployments/`](deployments/), which also holds the ledger of every recorded run (`campaign.jsonl`). Earlier sets are kept as `RETIRED_DEPLOYMENTS`; the gate and watch before the auto gate (`0x0194…d4183` and `0x1D78…382d`, whose recorded runs are in [`docs/EVIDENCE.md`](docs/EVIDENCE.md)) are `releaseV2`.

## What has actually run

| Evidence | Count | Where |
|---|---|---|
| Release runs, each verified hop by hop by `script/evidence.sh` | 11 | [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Freeze runs (guardian decisions, detection, the playground), plus a below-cap control | 4, plus the playground | [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Clearing epochs (240 netted to 40, 70 to 30, 60 to 50) | 3 | [`docs/CLEARING_DESIGN.md`](docs/CLEARING_DESIGN.md) |
| Attack transactions sent on-chain, all reverted with the expected error | 26 | [`docs/evidence/native/SUMMARY.md`](docs/evidence/native/SUMMARY.md) |
| Commitments reclaimed because the origin event never came | 3 | [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| A silent failure, found and fixed: an unfunded watch stopped receiving events | 1 | [`docs/EVIDENCE.md`](docs/EVIDENCE.md#run-e-the-silent-failure-an-unfunded-watch) |

Every claim maps to the test or command that checks it in [`docs/VERIFICATION.md`](docs/VERIFICATION.md).

## Use it

```bash
npm i @wrackline/sdk viem        # TypeScript SDK
npx -y @wrackline/mcp            # MCP server for AI agents, over stdio: 39 tools
npx -y @wrackline/api            # HTTP API on 127.0.0.1:8787, OpenAPI document, writes off by default
```

None of them holds a key: every write comes back as an unsigned transaction for your own wallet. The web app ([`/app/`](https://wrackline-rosy.vercel.app/app/)) lets you connect a wallet, create a payout, trip the public playground breaker and watch each hop land. Each step says who acts: you sign, the payer signs, automatic, or one click.

## Install and run from source

```bash
forge build && forge test                    # 259 offline tests, no network
npm install && npm test                      # SDK, MCP, API, skill and web app tests, no network
script/preflight.sh origins                  # read-only check of the origins and the Reactive infrastructure

# Fork tests against live chains (they skip themselves when these are unset)
LASNA_RPC=https://lasna-rpc.rnk.dev/ BASE_SEPOLIA_RPC=https://sepolia.base.org forge test --match-path "test/fork/*"
```

Node 22.12+ builds and tests the packages (the published packages run on Node 20+). To drive the origins and send your own events you need testnet funds and a Foundry keystore (`script/drive.sh`, with `PASSWORD_FILE` pointing outside the repo). A full live run is in [`docs/RUNBOOK.md`](docs/RUNBOOK.md).

## Layout

```
src/WracklineWatch.sol    reactive contract (Lasna): subscribes, filters, requests callbacks
src/WracklineGate.sol     destination contract (Base Sepolia): escrow, proof, release, receipt, reclaim
src/origins/              SettlementDesk, SagaDesk, TestUSD: Wrackline's own demo origins
src/breaker/              GuardianController, BreakerWatch, DetectionWatch, BreakerReceiver, Guardable
src/clearing/             ObligationLedger, ClearingEngine, SettlementVault, ClearingMath
src/harness/              WracklineEmitter (MOCK origin) and MetricEmitter (demo metric for the detector)
script/                   Foundry scripts, drive.sh, deploy.sh, preflight.sh, evidence.sh, campaign.py
packages/                 sdk, mcp (MCP server), api (HTTP API and OpenAPI document)
skills/wrackline          agent skill (SKILL.md)
apps/web                  web app
deployments/              current addresses (*.env) and the run ledger; no keys
test/                     unit, end-to-end, native-origin, fork, invariant and gas tests
docs/                     the documents below; docs/evidence/ holds the raw run outputs; docs/moodboard/ is the site
```

## Documentation

| Read | If you want |
|---|---|
| [`docs/CONCEPT.md`](docs/CONCEPT.md) | the one-page version |
| [`docs/WHITEPAPER.md`](docs/WHITEPAPER.md) | problem, mechanism, threat model, limits |
| [`docs/SPEC.md`](docs/SPEC.md) | interfaces, invariants, state, errors |
| [`docs/BREAKER.md`](docs/BREAKER.md) | the cross-chain circuit breaker and detection |
| [`docs/CLEARING_DESIGN.md`](docs/CLEARING_DESIGN.md) | reactive multilateral clearing |
| [`docs/ORIGINS.md`](docs/ORIGINS.md) | the origin desks, their events and id derivations |
| [`docs/EVIDENCE.md`](docs/EVIDENCE.md) | every live run, with hashes, explorer links and raw outputs |
| [`docs/VERIFICATION.md`](docs/VERIFICATION.md) | each claim mapped to the test or command that checks it |
| [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | deploy and run a live release end to end |
| [`docs/DEVELOPERS.md`](docs/DEVELOPERS.md) | the SDK, MCP server, HTTP API, skill, deploy script and web app |
| [`docs/AUDIT.md`](docs/AUDIT.md) | the internal security review and the status of each finding |
| [`docs/DEVIATIONS.md`](docs/DEVIATIONS.md) | where this build departs from the planning notes, and why |
| [`docs/SUBMISSION.md`](docs/SUBMISSION.md) | the buildathon submission: addresses, full loops, text |
| [`docs/README_FULL.md`](docs/README_FULL.md) | the full earlier README, with the whole status table |

## What is not shown

- **Testnet only and unaudited.** The security review is internal, not independent. Do not use it with real funds.
- **One operator.** The origin contracts (`SettlementDesk`, `SagaDesk`, the metric emitter) are Wrackline's own demos, deployed and driven by one operator. They are not independent systems.
- **The gate trusts Reactive's log delivery.** It does not verify the origin event itself.
- **The automatic payout is bounded.** One callback pays at most four commitments and stops if gas runs low. A commitment it did not reach stays Funded, and anyone can pay it with one `release` transaction.
- **The timing leaves out inclusion.** Origin block to callback block, as above, not the time from a user pressing send.
- **A mock origin exists** (`WracklineEmitter`) as a labelled test harness. The evidence tool prints a `MOCK` notice if it is used.

## About the red CI mark

The GitHub Actions runs on this repository show a failure. No step ran: GitHub did not start the jobs, and its message is "The job was not started because your account is locked due to a billing issue." That is an account setting, not something in this repository, and it has not been cleared. The same checks were run locally on 2026-12-05: `forge test` (259 passed), `npx vitest run` (349 passed, 44 live tests skipped), the web app tests (141 passed), and the browser checks of the site (192 page loads, 0 accessibility violations).

## Built with

Solidity and Foundry, Reactive Network's `reactive-lib`, TypeScript, viem, React, Vite, wagmi, RainbowKit, Hono, the Model Context Protocol SDK and Vitest. Planning began on 2026-11-28 and the first live runs were on 2026-12-03, inside the buildathon window. An AI coding agent (Kiro) wrote much of the code and the documents under the author's direction.

## Licence

MIT. See [`LICENSE`](LICENSE).
