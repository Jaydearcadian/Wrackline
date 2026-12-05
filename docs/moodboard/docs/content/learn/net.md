---
title: How net works
kicker: Learn
description: Debtors deposit, then register what they owe, which locks the amount. The engine on Lasna nets the epoch, and the vault moves only the difference out of the locks.
sources: docs/CLEARING_DESIGN.md, docs/audit/CONTRACT_CHANGES.md, docs/RUNBOOK.md
---

Clearing reduces a set of reciprocal obligations to the smaller set of payments that actually has to move. If A owes B
100, B owes C 80 and C owes A 60, the gross is 240 but only 40 has to cross. Wrackline puts the netting itself on Reactive
Network: the reactive contract is the clearing engine.

| Contract | Chain | Role |
|---|---|---|
| `ObligationLedger` | Base Sepolia | Debtors register what they owe; the clearer closes an epoch |
| `ClearingEngine` | Lasna | Hears every registration and the close, nets the epoch, requests one settlement |
| `SettlementVault` | Base Sepolia | Holds deposits, locks collateral per epoch, applies the netting, returns what is left |

One token per ledger (the recorded stack uses TestUSD, 6 decimals). Netting never crosses chains or tokens: that
would need a price and a bridge.

## An epoch, step by step {#epoch}

:::steps
1. **Deposit first.** Each participant approves and calls `vault.deposit(amount)`. This is their **free** balance.
2. **Register.** The debtor calls `ledger.register(creditor, amount)`. Only the debtor can register their own debt, and registering **locks** `amount` from the debtor's free vault balance for this epoch. A debtor without enough free balance reverts `InsufficientBalance`. The ledger emits `ObligationRegistered`.
3. **Close.** The clearer calls `ledger.requestClearing()`, which closes the epoch and emits `ClearingRequested(epoch, obligationCount)`. Anyone may close an epoch that has been open for the vault's `SETTLEMENT_TIMEOUT`, so a missing clearer can't keep collateral locked.
4. **The engine nets it.** `ClearingEngine` stores each obligation by its ledger sequence number and ignores a redelivered one. Once it has seen the close and every sequence number below the announced count, in any order, it works out at most (participants − 1) payments.
5. **The vault settles from the locks.** The engine's one settlement callback reaches `applyNetting`. The vault pays each net payer's locked collateral to the net receiver's free balance, then returns every participant's unused lock (`Settled(epoch, payments, unlocked)`).
6. **Withdraw.** Receivers withdraw their free balance whenever they choose.
:::

The native clearing runs did exactly this, three epochs in a row. In epoch 0, A owed B 100, B owed C 80 and C owed A 60
(tUSD). The vault settled only the net, every lock was returned, and nothing stayed locked: 40 moved against 240 gross.
Epoch 1 moved 30 against 70, and epoch 2 moved 50 against 60. Each settlement callback landed 1 second after the close
([clearing epochs](page:evidence/native#net)). The SDK's `clearing.previewClearing` runs the
engine's netting offline and gives the same answer.

## Why collateral is locked at registration {#locks}

Before the audit, a throwaway address with no deposit could register an IOU to a debtor and net the debtor's real debt
away (audit C-03, High). Now every registered debt is funded:

- A net payer's net debt is at most its gross debts, and all of them are locked. **A payer can never be short**, so the
  old shortfall path (`coverShortfall`) is gone.
- `applyNetting` pays only from locks. A payload that asks any payer for more than it locked, names a zero receiver, or
  is for an epoch that isn't closed is rejected whole: `NettingRejected(epoch)`, and nothing moves.
- Amounts are capped at 2^128 − 1 at registration (`AmountTooLarge`). An unchecked cast in the netting used to let
  anyone forge a debt (audit C-01, Critical).

A participant's total in the vault is `balanceOf(account)` (free, withdrawable) plus `lockedOf(epoch, account)` for each
open or unsettled epoch. The SDK's `clearing.getCollateral` reads both.

## Limits per epoch {#caps}

The ledger enforces these at registration, and `script/deploy.sh clearing` checks them before signing:

| Limit | Recorded stack | Allowed |
|---|---|---|
| `MAX_OBLIGATIONS` per epoch | 16 | 1 to 32 |
| `MAX_PARTICIPANTS` per epoch | 8 | 2 to 8 (the engine accepts up to 16; the deploy uses one value for both and reads both back) |
| `MIN_AMOUNT` | 1 | 1 to 2^128 − 1 |
| `SETTLEMENT_TIMEOUT` | 3,600 s | 600 s to 30 days |
| Engine callback gas | 700,000 | at least 600,000 |

The caps keep the measured worst cases inside the gas limits: about 471,000 gas for the clearing `react()` (cap
900,000) and about 362,000 for `applyNetting`.

## Failed epochs and unwind {#failure}

- **A failed epoch moves nothing.** The netting runs in an external self-call (`computePayments`) under try/catch. Any
  failure (a participant over the cap in a forged set, an amount out of range, a zero or self party) marks the epoch
  `failed`, emits `EpochFailed`, and requests an **empty** settlement so the vault returns every lock. An announced count
  of 0 or more than 32 also fails it.
- **Every finalised epoch gets exactly one settlement callback**: payments for a netted epoch, none for a balanced one,
  an empty one for a failed one. `cleared(epoch)` means finalised; check `failed(epoch)` to tell them apart.
- **Unwind after the timeout.** If no settlement lands by `closedAt + SETTLEMENT_TIMEOUT` (`unwindableAt(epoch)` on the
  vault), anyone calls `unwind(epoch)` and every lock returns without netting. A settlement that arrives later is ignored.
  So nothing stays locked forever, and nobody is paid on a void epoch.

## Epoch griefing (open) {#griefing}

:::warning Audit R-02, still open
Sybils holding one token unit each can fill an epoch's `MAX_PARTICIPANTS`, so every honest registration reverts
`TooManyParticipants`. Every lock comes back at settlement, so it costs the attacker nothing, while each epoch bills the
engine (reactive transactions) and the vault (a settlement callback). A drained engine leaves closes undelivered, and an
unwind then voids honest debts. The recorded ledger uses `MIN_AMOUNT` 1, so it is open to this. For anything but a demo,
set a large `MIN_AMOUNT` or restrict registration to members (not built), close epochs often, and watch the engine's and
vault's funding.
:::

## What it can't do {#limits}

- **It can't detect that someone failed to pay.** Locking removes default inside an epoch, but a party who never registers
  what it owes is invisible.
- **It can't confirm the callback arrived.** The vault's `Settled` event is the proof. An epoch with no `Settled` by its
  deadline is unwound.
- **It goes silent in debt.** An engine with no REACT stops receiving events with no error, so a missed
  `ClearingRequested` means an epoch that never clears. `clearing.diagnoseClearing` checks the engine on Lasna and the
  vault at the callback proxy (`vault-in-debt` is critical).
- **One engine watches one ledger** on one chain. Several chains means several engines.

Functions, events and errors: [Contracts: clearing](page:reference/contracts/clearing). SDK:
[`clearing`](page:reference/sdk/clearing).
