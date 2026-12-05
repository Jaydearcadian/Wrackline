# Product

## Persona

A **payer-side operator** at a small treasury, DAO, or clearing participant who owes someone money conditional on an
event on a different chain, and who is tired of running or trusting a keeper bot for it.

Secondary: the **beneficiary**, who wants to see why and when they were paid without trusting the operator.

## Jobs to be done

| Job | Today | With Wrackline |
|---|---|---|
| "Pay B when X happens on chain A" | a bot watches A and sends on B | lock once, it releases itself |
| "Prove why B was paid" | screenshots and logs | one `Wracklined` receipt naming the origin transaction |
| "Get my money back if X never happens" | manual, social | `reclaim` after the delay |

## v1 scope (what ships for the buildathon)

- One watch contract, one gate contract, three origin events (`SettlementExecuted` from `SettlementDesk`,
  `SagaRecovered` and `SagaRolledBack` from `SagaDesk`). The desks and `TestUSD` are Wrackline's own demo origins.
- Commit, proof, release, reclaim, escrow fallback and claim.
- The same stack used to freeze (breaker and detection) and to net (clearing).
- Preflight, drive and evidence scripts that read results back from the chains.
- Deploy scripts and a runbook for Sepolia, Lasna and Base Sepolia.
- SDK, MCP server, HTTP API, agent skill and a static web app. None holds a key.
- A mock origin for repeatable demos, always labelled.

## Non-goals

- Mainnet. Multi-sponsor accounting beyond independent commitments. Fees. Governance.
- Proving the origin obligation is settled.
- Detecting missing events. Acknowledging delivery.
- Wrapping or moving the origin's own tokens. A settlement's TestUSD stays on Ethereum Sepolia.
- Any origin beyond the three events above.

## Success metrics

| Metric | Target | How measured |
|---|---|---|
| One end-to-end release recorded with every hop read back from a chain | 1 | `script/evidence.sh` exits 0 |
| Offline test suite green | 100% | `forge test` |
| Origin facts reproducible by a stranger | yes | `script/preflight.sh origins` exits 0 |
| Stated limits present in every user-facing document | yes | review against `docs/SUBMISSION.md` checklist |
| Share of evidence rows that disclose a mock origin as mock | 100% | `evidence.sh --mock` notice |

## Risks to the product

- **The origins are not independent.** They are Wrackline's own demo contracts, and one operator controls them and
  Wrackline. Mitigation: say so first, in the README, the evidence file and the video.
- **Gate-side failure behaviour is untested live.** A gate in debt and a sub-100,000-gas request are covered by tests and
  the harness, not by a live run. An unfunded watch was shown live (Run E).
- **Judge questions about design choices.** The notes flagged this as unfixable by code quality. `docs/DEVIATIONS.md`
  and `docs/WHITEPAPER.md` exist to answer them in advance.
