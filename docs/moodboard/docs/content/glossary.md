---
title: Glossary
kicker: More
description: The words these docs use, each in a sentence or two, with a link to where it is explained.
sources: docs/SPEC.md, docs/ORIGINS.md, docs/BREAKER.md, docs/CLEARING_DESIGN.md, docs/DEVELOPERS.md
---

## Release {#release}

| Term | Meaning |
|---|---|
| **Beneficiary** | The account a commitment pays. `release` can pay no one else. |
| **Commitment** | A payout a sponsor locked in the gate against an origin event key. Status `None`, `Funded`, `Released` or `Reclaimed`. [How release works](page:learn/release) |
| **Commitment id** | `keccak256(abi.encode(originChainId, originContract, key, sponsor, requiredTopic0))`. Bound to the sponsor. [Ids](page:reference/contracts#ids) |
| **`createdSeq`, `seq`** | One counter shared by commits and proofs. A proof releases a commitment only if its `seq` is larger than the commitment's `createdSeq`. |
| **Escrow** | Where a payout goes if the token transfer fails in `release`. The beneficiary withdraws it with `claim(token)`. |
| **Event id** | `keccak256(abi.encode(originChainId, originContract, txHash, logIndex))`: one origin log. |
| **Gate** | `WracklineGate` on Base Sepolia. Holds commitments, records proofs, releases, reclaims. |
| **Key** | The origin event's `topic1`: the `SettlementDesk` obligation id or the `SagaDesk` saga id. |
| **Key id** | `keccak256(abi.encode(originChainId, originContract, key))`. Every commitment and proof for one key share it. |
| **Label** | A short UTF-8 string (at most 31 bytes, padded to `bytes32`) that a debtor or agent picks to name an obligation or saga. The desk derives the id from the sender and the label. |
| **Obligation id** | `keccak256(abi.encode(chainId, desk, debtor, creditor, token, label))`, computed by `SettlementDesk`. Only that debtor, paying that creditor in that token, can settle it. [Origins](page:reference/contracts/origins#ids) |
| **Origin** | The contract and event a watch listens to: `SettlementExecuted` from `SettlementDesk`, or `SagaRecovered` / `SagaRolledBack` from `SagaDesk`. [Origins](page:reference/contracts/origins) |
| **Origin amount** | The amount the origin event reports, in the origin's own units. Never the payout. |
| **Proof** | The gate's record of one delivered origin log (`Proven`). It moves no money. |
| **`Proven`** | The gate's event in the callback transaction: proof the callback landed. |
| **Reclaim** | The sponsor taking a funded commitment back after `reclaimAfter`, while no recorded proof would release it. |
| **`ReleasableByProof`** | What `reclaim` reverts with when a recorded proof would release the commitment (audit R-01). |
| **Release** | `release(commitmentId, eventId)`: anyone pays a funded commitment against a matching proof. |
| **`requiredTopic0`** | The one origin event signature that may release a commitment, or 0 for any. |
| **Saga** | An escrow an agent opens on `SagaDesk` for a multi-step job. It ends completed, recovered or rolled back; anyone may roll it back after its deadline. |
| **Saga id** | `keccak256(abi.encode(chainId, desk, agent, label))`, computed by `SagaDesk`. Only that agent can open and end it. |
| **Sponsor** | The account that sent `commit`. Only the sponsor can reclaim. |
| **Watch** | `WracklineWatch`, the reactive contract on Lasna that hears origin events and requests callbacks. |
| **`Wracklined`** | The receipt: the gate's event in the release transaction, naming the commitment, the proof and the payout. |

## Freeze {#freeze}

| Term | Meaning |
|---|---|
| **Controller** | `GuardianController` on Sepolia, where a guardian trips a scope. |
| **Detector** | `DetectionWatch`: trips on its own when a metric event breaks its rule. |
| **GLOBAL scope** | `bytes32(0)`. Tripping it freezes every guarded contract on every destination. |
| **`Guardable`** | The base contract that makes a contract freezable: `whenNotFrozen` reverts while its scope or GLOBAL is frozen. |
| **Guardian** | An account allowed to trip on the controller, or the local account that unfreezes on a receiver. |
| **Latch** | After a trip, the detector ignores events until its owner calls `rearm()`. |
| **Receiver** | `BreakerReceiver` on each destination chain. Holds the frozen flags. |
| **Scope** | A `bytes32` naming what a trip freezes. The live deployments use `keccak256(label)`. |
| **Trip** | The freeze decision, or the detector's automatic one. There is no remote undo. |
| **Unfreeze** | Local and timelocked: `requestUnfreeze`, wait, `executeUnfreeze`. [How freeze works](page:learn/freeze#unfreeze) |

## Net {#net}

| Term | Meaning |
|---|---|
| **Clearer** | The account that closes an epoch with `requestClearing`. Anyone may close one open for the settlement timeout. |
| **Engine** | `ClearingEngine` on Lasna: nets an epoch once it has seen every obligation. |
| **Epoch** | One clearing round on a ledger. Independent of the next. |
| **Failed epoch** | An epoch whose netting failed. It moves nothing and returns every lock. |
| **Free balance** | Vault balance that is not locked: withdrawable. |
| **Ledger** | `ObligationLedger` on Base Sepolia, where debtors register what they owe. |
| **Lock** | Collateral a registration takes from the debtor's free balance for the epoch. |
| **Net, gross** | Gross is everything owed; net is what actually has to move. Clearing epoch 0 of the native runs: 240 gross, 40 moved. |
| **Settlement vault** | `SettlementVault`: holds deposits and locks, and applies the engine's netting. |
| **Unwind** | Returning every lock of an epoch whose settlement missed its deadline. Anyone may call it. |

## Reactive Network and the tools {#platform}

| Term | Meaning |
|---|---|
| **Callback** | A transaction Reactive Network sends to a destination contract on a reactive contract's request. [Basics](page:learn/reactive-network#callback) |
| **Callback proxy** | Reactive's contract on each destination chain that delivers callbacks and bills for them. |
| **Debt** | REACT a reactive contract owes the system contract, or ETH a destination owes the callback proxy. While in debt it receives nothing, with no error. |
| **Lasna** | Reactive Network's testnet, chain id 5318007. |
| **`monitorAll`** | The SDK's health sweep over every component. [Monitoring](page:build/monitoring) |
| **`PreparedTx`** | An unsigned transaction from the SDK, MCP server or API, for your own wallet. |
| **REACT** | Lasna's native token. A reactive contract pays it for each `react()`, about 0.02 REACT per event. |
| **`react()`** | The function Reactive Network calls on a reactive contract when a subscribed event is emitted. |
| **Reactive contract** | A contract on Reactive Network that subscribes to events on other chains. |
| **REAL ORIGIN, MOCK ORIGIN** | `verifyRun` and `evidence.sh` labels, derived from the origin log's emitter, never from the caller. |
| **Relay** | The SDK's broadcast path for signed transactions, limited to an allowlist of this stack's functions. |
| **Reserves** | REACT credited to a reactive contract at the system contract after a deposit. |
| **System contract** | `0x8888…8888` on Lasna: subscriptions, debt and reserves. |
| **TestUSD (tUSD)** | Wrackline's test dollar: 6 decimals, open mint up to 10,000 per call, no value. One copy on Sepolia, one on Base Sepolia. |
| **Unverified (`unknown`)** | A component whose reads failed. Never shown as healthy, and ranked worse than a warning. |
| **Wrack line** | The line a tide leaves on the beach: proof the water got there. The name. |
