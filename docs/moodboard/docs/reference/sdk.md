# SDK API

> Every documented export of @wrackline/sdk, grouped by module, from its TSDoc.

Generated from [`packages/sdk/src/index.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/index.ts), [`packages/sdk/package.json`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/package.json) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737) (devtools-webapp, 2026-12-04).

## Entry points

| Import | What |
|---|---|
| `@wrackline/sdk` | Everything below. A bundler drops what you do not import (`sideEffects: false`). |
| `@wrackline/sdk/breaker`, `/clearing`, `/talos`, `/cleara` | One slice each, for smaller imports. The same functions as the namespaces. |
| `@wrackline/sdk/errors` | `WracklineError`, `isWracklineError`, `describeError` and the JSON helpers. |
| `@wrackline/sdk/abis` | The generated contract ABIs (also the `abis` namespace). They follow the contracts and can change in any 0.x release. |

## Modules

| Page | Source files | Exports |
|---|---|---|
| [Release](sdk/release.md) | `wrackline.ts` | 39 |
| [Evidence and receipts](sdk/evidence.md) | `evidence.ts` | 9 |
| [Simulate and send](sdk/relay.md) | `relay.ts` | 22 |
| [Monitoring and funding](sdk/monitor.md) | `monitor.ts`, `reactive.ts` | 7 |
| [Breaker](sdk/breaker.md) | `breaker.ts` | 30 |
| [Clearing](sdk/clearing.md) | `clearing.ts` | 36 |
| [Talos and Cleara](sdk/talos-cleara.md) | `talos.ts`, `cleara.ts` | 20 |
| [Clients and chains](sdk/clients-chains.md) | `clients.ts`, `chains.ts` | 12 |
| [Deployments and configuration](sdk/deployments-config.md) | `deployments.ts`, `config.ts`, `targets.ts` | 12 |
| [Events and ids](sdk/events-ids.md) | `events.ts`, `ids.ts` | 11 |
| [Types, errors and limits](sdk/types-errors.md) | `types.ts`, `prepared.ts`, `errors.ts`, `limits.ts` | 26 |

The `abis` namespace holds 14 ABIs: `wracklineGateAbi`, `wracklineWatchAbi`, `clearaSettlementAdapterAbi`, `clearaMockTokenAbi`, `talosSagaVaultAbi`, `talosTestUsdcAbi`, `guardianControllerAbi`, `breakerWatchAbi`, `breakerReceiverAbi`, `freezableVaultAbi`, `detectionWatchAbi`, `obligationLedgerAbi`, `clearingEngineAbi`, `settlementVaultAbi`. Their functions, events and errors are listed per contract under [Contracts](contracts.md).
