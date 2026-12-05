# Wrackline in one page

**One sentence.** A payout is locked on one chain and released when a named event is proven on another, with no bot in
between and a refund if the event never comes.

**The name.** A wrackline is the line of debris a receding tide leaves on a shore: what remains after the flow has
settled. The product moves what a settlement leaves behind.

## How it works

1. A **sponsor** locks funds in the gate on Base Sepolia, tied to an origin event key.
2. A **reactive contract** on Reactive Lasna watches the origin chain.
3. When the event appears, the reactive contract asks Reactive Network for a callback.
4. The **gate** checks the callback is genuine and records a proof (`Proven`). It moves no money.
5. **Anyone** then calls `release`, which pays the beneficiary and emits a `Wracklined` receipt.
6. If no event comes, the sponsor **reclaims** after a delay.

## What it watches

| Origin | Chain | Event |
|---|---|---|
| `SettlementDesk` | Ethereum Sepolia | `SettlementExecuted`: a debtor paid its creditor |
| `SagaDesk` | Base Sepolia | `SagaRecovered` or `SagaRolledBack`: an agent's job ended |
| `WracklineEmitter` | any | the `SettlementExecuted` shape; **mock**, for tests and demos only |

Both desks are Wrackline's own demo contracts ([ORIGINS.md](ORIGINS.md)). An obligation id or saga id derives from the
debtor or agent, so only that account can produce its event.

## Limits

- It moves a payout. It does not prove the underlying obligation is settled.
- It cannot notice an event that never happens. The sponsor's refund is the only remedy.
- It cannot confirm a callback arrived, except by reading the gate's `Proven` event.
- Commit before the event. A proof recorded before the commit cannot release it.
- Testnet only. Not independently audited. One operator controls every contract.

## Why this shape

Reactive Network can react to events, but it cannot detect silence or acknowledge delivery. So the design puts the money
in escrow first, makes release depend only on a recorded proof, and gives the sponsor a timed way out. Every limit above
is a limit of the primitive, stated rather than hidden.

## Where to look

[`README.md`](../README.md) for status, [`SPEC.md`](SPEC.md) for the contracts, [`ORIGINS.md`](ORIGINS.md) for the
origin desks, [`EVIDENCE.md`](EVIDENCE.md) for the live runs, [`VERIFICATION.md`](VERIFICATION.md) for how each claim
is checked, [`RUNBOOK.md`](RUNBOOK.md) to run it live.
