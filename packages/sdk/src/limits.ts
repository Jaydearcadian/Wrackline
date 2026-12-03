/**
 * What Wrackline does NOT guarantee. Every surface (SDK docs, MCP tool results, API responses, the agent skill) must
 * carry these. They live here so no surface can drop them quietly. Each is observed or enforced, not hypothetical.
 */
export const LIMITS = [
  {
    id: "routed-not-settled",
    text: "ROUTED is not SETTLED. Wrackline releases a payout when an origin event is proven. It does not prove the origin obligation is economically complete.",
  },
  {
    id: "no-absence-detection",
    text: "It cannot detect an event that never happens. The only remedy is the sponsor's timelocked reclaim.",
  },
  {
    id: "no-delivery-ack",
    text: "Reactive Network gives no acknowledgement for a callback. 'requested' means asked, not delivered. The gate's Wracklined event is the proof.",
  },
  {
    id: "commit-before-event",
    text: "Commit before the event. An event that arrives with no funded commitment is consumed and is not retroactively released.",
  },
  {
    id: "debt-is-silent",
    text: "A watch or gate that owes money stops receiving events with no error. Observed live: the first event can still arrive, then debt accrues and later events are lost. Funding restores delivery for new events only. Missed events are not replayed.",
  },
  {
    id: "payout-not-origin-amount",
    text: "The payout is the committed amount in the committed token. The origin's reported amount is in the origin's own units (Cleara's mock token is 18 decimals, Talos' is 6) and is never the payout.",
  },
  {
    id: "testnet-unaudited",
    text: "Testnet only. Not audited. Not for real funds.",
  },
  {
    id: "not-independent",
    text: "The live Cleara and Talos origins are the owner's unmodified code, freshly deployed by the same operator who runs Wrackline. Runs against them show the pieces working together, not an unrelated party's event releasing a payout.",
  },
] as const;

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
