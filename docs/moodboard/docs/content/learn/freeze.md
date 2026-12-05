---
title: How freeze works
kicker: Learn
description: A guardian's decision, or a detector's rule breach, on one chain freezes guarded contracts on another. Freezing is fast and cross-chain; unfreezing is slow and local.
sources: docs/BREAKER.md, docs/audit/CONTRACT_CHANGES.md
---

The breaker is the same stack as release, used to freeze instead of to pay. A trigger on Ethereum Sepolia becomes a
freeze on Base Sepolia through a reactive contract on Lasna.

| Contract | Chain | Role |
|---|---|---|
| `GuardianController` | Sepolia (origin) | A guardian calls `trip(scope, reason)`, which emits `BreakerTripped`. It decides and announces, nothing else |
| `BreakerWatch` | Lasna | Reacts to the decision and requests one freeze callback per destination chain |
| `DetectionWatch` | Lasna | Replaces the guardian: watches a metric event and trips on a rule breach |
| `BreakerReceiver` | each destination | Holds `frozen[scope]`. An authenticated trip freezes; a local, timelocked guardian unfreezes |
| `Guardable` | any destination | A base contract. `whenNotFrozen` reverts while the scope, or GLOBAL, is frozen |
| `FreezableVault` | Base Sepolia | The demo `Guardable`: deposits stay open, withdrawals freeze |

## Two triggers {#triggers}

**Decision.** A guardian makes a call on Sepolia. `BreakerWatch` hears `BreakerTripped` and fans out the freeze. In the
native run breaker-b1, the freeze landed in a Base Sepolia block timestamped 1 second after the Sepolia block of the
`trip` ([freeze runs](page:evidence/native#breaker)).

**Detection.** `DetectionWatch` watches a metric event and trips on its own when a rule is breached: a per-event cap,
or a cumulative total over a tumbling window. The rule is fixed at deployment; there is no setter, so a new rule is a new
watch. In the native run detection-d1, a 2,500,000-unit `Withdrawal` (2.5 tUSD) from the demo `MetricEmitter`, over the
1,000,000 cap, froze the detection vault with no human in the loop, 2 seconds after the origin block
([detection run](page:evidence/native#detection)).

Reactive matches exact values, so the threshold is computed inside `react()`. Windows are measured with Lasna's
`block.timestamp` at delivery, not the origin event's time.

:::warning Detection trusts its metric
Whoever can emit the watched event can trip the scope (audit C-09). With a permissionless metric (an ERC-20 `Transfer`,
a flash-loaned amount, a self-transfer) anyone can force a griefing freeze or fill a cumulative window. The demo
`MetricEmitter` is owner-only, but the detector can't make a real metric trustworthy. Watch only events an attacker
can't cheaply emit, such as a protocol's own event after its own authorisation. Treat detection as best-effort
containment, not a control.
:::

## The latch {#latch}

After a trip, `DetectionWatch` **latches**: it skips every event until its owner calls `rearm()`. A persistent condition
can't freeze and unfreeze in a costly loop. Re-arming does not unfreeze anything.

The latch is also a blind spot. If the destination guardian unfreezes before the owner re-arms, nothing is watching in
that gap. Make `rearm` a step of the unfreeze runbook. The native detection run left the recorded detector latched, which is
why `monitorAll` reports that breaker as `warning`.

## Receivers and scopes {#receivers}

The receiver holds one `frozen[scope]` flag per scope, and every `Guardable` contract on that chain reads it. There is
no per-contract message and no limit on how many contracts one decision protects.

- `breaker.scopeOf(label)` is `keccak256(label)`, the convention the live deployments use. The decision stack's scope is
  `keccak256("breaker.vault.base")`.
- `bytes32(0)` is the **GLOBAL** scope: tripping it freezes every guarded contract on every destination, whatever its own
  scope.
- `frozenInfo` shows the first trip of a freeze. A re-trip while frozen emits `AlreadyFrozen` and leaves `since` and
  `originTxHash` unchanged.
- The only cross-chain callback can freeze. Nothing cross-chain can unfreeze.

## Guardable: opt in {#guardable}

A contract becomes freezable by inheriting `Guardable` and putting `whenNotFrozen` on the functions that must stop.
Nothing can be frozen unless it was built to be. The origin desks, `SettlementDesk` and `SagaDesk`, are not `Guardable`.

- The breaker passed to `Guardable` must be a deployed contract (`InvalidBreaker`). The zero address is not accepted as
  "unguarded".
- Guard the dangerous direction only. `FreezableVault` blocks `withdraw` while frozen and leaves `deposit` open, so a
  freeze never traps value that could have stayed out. In breaker-b1 and breaker-b2 a `withdraw` sent on-chain
  while frozen reverted `Frozen(0x6206d45f…)`.

## Unfreeze: local and timelocked {#unfreeze}

A compromised guardian on Sepolia can freeze Base Sepolia but can never unfreeze it. Unfreezing takes a local guardian
on the destination chain and three steps:

1. `requestUnfreeze(scope)` starts the timer.
2. Wait at least the receiver's unfreeze delay: `MIN_UNFREEZE_DELAY` is 600 seconds and the maximum 30 days
   (2,592,000 seconds). Anything else reverts `InvalidDelay` at deployment.
3. `executeUnfreeze(scope)`. Before the delay it reverts `UnfreezeNotReady`. `cancelUnfreeze` abandons a pending one.

breaker-b1: `requestUnfreeze`, then `executeUnfreeze` after the 600-second delay, and the vault was open again
([freeze runs](page:evidence/native#breaker)). Point the local guardian at a multisig in production.

## Two-step handovers {#handover}

Roles move in two steps (audit C-10). Nothing changes until the accept step is mined.

| Role | Propose (from the current holder) | Accept (from the proposed account) |
|---|---|---|
| Controller owner | `transferOwnership(next)` | `acceptOwnership()`: also **revokes the previous owner's guardian role** and makes the new owner a guardian |
| Receiver guardian | `setGuardian(next)` | `acceptGuardian()` |

Other guardians on the controller are untouched by an ownership handover: revoke them with `setGuardian(g, false)`.
The relay broadcasts only the accept steps. The current holder sends the propose step from their own wallet.

## Pause and resume {#pause}

`BreakerWatch.pause()` and `DetectionWatch.pause()` (owner only) remove the subscription, and logs already queued are
skipped. While a `BreakerWatch` is paused **nothing trips through it**, and the SDK reports a paused watch as a warning.
`resume()` covers any debt and resubscribes.

## Deploy order {#deploy-order}

The watch needs the receivers and the receivers need the watch. The receiver's trust of the watch is the immutable that
matters, so it stays fixed; the watch's destination list is set once:

1. `GuardianController` on the origin chain.
2. `BreakerWatch` (or `DetectionWatch`) on Lasna. It subscribes at once and has no destinations yet.
3. One `BreakerReceiver` per destination, with the watch as its immutable callback sender.
4. `watch.setDestinations([...])`, once. Until then a decision is counted and skipped, never acted on wrongly.
5. The guarded contracts, pointing at their chain's receiver and a scope.

`script/deploy.sh breaker` and `script/deploy.sh detection` do all of this and read every binding back:
[Deploy your own stack](page:build/deploy).

## What it does and does not do {#limits}

- **It contains; it does not prevent.** An exploit that finishes in one transaction is over before any cross-chain
  message arrives. A freeze stops the same attack, or the same compromised key, reaching guarded functions on other
  chains after the decision.
- **Detection reacts after the metric event is mined.** It contains what comes next. It can't see absence: a stopped
  feed or a missed heartbeat never triggers anything.
- **A breaker watch in debt never freezes.** It stops receiving decisions with no error, so a trip would land nowhere and
  nobody would know. Keep it funded and run `breaker.diagnoseBreaker` continuously; a periodic test trip proves it is
  alive. A receiver in debt at the callback proxy never gets the freeze either: `diagnoseBreaker` reports
  `receiver-in-debt`.

Functions, events and errors: [Contracts: breaker](page:reference/contracts/breaker). SDK:
[`breaker`](page:reference/sdk/breaker).
