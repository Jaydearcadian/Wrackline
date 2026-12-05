---
title: Contracts
kicker: Reference
description: Every contract in the stack, where it runs, how its ids are derived, and its functions, events and errors from the generated ABIs.
sources: docs/SPEC.md, docs/audit/CONTRACT_CHANGES.md, packages/sdk/src/abis.ts
---

Solidity 0.8.30, EVM `cancun`, `reactive-lib-omni` v0.1.0. The function, event and error tables on the pages below are
generated from the SDK's ABIs ([`packages/sdk/src/abis.ts`](src:packages/sdk/src/abis.ts), {{abis.count}} contracts),
which are generated from the compiled contracts, so they can't drift. Addresses are on
[Deployments](page:reference/deployments).

| Page | Contracts | Chains |
|---|---|---|
| [Release stack](page:reference/contracts/release) | `WracklineWatch`, `WracklineGate` | Lasna, Base Sepolia |
| [Breaker](page:reference/contracts/breaker) | `GuardianController`, `BreakerWatch`, `DetectionWatch`, `BreakerReceiver`, `FreezableVault` (a `Guardable`) | Sepolia, Lasna, Base Sepolia |
| [Clearing](page:reference/contracts/clearing) | `ObligationLedger`, `ClearingEngine`, `SettlementVault` | Base Sepolia, Lasna |
| [Origins](page:reference/contracts/origins) | `SettlementDesk`, `SagaDesk` and `TestUSD` (Wrackline's own demo origins and test dollar) | Sepolia, Base Sepolia |

Not in the SDK's ABIs: the test harnesses `WracklineEmitter` (a mock origin that emits the same `SettlementExecuted` signature and settles nothing) and `MetricEmitter` (the demo
metric for the detector). Both are owner-only; the SDK reads the emitter's owner with `breaker.emitterOwnerAbi`.

## Ids {#ids}

The SDK's functions of the same name compute exactly these (`packages/sdk/src/ids.ts`), and fixed vectors are pinned in
both the TypeScript and the Solidity tests.

```solidity
// WracklineGate
keyId        = keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key));
commitmentId = keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key,
                                    address sponsor /* msg.sender of commit */, uint256 requiredTopic0));
eventId      = keccak256(abi.encode(uint256 originChainId, address originContract, uint256 txHash, uint256 logIndex));

// Breaker scopes: the live deployments use keccak256(label). bytes32(0) is GLOBAL.
scope        = keccak256(bytes(label));

// Origin keys, computed by the desks from msg.sender and a bytes32 label (SDK: obligationIdOf, sagaIdOf)
obligationId = keccak256(abi.encode(uint256 chainId, address settlementDesk, address debtor, bytes32 label));
sagaId       = keccak256(abi.encode(uint256 chainId, address sagaDesk, address agent, bytes32 label));
```

`key` is the origin event's `topic1`: the `SettlementDesk` obligation id or the `SagaDesk` saga id. Because the desk
derives it from the sender, only the debtor or agent can emit an event with that key. The transaction hash is taken as a
`uint256`, as Reactive delivers it. Gates from before the audit derived the commitment id from the chain, contract and
key only; ids of commitments on those gates don't match this.

## Callback entry points {#callbacks}

Every callback contract takes the callback proxy and its reactive sender at construction (both immutable) and guards its
callback entry point twice: `onlyServiceProvider` (the caller is the proxy) and `onlyCallbackSender(rvmId_)` (the address
Reactive injects in the first payload slot is its own reactive contract).

| Callback | Contract | Sent by |
|---|---|---|
| `route(address rvmId_, …)` | `WracklineGate` | `WracklineWatch` |
| `trip(address, …)` | `BreakerReceiver` | `BreakerWatch` or `DetectionWatch` |
| `applyNetting(address, uint256 epoch, address[] from, address[] to, uint256[] amount)` | `SettlementVault` | `ClearingEngine` |

The relay refuses all three: they are callback-proxy only.

## Invariants {#invariants}

From [SPEC 5](src:docs/SPEC.md), each enforced by a named test:

| # | Invariant |
|---|---|
| I1 | A commitment is paid at most once |
| I2 | The same origin log is recorded once; a redelivery can't change the proof |
| I3 | The payout equals the committed amount, never the origin amount |
| I4 | Only the callback proxy, carrying the gate's watch, can record a proof; only a matching proof releases |
| I5 | A failing payout token can't fail the callback or the release |
| I6 | A reclaimed or released commitment can't be reclaimed again |
| I7 | No re-entry into `claim`, `reclaim`, `release` or `commit` during a payout |
| I8 | `react()` never reverts |
| I9 | The gate's token balance equals the funded commitments plus unclaimed escrow |
| I10 | A proof never releases a commitment funded after it |
| I11 | Nobody can occupy another sponsor's commitment id |
| I12 | A sponsor can't reclaim a commitment a recorded proof would release |

The clearing invariants (conservation, full clearing, no inflation, exactly once, order independence, no payer short,
vault solvency, nothing locked forever) are in [`docs/CLEARING_DESIGN.md`](src:docs/CLEARING_DESIGN.md).

## Deploy cost {#cost}

Measured by `test/DeployGas.t.sol` ([CONTRACT_CHANGES](src:docs/audit/CONTRACT_CHANGES.md)). At 112 gwei, 1,000,000 gas
is 0.112 REACT on Lasna. Lasna's own `subscribe` cost and any funding are extra.

| Contract | Chain | Est. deploy gas | On Lasna |
|---|---|---|---|
| `WracklineWatch` (3 origins) | Lasna | 1,658,997 | 0.186 REACT |
| `BreakerWatch` | Lasna | 1,130,180 | 0.127 REACT |
| `DetectionWatch` | Lasna | 1,511,715 | 0.169 REACT |
| `ClearingEngine` | Lasna | 2,190,255 | 0.245 REACT |
| `WracklineGate` | Base Sepolia | 1,937,775 | |
| `BreakerReceiver` | Base Sepolia | 1,014,153 | |
| `FreezableVault` | Base Sepolia | 698,537 | |
| `ObligationLedger` | Base Sepolia | 890,786 (+ about 55,000 for `bindVault`) | |
| `SettlementVault` | Base Sepolia | 1,709,951 | |
| `GuardianController` | Sepolia | 527,995 | |
