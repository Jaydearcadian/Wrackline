---
title: What Wrackline is
kicker: Get started
description: One reactive stack, used three ways. An event on one chain releases a payout, freezes a contract or nets a set of debts on another, with no bot in between.
sources: README.md, docs/DEVELOPERS.md, docs/CONCEPT.md
---

## The idea

When something happens on one chain and must cause something on another, the usual answer is a keeper bot: a server
that watches chain A and sends a transaction on chain B. That server holds a hot key, and when it stops (out of gas,
crashed, RPC down) nothing errors. Events are missed and never replayed.

Wrackline replaces the bot with a **reactive contract** on Reactive Network. You deploy it once and fund it with REACT.
It subscribes to an event on one chain. When the event happens, Reactive Network runs the contract's `react()`, and the
contract asks for a callback to a contract on another chain. The callback is authenticated twice: it must come through
Reactive's callback proxy, and it must carry the address of your reactive contract. No server of yours is in the path.

The name: a wrack line is the line of seaweed a high tide leaves on a beach, proof the water got there even after it has
gone. Every Wrackline result leaves an on-chain event you can check.

## One stack, three uses {#uses}

| Use | There: the event | In the middle (Reactive Lasna) | Here: the effect | Live runs |
|---|---|---|---|---|
| [Release](page:learn/release) | Cleara `SettlementExecuted` on Ethereum Sepolia, or Talos `SagaRecovered` / `SagaRolledBack` on Base Sepolia | `WracklineWatch` | `WracklineGate` on Base Sepolia records a proof; anyone then releases the pre-funded payout, which emits `Wracklined` | [1b, 2b, Db](page:evidence/post-audit) |
| [Freeze](page:learn/freeze) | A guardian's `trip` on `GuardianController` (Sepolia), or a `Withdrawal` over a cap from a watched contract | `BreakerWatch` or `DetectionWatch` | `BreakerReceiver` on Base Sepolia freezes the scope; guarded functions revert until a local, timelocked unfreeze | [Gb, Hb](page:evidence/post-audit#run-gb) |
| [Net](page:learn/net) | `ObligationRegistered` and `ClearingRequested` from `ObligationLedger` on Base Sepolia | `ClearingEngine` | `SettlementVault` moves only the net, out of collateral locked at registration | [Ib](page:evidence/post-audit#run-ib) |

The three share every piece: an event on one chain, a reactive contract that must stay funded, an authenticated callback,
and the same silent failure when the reactive contract runs out of REACT.

## What it is not {#not}

- **`cleara` is Cleara's source-chain settlement adapter, not Cleara's clearing engine.** Cleara's own clearing runs on
  Creditcoin and is not part of anything here. The `clearing` slice is a separate netting engine designed on Reactive
  Network.
- **The live Cleara and Talos contracts are not independent.** They are the owner's unmodified code, freshly deployed by
  the same operator who runs Wrackline. A run against them shows the pieces working together, not an unrelated party's
  event releasing a payout.
- **It is not a general financial toolkit.** It is a typed, tested way to use these specific contracts.
- **It does not prevent an exploit that finishes in one transaction.** A freeze contains what comes next, on other chains.

## What you can use {#surfaces}

| Surface | What it does | Page |
|---|---|---|
| SDK, `@wrackline/sdk` | TypeScript on viem. Read, diagnose, prepare unsigned transactions, simulate, verify a run | [SDK](page:build/sdk) |
| MCP server, `@wrackline/mcp` | {{mcp.readPrepare}} read and prepare tools for any MCP client, plus {{mcp.write}} write tool hidden unless enabled | [MCP server](page:build/mcp) |
| HTTP API, `@wrackline/api` | {{api.operations}} operations with an OpenAPI document. Loopback and read-only by default | [HTTP API](page:build/api) |
| Agent skill | Tells an agent which tool to use when, and what it must always say | [Agent skill](page:build/agent-skill) |
| `script/deploy.sh` | Your own breaker, detection or clearing stack, every binding read back | [Deploy your own stack](page:build/deploy) |
| `monitorAll` and the board | One health sweep over every component. A failed read is `unknown`, never healthy | [Monitoring](page:build/monitoring) |

None of them creates a wallet, reads a private key or signs. Anything that must be signed comes back as an unsigned
transaction for your own wallet. The SDK is installed from the repository for now: npm publication waits for an audit.

## Status, plainly {#status}

- **Testnet only:** Ethereum Sepolia (11155111), Base Sepolia (84532) and Reactive Lasna (5318007). Test tokens only.
- **Internal review only.** An AI-run internal review found a Critical and a High in clearing, among others. They are
  fixed and every Wrackline contract was redeployed on 2026-12-04. Nothing here has had an independent audit. See
  [Security](page:learn/security).
- **One operator** deployed and controls every contract, including the origins.
- **Live runs** on the current contracts are recorded with every transaction hash on [Evidence](page:evidence/post-audit).

Next: [read the live deployments in five minutes](page:get-started/quickstart).
