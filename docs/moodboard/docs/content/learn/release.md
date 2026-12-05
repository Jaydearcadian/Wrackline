---
title: How release works
kicker: Learn
description: A sponsor locks a payout on Base Sepolia. When the matching event happens on another chain, the callback records the proof and pays the beneficiary in the same transaction. If no event comes, the sponsor reclaims.
sources: docs/SPEC.md, docs/ORIGINS.md, docs/audit/CONTRACT_CHANGES.md, docs/RUNBOOK.md, docs/DEVELOPERS.md
---

Two contracts do the work. `WracklineWatch` is a reactive contract on Reactive Lasna (chain 5318007). `WracklineGate`
is a callback contract on Base Sepolia (84532) that holds the payouts. A contract can't be both reactive and a callback
receiver, so the split is structural.

## The flow {#flow}

:::steps
1. **Commit.** A sponsor calls `commit` on the gate with the origin chain, origin contract and `key` (the origin event's `topic1`: a `SettlementDesk` obligation id or a `SagaDesk` saga id), a beneficiary, a token, an amount, a minimum origin amount, `reclaimAfter` and, optionally, `requiredTopic0`. The gate pulls exactly `amount` of the token. The sponsor is whoever sends `commit`.
2. **The origin event.** `SettlementExecuted` from `SettlementDesk` on Ethereum Sepolia, or `SagaRecovered` or `SagaRolledBack` from `SagaDesk` on Base Sepolia. The desk derives the key from the sender, so only the debtor or agent can emit an event with that key.
3. **The watch reacts.** Reactive Network calls `react()` on the watch. It counts the log (`Seen`), checks it, and requests one callback to the gate (`Requested`).
4. **Proven.** The callback reaches `route` on the gate through Reactive's callback proxy. The gate checks the caller is the proxy and that the injected sender is its watch, then records a **proof** of the origin log and emits `Proven`.
5. **Paid, in the same transaction.** `route` then pays the funded commitments the proof releases (newest first, at most four per callback, looking at no more than sixteen) and emits `Wracklined`, the receipt, and `AutoRelease`, a summary. Nobody sends a release. The transfer is gas-capped and falls back to escrow (`claim`), so a hostile token can't fail the callback.
6. **Or reclaim.** If no matching proof is recorded, the sponsor calls `reclaim(commitmentId)` at or after `reclaimAfter`.
:::

`release(commitmentId, eventId)` is still there as the fallback, and anyone can send it. It pays a commitment the automatic
payout did not reach: more than four were waiting on the same event, or the callback ran low on gas (the gate stops
before it would run out). `AutoRelease` says so with `more = true`. The SDK's `findProof` and `prepareRelease`, the MCP
tool `wrackline_prepare_release` and `POST /v1/prepare/release` find the proof for you.

## The watch: what `react()` does {#react}

The order is fixed ([SPEC 3.2](src:docs/SPEC.md)):

1. Only the system contract may call it.
2. `seen += 1` and `Seen` is emitted **before any filtering**, so "no logs arrived" is different from "logs arrived and were skipped".
3. Paused: count `skippedPaused` and stop. These are logs the node queued before `pause()`.
4. No configured origin matches `(chainId, contract, topic0)`: `skippedUnrecognised`.
5. No gate set yet: `skippedNoGate`.
6. The event's shape is not what the decoder expects: `skippedMalformed`.
7. The origin amount is below the origin's floor: `skippedDust`.
8. Otherwise request one callback and emit `Requested`.

`react()` never reverts. A revert would still be billed in full by the system contract.

| `kind` | Event | Key (`topic1`) | Origin amount |
|---|---|---|---|
| 1 | `SettlementDesk.SettlementExecuted` (four topics) | `obligationId` | data word 1 |
| 2 | `SagaDesk.SagaRecovered` (three topics) | `sagaId` | data word 0 |
| 3 | `SagaDesk.SagaRolledBack` (three topics) | `sagaId` | data word 0 |

A watch has 1 to 8 origins, fixed at construction. Each names one emitter (no wildcard) and one `topic0`. The owner can
`setGate` once, `pause` and `resume`. The owner cannot move funds, change origins or change the destination.
`coverDebt` is open to anyone.

## Ids: keys, commitments and events {#ids}

```solidity
keyId        = keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key));
commitmentId = keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key,
                                    address sponsor /* msg.sender of commit */, uint256 requiredTopic0));
eventId      = keccak256(abi.encode(uint256 originChainId, address originContract, uint256 txHash, uint256 logIndex));
```

- **Sponsor-bound.** The commitment id includes the sponsor, so any number of sponsors can commit to one key and nobody
  can occupy another sponsor's id (audit C-05). Pass the sponsor to the SDK's `commitmentIdOf` and `getCommitment`.
- **One proof per log.** The event id is the origin log's chain, emitter, transaction hash and log index. A redelivery
  of the same log is a `Duplicate` and never changes the first proof.
- **One-shot per sponsor, key and outcome** (audit R-03). After a release or a reclaim, the same sponsor can't commit
  to the same key with the same `requiredTopic0` again: `commit` reverts `AlreadyCommitted`.

The SDK's `commitmentIdOf`, `keyIdOf` and `eventIdOf` equal the gate's own functions. Fixed vectors are pinned in both
the SDK's tests and the Solidity tests.

## Choosing an outcome: `requiredTopic0` {#required-topic0}

A saga on `SagaDesk` ends either recovered or rolled back, with the same key. `requiredTopic0` lets a commitment pay on only one:

- `0` (the default) accepts any watched event for the key.
- A non-zero value accepts only that event signature. The SDK has `TOPICS.sagaRecovered`,
  `TOPICS.sagaRolledBack` and `TOPICS.settlementExecuted`; the MCP and API inputs accept the names.

Every native saga run used this: two commitments on one saga, one recovered-only and one rolled-back-only. The outcome
released its own commitment, and a `release` of the other, sent on-chain, reverted `WrongOutcome`
([saga runs](page:evidence/native#saga)).

## Commit before the event {#order}

One counter is shared by every `commit` and every new proof. A commitment records it as `createdSeq`; a proof as
`seq`. `release` requires `proof.seq > createdSeq`, so "committed before the event was proven" is exact, even within one
block. A proof recorded before the commit can never release it.

## Release {#release}

`release(id, eventId)` is open to anyone and can only pay the commitment's beneficiary. It checks, in order, and
reverts with:

| Error | Meaning | What to do |
|---|---|---|
| `NotFunded` | Not `Funded`: already released or reclaimed, or never committed | Nothing to release |
| `NotProven` | No proof for this event id on the gate | Wait for the callback, or find the right event |
| `WrongKey` | The proof is for another chain, contract or key | Use a proof for this commitment's key |
| `WrongOutcome` | `requiredTopic0` is set and the proof's event is a different one | Only the required outcome releases it |
| `ProvenBeforeCommit` | The proof was recorded before the commit | It can never release this commitment |
| `BelowMinimum` | The origin amount is below `minOriginAmount` | It stays funded; a later, larger event for the key can release it |

The payout is a gas-capped (100,000) `transfer` that copies at most 32 bytes of return data. A token that reverts,
returns `false`, burns gas or returns a huge payload does not fail the release: the amount is credited to
`escrowed[beneficiary][token]`, the receipt reports `delivered = false`, and the beneficiary calls `claim(token)`.

**The payout is the committed amount in the committed token.** The origin reports its own units. Both desks settle in
TestUSD (6 decimals), but a payout may be in any token. In every native settlement run the origin reported 2,500,000
(2.5 tUSD) and the payout was 1,000,000 (1 tUSD). With the first settlement origin, whose token had 18 decimals, Run 1b's
origin reported 340,000,000,000,000,000,000,000 and the payout was 1,500,000.

## Reclaim, and `ReleasableByProof` {#reclaim}

`reclaim(id)` is the only remedy when no event comes. Only the sponsor, only a `Funded` commitment, only at or after
`reclaimAfter`, and **only while no recorded proof would release it** (audit R-01).

The gate keeps every proof for a key, oldest first (`proofsOfKey(keyId)`). `reclaim` reads that list from the newest
proof back and stops at the first proof recorded before the commit. If it meets a proof that `release` would accept,
it reverts `ReleasableByProof(commitmentId, eventId)`: the payout has been earned, and anyone can release it to the
beneficiary. `releasingProofOf(id)` returns that proof directly, or zero.

A proof from before the commit, of another outcome, or below the minimum does not block a reclaim.

:::warning What is left of the race
Before the proof lands, the sponsor can still reclaim from `reclaimAfter`, even if the origin event has already been
mined: the gate can't see an event whose callback hasn't arrived. Leave at least the delivery latency between the
expected event and `reclaimAfter`. Once the proof is on the gate, the race is over. `MIN_RECLAIM_DELAY` is at least 600
seconds (`MIN_RECLAIM_DELAY_FLOOR`).
:::

The native run reclaim-after-proof-r3 showed R-01 on-chain: after `reclaimAfter`, with the proof on the gate, the
sponsor's `reclaim` was sent as a real transaction and reverted `ReleasableByProof`; the beneficiary's release went
through afterwards. Three other native runs showed the other side: commitments no event matched, `releasingProofOf`
zero, reclaimed by the sponsor after `reclaimAfter` ([reclaim runs](page:evidence/native#reclaim-after-proof)).

## When release or reclaim reverts {#when-release-or-reclaim-reverts}

| Revert | Where | Meaning |
|---|---|---|
| `ReclaimLocked(reclaimAfter)` | `reclaim` | Too early by the chain's clock |
| `NotSponsor(caller, sponsor)` | `reclaim` | Only the sponsor can reclaim |
| `ReleasableByProof(id, eventId)` | `reclaim` | A recorded proof releases it: send `release` instead |
| `ReclaimTooSoon` | `commit` | `reclaimAfter` is earlier than now plus `MIN_RECLAIM_DELAY`. Post-audit Run Db's first attempt hit this: the time was computed at simulation, a few seconds before inclusion |
| `AlreadyCommitted` | `commit` | Same sponsor, key and `requiredTopic0` as an existing or finished commitment |
| `NothingToClaim` | `claim` | No escrowed payout for this token |

Simulate first. `simulateTransaction` (SDK), `wrackline_simulate_transaction` (MCP) and
`POST /v1/transactions/simulate` decode the revert, and your wallet is never asked to sign a failing transaction. Every
contract error is listed on [Errors](page:reference/errors#contracts).

## Deploying the pair {#deploy-order}

The gate needs the watch's address at construction (its callback sender is immutable), and the watch needs the gate to
name a recipient. The cycle is broken on the reactive side: deploy the watch (it counts events as `skippedNoGate`),
deploy the gate with the watch as its callback sender, then call `watch.setGate(gate)` once. A wrong callback sender or
proxy can't be fixed: redeploy the gate, then the watch. See [Run it yourself](page:get-started/run-it-yourself#release-run).

## What the gate trusts {#trust}

- **Two guards on the callback.** `onlyServiceProvider`: the caller is the callback proxy. `onlyCallbackSender`: the
  address Reactive injects is this gate's watch. Mutation tests show removing either fails the suite.
- **No admin.** No owner, no pause, no rescue, no arbitrary call. The external surface is exactly 22 functions, pinned
  by a test.
- **The proxy's word.** The gate trusts the callback proxy to have verified that the origin event really happened.
  Wrackline adds no proof of its own. If the Reactive log feed were wrong, the gate would release.

Functions, events and errors: [Contracts: release stack](page:reference/contracts/release).
