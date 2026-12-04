---
title: Release stack
nav: Release stack
kicker: Contracts
description: WracklineWatch on Reactive Lasna and WracklineGate on Base Sepolia. Functions, events, errors and structs from the generated ABIs.
sources: docs/SPEC.md, docs/audit/CONTRACT_CHANGES.md
---

How the two fit together is on [How release works](page:learn/release). Addresses:
[Deployments](page:reference/deployments#live).

## WracklineGate {#gate}

Base Sepolia. Escrows commitments, records proofs from authenticated callbacks, releases against a proof, and emits the
receipt. No owner, no pause, no rescue: the external surface is exactly 22 functions, pinned by
`test_externalSurfaceIsExactlyTheReviewedList`.

- `commit(CommitParams)`: anyone; the sender becomes the sponsor. Pulls exactly `amount`; refuses fee-on-transfer and
  rebasing tokens, a token without code, and `reclaimAfter` earlier than now plus `MIN_RECLAIM_DELAY`.
- `route(…)`: the callback entry, `nonReentrant`, `onlyServiceProvider`, `onlyCallbackSender`. Records a proof (`Proven`)
  or a `Duplicate`. Never reverts on a business miss and touches no token.
- `release(id, eventId)`: anyone; pays only the beneficiary, or escrows on a failed transfer. Emits `Wracklined`.
- `reclaim(id)`: the sponsor, from `reclaimAfter`, while no recorded proof would release it (`ReleasableByProof`).
- `claim(token)`: the beneficiary withdraws an escrowed payout.
- Views: `commitmentOf`, `proofOf`, `routed`, `proofsOfKey(keyId)` (oldest first), `releasingProofOf(id)`, the id
  helpers `commitmentIdOf`, `keyIdOf`, `eventIdOf`, and `MIN_RECLAIM_DELAY_FLOOR` (600).

Gas: `route` about 166,000 for a fresh proof and about 33,000 for a duplicate; `release` up to about 202,000 with a token
that burns its whole 100,000 allowance. The watch requests 400,000 for the callback.

<!-- gen:abi wracklineGateAbi -->

## WracklineWatch {#watch}

Reactive Lasna. Subscribes to 1 to 8 origins fixed at construction, counts every log, filters, and requests one
callback to the gate per accepted event. `react()` never reverts.

- Constructor: `(Origin[] origins, uint256 destinationChainId, uint64 callbackGasLimit) payable`, with
  `Origin = (chainId, emitter, topic0, kind, minOriginAmount)` and `callbackGasLimit` at least 100,000.
- Owner: `setGate` once, `pause` (unsubscribes; queued logs are skipped as `skippedPaused`), `resume` (settles debt, then
  resubscribes). The owner can't move funds, change origins or change the destination. `coverDebt` is open to anyone.
- Counters: `seen`, `requested`, `skippedUnrecognised`, `skippedMalformed`, `skippedDust`, `skippedNoGate`,
  `skippedPaused`.
- Callback payload: `route(address(0), chainId, emitter, key, log.topic0, amount, txHash, logIndex)`. Reactive Network
  overwrites the first slot with the watch's address.

<!-- gen:abi wracklineWatchAbi -->
