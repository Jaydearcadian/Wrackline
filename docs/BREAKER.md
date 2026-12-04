# Cross-chain circuit breaker

A decision on one chain freezes contracts on another, with no bot pressing buttons on each chain. It is the same stack as
Wrackline, used differently: Wrackline watches an origin event and *releases* a payout; the breaker watches a *decision*
and *freezes*. Testnet, unaudited.

```
 ETHEREUM SEPOLIA                 REACTIVE LASNA                 BASE SEPOLIA (and any other destination)
 ----------------                 --------------                 ----------------------------------------
 GuardianController               BreakerWatch                   BreakerReceiver  (holds frozen[scope])
   guardian trips a scope  --->     react(BreakerTripped)  --->    trip(): scope frozen, instantly
   emits BreakerTripped             fans out one callback          Guardable contracts read isFrozen(scope)
                                    per destination chain            FreezableVault.withdraw() now reverts
```

## Two ways to use it, from your questions

- **Decision (built, live).** A guardian makes a call on Sepolia. That is the trigger. Simple and reliable, and it avoids
  the "staged exploit" theatre the council flagged against DrainPause: the demo is a real guardian action, not a pretend
  hack.
- **Detection (built, live).** `DetectionWatch` replaces the human guardian: a reactive contract watches a metric event
  and trips automatically when a rule is breached (a per-event cap, or a cumulative total over a tumbling window). It
  fans out the same authenticated freeze callback, so the receiver, `Guardable` and the rest are reused unchanged. It
  latches after one trip and the owner re-arms, so a persistent condition cannot freeze-unfreeze in a costly loop. Bounded
  by the primitive: Reactive matches exact values, so the threshold is computed inside `react()`, and it can never react
  to something *not* happening (a stopped price feed, a missed heartbeat). Proven live in `docs/EVIDENCE.md` Run H. It is
  an EXPERIMENT on the `experiments` branch.

## What it does and does not do

- **It contains, it does not prevent.** An exploit that finishes in one transaction is gone before any cross-chain message
  arrives. What a freeze stops is the *same* attack, or the *same* compromised key, reaching the guarded functions on the
  other chains after the decision. "Across multiple chains" is exactly the case it is for.
- **One decision freezes every guarded contract on a chain at once.** The receiver holds one `frozen[scope]` flag and
  every `Guardable` contract reads it (a pull), so there is no per-contract message and no limit on how many are protected.
- **Protocols opt in.** A contract becomes freezable by inheriting `Guardable` and putting `whenNotFrozen` on the
  functions that must stop. Nothing can be frozen without having been built to be. That is why Talos and Cleara were not
  modified: freezing them would need a freeze hook they do not have.
- **Freezing is fast and cross-chain; unfreezing is slow and local.** A compromised guardian on Sepolia can freeze Base,
  but can never unfreeze it. Unfreezing needs a local guardian on the destination chain, a timelock delay, then a second
  local call. Point the local guardian at a multisig in production.
- **Guard the dangerous direction only.** The example `FreezableVault` blocks `withdraw` while frozen but leaves `deposit`
  open, so a freeze never traps value that could have stayed out.
- **It is exposed to the silent-debt failure (Run E), and it matters more here.** A `BreakerWatch` in debt stops receiving
  decisions with no error, so a trip would never freeze and nobody would know. Keep it funded and run `diagnose`
  continuously. A periodic test trip is the way to prove it is alive.

## Contracts (`src/breaker/`)

| Contract | Chain | Role |
|---|---|---|
| `GuardianController` | origin (Sepolia) | A guardian trips a scope, emitting `BreakerTripped`. Decides and announces, nothing else |
| `BreakerWatch` | Reactive Lasna | Reacts to the decision and requests one freeze callback per destination chain |
| `BreakerReceiver` | each destination | Holds `frozen[scope]`. Authenticated trip freezes; local timelocked guardian unfreezes |
| `Guardable` | any | Base contract. `whenNotFrozen` reverts while the scope (or GLOBAL) is frozen |
| `FreezableVault` | destination | Example `Guardable`: deposits always open, withdrawals freeze. For the demo only |
| `DetectionWatch` *(experiment)* | Reactive Lasna | Watches a metric event and trips the breaker automatically on a per-event or cumulative-window threshold |

`bytes32(0)` is the **GLOBAL** scope: tripping it freezes every guarded contract regardless of its own scope.

## Deploy order (breaks the watch/receiver cycle)

The watch needs the receivers and the receivers need the watch, both immutable where it matters. The receiver's trust of
the watch is the security-critical immutable, so that stays fixed; the watch's destination list is set once, like
Wrackline's `setGate`:

1. `GuardianController` on the origin chain.
2. `BreakerWatch` on Lasna (knows the controller, no destinations yet; it subscribes immediately).
3. One `BreakerReceiver` per destination, each with the watch as its immutable callback sender.
4. `watch.setDestinations([...])` once.
5. Guarded contracts (`Guardable`), pointing at their chain's receiver and a scope.

Until step 4, a decision is counted and skipped as not-configured, never acted on wrongly.

## Live proof

See [`docs/EVIDENCE.md`](EVIDENCE.md) Run G: a real decision on Sepolia froze a real vault on Base Sepolia in under 15
seconds, the frozen vault rejected a withdrawal while still accepting a deposit, and the local timelocked unfreeze brought
it back.

## Tests

42 tests in `test/breaker/`: the controller, the watch's fan-out and filtering, the receiver's two-guard authentication,
idempotent re-trips, the timelocked local unfreeze, that no cross-chain unfreeze exists, and a full end-to-end freeze
across two destination chains with a fuzzed `react()` that never reverts. The receiver's guards, delay and global override
were mutation-tested, 4 of 4 caught.

## Tooling

SDK `breaker` slice, `breaker_*` MCP tools and `/v1/breaker/*` API routes, `script/deploy.sh breaker` or `detection` for
your own stack, and the web app's Freeze page and monitoring board. See [`docs/DEVELOPERS.md`](DEVELOPERS.md).

## Where it fits

The breaker shares every piece with Wrackline and the clearing design: watch an event on one chain, act on another,
through an authenticated callback, with the same silent-debt failure to guard against. Release, net, freeze: three uses of
one reactive stack.
