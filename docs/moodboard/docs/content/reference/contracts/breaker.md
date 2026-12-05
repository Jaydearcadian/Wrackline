---
title: Breaker contracts
nav: Breaker
kicker: Contracts
description: GuardianController, BreakerWatch, DetectionWatch, BreakerReceiver and the FreezableVault demo. Functions, events and errors from the generated ABIs.
sources: docs/BREAKER.md, docs/audit/CONTRACT_CHANGES.md
---

How they fit together is on [How freeze works](page:learn/freeze). Addresses:
[decision](page:reference/deployments#breaker) and [detection](page:reference/deployments#detection).

## GuardianController {#controller}

Sepolia. A guardian calls `trip(scope, reason)`, which emits `BreakerTripped`. Ownership moves in two steps:
`transferOwnership(next)` only sets `pendingOwner`; `acceptOwnership()` from `next` makes it the owner, revokes the
previous owner's guardian role and makes the new owner a guardian. Other guardians are managed with
`setGuardian(g, bool)`.

<!-- gen:abi guardianControllerAbi -->

## BreakerWatch {#breaker-watch}

Lasna. Reacts to `BreakerTripped` from its controller and requests one freeze callback per destination.
`setDestinations` is called once. Owner-only `pause()` and `resume()`; while paused, nothing trips through it.

<!-- gen:abi breakerWatchAbi -->

## DetectionWatch {#detection-watch}

Lasna. Watches a metric event and trips on a per-event cap or a cumulative cap over a tumbling window (at most 365 days).
The rule is fixed at construction. After a trip it latches until the owner calls `rearm()`. Owner-only `pause()` and
`resume()`.

<!-- gen:abi detectionWatchAbi -->

## BreakerReceiver {#receiver}

Base Sepolia (one per destination). Holds `frozen[scope]`; `bytes32(0)` is GLOBAL. `trip` is the callback entry
(callback-proxy only). Unfreezing is local: `requestUnfreeze`, then `executeUnfreeze` after the delay (600 seconds to 30
days), or `cancelUnfreeze`. The guardian moves in two steps: `setGuardian(next)`, then `acceptGuardian()`.

<!-- gen:abi breakerReceiverAbi -->

## FreezableVault {#vault}

Base Sepolia. The demo `Guardable` contract: `deposit` stays open while frozen, `withdraw` reverts `Frozen(scope)`. The
breaker passed to its constructor must be a deployed contract, and the token must have code. Deposit and withdraw share a
reentrancy lock.

<!-- gen:abi freezableVaultAbi -->
