---
title: Origin contracts
nav: Origins
kicker: Contracts
description: The owner's Cleara settlement adapter and Talos saga vault, with their test tokens. Unmodified code, deployed by the same operator who runs Wrackline.
sources: docs/ORIGINS.md, docs/EVIDENCE.md
---

:::warning Not independent
These are the owner's unmodified Cleara and Talos contracts, built with their own compiler settings from pinned commits
(`origins/vendor/MANIFEST.md`) and freshly deployed for this buildathon by the same operator who runs Wrackline. Runs
against them show the pieces working together, not an unrelated party's event releasing a payout.
:::

Addresses: [Deployments](page:reference/deployments#live). The watch subscribes to three of their events:

| Event | Contract | Chain | Key (`topic1`) |
|---|---|---|---|
| `SettlementExecuted` (V2, nine fields, three indexed topics) | Cleara `SettlementAdapterV2` | Ethereum Sepolia | `obligationId` |
| `SagaRecovered` | Talos `TalosSagaVault` | Base Sepolia | `sagaId` |
| `SagaRolledBack` | Talos `TalosSagaVault` | Base Sepolia | `sagaId` |

Talos also emits `SagaContained` for a partial unwind. Wrackline deliberately doesn't act on it: its amount is what is
still unresolved. A Talos full unwind emits `SagaRecovered` after a forward effect, or `SagaRolledBack` with none.

`cleara` in the SDK covers only this source-chain settlement adapter, not Cleara's clearing engine, which runs on
Creditcoin. The locally computed EIP-712 digest of an authorization equals the one the live adapter computes.

## Cleara SettlementAdapterV2 {#cleara-adapter}

<!-- gen:abi clearaSettlementAdapterAbi -->

## Cleara MockERC20 {#cleara-token}

18 decimals.

<!-- gen:abi clearaMockTokenAbi -->

## Talos TalosSagaVault {#talos-vault}

<!-- gen:abi talosSagaVaultAbi -->

## Talos TestUsdc {#talos-token}

6 decimals, open mint. Also the payout token of the recorded release stack and the clearing token.

<!-- gen:abi talosTestUsdcAbi -->
