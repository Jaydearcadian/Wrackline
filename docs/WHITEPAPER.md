# Wrackline: unattended release of pre-funded payouts on proven cross-chain events

**Status:** testnet research prototype for the Reactive Omni Buildathon. Not audited. Not for real funds.

## Abstract

Money often has to move on one chain because something happened on another: a clearing system finished a settlement, a
recovery vault unwound a failed saga. Today a keeper bot or a person watches the first chain and sends a transaction on
the second. That watcher is a point of failure and a point of trust.

Wrackline replaces the watcher with a reactive contract. A sponsor locks funds in a gate contract against an origin
event key. A reactive contract on Reactive Network watches the origin chain, and when the matching event appears it
requests an authenticated callback. The gate records that proof, anyone can then release the funds against it, and the
gate emits a receipt. If the event never happens, the sponsor reclaims the funds after a delay.

This document states what that mechanism guarantees, what it does not, and how each statement is checked.

## 1. Problem

Three cases motivated the build.

1. **Settlement.** A debtor settles an obligation on Ethereum Sepolia. A payment on another chain depends on that fact,
   and today someone off-chain has to act on it.
2. **Saga.** An agent's multi-step job on Base Sepolia fails and ends recovered or rolled back. A downstream payment may
   depend on which.
3. A generic third case: a payout owed because an event happened somewhere else.

Wrackline's demo origins model the first two: `SettlementDesk` emits `SettlementExecuted`, and `SagaDesk` emits
`SagaRecovered` or `SagaRolledBack` ([ORIGINS.md](ORIGINS.md)). Their ids derive from the debtor or agent, so nobody can
emit an event for someone else's obligation or saga.

In each, the dependable part (the origin contract) is on-chain and the fragile part (the watcher) is not.

## 2. Mechanism

```
sponsor ──commit(funds, key)──▶ GATE (Base Sepolia)
                                   ▲
origin event ──▶ WATCH (Lasna) ──callback via proxy──┘ ──▶ records Proven
anyone ──release(commitment, eventId)──▶ GATE ──▶ pays beneficiary, emits Wracklined
```

1. **Commit.** The sponsor calls `commit` with an origin chain, origin contract and `key` (the event's `topic1`), a
   beneficiary, a token, an amount and optionally the one origin event signature that may release it. The gate pulls
   exactly that amount and records a reclaim time. The commitment id includes the sponsor, so several sponsors can
   commit to one key and nobody can occupy another sponsor's id.
2. **Watch.** `WracklineWatch` subscribes to each configured origin event. On each log it increments `seen`, checks the
   emitter, chain and `topic0`, checks the shape, applies a dust floor in the origin's units, then requests a callback.
3. **Prove.** The callback arrives through Reactive's proxy carrying the watch's address. The gate checks the caller is
   the proxy and the address is its trusted watch, and records the origin log as a proof (once per log). It moves no
   tokens.
4. **Release.** Anyone calls `release(commitmentId, eventId)`. The gate checks the proof is for the commitment's key (and
   outcome, if one was required), was recorded after the commitment, and reports at least the minimum, then pays the
   beneficiary and emits `Wracklined`.
5. **Reclaim.** If nothing arrives, the sponsor reclaims after `reclaimAfter`. Once a proof that would release the
   commitment is on the gate, `reclaim` reverts `ReleasableByProof` (audit R-01). Before the proof lands, reclaim can
   still win, so a sponsor should leave time for delivery before `reclaimAfter`.

## 3. What is and is not guaranteed

| Statement | Holds? | Why |
|---|---|---|
| A funded commitment is paid at most once | Yes | status machine, per-log replay guard; tested and fuzzed |
| The payout equals the committed amount, in the committed token | Yes | tested; the origin's reported amount is never paid |
| Only our watch, through the real proxy, can release | Yes, if the proxy and the log feed are honest | two guards; mutation-tested |
| A broken or hostile token cannot fail the callback | Yes | the callback touches no token; `release` uses a gas cap, 32-byte return bound and escrow fallback |
| Nobody can block another sponsor's commitment | Yes | the id includes the sponsor; one proof releases every matching commitment |
| The gate holds exactly what it owes | Yes | stateful invariant over 6,144 random calls, mutation-tested |
| The origin obligation is economically settled | **No** | the gate sees an event, not an outcome. ROUTED is not SETTLED |
| An event that never happens is detected | **No** | no absence primitive. Only the sponsor's `reclaim` helps |
| A callback request was delivered | **No** | no acknowledgement. `requested` means asked, not done |
| An event with no prior commitment is honoured later | **No** | a proof only releases commitments funded before it. Commit first |
| Funds are released without a further transaction | **No** | someone (beneficiary, sponsor, keeper) must call `release` |
| The Reactive log feed is correct | **Assumed** | Wrackline adds no proof of its own |

## 4. Threat model

| Threat | Mitigation | Residual risk |
|---|---|---|
| Anyone calls `route` directly with a forged sender | `onlyServiceProvider` rejects non-proxy callers | none known |
| Another reactive contract drives our gate through the real proxy | `onlyCallbackSender` rejects any injected address but our watch | none known |
| A lookalike contract emits the same topic | the watch pins `(chainId, emitter, topic0)` | a compromised origin contract is out of scope |
| The same log is delivered twice | one proof per `eventId`, keyed on chain, emitter, `txHash`, `logIndex` | none known |
| Someone front-runs a sponsor on a public key | the commitment id includes the sponsor | none known |
| Sponsor picks a hostile token | gas-capped call, bounded return data, escrow fallback | a token that misreports its own `balanceOf` could pass the exact-amount check at `commit`. A beneficiary should check the token before relying on a commitment |
| Reentrancy through a token callback | `nonReentrant` first on every mutating function; tests assert the `Reentrancy` selector | none known |
| Sponsor pulls funds just before the event | `MIN_RECLAIM_DELAY`, at least 10 minutes | a sponsor can still reclaim from `reclaimAfter` on even if the event happened and its proof is in flight |
| Watch or gate runs out of funds | counters, `script/preflight.sh health`, open `coverDebt()`, `depositTo` | **silent, and observed live.** A watch with no REACT received its first event, then owed money and lost every later one with no error. Recovery is forward only: missed events are not replayed (`docs/EVIDENCE.md` Run E) |
| Wrong immutable at deployment | `script/preflight.sh gate` cross-checks both sides | unrecoverable once deployed: redeploy |
| Operator abuse | the gate has no owner and no rescue. The watch owner can only `setGate` once, `pause` and `resume` | the watch owner can stop it. They cannot move funds or change origins |

## 5. Limits worth restating

- **Testnet only.** Mainnet and testnet must not be mixed. The origins settle in TestUSD, a test token with open mint.
- **Not audited.** Tests include mutation checks and invariants, which are not an audit.
- **The live origins are not independent.** `SettlementDesk` and `SagaDesk` are Wrackline's own demo contracts,
  deployed and driven by the operator who also runs Wrackline, with the same key as debtor and agent. The live
  runs show the pieces working together. They do not show an unrelated party's event releasing a payout. If the mock
  emitter is ever used it must be labelled as such. It is owner-only and is never configured in the same watch as the
  real origins.
- **Live delivery was observed in small numbers, not stress-tested.** On 2026-12-05, 11 release callbacks went through
  Reactive's relayer and the real proxy, 1 to 2 s from origin block to destination block (`docs/EVIDENCE.md`). A watch
  in debt was shown live (Run E). A gate in debt and a callback under 100,000 gas were exercised only in the test
  harness.

## 6. Related work

The planning notes recorded that Reactive's own demo repository already covers cron scheduling, Uniswap stop orders and
Aave liquidation protection (this was not re-checked while building), so those are treated as not novel here. Wrackline's narrower claim is the pairing of a pre-funded, reclaimable escrow with an
authenticated release keyed to a specific origin event, and a test suite that treats the primitive's silent failure
modes (debt, wrong gas, wrong slot) as first-class.

## 7. Verification

Every row in section 3 is mapped to a named test or command in [`VERIFICATION.md`](VERIFICATION.md).
