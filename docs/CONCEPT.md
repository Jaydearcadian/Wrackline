# Wrackline in one page

**One sentence.** A payout is locked on one chain and released automatically when a named event is proven on another,
with no bot in between and a refund if the event never comes.

**The name.** A wrackline is the line of debris a receding tide leaves on a shore: what remains after the flow has
settled. The product moves what a settlement leaves behind.

## How it works

1. A **sponsor** locks funds in the gate on Base Sepolia, tied to an origin event key.
2. A **reactive contract** on Reactive Lasna watches the origin chain.
3. When the event appears, the reactive contract asks Reactive Network for a callback.
4. The **gate** checks the callback is genuine, pays the beneficiary, and emits a `Wracklined` receipt.
5. If nothing happens, the sponsor **reclaims** after a delay.

## What it watches

| Origin | Chain | Event | Status |
|---|---|---|---|
| Cleara `SettlementAdapterV2` | Ethereum Sepolia | `SettlementExecuted` | live contract, bytecode and topic verified, no recent events |
| Talos `TalosSagaVault` | Base Sepolia | `SagaRecovered`, `SagaRolledBack` | live contract, one real recovery log captured (119.4M units) |
| `WracklineEmitter` | any | Cleara-shaped `SettlementExecuted` | **mock**, for repeatable demos only |

## Honest limits

- It moves a payout. It does not prove the underlying obligation is settled.
- It cannot notice an event that never happens. The sponsor's refund is the only remedy.
- It cannot confirm a callback arrived, except by reading the `Wracklined` receipt.
- Commit before the event, or the event is consumed unpaid.
- Testnet only. Not audited.

## Why this shape

Reactive Network can react to events, but it cannot detect silence or acknowledge delivery. So the design puts the money
in escrow first, makes release depend only on a provable event, and gives the sponsor a timed way out. Every limit above
is a limit of the primitive, stated rather than hidden.

## Where to look

`README.md` for status, `docs/SPEC.md` for the contracts, `docs/ORIGINS.md` for what was verified on-chain,
`docs/VERIFICATION.md` for how each claim is checked, `docs/RUNBOOK.md` to run it live.
