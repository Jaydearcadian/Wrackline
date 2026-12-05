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
  to something *not* happening (a stopped price feed, a missed heartbeat). Run live on 2026-12-05 (detection-d1 in
  [EVIDENCE.md](EVIDENCE.md#freeze-runs)) and earlier in Run H. The rule is fixed at deployment: there is no setter, so a new rule is a new
  watch.
- **Detection trusts its metric, and the latch is a blind spot (audit C-09).** Whoever can emit the watched event can trip
  the scope. With a permissionless metric (an ERC-20 `Transfer`, a flash-loaned amount, a self-transfer) anyone can force
  a griefing freeze, or fill the cumulative window with small events. The demo `MetricEmitter` is therefore owner-only,
  but the detector cannot make a real metric trustworthy: watch only events an attacker cannot cheaply emit (a protocol's
  own event, emitted after its own authorisation). After a trip the watch **latches** and skips every event until the owner
  calls `rearm()`. If the destination guardian unfreezes before the owner re-arms, nothing is watching during that gap, so
  make `rearm` a step of the unfreeze runbook. Windows are measured with Lasna's `block.timestamp` at delivery, not the
  origin event's time. Treat detection as best-effort containment, not a control.

## What it does and does not do

- **It contains, it does not prevent.** An exploit that finishes in one transaction is gone before any cross-chain message
  arrives. What a freeze stops is the *same* attack, or the *same* compromised key, reaching the guarded functions on the
  other chains after the decision. "Across multiple chains" is exactly the case it is for.
- **One decision freezes every guarded contract on a chain at once.** The receiver holds one `frozen[scope]` flag and
  every `Guardable` contract reads it (a pull), so there is no per-contract message and no limit on how many are protected.
- **Protocols opt in.** A contract becomes freezable by inheriting `Guardable` and putting `whenNotFrozen` on the
  functions that must stop. Nothing can be frozen without having been built to be. The demo targets are
  `FreezableVault`s holding TestUSD.
- **Freezing is fast and cross-chain; unfreezing is slow and local.** A compromised guardian on Sepolia can freeze Base,
  but can never unfreeze it. Unfreezing needs a local guardian on the destination chain, a timelock delay of at least
  `MIN_UNFREEZE_DELAY` (10 minutes; at most 30 days), then a second local call. Point the local guardian at a multisig in
  production.
- **Roles move in two steps (audit C-10).** `GuardianController.transferOwnership(next)` only proposes; `next` must call
  `acceptOwnership()`, and accepting **revokes the previous owner's guardian role** and makes the new owner a guardian.
  Other guardians are untouched: revoke them with `setGuardian(g, false)`. `BreakerReceiver.setGuardian(next)` likewise
  proposes, and `next` calls `acceptGuardian()`.
- **Watches can be wound down (audit C-16).** `BreakerWatch.pause()` and `DetectionWatch.pause()` (owner-only) remove the
  subscription, and logs already queued are skipped. While a `BreakerWatch` is paused nothing trips through it. `resume()`
  covers any debt and resubscribes.
- **`frozenInfo` shows the first trip of a freeze.** A re-trip while frozen emits `AlreadyFrozen` and leaves `since` and
  `originTxHash` unchanged. Monitoring that needs the latest trip reads events.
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
| `Guardable` | any | Base contract. `whenNotFrozen` reverts while the scope (or GLOBAL) is frozen. The breaker must be a deployed contract, checked in the constructor |
| `FreezableVault` | destination | Example `Guardable`: deposits always open, withdrawals freeze. Deposit and withdraw share a reentrancy lock. For the demo only |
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

The current stacks were deployed on 2026-12-05 (`deployments/breaker.env`, `deployments/detection.env`;
`DEPLOYMENTS.breaker` and `DEPLOYMENTS.detection` in the SDK). The decision scope is `keccak256("breaker.vault.base")`,
the detection scope `keccak256("detection.vault.base")`. Both vaults hold TestUSD and have a 600 s unfreeze delay.
Runs on 2026-12-05 ([EVIDENCE.md](EVIDENCE.md#freeze-runs)):

- **Decision (breaker-b1).** A `trip` from a non-guardian reverted `NotGuardian` on-chain. The guardian's `trip` on
  Sepolia froze the vault on Base Sepolia 1 s later (origin block to freeze block). A `withdraw` while frozen reverted
  `Frozen`. `requestUnfreeze` started the 600 s timelock.
- **Detection (detection-d1).** A metric event from a non-owner reverted `NotOwner`. The owner's `Withdrawal` of
  2,500,000 units, over the 1,000,000 cap, tripped the detector on Lasna, which froze its vault 2 s later. The detector
  latched.

Earlier runs on the pre-audit contracts: Run G (a decision froze a vault within the first 15-second poll; the frozen vault
rejected a withdrawal and accepted a deposit; the local timelocked unfreeze brought it back) and Run H (detection). Their
addresses are in `RETIRED_DEPLOYMENTS.preAudit`.

## The playground breaker

A separate breaker stack anyone can use, so a visitor can try a freeze without a guardian's key:

- `PlaygroundTripper` (Sepolia) is a guardian of its own `GuardianController`. `trip(reason)` is open to anyone, at most
  once per 300 s (`CoolingDown` otherwise), and it only ever trips the playground scope: never GLOBAL, never another
  scope. The cooldown bounds how much REACT and callback ETH a spammer can make the stack spend.
- `PlaygroundGuardian` (Base Sepolia) holds the playground receiver's guardian role. Anyone may `requestUnfreeze()` and,
  after the receiver's 600 s timelock, `executeUnfreeze()`. Other scopes, cancelling and handing the role on stay with
  its owner.
- It has its own watch, receiver and vault, so its spending can never silence the decision breaker.

Addresses: `deployments/playground.env`, `DEPLOYMENTS.playground`. Run playground-p1 in
[EVIDENCE.md](EVIDENCE.md#release-stack-v2-and-the-playground-breaker-2026-12-05-after-audit-o-01). SDK:
`breaker.getPlaygroundState`, `preparePlaygroundTrip`, `preparePlaygroundUnfreeze`; MCP `playground_*`; API
`/v1/playground`. Contracts: [`src/breaker/Playground.sol`](../src/breaker/Playground.sol), tests
[`test/breaker/Playground.t.sol`](../test/breaker/Playground.t.sol).

## Tests

The tests in `test/breaker/` and `test/audit_poc/BreakerAuditPoC.t.sol` cover the controller (including the two-step
ownership transfer), the watch's fan-out and filtering, the receiver's two-guard authentication,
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
