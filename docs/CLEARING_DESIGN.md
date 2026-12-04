# Reactive-native clearing (EXPERIMENT: built and run live)

**Status: built, offline-tested (12 tests incl. fuzzed netting invariants, `test/clearing/`), and run live once on
testnet (`docs/EVIDENCE.md` Run I: a 3-party ring, 240 gross netted to 40 moved). Merged into `main` via PR #1. Not
audited.** Tooling: the SDK's `clearing` slice, the `clearing_*` MCP tools and `/v1/clearing/*` routes, `script/deploy.sh
clearing`, and the web app's Net page (`docs/DEVELOPERS.md`). The design choices below still stand; this header replaces the
earlier "nothing is built yet" note. Contracts: `src/clearing/ClearingMath.sol`, `ObligationLedger.sol`,
`ClearingEngine.sol`, `SettlementVault.sol`.

## What this is

Clearing, in the sense Cleara uses the word, reduces a set of reciprocal obligations to the smaller set of payments that
actually has to move. If A owes B 100 and B owes A 60, the gross is 160 but only 40 has to cross. With many parties the
saving is larger. The remainder is the **net residual**, and only that is settled.

The existing Cleara does this on Creditcoin, with the settlement adapter we wrapped living on Sepolia. This design puts the
**clearing logic itself on Reactive Network**: the reactive contract is the clearing engine. Nothing here reuses Cleara's
code. It borrows only the idea.

## Why it fits the primitive

| What clearing needs | What Reactive gives |
|---|---|
| Learn of obligations as they are created, on any chain | Subscriptions to an event on a contract on any supported chain |
| Keep running positions per participant | A reactive contract has ordinary storage on Lasna |
| Do something when a clearing round is requested | `react()` on a second subscribed event |
| Move money on the chain where the obligation lives | `requestCallbackV_1_0` to a contract on that chain |
| No operator watching and pressing a button | The trigger is an on-chain event, not a bot |

One engine on Lasna can serve ledgers on several chains at once. That is the part a single-chain clearing house cannot do,
and it is the honest reason to build this on Reactive and not elsewhere.

## Components

```
 ORIGIN CHAIN (each of Sepolia, Base Sepolia)                REACTIVE LASNA
 ------------------------------------------                  ------------------------
 ObligationLedger  --ObligationRegistered-->  ClearingEngine (reactive contract)
                   --ClearingRequested----->    keeps net positions per (ledger, epoch, token, participant)
                                                clears an epoch once all its obligations have been seen
                                                computes at most (participants - 1) payments per token
 SettlementVault   <--------callback----------  requestCallback: applyNetting(...) per payment
   holds participants' collateral
   moves balances, emits Cleared / Shortfall
```

**`ObligationLedger`** (one per chain). A debtor registers an obligation they owe: `register(creditor, token, amount, dueAt)`.
It is the debtor who calls it, so nobody can create a debt against someone else. It emits `ObligationRegistered`. A fixed
`clearer` address closes an epoch with `requestClearing()`, which emits `ClearingRequested(epoch, obligationCount)`.

**`ClearingEngine`** (reactive, Lasna). Subscribes to both events on each configured ledger. On each obligation it updates
the debtor's and creditor's net position for that token. When a clearing request arrives it waits until it has seen exactly
`obligationCount` obligations for that epoch, then clears. It never reverts in `react()`.

**`SettlementVault`** (one per chain, a callback contract). Participants deposit collateral. The engine's callback moves a
net payer's balance to a net receiver's, and emits an event. The receiver withdraws.

## The decisions I made, and why you may want to change them

| # | Decision | Why | The alternative |
|---|---|---|---|
| 1 | **Multilateral netting per (chain, token)** | Gives the largest reduction and the same code serves two parties or twenty | Bilateral only: simpler, smaller reduction |
| 2 | **Netting never crosses chains or tokens** | A balance on one chain cannot pay a debt on another. Pretending otherwise would need a price and a bridge | Cross-chain netting needs an oracle and settlement bridge. Out of scope and easy to get wrong |
| 3 | **The debtor registers their own obligation** | Prevents forged debts. A fake debt only ever hurts the person who made it | Creditor registration, or two-sided confirmation: safer against collusion, more transactions |
| 4 | **Trigger is an event (`requestClearing`), not a cron** | Cron bills REACT on every tick whether or not anything happens | Cron: no human needed, but costs REACT continuously, and a funded-for-one-event engine would go silent |
| 5 | **`ClearingRequested` carries the obligation count, and the engine clears only when it has seen that many** | Makes clearing correct even if logs arrive out of order. I could not verify Reactive's ordering guarantee, so I did not assume it | Trust ordering: simpler, and wrong if the assumption fails |
| 6 | **Settlement is internal balance movement inside the vault, then the receiver withdraws** | A callback that makes an external token transfer can fail and still bills the vault. Moving a balance cannot fail | Direct transfers in the callback: fewer steps, riskier |
| 7 | **Insufficient collateral is a recorded `Shortfall`, not a revert, and anyone can retry once the payer funds** | Reverting a callback still bills the vault and leaves no reason. A stored shortfall can be retried locally with no engine involvement | Revert and rely on re-clearing: the engine cannot replay |
| 8 | **Hard caps: 8 participants and 2 tokens per epoch, enforced by the ledger** | `react()` loops, and each payment is a billed callback. The cap bounds the worst case (14 callbacks) | Larger caps need a gas model I have not measured |
| 9 | **One epoch is independent of the next** | Keeps the engine's state small and the accounting provable | Carry unsettled residuals forward: more state, more failure modes |

## What the primitive cannot do, so this design does not claim it

- **It cannot detect that someone failed to pay.** There is no absence trigger. A payer with insufficient collateral
  produces a `Shortfall` only because the callback *ran*. A payer who never deposits and is never netted against is invisible.
  Default handling is out of scope.
- **It cannot confirm a callback arrived.** Same as Wrackline: no acknowledgement. The vault's `Cleared` event is the proof.
- **It is exposed to the silent-debt failure.** An engine with no REACT stops receiving events with no error. Clearing then
  never happens and nothing says so. This is the failure Run E demonstrated, and it matters more here because a missed
  `ClearingRequested` means an epoch never clears. The detector (`diagnoseWatch`) would be extended to cover the engine.
- **It is not Cleara.** It does not reproduce Cleara's financing, facility, encumbrance or attestation layers. It is a
  netting engine and a settlement vault.
- **It is not audited, it is testnet, and the same operator would control every contract**, as with the rest of this stack.

## Invariants to test (the acceptance criteria)

1. **Conservation.** For every token in an epoch, the sum of net positions is exactly zero.
2. **Full clearing.** After applying the engine's payments, every participant's position for that epoch is exactly zero:
   each net payer pays exactly their net, each net receiver receives exactly theirs.
3. **No inflation.** The sum of payments equals the sum of positive net positions, and is no greater than gross.
4. **Reduction is real.** `gross - settled >= 0`, with equality only when nothing nets.
5. **Exactly once.** An epoch clears at most once. A duplicate `ClearingRequested` or a redelivered log changes nothing.
6. **Order independence.** Delivering the same epoch's logs in any order, including the clearing request first, gives the
   same payments.
7. **`react()` never reverts**, for any input, including a participant over the cap.
8. **The vault moves value only on an authenticated callback** from the callback proxy carrying the engine's address, and only
   for its own ledger.
9. **A failing or short payer cannot fail the callback**, and a shortfall is retryable by anyone once funded.
10. **Vault solvency.** The vault's token balance equals the sum of participant balances. No path creates or destroys value.

## What I would build, in order, and what I would verify live

1. Contracts and offline tests for the ten invariants above, including fuzzing and mutation checks, as for the gate.
2. A fork test against the real Lasna system contract.
3. A live run: two ledgers on two chains, several participants, one epoch each, and the engine on Lasna clearing both.
   Evidence read back from the chains with a verifier in the same style as `evidence.sh`.
4. A live failure run: an unfunded engine, as in Run E, to show the epoch that never clears.

**Cost and time, honestly.** This is a new product, not a tweak. A tested first version is on the order of a day of focused
work, and a live multi-chain run adds to that. With about 42 hours to the cutoff it competes with everything else for time. I
would not let it put the working, verified Wrackline submission at risk. I would build it on a branch, and it enters the
submission only if it is finished, tested and run live in time.

## Questions only you can answer

1. **Is this the right reading?** Specifically: the engine nets obligations on Reactive and releases only the residual, rather
   than, say, a different mechanism you have in mind.
2. **The name.** I have called the slice `clearing`. If it is to be called Cleara, that is your brand decision, and it should be
   made knowing the existing Cleara (Creditcoin) is a different codebase.
3. **Decisions 1 to 9 above.** Which would you change?
4. **Priority against the submission.** Should this go in before the Dec 5 cutoff, or is it the roadmap the submission
   describes?
