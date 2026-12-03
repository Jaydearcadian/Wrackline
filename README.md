# Wrackline

Wrackline releases a pre-funded payout on one chain when a specific event is proven on another, with no keeper bot and
no operator in the loop. It is built on Reactive Network (Omni) for the Reactive Omni Buildathon.

```
 ORIGIN CHAIN                    REACTIVE LASNA (5318007)              DESTINATION: BASE SEPOLIA (84532)
 ------------                    ------------------------              ---------------------------------
 Cleara SettlementExecuted  -->  WracklineWatch.react()           -->  WracklineGate.route()
 Talos  SagaRecovered            counts it (Seen), filters dust,       checks callback proxy + watch,
 Talos  SagaRolledBack           requests a callback                   releases the funded commitment,
 (or the mock emitter)                                                 emits Wracklined (the receipt)
```

A sponsor first locks funds in the gate against an origin event key. When the matching event is proven, the gate pays
the beneficiary and emits `Wracklined`. If the event never happens, the sponsor reclaims after a delay.

## What it does not do

Read this before anything else. Every claim below is also enforced in code or tests.

- **ROUTED is not SETTLED.** The gate moves a payout. It does not prove an obligation is economically complete.
- **It cannot see an event that never happens.** The reactive primitive has no absence trigger. Recovery for a missing
  event is the sponsor's `reclaim`, after a delay, never the network's.
- **A watch that owes money goes silent.** Observed live: with 0 REACT the first event still arrived, then the watch owed 0.0188 REACT and every later event was lost without any error. Funding restores delivery for *new* events only. Missed events are not replayed.
- **It cannot confirm its own callback was delivered.** Reactive Network has no acknowledgement. The `Wracklined` event
  on the destination chain is the only proof. `WracklineWatch.requested` means "requested", not "delivered".
- **Commit before the event.** An event with no funded commitment is consumed and is not retroactively released.
- **The payout is not the origin amount.** The origin reports its own units (Cleara's mock token has 18 decimals,
  Talos' has 6). The gate pays the committed amount in the committed token.

## Status, stated plainly

| Area | State | Evidence |
|---|---|---|
| Contracts | Written and compiled. 94 offline tests pass, 105 with the fork suites | `forge test` |
| Origin event identities | Read back from deployed bytecode, and from logs the real contracts emit | `script/preflight.sh origins`, `test/RealOrigins.t.sol` |
| Live deployment | **Done** on Sepolia, Base Sepolia and Lasna. Addresses in `docs/EVIDENCE.md` | `script/preflight.sh all` (19 checks) |
| **Live end to end, real Cleara** | **Done.** A settlement through Cleara's own adapter released a payout via the real Reactive network | `docs/evidence/run-1-cleara.txt` |
| **Live end to end, real Talos** | **Done.** A full Talos recovery released a payout | `docs/evidence/run-2-talos.txt` |
| Reclaim path live | **Done.** A commitment no event could match was reclaimed by the sponsor after the delay | `docs/EVIDENCE.md` Run D |
| Failure demonstration (unfunded watch) | **Done.** A watch in debt silently stopped receiving events. Funding fixed it going forward only, and the stranded commitment was reclaimed | `docs/EVIDENCE.md` Run E |
| Cross-chain circuit breaker | **Built and run live.** A decision on Sepolia froze a vault on Base Sepolia in under 15s, then a local timelocked unfreeze lifted it. 42 tests | `docs/BREAKER.md`, `docs/EVIDENCE.md` Run G |
| Developer tools | **Built and tested.** SDK, MCP server (16 tools, plus 1 opt-in write), HTTP API with OpenAPI, agent skill. None signs or holds a key. The write path broadcasts only transactions you already signed, is off by default, and was exercised live (`docs/EVIDENCE.md` Run F) | `docs/DEVELOPERS.md`, `npm test` |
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
npm install && npm test                      # 136 TypeScript tests (SDK, MCP, API, skill), no network needed
forge test                                   # 94 offline tests, deterministic, no network
script/preflight.sh origins                  # live read-only check of both origins and Reactive infrastructure

# Optional: run against live chains (fork tests skip themselves when these are unset)
LASNA_RPC=https://lasna-rpc.rnk.dev/ BASE_SEPOLIA_RPC=https://sepolia.base.org forge test --match-path "test/fork/*"
```

Requires Foundry (tested with 1.10.1), `bash`, `python3` and `timeout` (coreutils). No other dependencies.

## Layout

```
src/WracklineWatch.sol      reactive contract (Lasna): subscribes, filters, requests callbacks
src/WracklineGate.sol       destination contract (Base Sepolia): escrow, authenticated release, receipt, reclaim
src/harness/                WracklineEmitter: MOCK Cleara-shaped origin, test harness only
src/libraries/              OriginEvents: event identities, each re-derived by tests
script/                     deploy, commit, emit, reclaim, preflight.sh, evidence.sh
origins/                    the owner's Cleara and Talos contracts, vendored unmodified, plus the deploy/drive script
packages/sdk                TypeScript SDK: three slices (wrackline, talos, cleara settlement), diagnose, verify
packages/mcp                MCP server over the SDK. Read, prepare and simulate tools, plus one opt-in write tool that broadcasts only transactions you signed
packages/api                HTTP/REST API and OpenAPI document. Reads, prepare, simulate, and an opt-in write that broadcasts only transactions you signed
skills/wrackline            agent skill (SKILL.md)
src/breaker                 cross-chain circuit breaker: GuardianController, BreakerWatch, BreakerReceiver, Guardable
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
| [`docs/BREAKER.md`](docs/BREAKER.md) | cross-chain circuit breaker: a decision on one chain freezes contracts on another. Built and run live (Run G) |
| [`docs/CLEARING_DESIGN.md`](docs/CLEARING_DESIGN.md) | **DRAFT, not built.** A clearing engine designed natively on Reactive Network, for review |
| [`docs/DEVELOPERS.md`](docs/DEVELOPERS.md) | the SDK, MCP server, HTTP API and agent skill, with runnable examples |
| [`docs/EVIDENCE.md`](docs/EVIDENCE.md) | the evidence table to fill from a live run |
| [`docs/DEVELOPERS.md`](docs/DEVELOPERS.md) | the SDK, MCP server, HTTP API and agent skill, with runnable examples |
| [`docs/EVIDENCE.md`](docs/EVIDENCE.md) | the live runs, with every hash and the unedited tool output |
| [`docs/DEVIATIONS.md`](docs/DEVIATIONS.md) | where this build departs from the earlier planning notes, and why |

## Licence

MIT.
