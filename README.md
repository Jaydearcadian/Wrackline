# Wrackline

Wrackline releases a pre-funded payout on one chain when a specific event is proven on another, with no keeper bot and
no operator in the loop. It is built on Reactive Network (Omni) for the Reactive Omni Buildathon.

```
 ORIGIN CHAIN                    REACTIVE LASNA (5318007)              DESTINATION: BASE SEPOLIA (84532)
 ------------                    ------------------------              ---------------------------------
 Cleara SettlementExecuted  -->  WracklineWatch.react()           -->  WracklineGate.route()
 Talos  SagaRecovered            counts it (Seen), filters dust,       checks callback proxy + watch,
 Talos  SagaRolledBack           requests a callback                   records a proof (Proven)
 (or a mock emitter, in its                                        then anyone: WracklineGate.release()
  own watch and gate)                                                  pays a matching funded commitment,
                                                                       emits Wracklined (the receipt)
```

A sponsor first locks funds in the gate against an origin event key, optionally for one outcome only (for example Talos
`SagaRecovered` but not `SagaRolledBack`). The commitment id is bound to the sponsor. When the event is delivered, the
gate records a proof; anyone then releases a commitment funded before that proof, which pays the beneficiary and emits
`Wracklined`. If the event never happens, the sponsor reclaims after a delay.

The same reactive stack (watch an event on one chain, act on another through an authenticated callback) is used three
ways, each run live on testnet:

| Use | What happens | Docs |
|---|---|---|
| **Release** | A proven origin event releases a pre-funded payout | this page, `docs/SPEC.md` |
| **Freeze** | A guardian's decision on Sepolia, or a detector's rule breach, freezes guarded contracts on Base Sepolia | `docs/BREAKER.md` |
| **Net** | Obligations registered on a ledger are netted on Lasna, and only the net moves | `docs/CLEARING_DESIGN.md` |

## What it does not do

Read this before anything else. Every claim below is also enforced in code or tests.

- **ROUTED is not SETTLED.** The gate moves a payout. It does not prove an obligation is economically complete.
- **It cannot see an event that never happens.** The reactive primitive has no absence trigger. Recovery for a missing
  event is the sponsor's `reclaim`, after a delay, never the network's.
- **A watch that owes money goes silent.** Observed live: with 0 REACT the first event still arrived, then the watch owed 0.0188 REACT and every later event was lost without any error. Funding restores delivery for *new* events only. Missed events are not replayed.
- **It cannot confirm its own callback was delivered.** Reactive Network has no acknowledgement. The gate's `Proven` event
  on the destination chain is the only proof that the callback landed, and it moves no money: a separate `release`
  transaction pays and emits `Wracklined`. `WracklineWatch.requested` means "requested", not "delivered".
- **Commit before the event.** A proof releases only commitments funded before it was recorded. A proof recorded before
  the commit can never release it.
- **Leave time for delivery before `reclaimAfter`.** Once a proof that would release a commitment is on the gate, the
  sponsor can no longer reclaim it (`ReleasableByProof`, audit R-01). Until that proof lands, from `reclaimAfter` the
  sponsor can still reclaim a funded commitment, even if the origin event has already happened.
- **The payout is not the origin amount.** The origin reports its own units (Cleara's mock token has 18 decimals,
  Talos' has 6). The gate pays the committed amount in the committed token.

## Status, stated plainly

| Area | State | Evidence |
|---|---|---|
| Contracts | Written and compiled. 164 offline tests pass, 175 with the fork suites | `forge test` |
| Origin event identities | Read back from deployed bytecode, and from logs the real contracts emit | `script/preflight.sh origins`, `test/RealOrigins.t.sol` |
| Live deployment | **Done** on Sepolia, Base Sepolia and Lasna. Every Wrackline contract was redeployed with the audit fixes on 2026-12-04: addresses in `packages/sdk/src/deployments.ts` (`DEPLOYMENTS`) and `deployments/*.env`. The pre-audit addresses of the runs below are in `docs/EVIDENCE.md` and `PRE_AUDIT_DEPLOYMENTS` | `script/preflight.sh all` (19 checks) |
| **Live end to end, real Cleara** | **Done** (pre-audit deployment). A settlement through Cleara's own adapter released a payout via the real Reactive network | `docs/evidence/run-1-cleara.txt` |
| **Live end to end, real Talos** | **Done** (pre-audit deployment). A full Talos recovery released a payout | `docs/evidence/run-2-talos.txt` |
| Reclaim path live | **Done** (pre-audit deployment). A commitment no event could match was reclaimed by the sponsor after the delay | `docs/EVIDENCE.md` Run D |
| Failure demonstration (unfunded watch) | **Done** (pre-audit deployment; that stack is not in `DEPLOYMENTS` any more). A watch in debt silently stopped receiving events. Funding fixed it going forward only, and the stranded commitment was reclaimed | `docs/EVIDENCE.md` Run E |
| Cross-chain circuit breaker | **Built and run live** (pre-audit deployment). A decision on Sepolia froze a vault on Base Sepolia in under 15s, then a local timelocked unfreeze lifted it. 42 tests | `docs/BREAKER.md`, `docs/EVIDENCE.md` Run G |
| Breaker with automatic detection | **Built and run live** (pre-audit deployment). A metric event over the per-event cap on Sepolia tripped the detector on Lasna, which froze a vault on Base Sepolia. That pre-audit detector was left latched and its vault frozen | `docs/BREAKER.md`, `docs/EVIDENCE.md` Run H |
| Reactive clearing | **Built and run live** (pre-audit deployment). A 3-party ring owing 240 gross was netted on Lasna and the vault moved 40 | `docs/CLEARING_DESIGN.md`, `docs/EVIDENCE.md` Run I |
| Developer tools | **Built and tested for all three uses.** SDK slices (`wrackline`, `breaker`, `clearing`, `monitorAll`), MCP server (32 tools, plus 1 opt-in write), HTTP API with OpenAPI (35 paths), agent skill, `script/deploy.sh` for your own breaker, detection or clearing stack, `.env.example`. None signs or holds a key. The write path broadcasts only transactions you already signed, is off by default, and was exercised live (`docs/EVIDENCE.md` Run F) | `docs/DEVELOPERS.md`, `npm test` |
| Web app and monitoring board | **Built and tested.** Static site (`apps/web`): a board that reads every component every 30 s, and read/write pages for release, freeze and net. Writes go through the visitor's own wallet after an in-browser simulation. Tested in jsdom and in headless Chromium against the live testnets, with a fake wallet; no transaction has been sent from the app itself yet | `docs/DEVELOPERS.md#web-app-appsweb` |
| Security review | **Internal only, not an independent audit.** The contract findings (C-01 to C-16) and the review finding R-01 are fixed in `src/`, the SDK, MCP, API, web app and scripts follow the new contracts (`docs/audit/CONTRACT_CHANGES.md`), and every Wrackline contract was redeployed on 2026-12-04. The live runs listed above were made on the pre-audit contracts | `docs/AUDIT.md`, `docs/audit/CONTRACT_CHANGES.md` |
| Independence of the origins | **None.** One operator controls Wrackline, Cleara and Talos | `docs/EVIDENCE.md` |

"Real origin" here means the owner's unmodified Cleara and Talos code, freshly deployed for this buildathon. It is not
the earlier deployments, and it is not a third party's system. Nothing in this repository claims a live result that was
not read back from a chain.

## About the red CI mark

The GitHub Actions run on this repository shows a failure. **No test failed. No step ran.** GitHub did not start the job,
and its message was: "The job was not started because your account is locked due to a billing issue." The owner reports
that this is a problem on GitHub's side with the account, not a billing problem. It is outside this repository's control
and is not fixed by anything in the code.

The workflow's checks were run locally instead, from a fresh clone with submodules at commit `6f7b798`: `forge fmt --check`
clean, `origins/build.sh` builds all four vendored contracts, and `forge test` gives 94 passed, 0 failed, with 11
live-chain fork tests skipped because no RPC was configured. With the fork RPCs set, all 105 passed.

## Quick start

```bash
git clone --recurse-submodules https://github.com/Jaydearcadian/Wrackline.git && cd Wrackline
forge build
origins/build.sh                             # build the vendored Cleara and Talos contracts
npm install && npm test                      # 223 TypeScript tests (SDK, MCP, API, skill) + 41 web app tests, no network
forge test                                   # 172 offline tests, deterministic, no network
npm run build -w @wrackline/web              # the web app, as a static site in apps/web/dist
script/preflight.sh origins                  # live read-only check of both origins and Reactive infrastructure

# Optional: run against live chains (fork tests skip themselves when these are unset)
LASNA_RPC=https://lasna-rpc.rnk.dev/ BASE_SEPOLIA_RPC=https://sepolia.base.org forge test --match-path "test/fork/*"
```

Requires Foundry (tested with 1.10.1), Node 22.12+ to build and test this repository (vitest 5; the published packages run on Node 20+), `bash`, `python3` and `timeout` (coreutils).

## Layout

```
src/WracklineWatch.sol      reactive contract (Lasna): subscribes, filters, requests callbacks
src/WracklineGate.sol       destination contract (Base Sepolia): escrow, authenticated release, receipt, reclaim
src/harness/                WracklineEmitter (MOCK Cleara-shaped origin) and MetricEmitter (demo metric for the detector)
src/libraries/              OriginEvents: event identities, each re-derived by tests
script/                     deploy, commit, emit, reclaim, preflight.sh, evidence.sh, deploy.sh (breaker|detection|clearing)
origins/                    the owner's Cleara and Talos contracts, vendored unmodified, plus the deploy/drive script
packages/sdk                TypeScript SDK: wrackline, breaker, clearing, talos, cleara settlement; diagnose, verify, monitorAll
packages/mcp                MCP server over the SDK. Read, prepare and simulate tools, plus one opt-in write tool that broadcasts only transactions you signed
packages/api                HTTP/REST API and OpenAPI document. Reads, prepare, simulate, and an opt-in write that broadcasts only transactions you signed
skills/wrackline            agent skill (SKILL.md)
apps/web                    web app: monitoring board plus read/write pages; writes through the visitor's own wallet
src/breaker                 cross-chain circuit breaker: GuardianController, BreakerWatch, DetectionWatch, BreakerReceiver, Guardable
src/clearing                reactive clearing: ObligationLedger, ClearingEngine, SettlementVault, ClearingMath
deployments/, *-deploy/     addresses and hashes written by the deploy scripts (no keys)
test/                       unit, end-to-end, real-origin, fork, invariants, gas budget
docs/                       WHITEPAPER, CONCEPT, PRODUCT, SPEC, ORIGINS, BUILD_PLAN, VERIFICATION, EVIDENCE,
                            RUNBOOK, SUBMISSION, DEVIATIONS
```

## Documents

| Read | If you want |
|---|---|
| [`docs/CONCEPT.md`](docs/CONCEPT.md) | the one-page version |
| [`docs/WHITEPAPER.md`](docs/WHITEPAPER.md) | problem, mechanism, threat model, limits |
| [`docs/SPEC.md`](docs/SPEC.md) | interfaces, invariants, state, errors |
| [`docs/ORIGINS.md`](docs/ORIGINS.md) | what was verified on-chain about Cleara and Talos, and what was not |
| [`docs/VERIFICATION.md`](docs/VERIFICATION.md) | every claim mapped to the test or command that checks it |
| [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | deploy and run a live end-to-end, step by step |
| [`docs/BREAKER.md`](docs/BREAKER.md) | cross-chain circuit breaker: a decision or a detection on one chain freezes contracts on another. Built and run live (Runs G and H) |
| [`docs/CLEARING_DESIGN.md`](docs/CLEARING_DESIGN.md) | reactive multilateral clearing, designed on Reactive Network. Built and run live (Run I) |
| [`docs/DEVELOPERS.md`](docs/DEVELOPERS.md) | the SDK, MCP server, HTTP API, agent skill, deploy script and web app, with runnable examples |
| [`docs/EVIDENCE.md`](docs/EVIDENCE.md) | the live runs, with every hash and the unedited tool output |
| [`docs/AUDIT.md`](docs/AUDIT.md) | the internal security review: every finding and whether it is fixed |
| [`docs/DEVIATIONS.md`](docs/DEVIATIONS.md) | where this build departs from the earlier planning notes, and why |

## Licence

MIT.
