---
name: wrackline
description: Inspect, verify, prepare, simulate and (when enabled) send caller-signed transactions for Wrackline, which releases a pre-funded payout on Base Sepolia when a Cleara settlement or Talos recovery is proven on another chain via Reactive Network. Use when asked to check whether a Wrackline watch or gate is healthy, why a payout did not arrive, whether a run really worked, how to fund or reclaim a commitment, or how to read a Talos saga or Cleara settlement authorization. Testnet only, unaudited.
---

# Wrackline

Wrackline locks a payout on one chain and releases it when a named event is proven on another. A sponsor funds a
**commitment** on a gate (Base Sepolia). A **watch** on Reactive Lasna sees the origin event (a Cleara
`SettlementExecuted`, or a Talos `SagaRecovered` / `SagaRolledBack`) and asks Reactive Network for a callback. The gate
pays the beneficiary and emits `Wracklined`. If no event comes, the sponsor reclaims after a delay.

This skill works through the **`wrackline` MCP server** (or the HTTP API, same operations). Everything it can do either
**reads a chain**, **builds an unsigned transaction**, or, only if the operator enabled writes, **broadcasts a transaction
the user already signed**. Nothing signs, and no key is ever involved. If you are asked to sign, say you cannot: hand over
the prepared transaction for the user's own wallet. Never ask for or accept a private key.

**Writing, in this order, always:** prepare, then simulate, then the user signs in their own wallet, then send, then read
the transaction. Never skip simulate. Never report a send as done until `wrackline_get_transaction` says `success`:
`pending` and `not-found` are not success. The send tool is **not listed at all** when writes are off, so if it is
missing, say writes are disabled on this server and stop.

## Say these every time they apply

Do not soften these, and do not omit them to make a result sound better. They are observed or enforced, not hypothetical.

1. **ROUTED is not SETTLED.** A release means the origin event was proven and a payout moved. It does not mean the
   underlying obligation is economically complete.
2. **Missing events cannot be detected.** If an event never happens, nothing fires. The sponsor's timelocked `reclaim` is
   the only remedy.
3. **There is no delivery acknowledgement.** `requested` means asked, not delivered. The gate's `Wracklined` receipt is
   the only proof.
4. **Commit before the event.** An event that arrives with no funded commitment is consumed and is not retroactively
   released.
5. **A watch or gate that owes money goes silent, with no error.** Observed live: a watch with no REACT still received its
   first event, then went into debt and lost every later one. Funding afterwards fixes **new** events only. Missed events
   are **not** replayed.
6. **The payout is not the origin amount.** The origin reports its own units (Cleara's mock token is 18 decimals, Talos'
   is 6). The payout is the committed amount in the committed token.
7. **Testnet, unaudited.** Not for real funds.
8. **The live origins are not independent.** The Cleara and Talos contracts are the owner's unmodified code, freshly
   deployed by the same operator who runs Wrackline. A run against them shows the pieces working together. Never describe
   it as an unrelated third party's event releasing a payout.

Two scope statements to repeat when relevant:

- The Cleara slice is the **source-chain settlement adapter** on Ethereum Sepolia only. It is **not** Cleara's clearing
  engine, which nets reciprocal obligations on Creditcoin and is not covered here. Do not call it "clearing".
- The Talos slice is the recoverability layer: escrow a saga, forward part of it, unwind the rest. `SagaContained` (a
  partial unwind) is deliberately **not** acted on.

## Tools

Read (no side effects):

| Tool | Use it to |
|---|---|
| `wrackline_get_deployments` | get the live addresses and see which are fresh vs pre-existing |
| `wrackline_diagnose_watch` | check a watch is alive. **Start here for "why didn't it pay out".** |
| `wrackline_get_watch_state` / `wrackline_get_gate_state` | read raw counters, balances, debt, bindings |
| `wrackline_get_commitment` | read one commitment: status, amounts, whether reclaimable by the chain's clock |
| `wrackline_find_receipts` | list recent `Wracklined` receipts. Walks block windows for you |
| `wrackline_verify_run` | check an end-to-end run from three transaction hashes |
| `wrackline_simulate_transaction` | see whether a prepared transaction would succeed **before** anyone signs it. Reverts come back decoded, such as `ReclaimLocked(…)` |
| `wrackline_get_transaction` | whether a transaction is `success`, `reverted`, `pending` or `not-found` |
| `talos_get_saga` | read a Talos saga: state, escrowed, forwarded, fees, remaining |
| `cleara_get_authorization` | read a Cleara settlement authorization: status, parties, amount, expiry |

Write (only when the operator enabled it; irreversible once mined):

| Tool | Does |
|---|---|
| `wrackline_send_signed_transaction` | broadcasts a transaction the **user already signed**. Refuses anything outside this stack's allowlisted contracts and functions (no transfers, no mint, no contract creation, no plain value sends). The sender pays their own gas |

Prepare (unsigned transactions for the user's wallet):

| Tool | Builds |
|---|---|
| `wrackline_prepare_commit` | approve + commit. Remind the user: **before** the event |
| `wrackline_prepare_reclaim` | reclaim an unreleased commitment |
| `wrackline_prepare_claim` | claim a payout that landed in escrow |
| `wrackline_prepare_fund_watch` | `depositTo` REACT for a watch on Lasna |
| `wrackline_prepare_fund_gate` | `depositTo` ETH for a gate at the Base Sepolia callback proxy |

## Workflows

### "Why didn't the payout arrive?"

1. `wrackline_diagnose_watch` (defaults to the live watch and gate). Read every finding, not just the headline.
2. If `watch-in-debt` or `gate-in-debt`: that is the silent failure. Explain that events missed while in debt are lost.
   Offer the matching `prepare_fund_*` call. Then tell the user the commitment tied to a **missed** event stays funded,
   and the only remedy for it is `wrackline_prepare_reclaim` once `reclaimable` is true.
3. If healthy: `wrackline_get_commitment`. Was one funded **before** the event? `None` with an event already consumed means
   it was too late.
4. `wrackline_find_receipts` to see whether a `Wracklined` receipt exists at all.
5. Compare `seen` between the watch in question and a known-healthy one. A counter that stopped rising is the sign.

### "Did this run really work?"

Call `wrackline_verify_run` with the origin tx, the Lasna reactive tx and the Base Sepolia destination tx.

- `verified: true` means every gating hop was read back from chain state. Still say which origin it was.
- `UNVERIFIED` is **not** success. It means a hop could not be confirmed. Report it as such.
- `FAIL` is a real defect: a destination tx that was not a callback-proxy delivery, a receipt that names a different origin
  tx, or a payout that did not match the balance change.
- A `NOTE` on `getCallbacks` being empty is expected and is not the delivery proof. The proof is the row showing the
  destination transaction went through the callback proxy.
- If the origin was the mock emitter, pass `mock: true` and state that it proves the loop and the gate, not Cleara or Talos
  integration.

### "Send it for me"

1. Use the matching `wrackline_prepare_*` tool.
2. `wrackline_simulate_transaction` with the user's address as `from`. If it reverts, **stop** and explain the decoded
   revert in plain words (`ReclaimLocked` means too early, `NotSponsor` means the wrong wallet, `NotFunded` means it was
   already released or reclaimed). Do not ask the user to sign something that will revert.
3. Ask the user to sign it in their own wallet and give you the signed bytes. Use the nonce the simulation returned.
4. `wrackline_send_signed_transaction`. If the result says `refused`, report the reasons. Do not try to reshape the
   transaction to get past the allowlist.
5. `wrackline_get_transaction` until `success` or `reverted`. A `reverted` transaction moved nothing.

### "Fund a commitment" / "Reclaim"

- Use `wrackline_prepare_commit`. `amount` is in the **token's** units, never the origin's. `reclaimAfter` is unix seconds
  and must be at least the chain's time plus the gate's minimum reclaim delay or the commit reverts.
- Keys: a Cleara commitment is keyed on the `obligationId` and a Talos one on the `sagaId`. Both are the origin event's
  `topic1`. `wrackline_get_commitment` accepts `origin` plus `label` to derive them the way this repo's scripts do.
- Reclaim only works for the **sponsor**, only while `Funded`, and only when the **chain's** clock has passed
  `reclaimAfter`. Judge `reclaimable` from the tool, never from your own clock.

## Reading results correctly

- Amounts are decimal **strings** (JSON cannot hold big integers). Do not convert them to floating point.
- `diagnose` severities: `critical` and `warning` mean it is not healthy. `info` is context.
- `estimatedEventsRemaining` is an estimate from four live measurements of about 0.02 REACT per event. Present it as an
  estimate.
- Every tool result carries a `limits` array. Include the relevant ones in what you tell the user.

## Do not

- Do not claim a payout "settled" an obligation, or that Wrackline "guarantees" anything.
- Do not call a run independent, trustless, secure, or production-ready.
- Do not call the Cleara slice "clearing".
- Do not report `UNVERIFIED` or a debt warning as a pass.
- Do not ask for, accept, store or echo a private key, mnemonic or keystore. If one is pasted, tell the user to treat it as
  compromised.
- Do not send without simulating first, and do not call a send successful before `wrackline_get_transaction` says `success`.
- Do not try to widen what the send tool accepts, or work around a refusal.
- Do not invent addresses. Use `wrackline_get_deployments`.
