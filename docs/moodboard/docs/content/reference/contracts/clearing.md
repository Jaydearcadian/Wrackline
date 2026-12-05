---
title: Clearing contracts
nav: Clearing
kicker: Contracts
description: ObligationLedger, ClearingEngine and SettlementVault. Functions, events and errors from the generated ABIs.
sources: docs/CLEARING_DESIGN.md, docs/audit/CONTRACT_CHANGES.md
---

How they fit together is on [How net works](page:learn/net). Addresses:
[Deployments](page:reference/deployments#clearing).

## ObligationLedger {#ledger}

Base Sepolia, one per token. `register(creditor, amount)` is sent by the debtor and locks `amount` from the debtor's free
vault balance; it enforces `MIN_AMOUNT <= amount <= 2^128 − 1`, `MAX_OBLIGATIONS` per epoch and `MAX_PARTICIPANTS`.
`requestClearing()` closes the epoch: the clearer, or anyone once `openClosableAt()` has passed. `bindVault(vault)` is
one-shot and deployer-only, and checks `vault.LEDGER()` and `vault.TOKEN()`.

<!-- gen:abi obligationLedgerAbi -->

## ClearingEngine {#engine}

Lasna. Subscribes to `ObligationRegistered` and `ClearingRequested` on its one ledger. Stores obligations per
`(epoch, seq)` and ignores duplicates (`DuplicateObligation`). Clears an epoch once the close is seen and every seq below
the announced count is present, in an external self-call (`computePayments`) under try/catch. A failure marks it
`failed`, emits `EpochFailed`, and requests an empty settlement. Every finalised epoch requests exactly one callback.
`cleared(epoch)` means finalised; `failed(epoch)` tells a failed one apart.

<!-- gen:abi clearingEngineAbi -->

## SettlementVault {#settlement-vault}

Base Sepolia. Free balances (`deposit`, `withdraw`, `balanceOf`) and per-epoch locks (`lock`, `close`: ledger only).
`applyNetting` (the callback, callback-proxy only) pays from locks and returns every remaining lock; a payload that
asks a payer for more than it locked is rejected whole (`NettingRejected`). `unwind(epoch)` is open to anyone once
`unwindableAt(epoch)` has passed, and returns every lock. The settlement timeout is 600 seconds to 30 days.

<!-- gen:abi settlementVaultAbi -->
