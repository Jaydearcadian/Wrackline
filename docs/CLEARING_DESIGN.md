# Reactive-native clearing

**Status: built, offline-tested (fuzzed netting invariants in `test/clearing/`, audit regressions in `test/audit_poc/`),
and run live on testnet. Not independently audited.** On 2026-12-05 the current stack cleared three epochs in TestUSD:
240 gross netted to 40 moved, 70 to 30, and 60 to 50, each settled 1 s after the close
([EVIDENCE.md](EVIDENCE.md#clearing-epochs)). The first live run was Run I on the pre-audit contracts (240 to 40).
Tooling: the SDK's `clearing` slice, the `clearing_*` MCP tools and `/v1/clearing/*` routes, `script/deploy.sh
clearing`, and the web app's Net page ([DEVELOPERS.md](DEVELOPERS.md)). Contracts: `src/clearing/ClearingMath.sol`,
`ObligationLedger.sol`, `ClearingEngine.sol`, `SettlementVault.sol`.

**Audit changes (2026-12, findings C-01 to C-04, C-11, C-12, C-15).** Registering an obligation now locks the debtor's
collateral in the vault, the ledger enforces the participant cap and an amount range, the engine de-duplicates by
sequence number and survives any failure of the clearing math, and an epoch whose settlement never lands can be unwound by
anyone after a deadline. The current stack was deployed on 2026-12-05 (`deployments/clearing.env`, `DEPLOYMENTS.clearing` in the SDK), with
the same `MAX_PARTICIPANTS` (8) on the ledger and the engine, both read back (audit R-05). In the 2026-12-05 runs a
`register` from an address with no deposit reverted `InsufficientBalance` on-chain, and an oversized one reverted
`AmountTooLarge`. Constructor, function and event changes are listed in
`docs/audit/CONTRACT_CHANGES.md`.

**Epoch griefing (audit R-02, open).** The ledger's participant cap means sybils holding one token unit each can fill an
epoch, so honest registrations revert. Every lock comes back at settlement, so it costs the attacker nothing, while each
epoch bills the engine and the vault. Mitigations: a member allowlist on the ledger (not built) or a large `MIN_AMOUNT`
(the deployed ledger uses 1), plus monitoring the engine's and vault's funding (`monitorAll`, the web board).

## What this is

Clearing reduces a set of reciprocal obligations to the smaller set of payments that actually has to move. If A owes B 100 and B owes A 60, the gross is 160 but only 40 has to cross. With many parties the
saving is larger. The remainder is the **net residual**, and only that is settled.

This design puts the **clearing logic itself on Reactive Network**: the reactive contract is the clearing engine.

## Why it fits the primitive

| What clearing needs | What Reactive gives |
|---|---|
| Learn of obligations as they are created, on any chain | Subscriptions to an event on a contract on any supported chain |
| Keep running positions per participant | A reactive contract has ordinary storage on Lasna |
| Do something when a clearing round is requested | `react()` on a second subscribed event |
| Move money on the chain where the obligation lives | `requestCallbackV_1_0` to a contract on that chain |
| No operator watching and pressing a button | The trigger is an on-chain event, not a bot |

One engine on Lasna could serve ledgers on several chains at once. That is the part a single-chain clearing house cannot
do, and it is the honest reason to build this on Reactive and not elsewhere. **As built, each engine watches exactly one
ledger on one origin chain** (`LEDGER` and `ORIGIN_CHAIN_ID` are immutables). Several chains means several engines.

## Components

```
 BASE SEPOLIA (ledger chain = settlement chain)              REACTIVE LASNA
 ----------------------------------------------              ------------------------
 ObligationLedger  --ObligationRegistered-->  ClearingEngine (reactive contract, one ledger)
   | lock(epoch, debtor, amount)               stores obligations per (epoch, seq), ignores duplicates
   | close(epoch)                              clears an epoch once every seq in [0, count) has arrived
   v               --ClearingRequested----->   computes at most (participants - 1) payments (self-call, never reverts)
 SettlementVault   <--------callback----------  requestCallback: applyNetting(epoch, from[], to[], amount[])
   free balances + per-epoch locks
   pays from locks, then returns every unused lock; unwind(epoch) after SETTLEMENT_TIMEOUT
```

**`ObligationLedger`** (one per token, on the settlement chain). A debtor registers an obligation they owe:
`register(creditor, amount)`. It is the debtor who calls it, so nobody can register a debt in someone else's name, and the
call locks `amount` from the debtor's free vault balance, so nobody can register a debt they cannot pay. The ledger enforces,
at registration, `MIN_AMOUNT <= amount <= type(uint128).max`, at most `MAX_OBLIGATIONS_PER_EPOCH` obligations (hard limit 32)
and at most `MAX_PARTICIPANTS` distinct addresses (hard limit 8) per epoch. A fixed `clearer` closes an epoch with
`requestClearing()`, which emits `ClearingRequested(epoch, obligationCount)`. Anyone may close an epoch that has been open
for the vault's `SETTLEMENT_TIMEOUT`, so a missing clearer cannot keep collateral locked. The vault is bound once, by the
deployer, with `bindVault`.

**`ClearingEngine`** (reactive, Lasna). Subscribes to both events on its one ledger. It stores each obligation under its
ledger sequence number and ignores a redelivered one. When the close has been seen and every sequence number below the
announced count is present, it nets the epoch in an external self-call (`computePayments`), so any failure there marks the
epoch `failed` and emits `EpochFailed` instead of reverting `react()`. Every finalised epoch requests one settlement
callback, including a balanced or failed epoch (with no payments), because the vault must release the locks.

**`SettlementVault`** (a callback contract, same chain as the ledger). Participants deposit. The engine's callback moves each
net payer's locked collateral to the net receiver's free balance, then returns every participant's unused lock. A payload
that asks a payer for more than it locked is rejected whole (`NettingRejected`). If no settlement lands within
`SETTLEMENT_TIMEOUT` of the close, anyone can `unwind(epoch)`, which returns every lock and makes a late callback a no-op.
Receivers withdraw their free balance whenever they choose.

## Design decisions

| # | Decision | Why | The alternative |
|---|---|---|---|
| 1 | **Multilateral netting per (chain, token)** | Gives the largest reduction and the same code serves two parties or twenty | Bilateral only: simpler, smaller reduction |
| 2 | **Netting never crosses chains or tokens** | A balance on one chain cannot pay a debt on another. Pretending otherwise would need a price and a bridge | Cross-chain netting needs an oracle and settlement bridge. Out of scope and easy to get wrong |
| 3 | **The debtor registers their own obligation, and registering locks the amount** | Nobody can register a debt in someone else's name, and every registered debt is fully funded, so a throwaway "IOU" address cannot net a real debt away (audit C-03). A registered debt still only costs the person who made it | Creditor registration, or two-sided confirmation: safer against collusion, more transactions |
| 4 | **Trigger is an event (`requestClearing`), not a cron** | Cron bills REACT on every tick whether or not anything happens | Cron: no human needed, but costs REACT continuously, and a funded-for-one-event engine would go silent |
| 5 | **`ClearingRequested` carries the obligation count, and the engine clears only when it has seen that many** | Makes clearing correct even if logs arrive out of order. I could not verify Reactive's ordering guarantee, so I did not assume it | Trust ordering: simpler, and wrong if the assumption fails |
| 6 | **Settlement is internal balance movement inside the vault, then the receiver withdraws** | A callback that makes an external token transfer can fail and still bills the vault. Moving a balance cannot fail | Direct transfers in the callback: fewer steps, riskier |
| 7 | **Collateral is locked at registration, so a payer can never be short; a stuck epoch is unwound after a deadline** | A net payer's net debt is at most its gross debts, which are all locked. If the callback never lands (out of gas, vault in debt), `unwind` returns the locks: nothing is stuck and nobody is paid on a void epoch (audit C-11, C-12). The earlier `Shortfall` / `coverShortfall` path no longer exists | Re-request the callback from the engine: needs the full payload stored on Lasna (about 22k gas per word) |
| 8 | **Hard caps: 8 participants and 32 obligations per epoch, enforced by the ledger at registration** | `react()` loops and the settlement callback writes one slot per participant. Measured worst cases (`test/WorstCaseGas.t.sol`): about 471k gas for the clearing `react()` (cap 900k) and about 362k for `applyNetting` (default callback limit 600k). One token per ledger | Larger caps need a larger callback limit |
| 9 | **One epoch is independent of the next** | Keeps the engine's state small and the accounting provable | Carry unsettled residuals forward: more state, more failure modes |

## What the primitive cannot do, so this design does not claim it

- **It cannot detect that someone failed to pay.** There is no absence trigger. Locking at registration removes payment
  default inside an epoch, but a party who never registers what it owes is invisible. Default handling outside the ledger is
  out of scope.
- **It cannot confirm a callback arrived.** Same as Wrackline: no acknowledgement. The vault's `Settled` event is the proof.
  An epoch with no `Settled` by its deadline is unwound, which voids its netting.
- **Epoch spam is bounded and costs collateral, not prevented** (audit C-02). One funded address can occupy every
  participant or obligation slot of an epoch, at the cost of locking `MIN_AMOUNT` per slot until the epoch settles (it
  gets the money back, because it pays itself). Honest registrations then revert until the clearer closes the epoch.
  Raise `MIN_AMOUNT`, close epochs often, or restrict registration to members if this matters.
- **It is exposed to the silent-debt failure.** An engine with no REACT stops receiving events with no error. Clearing then
  never happens and nothing says so. This is the failure Run E demonstrated, and it matters more here because a missed
  `ClearingRequested` means an epoch never clears. `clearing.diagnoseClearing` and `monitorAll` read the engine's funding and debt.
- **It is a netting engine and a settlement vault, nothing more.** It has no financing, credit or attestation layer.
- **It is not audited, it is testnet, and the same operator would control every contract**, as with the rest of this stack.

## Invariants to test (the acceptance criteria)

1. **Conservation.** For every token in an epoch, the sum of net positions is exactly zero.
2. **Full clearing.** After applying the engine's payments, every participant's position for that epoch is exactly zero:
   each net payer pays exactly their net, each net receiver receives exactly theirs.
3. **No inflation.** The sum of payments equals the sum of positive net positions, and is no greater than gross.
4. **Reduction is real.** `gross - settled >= 0`, with equality only when nothing nets.
5. **Exactly once.** An epoch clears at most once. A duplicate `ClearingRequested` or a redelivered `ObligationRegistered`
   (same epoch and seq) changes nothing, and never displaces the first delivery.
6. **Order independence.** Delivering the same epoch's logs in any order, including the clearing request first, gives the
   same payments.
7. **`react()` never reverts** on a payload: out-of-range amounts and parties are rejected with an event, and any failure
   of the clearing math (for example a participant over the cap in a forged set) fails the epoch with `EpochFailed`.
   Running out of gas is the one exception, and the caps keep the measured worst case at about half the 900k limit.
8. **The vault moves value only on an authenticated callback** from the callback proxy carrying the engine's address, and only
   for its own ledger.
9. **No payer can be short.** Every payment comes out of the payer's lock for that epoch; a payload that exceeds a lock
   is rejected whole and moves nothing.
10. **Vault solvency.** The vault's token balance equals the sum of free balances plus outstanding locks. No path creates
    or destroys value.
11. **Nothing stays locked forever.** A closed epoch either settles (locks paid out and the rest returned) or, after
    `SETTLEMENT_TIMEOUT`, can be unwound by anyone. An open epoch can be closed by anyone after the same timeout.
