# Limits

> What Wrackline does not guarantee. All nine limits, word for word from the SDK, then what each means in practice.

These come from `LIMITS` in [`packages/sdk/src/limits.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/limits.ts) at 76cd8e2. The SDK
exports them, every MCP tool result and every API response carries them, and `GET /v1/limits` lists them. Each is
observed or enforced, not hypothetical. Repeat them in your own product.

## The 9 limits, word for word

1. **`routed-not-settled`**. ROUTED is not SETTLED. Wrackline releases a payout against a proven origin event. It does not prove the origin obligation is economically complete.
2. **`no-absence-detection`**. It cannot detect an event that never happens. The only remedy is the sponsor's timelocked reclaim.
3. **`no-delivery-ack`**. Reactive Network gives no acknowledgement for a callback. 'requested' means asked, not delivered. The gate's Proven event, in the callback transaction, is the proof that it landed. It moves no money: the payout needs a separate release transaction (anyone may send it), whose Wracklined event is the receipt.
4. **`commit-before-event`**. Commit before the event. A proof releases only commitments funded BEFORE it was recorded (exact on-chain ordering). A proof recorded before the commit can never release it.
5. **`release-race`**. Leave time for delivery before reclaimAfter. Once a proof that would release a commitment is on the gate, the sponsor can no longer reclaim it (the gate reverts ReleasableByProof). Until that proof lands, from reclaimAfter the sponsor can still reclaim a funded commitment, even if the origin event has already happened.
6. **`debt-is-silent`**. A watch or gate that owes money stops receiving events with no error. Observed live: the first event can still arrive, then debt accrues and later events are lost. Funding restores delivery for new events only. Missed events are not replayed.
7. **`payout-not-origin-amount`**. The payout is the committed amount in the committed token. The origin's reported amount is in the origin's own units (both origins settle in TestUSD, 6 decimals, but a payout may be in any token) and is never the payout.
8. **`testnet-unaudited`**. Testnet only, with test tokens. Reviewed internally. Not for real funds.
9. **`not-independent`**. The live origins (SettlementDesk and SagaDesk) are Wrackline's own demo contracts, deployed and driven by the same operator who runs Wrackline. Runs against them show the pieces working together, not an unrelated party's event releasing a payout.

## What each means in practice

| Limit | In practice | Where it shows |
|---|---|---|
| `routed-not-settled` | A `Wracklined` receipt means an origin event was proven and a payout moved. Whether the obligation behind that event is complete is outside what the gate can see | [How release works](release.md) |
| `no-absence-detection` | Nothing fires when an event does not happen. Set `reclaimAfter` so the sponsor can take the payout back | [Native runs](../evidence/native.md#reclaim-no-event): three commitments no event matched, reclaimed after their delay |
| `no-delivery-ack` | Read the destination chain. `Proven` in the callback means it landed; `Wracklined` in the same callback means it paid | `verifyRun` checks both |
| `commit-before-event` | Fund the commitment first. A proof recorded before the commit reverts `ProvenBeforeCommit` forever | One counter orders commits and proofs exactly |
| `release-race` | Leave the delivery latency between the expected event and `reclaimAfter`. Once the proof is on the gate, `reclaim` reverts `ReleasableByProof` | [reclaim-after-proof-r3](../evidence/native.md#reclaim-after-proof) sent that reclaim on-chain and it reverted |
| `debt-is-silent` | Fund every reactive contract and destination, then keep reading them. A failed read is `unknown`, never healthy | [Run E](../evidence/pre-audit.md#run-e): one event lost with no error, never replayed |
| `payout-not-origin-amount` | Commit the amount you mean to pay, in the token's units. In the native settlement runs the origin reported 2,500,000 (2.5 tUSD) and the payout was 1,000,000 (1 tUSD) | The receipt shows both |
| `testnet-unaudited` | Ethereum Sepolia, Base Sepolia and Reactive Lasna, test tokens only. An internal review found and fixed issues before the current deployment | [Security](security.md) |
| `not-independent` | The origins, `SettlementDesk` and `SagaDesk`, are Wrackline's own demo contracts. One operator deployed and drives every contract here. The runs show the pieces working together | [Native runs](../evidence/native.md) |

## Limits of the other two uses

The list above is the SDK's. The breaker and clearing pages add their own, stated where they apply:

- **Freeze contains; it does not prevent.** An exploit finished in one transaction is over before any message arrives.
  Detection trusts whoever can emit its metric, and its latch leaves a gap until the owner re-arms.
  [How freeze works](freeze.md#limits).
- **A release trusts the party that produces its event.** A settlement's debtor decides when, or whether, to settle (its
  id binds the creditor and token, so it can't fake one: audit O-01, fixed), and a saga's agent alone picks the outcome.
  [Origins](../reference/contracts/origins.md#ids).
- **Net can't see a debt nobody registers**, and epoch griefing (audit R-02) is still open.
  [How net works](net.md#griefing).
