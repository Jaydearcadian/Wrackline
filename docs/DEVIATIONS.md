# Deviations from the planning notes

This build started from a deliberation in the Reed ledger (thought `881e60237e63` and its children, 2026-11-28). The
council wrote those notes before anyone read the origin contracts. This page has two parts: **corrections**, where an
on-chain fact contradicted something the notes said, and **additions**, where this build made a decision the notes did
not cover. Only the first part is a disagreement with the notes.

## Part 1. Corrections: the notes assumed something the chains contradict

| # | The notes said | What is true | What the build does |
|---|---|---|---|
| 1 | Subscribe to `SettlementExecuted(bytes32,bytes32,uint256)` | That signature does not exist. The deployed Cleara V2 event has **nine** fields and three indexed topics. `topic0` is `0xd06c6eeb...2752` | `OriginEvents.CLEARA_SETTLEMENT_EXECUTED` uses the real hash. `test/OriginEvents.t.sol` re-derives it, and `script/preflight.sh` finds it inside deployed bytecode |
| 2 | The event yields a `residual` amount to route | It carries the settled `amount` and a `residualId`. There is no residual amount | The commitment is keyed on `obligationId` (topic1). The payout is the sponsor's committed amount, never the origin's |
| 3 | A `ResidualRouter` on Base Sepolia moves the residual to a beneficiary | Cleara's token lives on **Ethereum Sepolia**. A Base contract cannot move it | The gate releases a **pre-funded destination-chain commitment** once the origin event is proven. It moves its own escrow, not Cleara's money |
| 4 | An adapter is assumed on Base Sepolia (kill test K1) | The notes' own later finding stands: it is on Sepolia (11155111), and Cleara documents Base as unsupported | The real Cleara origin is subscribed on Sepolia. The destination stays Base Sepolia |
| 5 | Money is 6-decimal USDC; dust floor in 6-decimal units | Cleara's mock token has **18** decimals. Talos' has 6 | Dust floors are per origin, in that origin's units. A test pins that an 18-decimal floor cannot block a 6-decimal amount |
| 6 | Whether the first payload slot is reserved was disputed, then retracted, then resolved | It is real. The network overwrites the first 160 bits of the callback payload | `route`'s first parameter is the reserved `address rvmId_`. The watch passes `address(0)`. The test harness reproduces the overwrite |
| 7 | `WracklineEmitter` shipped as the default origin (the notes' own drift check flagged this as weakening Integration) | A mock cannot prove integration with a real system | Real origins are the default (`ORIGIN_MODE=real`). The emitter is a labelled, owner-only test harness, the evidence tool prints a `MOCK` notice, and since audit C-06 no deploy mode puts it in the same watch as real origins (`ORIGIN_MODE=both` was removed) |

## Part 2. Additions: decisions this build made that the notes did not cover

| # | Decision | Reason |
|---|---|---|
| A | The gate guards `route` twice, with `onlyServiceProvider` and `onlyCallbackSender` | The Reactive docs say either alone is exploitable. Mutation tests confirm removing either one fails the suite |
| B | Idempotency is keyed on the origin **log** (chain, emitter, `txHash`, `logIndex`). Commitments are one-shot by status | Talos events have no unique settlement id, and the network can redeliver a log |
| B2 | The callback records a proof and anyone releases matching commitments with `release(id, eventId)`. Commitment ids include the sponsor, and a commitment may require one origin event signature (audit C-05, C-13) | With one global commitment per key, anyone could squat a key and block the real sponsor forever. Separating proof from payout lets any number of sponsors commit to one key |
| C | The token payout (in `release`) is gas-capped at 100,000, bounded to 32 bytes of return data, and falls back to a per-beneficiary escrow with `claim()` | A sponsor chooses the token. Tests cover revert, `false`, gas burn and a return bomb |
| D | Recovery for a missing origin event is a sponsor-only `reclaim` after a minimum delay of at least 10 minutes | The notes already knew the primitive cannot detect absence. This build supplies the only possible remedy and documents it as a limit, including the reclaim-vs-release race at `reclaimAfter` |
| E | Tests use a small Omni-native harness (`test/utils/OmniHarness.sol`) plus fork tests, not `reactive-test-lib` | The library simulates only the deprecated `Callback` event and has no `requestCallbackV_1_0` |
| F | The watch subscribes to `SagaRolledBack` as well as `SagaRecovered`, and not to `SagaContained` | Talos emits a different event by outcome. `SagaContained` reports the amount still *unresolved*, so releasing on it would be backwards |
| G | `react()` never reverts, and counts events (`seen`) before any filtering | A revert is billed in full. The counter separates "no logs arrived" from "logs arrived and were skipped" |

## Facts the notes could not have known, now confirmed

- The real Cleara and Talos addresses and ABIs exist and are live (`docs/ORIGINS.md`).
- A real Talos recovery log exists (119,400,000 units, matching the "119.4M" in the notes). It is a test fixture.
- The Reactive system contract on Lasna accepts our subscriptions and `requestCallbackV_1_0`, and emits
  `CallbackRequest` with the documented indexed fields. Verified on a fork, not assumed.
- 400,000 callback gas covers the measured worst case (about 215,000 before the audit; about 122,000 since `route` only
  records a proof) plus a 100,000 proxy-overhead allowance.

## Resolved by the live runs (2026-12-03)

- A deployment of ours works. It is live on three chains (`docs/EVIDENCE.md`). Those runs used the contracts as they were
  before the 2026-12 audit; the fixed contracts need a fresh deployment (`docs/audit/CONTRACT_CHANGES.md`).
- The real network delivers the callback. Two deliveries went through the Base Sepolia proxy via
  `deliverCallback(uint8,bytes)` with the requested 400,000 gas, and the gate released both times.
- A fresh real Cleara and a fresh real Talos event can be produced, because the owner controls both and redeployed them.

## Surprises from the live runs

- `getCallbacks(reactiveTxHash)` on the system contract returned an empty array for both deliveries and stayed empty.
  The docs say empty means "not recorded yet". It is not used as a delivery proof here. Cause unknown.
- The first Cleara deploy left two stray contracts on Sepolia because of a parsing bug in `origins/origins.sh`. Fixed.
- `react()` costs about 0.017 REACT, less than the 0.04 estimated from the gas figures.

## Things that remain unverified

- Independence: the same operator controls Wrackline, Cleara and Talos, so the live runs show the pieces working
  together, not an unrelated party's event releasing a payout.
- The live behaviour of failure cases: an unfunded watch, a gate in debt, a callback under 100,000 gas.
- Whether the earlier, pre-existing Cleara and Talos deployments will ever emit again.
- The required submission fields. The cutoff is **2026-12-05 21:00 WAT** (confirmed by the owner). Confirm the
  submission format on the DoraHacks page.
