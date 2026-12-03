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
- **It cannot confirm its own callback was delivered.** Reactive Network has no acknowledgement. The `Wracklined` event
  on the destination chain is the only proof. `WracklineWatch.requested` means "requested", not "delivered".
- **Commit before the event.** An event with no funded commitment is consumed and is not retroactively released.
- **The payout is not the origin amount.** The origin reports its own units (Cleara's mock token has 18 decimals,
  Talos' has 6). The gate pays the committed amount in the committed token.

## Status, stated plainly

| Area | State | Evidence |
|---|---|---|
| Contracts | Written and compiled. 85 offline tests pass, 96 with the fork suites (`forge test`) | `forge test` |
| Origin event identities | Read back from deployed bytecode on both origin chains | `script/preflight.sh origins` |
| Real Reactive system contract | Our watch deployed against it on a fork: subscribe and `requestCallbackV_1_0` accepted | `test/fork/LasnaFork.t.sol` |
| Real callback proxy and token | Gate deployed against them on a fork | `test/fork/BaseSepoliaFork.t.sol` |
| **Live testnet deployment** | **Not done.** Needs your funded key | `docs/RUNBOOK.md` |
| **Live end-to-end transaction hashes** | **None yet.** `docs/EVIDENCE.md` is an empty template | |
| Real Cleara / Talos event driven by us | **Not done.** Needs the origin operators' keys | `docs/ORIGINS.md` |

Nothing in this repository claims a live result that has not been produced and read back from a chain.

## Quick start

```bash
git clone --recurse-submodules <this repo> && cd wrackline
forge build
forge test                                   # 85 offline tests, deterministic, no network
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
test/                       unit, end-to-end, fork, gas budget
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
| [`docs/EVIDENCE.md`](docs/EVIDENCE.md) | the evidence table to fill from a live run |
| [`docs/DEVIATIONS.md`](docs/DEVIATIONS.md) | where this build departs from the earlier planning notes, and why |

## Licence

MIT.
