/**
 * What Wrackline does NOT guarantee. Every surface (SDK docs, MCP tool results, API responses, the agent skill) must
 * carry these. They live here so no surface can drop them quietly. Each is observed or enforced, not hypothetical.
 */
export const LIMITS = [
  {
    id: "routed-not-settled",
    text: "ROUTED is not SETTLED. Wrackline releases a payout against a proven origin event. It does not prove the origin obligation is economically complete.",
  },
  {
    id: "no-absence-detection",
    text: "It cannot detect an event that never happens. The only remedy is the sponsor's timelocked reclaim.",
  },
  {
    id: "no-delivery-ack",
    text: "Reactive Network gives no acknowledgement for a callback. 'requested' means asked, not delivered. The gate's Proven event, in the callback transaction, is the proof that it landed. It moves no money: the payout needs a separate release transaction (anyone may send it), whose Wracklined event is the receipt.",
  },
  {
    id: "commit-before-event",
    text: "Commit before the event. A proof releases only commitments funded BEFORE it was recorded (exact on-chain ordering). A proof recorded before the commit can never release it.",
  },
  {
    id: "release-race",
    text: "Leave time for delivery before reclaimAfter. Once a proof that would release a commitment is on the gate, the sponsor can no longer reclaim it (the gate reverts ReleasableByProof). Until that proof lands, from reclaimAfter the sponsor can still reclaim a funded commitment, even if the origin event has already happened.",
  },
  {
    id: "debt-is-silent",
    text: "A watch or gate that owes money stops receiving events with no error. Observed live: the first event can still arrive, then debt accrues and later events are lost. Funding restores delivery for new events only. Missed events are not replayed.",
  },
  {
    id: "payout-not-origin-amount",
    text: "The payout is the committed amount in the committed token. The origin's reported amount is in the origin's own units (both origins settle in TestUSD, 6 decimals, but a payout may be in any token) and is never the payout.",
  },
  {
    id: "testnet-unaudited",
    text: "Testnet only, with test tokens. Reviewed internally. Not for real funds.",
  },
  {
    id: "not-independent",
    text: "The live origins (SettlementDesk and SagaDesk) are Wrackline's own demo contracts, deployed and driven by the same operator who runs Wrackline. Runs against them show the pieces working together, not an unrelated party's event releasing a payout.",
  },
] as const;

/** The id of one of the {@link LIMITS}. */
export type LimitId = (typeof LIMITS)[number]["id"];

/** The limits as plain strings, for surfaces that want a flat list. */
export function limitTexts(): string[] {
  return LIMITS.map((l) => l.text);
}

/**
 * Observed cost of one `react()` on Reactive Lasna, in REACT wei. Four live measurements:
 * 0.0172 and 0.0154 (funded watches), 0.0188 (the first run of an unfunded watch), 0.0154 (event 3 of the same).
 * Used only for the "events remaining" estimate. It is an estimate, not a quote.
 */
export const OBSERVED_REACT_COST_PER_EVENT_WEI = 20_000_000_000_000_000n; // 0.02 REACT, rounded up from 0.0188
