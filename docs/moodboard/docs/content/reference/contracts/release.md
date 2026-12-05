---
title: Release stack
nav: Release stack
kicker: Contracts
description: WracklineWatch on Reactive Lasna and WracklineGate on Base Sepolia. Functions, events, errors and structs from the generated ABIs.
sources: docs/SPEC.md, docs/audit/CONTRACT_CHANGES.md
---

How the two fit together is on [How release works](page:learn/release). Addresses:
[Deployments](page:reference/deployments#live).

## WracklineGateAuto {#gate}

Base Sepolia. Escrows commitments, records proofs from authenticated callbacks, **pays the commitments a proof releases in
the same callback**, and emits the receipt. No owner, no pause, no rescue: the external surface is exactly 26 functions,
pinned by the SDK's ABI test. They are the 22 of the earlier gate plus `commitmentsOfKey` and three limits.

Limits per callback: `MAX_AUTO_RELEASES` = 4 payouts, `MAX_SCAN` = 16 commitments looked at (newest first), and the loop
stops when less than `GAS_PER_AUTO_RELEASE` = 160,000 gas remains. A commitment it did not reach stays Funded, and `release`
pays it.

- `commit(CommitParams)`: anyone; the sender becomes the sponsor. Pulls exactly `amount`; refuses fee-on-transfer and
  rebasing tokens, a token without code, and `reclaimAfter` earlier than now plus `MIN_RECLAIM_DELAY`.
- `route(…)`: the callback entry, `nonReentrant`, `onlyServiceProvider`, `onlyCallbackSender`. Records a proof (`Proven`)
  or a `Duplicate`, then pays the matching funded commitments (`Wracklined` for each) and emits `AutoRelease(eventId, keyId,
  released, scanned, more)`. `more` is true when matching commitments may remain. Never reverts on a business miss; the
  payout transfer is gas-capped and falls back to escrow.
- `release(id, eventId)`: anyone; the fallback for what the automatic payout did not reach. Pays only the beneficiary, or
  escrows on a failed transfer. Emits `Wracklined`.
- `reclaim(id)`: the sponsor, from `reclaimAfter`, while no recorded proof would release it (`ReleasableByProof`).
- `claim(token)`: the beneficiary withdraws an escrowed payout.
- Views: `commitmentOf`, `proofOf`, `routed`, `proofsOfKey(keyId)` (oldest first), `commitmentsOfKey(keyId)` (oldest first),
  `releasingProofOf(id)`, the id helpers `commitmentIdOf`, `keyIdOf`, `eventIdOf`, and `MIN_RECLAIM_DELAY_FLOOR` (600).

Gas, measured in `test/AutoGas.t.sol`: `route` with one payout about 258,000; with four honest payouts about 394,000; and
with four tokens that each burn their whole 100,000 allowance about 787,000, the worst case. The watch requests 1,000,000 for
the callback. The live callback `auto-n1` used 273,522.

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
