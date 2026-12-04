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
| `no-absence-detection` | Nothing fires when an event does not happen. Set `reclaimAfter` so the sponsor can take the payout back | Run Db: a commitment no event could match, reclaimed after its delay |
| `no-delivery-ack` | Read the destination chain. `Proven` in the callback means it landed; `Wracklined` in the release means it paid | `verifyRun` checks both |
| `commit-before-event` | Fund the commitment first. A proof recorded before the commit reverts `ProvenBeforeCommit` forever | One counter orders commits and proofs exactly |
| `release-race` | Leave the delivery latency between the expected event and `reclaimAfter`. Once the proof is on the gate, `reclaim` reverts `ReleasableByProof` | Run 1b simulated that revert live |
| `debt-is-silent` | Fund every reactive contract and destination, then keep reading them. A failed read is `unknown`, never healthy | Run E: one event lost with no error, never replayed |
| `payout-not-origin-amount` | Commit the amount you mean to pay, in the token's units. Run 1b's origin reported 340,000 at 18 decimals; the payout was 1.50 test USDC at 6 | The receipt shows both |
| `testnet-unaudited` | Ethereum Sepolia, Base Sepolia and Reactive Lasna, test tokens only. An internal review found and fixed issues; none of it is an independent audit | [Security](page:learn/security) |
| `not-independent` | One operator deployed and controls every contract here, including the Cleara and Talos origins. The runs show the pieces working together | [Evidence](page:evidence/post-audit) |

## Limits of the other two uses {#other-uses}

The list above is the SDK's. The breaker and clearing pages add their own, stated where they apply:

- **Freeze contains; it does not prevent.** An exploit finished in one transaction is over before any message arrives.
  Detection trusts whoever can emit its metric, and its latch leaves a gap until the owner re-arms.
  [How freeze works](page:learn/freeze#limits).
- **Net can't see a debt nobody registers**, and epoch griefing (audit R-02) is still open.
  [How net works](page:learn/net#griefing).
