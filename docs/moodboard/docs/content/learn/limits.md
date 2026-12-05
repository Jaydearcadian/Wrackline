---
title: Limits
kicker: Learn
description: What Wrackline does not guarantee. All nine limits, word for word from the SDK, then what each means in practice.
sources: packages/sdk/src/limits.ts
---

These come from `LIMITS` in [`packages/sdk/src/limits.ts`](src:packages/sdk/src/limits.ts) at {{source.commit}}. The SDK
exports them, every MCP tool result and every API response carries them, and `GET /v1/limits` lists them. Each is
observed or enforced, not hypothetical. Repeat them in your own product.

## The {{limits.count}} limits, word for word {#list}

<!-- gen:limits -->

## What each means in practice {#practice}

| Limit | In practice | Where it shows |
|---|---|---|
| `routed-not-settled` | A `Wracklined` receipt means an origin event was proven and a payout moved. Whether the obligation behind that event is complete is outside what the gate can see | [How release works](page:learn/release) |
| `no-absence-detection` | Nothing fires when an event does not happen. Set `reclaimAfter` so the sponsor can take the payout back | [Native runs](page:evidence/native#reclaim-no-event): three commitments no event matched, reclaimed after their delay |
| `no-delivery-ack` | Read the destination chain. `Proven` in the callback means it landed; `Wracklined` in the same callback means it paid | `verifyRun` checks both |
| `commit-before-event` | Fund the commitment first. A proof recorded before the commit reverts `ProvenBeforeCommit` forever | One counter orders commits and proofs exactly |
| `release-race` | Leave the delivery latency between the expected event and `reclaimAfter`. Once the proof is on the gate, `reclaim` reverts `ReleasableByProof` | [reclaim-after-proof-r3](page:evidence/native#reclaim-after-proof) sent that reclaim on-chain and it reverted |
| `debt-is-silent` | Fund every reactive contract and destination, then keep reading them. A failed read is `unknown`, never healthy | [Run E](page:evidence/pre-audit#run-e): one event lost with no error, never replayed |
| `payout-not-origin-amount` | Commit the amount you mean to pay, in the token's units. In the native settlement runs the origin reported 2,500,000 (2.5 tUSD) and the payout was 1,000,000 (1 tUSD) | The receipt shows both |
| `testnet-unaudited` | Ethereum Sepolia, Base Sepolia and Reactive Lasna, test tokens only. An internal review found and fixed issues before the current deployment | [Security](page:learn/security) |
| `not-independent` | The origins, `SettlementDesk` and `SagaDesk`, are Wrackline's own demo contracts. One operator deployed and drives every contract here. The runs show the pieces working together | [Native runs](page:evidence/native) |

## Limits of the other two uses {#other-uses}

The list above is the SDK's. The breaker and clearing pages add their own, stated where they apply:

- **Freeze contains; it does not prevent.** An exploit finished in one transaction is over before any message arrives.
  Detection trusts whoever can emit its metric, and its latch leaves a gap until the owner re-arms.
  [How freeze works](page:learn/freeze#limits).
- **A release trusts the party that produces its event.** A settlement's debtor decides when, or whether, to settle (its
  id binds the creditor and token, so it can't fake one: audit O-01, fixed), and a saga's agent alone picks the outcome.
  [Origins](page:reference/contracts/origins#ids).
- **Net can't see a debt nobody registers**, and epoch griefing (audit R-02) is still open.
  [How net works](page:learn/net#griefing).
