# Deviations from the planning notes

This build started from a deliberation in the Reed ledger (thought `881e60237e63` and its children, 2026-11-28). The
council wrote those notes before anyone read the origin contracts. This page has two parts: **corrections**, where an
on-chain fact contradicted something the notes said, and **additions**, where this build made a decision the notes did
not cover. Only the first part is a disagreement with the notes. The corrections were found against the earlier origin
contracts (the first settlement origin and the first saga origin, [ORIGINS.md](ORIGINS.md#the-earlier-origin-contracts)).
Since 2026-12-05 Wrackline watches its own `SettlementDesk` and `SagaDesk` instead (addition H).

## Part 1. Corrections: the notes assumed something the chains contradict

| # | The notes said | What is true | What the build does |
|---|---|---|---|
| 1 | Subscribe to `SettlementExecuted(bytes32,bytes32,uint256)` | That signature does not exist. The first settlement origin's event had **nine** fields and three indexed topics (`topic0` `0xd06c6eeb...2752`) | The watch subscribed to the real hash. It now subscribes to `SettlementDesk`'s `SettlementExecuted(bytes32,address,address,address,uint256)` (`OriginEvents.SETTLEMENT_EXECUTED`). `test/OriginEvents.t.sol` re-derives it, and `script/preflight.sh` finds it inside deployed bytecode |
| 2 | The event yields a `residual` amount to route | It carries the settled `amount` and a `residualId`. There is no residual amount | The commitment is keyed on `obligationId` (topic1). The payout is the sponsor's committed amount, never the origin's |
| 3 | A `ResidualRouter` on Base Sepolia moves the residual to a beneficiary | The settlement origin's token lives on **Ethereum Sepolia**. A Base contract cannot move it | The gate releases a **pre-funded destination-chain commitment** once the origin event is proven. It moves its own escrow, not the origin's money |
| 4 | An adapter is assumed on Base Sepolia (kill test K1) | The notes' own later finding stands: the settlement origin is on Sepolia (11155111) | The settlement origin is subscribed on Sepolia. The destination stays Base Sepolia |
| 5 | Money is 6-decimal USDC; dust floor in 6-decimal units | The first settlement origin's token had **18** decimals, the first saga origin's 6 | Dust floors are per origin, in that origin's units. A test pins that a floor in one origin's units cannot block another's amount. Both current origins settle in TestUSD (6 decimals) |
| 6 | Whether the first payload slot is reserved was disputed, then retracted, then resolved | It is real. The network overwrites the first 160 bits of the callback payload | `route`'s first parameter is the reserved `address rvmId_`. The watch passes `address(0)`. The test harness reproduces the overwrite |
| 7 | `WracklineEmitter` shipped as the default origin (the notes' own drift check flagged this as weakening Integration) | A mock cannot prove integration with a real system | Real origins are the default (`ORIGIN_MODE=real`). The emitter is a labelled, owner-only test harness, the evidence tool prints a `MOCK` notice, and since audit C-06 no deploy mode puts it in the same watch as real origins (`ORIGIN_MODE=both` was removed) |

## Part 2. Additions: decisions this build made that the notes did not cover

| # | Decision | Reason |
|---|---|---|
| A | The gate guards `route` twice, with `onlyServiceProvider` and `onlyCallbackSender` | The Reactive docs say either alone is exploitable. Mutation tests confirm removing either one fails the suite |
| B | Idempotency is keyed on the origin **log** (chain, emitter, `txHash`, `logIndex`). Commitments are one-shot by status | Saga events have no unique settlement id, and the network can redeliver a log |
| B2 | The callback records a proof and anyone releases matching commitments with `release(id, eventId)`. Commitment ids include the sponsor, and a commitment may require one origin event signature (audit C-05, C-13) | With one global commitment per key, anyone could squat a key and block the real sponsor forever. Separating proof from payout lets any number of sponsors commit to one key |
| C | The token payout (in `release`) is gas-capped at 100,000, bounded to 32 bytes of return data, and falls back to a per-beneficiary escrow with `claim()` | A sponsor chooses the token. Tests cover revert, `false`, gas burn and a return bomb |
| D | Recovery for a missing origin event is a sponsor-only `reclaim` after a minimum delay of at least 10 minutes | The notes already knew the primitive cannot detect absence. This build supplies the only possible remedy and documents it as a limit, including the reclaim-vs-release race at `reclaimAfter` |
| E | Tests use a small Omni-native harness (`test/utils/OmniHarness.sol`) plus fork tests, not `reactive-test-lib` | The library simulates only the deprecated `Callback` event and has no `requestCallbackV_1_0` |
| F | The watch subscribes to `SagaRolledBack` as well as `SagaRecovered`, and not to `SagaContained` or `SagaCompleted` | A saga emits a different event per outcome. The first saga origin's `SagaContained` reported the amount still *unresolved*, so releasing on it would be backwards. `SagaDesk`'s `SagaCompleted` means the job finished, which is not a release condition here |
| G | `react()` never reverts, and counts events (`seen`) before any filtering | A revert is billed in full. The counter separates "no logs arrived" from "logs arrived and were skipped" |
| H | Wrackline ships its own origins: `SettlementDesk` (Sepolia), `SagaDesk` (Base Sepolia) and `TestUSD` on both, and every stack was redeployed on them on 2026-12-05 | Their ids derive from the debtor or agent (`obligationIdOf`, `sagaIdOf`), so nobody can produce an event for someone else's obligation or saga. One 6-decimal token pays settlements, payouts, vaults and clearing. `script/drive.sh` drives them with one deployer key |

## Facts the notes could not have known, now confirmed

- The earlier origin contracts' addresses and ABIs existed and were live.
- A recorded `SagaRecovered` log exists on Base Sepolia (119,400,000 units, matching the "119.4M" in the notes). It is a
  test fixture.
- The Reactive system contract on Lasna accepts our subscriptions and `requestCallbackV_1_0`, and emits
  `CallbackRequest` with the documented indexed fields. Verified on a fork, not assumed.
- 400,000 callback gas covers the measured worst case (about 215,000 before the audit; about 122,000 since `route` only
  records a proof) plus a 100,000 proxy-overhead allowance.

## Resolved by the live runs (2026-12-03)

- A deployment of ours works. It is live on three chains (`docs/EVIDENCE.md`).
- The real network delivers the callback. Two deliveries went through the Base Sepolia proxy via
  `deliverCallback(uint8,bytes)` with the requested 400,000 gas, and the gate released both times.
- Fresh origin events can be produced, because the same operator deployed the origin contracts.

## Resolved by the live runs (2026-12-05)

- On the native origins, 11 release runs (5 settlement, 5 saga, 1 reclaim refused after the proof) verified end to end,
  with 1 to 2 s from origin block to destination block. 19 attack transactions sent on-chain all reverted
  ([`evidence/native/SUMMARY.md`](evidence/native/SUMMARY.md)).

## Surprises from the live runs

- `getCallbacks(reactiveTxHash)` on the system contract returned an empty array for both deliveries and stayed empty.
  The docs say empty means "not recorded yet". It is not used as a delivery proof here. Cause unknown.
- The first deploy of the settlement origin left two stray contracts on Sepolia because of a parsing bug in the deploy
  script of that time (since removed).
- `react()` costs about 0.017 REACT, less than the 0.04 estimated from the gas figures.

## Things that remain unverified

- Independence: the same operator controls Wrackline and both origin desks, so the live runs show the pieces working
  together, not an unrelated party's event releasing a payout.
- The live behaviour of the gate-side failure cases: a gate in debt, a callback under 100,000 gas. (An unfunded watch was
  shown live in Run E.)
- The required submission fields. The cutoff is **2026-12-05 21:00 WAT** (confirmed by the owner). Confirm the
  submission format on the DoraHacks page.
