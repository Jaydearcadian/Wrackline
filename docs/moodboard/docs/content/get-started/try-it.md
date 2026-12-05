---
title: Try the live stack
kicker: Get started
description: Use the deployed contracts yourself, with no deployment of your own. Get test tUSD, then lock a payout on a settlement or a saga, watch a guarded vault, and register a debt for netting.
sources: packages/sdk/src/testusd.ts, packages/sdk/src/settlement.ts, packages/sdk/src/saga.ts, packages/sdk/src/wrackline.ts, docs/ORIGINS.md
---

Everything here runs against the contracts already on the testnets ([Deployments](page:reference/deployments)). The
SDK builds each transaction unsigned; you sign it in your own wallet (or with a test key in a script) and send it. The
MCP server and the HTTP API build the same transactions: the tool for each step is named after it.

## What you need {#needs}

- A wallet with a little test ETH on **Ethereum Sepolia** and **Base Sepolia** (a few thousandths of an ETH each covers
  every flow below). REACT is not needed: the reactive contracts on Lasna are already funded.
- **tUSD**, Wrackline's test dollar. It has 6 decimals and no value, and anyone can mint up to 10,000 per call:

```ts
import { createClients, prepareMintTestUsd, DEPLOYMENTS } from "@wrackline/sdk";
const L = DEPLOYMENTS.live;
const clients = createClients();
// 100 tUSD on each chain: Sepolia to settle with, Base Sepolia to fund payouts, sagas, vaults and clearing
const mints = [
  prepareMintTestUsd({ chain: "sepolia", token: L.sepolia.testUsd, to: me, amount: 100_000_000n }),
  prepareMintTestUsd({ chain: "baseSepolia", token: L.baseSepolia.testUsd, to: me, amount: 100_000_000n }),
];
```

MCP: `testusd_prepare_mint`. API: `POST /v1/testusd/prepare/mint`.

## A payout that waits for a settlement {#settlement}

**What it does.** You lock tUSD on Base Sepolia for someone. It pays out only after a named debtor settles a named
obligation on Ethereum Sepolia. Reactive Network carries the proof between the chains; nobody runs a bot. If the
settlement never happens, you take the tUSD back after the time you chose.

:::steps
1. **Name the obligation.** Pick a label (up to 31 bytes), the debtor and the creditor. The obligation id is `obligationIdOf({ desk, debtor, creditor, token: L.sepolia.testUsd, label })`. The debtor can be you.
2. **Lock the payout first.** `prepareCommit(gate, { originChainId: 11155111, originContract: L.sepolia.settlementDesk, key: obligationId, sponsor: me, beneficiary, token: L.baseSepolia.testUsd, amount: 1_000_000n, reclaimAfter })` returns approve and commit. `reclaimAfter` is unix seconds, at least 600 s from now. A proof recorded before the commit can never release it, so commit before step 3.
3. **The debtor settles.** `settlement.prepareSettle(desk, { label, creditor, token: L.sepolia.testUsd, amount })`, after `settlement.prepareApproveSettlement`. The creditor must not be the debtor. MCP: `settlement_prepare_settle`.
4. **Wait for the proof.** About 1 to 2 seconds after the settle block, the watch's callback records a `Proven` event on the gate. `findProof(clients, gate, commitmentId)` finds it.
5. **Release.** `prepareRelease(gate, commitmentId, search.match.proof.eventId)`. Anyone may send it; it can only pay the beneficiary you named. The `Wracklined` event in that transaction is the receipt.
6. **Or reclaim.** If no settlement came, `prepareReclaim(gate, commitmentId)` after `reclaimAfter`. Once a releasing proof is on the gate, reclaim is refused.
:::

The id binds the debtor, creditor, token and label, so only that exact settlement releases the payout (audit O-01,
fixed). A `minOriginAmount` on the commit makes it wait for at least that much tUSD. The debtor still decides when, or
whether, to settle.

The app does all of this on one page: [Create a payout](page:get-started/try-it#app), then "Make it happen".

## A payout that waits for a saga's outcome {#saga}

**What it does.** A saga is a multi-step job an agent runs with funds in escrow on Base Sepolia. It ends one of three
ways: recovered, rolled back or completed. You lock a payout that pays when the saga is recovered, when it is rolled
back, or on either. A completed saga releases nothing.

:::steps
1. **The agent opens it.** `saga.prepareApproveSaga` then `saga.prepareOpenSaga(desk, { label, token: L.baseSepolia.testUsd, amount, timeoutSeconds })`. The saga id is `sagaIdOf({ desk, agent, label })`. MCP: `saga_prepare_open`.
2. **Lock the payout.** `prepareCommit` with `originChainId: 84532`, `originContract: L.baseSepolia.sagaDesk`, `key: sagaId`, and `requiredTopic0: TOPICS.sagaRecovered` (or `TOPICS.sagaRolledBack`, or `ANY_OUTCOME` for either).
3. **The agent ends it.** `saga.prepareRecoverSaga`, `saga.prepareRollBackSaga` or `saga.prepareCompleteSaga`. After the deadline anyone may roll it back. MCP: `saga_prepare_end`.
4. **Release** as for a settlement. A payout bound to the other outcome reverts `WrongOutcome` and stays reclaimable.
:::

The agent alone decides the outcome, so a saga payout trusts its agent.

## Freeze: the playground breaker {#freeze}

**What it does.** A guardian's decision on Sepolia, or a detector that spots a withdrawal over its cap, freezes guarded
contracts on other chains within seconds. Lifting a freeze is local and timelocked (600 s here).

Only the guardian trips the live breaker, but the **playground breaker** is public: anyone trips it (once per 5
minutes) and anyone lifts it again after its 10-minute timelock. It is its own stack, so it never touches the live ones.

```ts
const P = DEPLOYMENTS.playground;
(await breaker.getPlaygroundState(clients, { account: me })).next;   // "trip" | "cooling-down" | "request-unfreeze" | ...
breaker.preparePlaygroundTrip(P.sepolia.tripper, "trying it");       // Sepolia: freezes the playground vault on Base
breaker.preparePlaygroundUnfreeze(P.baseSepolia.guardian, "request"); // Base: starts the timelock
breaker.preparePlaygroundUnfreeze(P.baseSepolia.guardian, "execute"); // Base: lifts it, after 600 s
```

MCP: `playground_get`, `playground_prepare_trip`, `playground_prepare_unfreeze`. The live decision breaker's vault can
still be used from the outside:

```ts
import { breaker } from "@wrackline/sdk";
const vault = DEPLOYMENTS.breaker.baseSepolia.vault;
const [approve, deposit] = breaker.prepareGuardedDeposit(vault, L.baseSepolia.testUsd, 1_000_000n);
const withdraw = breaker.prepareGuardedWithdraw(vault, 1_000_000n);   // reverts Frozen(scope) while frozen
(await breaker.getGuardedVault(clients, vault, me)).frozen;
```

To trip one yourself, deploy your own breaker with `script/deploy.sh breaker` ([Deploy your own stack](page:build/deploy)):
you are then its guardian.

## Net: register a debt {#net}

**What it does.** Debtors register what they owe in an epoch, with the amount locked as collateral when they register.
When the epoch closes, the engine on Lasna nets every debt, and the vault on Base Sepolia moves only the difference: in
the recorded runs, 240 tUSD owed became 40 moved.

```ts
import { clearing } from "@wrackline/sdk";
const plan = await clearing.prepareRegister(clients, { ledger: DEPLOYMENTS.clearing.baseSepolia.ledger, debtor: me, creditor, amount: 10_000_000n });
plan.ok;            // false with plan.problems if it would revert
plan.transactions;  // [approve, deposit, register] if your free balance is short, else [register]
```

Only the clearer closes an epoch, except that anyone may close one that has been open for the vault's settlement
timeout (1 hour), so your collateral is never stuck. `clearing.getEpochObligations` lists an epoch's debts and `clearing.getEngineEpoch`
shows whether it cleared. MCP: `clearing_prepare_register`, and `clearing_get_epoch` for the whole epoch in one call.

## In the app {#app}

The [app](../../app/index.html#/home) does each of these without code; [Use the app, end to end](page:get-started/app-guide) walks through it. **Home** checks your setup and mints tUSD on either chain in one
click. **Create a payout** takes three steps, then shows the payout's story live (locked, the trigger, the proof on
Base, paid) with a **Make it happen** panel where you make the payment or end the job yourself. **Freeze** starts with
the playground breaker, and **Net** lets you add a debt you owe and close the round.

## Check it worked {#check}

- `monitorAll(clients)` reads every component's health ([Quickstart](page:get-started/quickstart#read)).
- `verifyRun` checks a release run from its transaction hashes ([Quickstart](page:get-started/quickstart#verify)).
- Every step above has an explorer link: the hash your wallet returns.
