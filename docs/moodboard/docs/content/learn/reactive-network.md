---
title: Reactive Network basics
nav: Reactive Network basics
kicker: Learn
description: The parts of Reactive Network this stack depends on (Lasna, subscriptions, the callback proxy, REACT funding) and the failure that comes with them, silent debt.
sources: docs/SPEC.md, docs/EVIDENCE.md, docs/RUNBOOK.md, docs/DEVIATIONS.md, packages/sdk/src/deployments.ts, packages/sdk/src/limits.ts
---

Reactive Network runs **reactive contracts**: contracts that subscribe to events on other chains and run when one is
emitted. Wrackline uses its testnet, **Reactive Lasna** (chain id 5318007, native token REACT), with
`reactive-lib-omni` v0.1.0. This page covers only what you need to run and read this stack.

## Subscriptions and `react()` {#react}

A reactive contract calls `subscribe(chainId, emitter, topic0, …)` on the **system contract**
(`0x8888888888888888888888888888888888888888`, the same address on Reactive Mainnet and Lasna). Subscriptions match exact
values, one call per criteria set, so a watch with three origins makes three calls.

When a matching log is emitted, Reactive Network calls the contract's `react(LogRecord)` in a transaction on Lasna. The
contract can then ask for a callback to a contract on another chain. Wrackline's reactive contracts are written so that
`react()` does not revert, because a revert is still billed in full.

## Callbacks and the callback proxy {#callback}

A callback is delivered to the destination contract **through Reactive's callback proxy** on that chain, which calls
`deliverCallback(uint8,bytes)` (selector `0x8d1f0fa1`, observed on live deliveries). On Base Sepolia the proxy is
`0x476F44b11F5C942c58f4c8E3d0300E5710743585`; all addresses are on [Deployments](page:reference/deployments#infrastructure).

- **The first slot is overwritten.** Reactive Network replaces the first 160 bits of the callback payload with the
  address of the reactive contract that asked. That is why the gate's `route` and every receiver take a reserved
  `address` as their first parameter.
- **Two guards.** A destination must check both that the caller is the proxy (`onlyServiceProvider`) and that the
  injected address is its own reactive contract (`onlyCallbackSender`). The Reactive docs say either alone is
  exploitable.
- **Gas.** A callback request below 100,000 gas is ignored. The release watch asks for 400,000 (`route` uses about
  166,000 for a fresh proof, about 33,000 for a duplicate); the clearing engine asks for 700,000.
- **The destination pays.** Each destination contract pays the proxy in ETH for its callbacks. A destination in debt at
  the proxy receives nothing. A failed callback still costs it, which is why the gate never reverts on a business miss.

## Funding: REACT {#funding}

A reactive contract pays REACT for each `react()` it runs. The SDK estimates about **0.02 REACT per event**
(`OBSERVED_REACT_COST_PER_EVENT_WEI`, rounded up from four live measurements: 0.0172, 0.0154, 0.0188 and 0.0154). It is
an estimate, not a quote.

- **Get REACT** by sending Sepolia ETH to the Reactive faucet contract on Sepolia. It arrives at the same address on
  Lasna. At most 5 ETH per transaction: the excess is lost.
- **Fund a contract** with `depositTo(address)` on the system contract. It **repays any debt first** and credits the rest
  to the contract's reserves, exactly: in Run E, 1 REACT against a debt of 0.0188334 REACT left reserves of
  0.9811666 REACT.
- `coverDebt()` on a Wrackline reactive contract is open to anyone.
- The SDK prepares deposits as unsigned transactions: `prepareDepositToWatch` works for any reactive contract on Lasna,
  and `prepareDepositToGate` funds a gate at the Base Sepolia proxy.

## Debt is silent {#debt}

:::critical The silent failure
A reactive contract that owes REACT **stops receiving events, with no error anywhere**. Funding it restores delivery for
new events only. **Missed events are never replayed.**
:::

Run E showed this live, on the pre-audit deployment. A second watch was deployed with 0 REACT, and three settlements
on the first settlement origin were driven through it:

| Step | What happened |
|---|---|
| Deployed with 0 REACT | Active, three subscriptions, no balance |
| Event 1 | Still delivered. The watch ran, the payout went out, and the run became a debt of 0.0188 REACT |
| Event 2 | **Lost.** `seen` did not move. No revert, no event, no error |
| `depositTo` 1 REACT | Debt cleared; the rest went to reserves |
| 90 seconds later | Event 2 was not replayed |
| Event 3 | Delivered. Recovery is forward only |
| Event 2's commitment | Reclaimed by its sponsor: the only remedy |

The only signs were that `seen` stopped rising while a healthy watch's kept rising, and that `debt(address)` on the
system contract was non-zero. So something has to look. The SDK's `getReactiveHealth` reads any reactive contract's
balance, reserves and debt, and every diagnosis reports `reactive-in-debt` or `watch-in-debt` as critical. See
[Monitoring](page:build/monitoring) and [Run E](page:evidence/pre-audit#run-e).

## What Reactive Network does not tell you {#unknowns}

- **No delivery acknowledgement.** A reactive contract's `Requested` means "asked", not "delivered". The destination's
  own event is the only proof that a callback landed.
- **`getCallbacks` was empty.** The system contract's `getCallbacks(reactiveTxHash)` returned `[]` for deliveries that
  were otherwise proven, and stayed empty. The docs say empty means "not recorded yet". The cause is not known, so it is
  never used as proof: `evidence.sh` and `verifyRun` print it as a non-gating `NOTE`.
- **No absence trigger.** Nothing fires when an event does not happen.
- **Ordering.** The clearing engine does not assume Reactive delivers logs in order: it waits until it has seen every
  obligation the close announced.
- **Trust in the log feed.** The gate and receivers trust the proxy to have verified that the origin event happened.
  Wrackline adds no proof of its own.
