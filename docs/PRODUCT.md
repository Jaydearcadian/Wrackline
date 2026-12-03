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

- One watch contract, one gate contract, three origin events (Cleara settlement, Talos recovered, Talos rolled back).
- Commit, release, reclaim, escrow fallback and claim.
- Preflight and evidence scripts that read results back from the chains.
- Deploy scripts and a runbook for Lasna and Base Sepolia.
- A mock origin for repeatable demos, always labelled.

## Non-goals

- A user interface. A block-explorer link is the interface.
- Mainnet. Multi-sponsor accounting beyond independent commitments. Fees. Governance.
- Proving the origin obligation is settled.
- Detecting missing events. Acknowledging delivery.
- Wrapping or moving the origin's own tokens. Cleara's token stays on Ethereum Sepolia.
- Any new origin beyond the three events above.

## Success metrics

| Metric | Target | How measured |
|---|---|---|
| One end-to-end release recorded with every hop read back from a chain | 1 | `script/evidence.sh` exits 0 |
| Offline test suite green | 100% | `forge test` |
| Origin facts reproducible by a stranger | yes | `script/preflight.sh origins` exits 0 |
| Stated limits present in every user-facing document | yes | review against `docs/SUBMISSION.md` checklist |
| Share of evidence rows that disclose a mock origin as mock | 100% | `evidence.sh --mock` notice |

## Risks to the product

- **The origins are not independent.** One operator controls Wrackline, Cleara and Talos and redeployed the latter two
  for this run. Mitigation: say so first, in the README, the evidence file and the video.
- **Failure behaviour is untested live.** An unfunded watch, a gate in debt and a sub-100,000-gas request are covered by
  tests and the harness, not by a live run.
- **Judge questions about design choices.** The notes flagged this as unfixable by code quality. `docs/DEVIATIONS.md`
  and `docs/WHITEPAPER.md` exist to answer them in advance.
