# Wrackline

Wrackline is an application layer on Reactive Network. It does three things with events on one chain: it **releases**
a pre-funded payout on another chain, it **freezes** contracts on other chains, and it **nets** obligations so only the
difference moves. It was built for the Reactive Omni Buildathon and runs on testnets only.

**Try it:** [site](https://wrackline-rosy.vercel.app/landing/) · [app](https://wrackline-rosy.vercel.app/app/) · [docs](https://wrackline-rosy.vercel.app/docs/). Test tokens only.

```
 ORIGIN CHAIN                       REACTIVE LASNA (5318007)             DESTINATION: BASE SEPOLIA (84532)
 ------------                       ------------------------             ---------------------------------
 SettlementDesk.SettlementExecuted  WracklineWatch.react()          -->  WracklineGate.route()
   (Ethereum Sepolia)          -->  counts it (Seen), filters dust,      checks the callback proxy and the watch,
 SagaDesk.SagaRecovered             requests a callback                  records a proof (Proven)
 SagaDesk.SagaRolledBack                                                 then anyone: WracklineGate.release()
   (Base Sepolia)                                                        pays a matching funded commitment and
                                                                         emits Wracklined (the receipt)
```

## What Reactive provides, and what Wrackline adds

Reactive Network provides the subscriptions, the reactive contracts that run on Lasna, and the authenticated callbacks
delivered to the destination chain through a callback proxy.

Wrackline adds:

- **Release against a recorded proof.** A sponsor escrows a payout in the gate against an origin event key, optionally
  for one outcome only. A callback records a proof; a separate `release` pays the beneficiary. Once a proof that would
  release a commitment is on the gate, the sponsor can no longer reclaim it (`ReleasableByProof`).
- **Freeze on several chains from one decision or detection.** A guardian's `trip` on Sepolia, or a detector's rule
  breach, freezes guarded contracts on other chains. Unfreezing is local and timelocked; no callback can unfreeze.
- **Netting with collateral locked at registration.** Debtors deposit before they register, the amount is locked, an
  engine on Lasna nets the epoch, and the vault moves only the net.
- **Catching the silent out-of-REACT failure.** A reactive contract that owes REACT stops receiving events with no error.
  Wrackline's preflight, monitor and diagnose tools read its debt and counters so the failure is visible.

The origins are Wrackline's own demo contracts: `SettlementDesk` on Ethereum Sepolia, `SagaDesk` on Base Sepolia, and
`TestUSD` on both ([`docs/ORIGINS.md`](docs/ORIGINS.md)).

## What it does not do

Every point below is also enforced in code or tests.

- **ROUTED is not SETTLED.** The gate moves a payout. It does not prove an obligation is economically complete.
- **It cannot see an event that never happens.** The reactive primitive has no absence trigger. If the event never
  comes, the sponsor reclaims after a delay.
- **A watch that owes REACT goes silent.** Observed live (Run E): with 0 REACT the first event still arrived, the watch
  then owed 0.0188 REACT, and every later event was lost without an error. Funding restores delivery for new events
  only. Missed events are not replayed.
- **It cannot confirm its own callback was delivered.** Reactive Network has no acknowledgement. The gate's `Proven`
  event is the only proof that the callback landed. `WracklineWatch.requested` means "requested", not "delivered".
- **Commit before the event.** A proof releases only commitments funded before it was recorded.
- **Leave time for delivery before `reclaimAfter`.** Until the proof lands, the sponsor can reclaim from `reclaimAfter`,
  even if the origin event has already happened.
- **The payout is not the origin amount.** The gate pays the committed amount in the committed token. In the current
  runs each settlement reported 2.5 tUSD and each payout was 1 tUSD.

## Status

| Area | State | Evidence |
|---|---|---|
| Contracts | 259 offline Foundry tests pass; 11 fork tests skip without an RPC | `forge test` |
| Origins | Wrackline's own `SettlementDesk`, `SagaDesk` and `TestUSD`, deployed 2026-12-05 | [`docs/ORIGINS.md`](docs/ORIGINS.md) |
| Live deployment | Every stack redeployed on 2026-12-05 on the native origins. Addresses: `DEPLOYMENTS` in `packages/sdk/src/deployments.ts` and `deployments/*.env`. Earlier sets: `RETIRED_DEPLOYMENTS` (`postAudit` 2026-12-04, `preAudit` 2026-12-03) | `script/preflight.sh all` |
| Release, live | 6 settlement runs, 6 saga runs, 1 reclaim-refused run and 1 fake-settlement run (audit O-01: a settlement in a junk token to another account was proven and still refused with `WrongKey`), each verified end to end by `script/evidence.sh`. The latest runs are on release stack v2. Origin block to destination block: median 1 to 2 s, max 2 s | [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Reclaim, live | 3 commitments whose origin event never came were reclaimed by the sponsor | [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |
| Attacks, live | 26 attack transactions sent on-chain; all reverted with the expected error (`NotFunded`, `WrongOutcome`, `WrongKey`, `ReleasableByProof`, `NotGuardian`, `Frozen`, `NotOwner`, `CoolingDown`, `InsufficientBalance`, `AmountTooLarge`) | [`docs/evidence/native/SUMMARY.md`](docs/evidence/native/SUMMARY.md) |
| Freeze, live | Two guardian decisions on Sepolia froze a vault on Base Sepolia (1 s and 2 s); each was lifted by the local, timelocked unfreeze. Two metric events over the cap tripped the detector, which froze another vault (2 s each). A metric under the cap, sent as a control, froze nothing. A public playground breaker lets anyone trip it and lift it again; a visitor's run froze its vault 1 s after the trip block | [`docs/BREAKER.md`](docs/BREAKER.md) |
| Net, live | 3 clearing epochs: 240 gross netted to 40 moved, 70 to 30, 60 to 50 | [`docs/CLEARING_DESIGN.md`](docs/CLEARING_DESIGN.md) |
| Silent failure, live | Run E (2026-12-03, pre-audit contracts): a watch in debt stopped receiving events; funding fixed it going forward only | [`docs/EVIDENCE.md`](docs/EVIDENCE.md#run-e-the-silent-failure-an-unfunded-watch) |
| Developer tools | SDK (`wrackline`, `settlement`, `saga`, `breaker`, `clearing`, `monitorAll`), MCP server (39 tools plus 1 opt-in write, including a TestUSD faucet, the origin writes and the playground breaker), HTTP API (42 paths, OpenAPI), agent skill, `script/deploy.sh`. None signs or holds a key. The write path only broadcasts transactions you signed and is off by default. 350 TypeScript tests pass | [`docs/DEVELOPERS.md`](docs/DEVELOPERS.md) |
| Web app | Static site (`apps/web`), task-first: get set up (free tUSD on both chains), create a payout and play the other side (settle the bill or end the job) with a live timeline, try the playground breaker, add a debt for netting. RainbowKit and wagmi 2, Coinbase Smart Wallet or any browser wallet. Writes go through the visitor's wallet after an in-browser simulation and a plain-words review. 139 web tests and a 36-check browser smoke pass | [`apps/web/README.md`](apps/web/README.md) |
| Security review | Internal only, not an independent audit. Findings C-01 to C-16 and R-01 are fixed. The origins review (2026-12-05) found O-01 (a settlement's id did not bind its creditor or token); it is fixed and redeployed as release stack v2 | [`docs/AUDIT.md`](docs/AUDIT.md) |
| Independence | None. One operator controls Wrackline, the origins, the guardian and every clearing participant | [`docs/EVIDENCE.md`](docs/EVIDENCE.md) |

## About the red CI mark

The GitHub Actions runs on this repository show a failure. No step ran. GitHub did not start the job, and its message
is: "The job was not started because your account is locked due to a billing issue." That is an account setting, not
something in this repository, and it has not been cleared.

The workflow's checks were run locally instead. On 2026-12-05, on the merged `main` content:

- `forge test`: 259 passed, 0 failed, 11 fork tests skipped (no RPC set)
- `npx vitest run` (SDK, MCP, API, skill): 349 passed, 44 live tests skipped
- web app tests: 141 passed, 5 skipped
- design tokens check: 51 tokens in sync, no colour literals outside the token blocks
- site check (`.kiro/skills/wrackline-web-build/scripts/verify-theme.mjs`): 192 page loads, 0 accessibility
  violations, 0 overflow, 0 errors
- every link reachable from the landing page resolves (47 pages)

Re-run them with the commands in [Quick start](#quick-start).

## Quick start

```bash
git clone --recurse-submodules https://github.com/Jaydearcadian/Wrackline.git && cd Wrackline
forge build && forge test                    # 259 offline tests, no network
npm install && npm test                      # SDK, MCP, API, skill and web app tests, no network
script/preflight.sh origins                  # read-only check of the origins and the Reactive infrastructure

# Drive the origins (signs with a Foundry keystore; testnet funds needed)
export PASSWORD_FILE=/path/outside/the/repo
script/drive.sh status
script/drive.sh ids my-label
CREDITOR=0x... script/drive.sh settle my-label

# Fork tests against live chains (they skip themselves when these are unset)
LASNA_RPC=https://lasna-rpc.rnk.dev/ BASE_SEPOLIA_RPC=https://sepolia.base.org forge test --match-path "test/fork/*"
```

Requires Foundry (tested with 1.10.1), Node 22.12+ to build and test (the published packages run on Node 20+), `bash`,
`python3` and `timeout` (coreutils). A full live run is in [`docs/RUNBOOK.md`](docs/RUNBOOK.md).

## Layout

```
src/WracklineWatch.sol    reactive contract (Lasna): subscribes, filters, requests callbacks
src/WracklineGate.sol     destination contract (Base Sepolia): escrow, proof, release, receipt, reclaim
src/origins/              SettlementDesk, SagaDesk, TestUSD: Wrackline's own demo origins
src/breaker/              GuardianController, BreakerWatch, DetectionWatch, BreakerReceiver, Guardable
src/clearing/             ObligationLedger, ClearingEngine, SettlementVault, ClearingMath
src/harness/              WracklineEmitter (MOCK origin) and MetricEmitter (demo metric for the detector)
src/libraries/            OriginEvents: event identities, each re-derived by tests
script/                   Foundry scripts, drive.sh, deploy.sh, preflight.sh, evidence.sh, campaign.py
packages/sdk              TypeScript SDK
packages/mcp              MCP server over the SDK
packages/api              HTTP API and OpenAPI document
skills/wrackline          agent skill (SKILL.md)
apps/web                  web app
deployments/              current addresses (*.env) and the run ledger (campaign.jsonl); no keys
*-deploy/                 pre-audit deploy records
test/                     unit, end-to-end, native-origin, fork, invariant and gas tests
docs/                     the documents below; docs/evidence/ holds the raw run outputs
```

## Documents

| Read | If you want |
|---|---|
| [`docs/CONCEPT.md`](docs/CONCEPT.md) | the one-page version |
| [`docs/WHITEPAPER.md`](docs/WHITEPAPER.md) | problem, mechanism, threat model, limits |
| [`docs/SPEC.md`](docs/SPEC.md) | interfaces, invariants, state, errors |
| [`docs/ORIGINS.md`](docs/ORIGINS.md) | the origin desks, their events and id derivations |
| [`docs/EVIDENCE.md`](docs/EVIDENCE.md) | every live run, with hashes, explorer links and raw outputs |
| [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | deploy and run a live release end to end |
| [`docs/BREAKER.md`](docs/BREAKER.md) | the cross-chain circuit breaker and detection |
| [`docs/CLEARING_DESIGN.md`](docs/CLEARING_DESIGN.md) | reactive multilateral clearing |
| [`docs/DEVELOPERS.md`](docs/DEVELOPERS.md) | the SDK, MCP server, HTTP API, skill, deploy script and web app |
| [`docs/VERIFICATION.md`](docs/VERIFICATION.md) | each claim mapped to the test or command that checks it |
| [`docs/AUDIT.md`](docs/AUDIT.md) | the internal security review and the status of each finding |
| [`docs/DEVIATIONS.md`](docs/DEVIATIONS.md) | where this build departs from the planning notes, and why |

## Licence

MIT.
