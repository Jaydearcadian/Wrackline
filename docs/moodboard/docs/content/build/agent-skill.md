---
title: Agent skill
kicker: Build
description: skills/wrackline/SKILL.md tells an agent when to use each Wrackline tool, what it must say every time, and how to answer the common questions.
sources: skills/wrackline/SKILL.md, packages/mcp/test/skill.test.ts
---

The skill is one Markdown file, [`skills/wrackline/SKILL.md`](src:skills/wrackline/SKILL.md), with a `name` and a
`description` in its front matter, so an agent that loads skills can decide when it applies. It works through the
[`wrackline` MCP server](page:build/mcp), or the HTTP API, which has the same operations.

## Use it {#use}

1. Run the MCP server and add it to your client ([MCP server](page:build/mcp#run)).
2. Put the `skills/wrackline` folder where your agent loads skills from.
3. Ask a question the description covers: is any watch, breaker or clearing engine healthy, is something frozen, why
   didn't a payout arrive, did this run really work, how do I fund or reclaim a commitment.

## What it tells the agent {#contents}

- **Three uses of one stack**, and which tool prefix belongs to each: `wrackline_` (release), `breaker_` (freeze),
  `clearing_` (net). Start any health question with `wrackline_monitor`.
- **The limits, every time they apply.** All {{limits.count}} from the SDK, not softened, never left out to make a result
  sound better. [Limits](page:learn/limits).
- **No keys.** Everything either reads a chain, builds an unsigned transaction, or (if the operator enabled writes)
  broadcasts a transaction the user already signed. If asked to sign, the agent says it can't and hands over the
  prepared transaction. It never asks for or accepts a private key.
- **Writing, always in this order:** prepare, simulate, the user signs in their own wallet, send, read the transaction.
  Never skip the simulation, and never report a send as done until `wrackline_get_transaction` says `success`. If the
  send tool is missing, writes are disabled on that server.

## Workflows it covers {#workflows}

| Question | What the skill has the agent do |
|---|---|
| "Why didn't the payout arrive?" | Diagnose the watch and read every finding; check the commitment was funded before the event; look for a proof nobody released; look for a receipt and check the scan was complete; compare `seen` with a healthy watch |
| "Did this run really work?" | `wrackline_verify_run` with the origin, reactive, callback and release transactions; anything it can't confirm is unverified |
| "Is everything OK?" | `wrackline_monitor`, then `breaker_diagnose` or `clearing_diagnose`. `warning`, `critical` and `unknown` are not OK |
| "Freeze it" / "Unfreeze it" | Check the breaker watch is funded, confirm the scope (and whether GLOBAL is really meant), say the trip freezes every destination with no remote undo, then prepare it. Unfreeze is local and slow: request, wait until the scope says executable, execute |
| "Hand over the controller or a guardian" | The two-step handover: propose from the current holder, accept from the new one |
| "Clear these obligations" | Deposit first, register as the debtor, preview the netting, then close |
| "Send it for me" | Prepare, simulate as the user, the user signs, send, read until `success` or `reverted` |
| "Fund a commitment" / "Reclaim" | Commit before the event, choose the outcome, respect the chain's clock and `ReleasableByProof` |

## Kept honest by a test {#test}

[`packages/mcp/test/skill.test.ts`](src:packages/mcp/test/skill.test.ts) checks that every tool the skill names exists,
that every tool is mentioned, and that every limit the SDK defines appears in it. DEVELOPERS.md counts 8 mechanical checks.
