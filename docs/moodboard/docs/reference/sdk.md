# SDK API

> Every documented export of @wrackline/sdk, grouped by module, from its TSDoc.

Generated from [`packages/sdk/src/index.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/index.ts), [`packages/sdk/package.json`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/package.json) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee) (devtools-webapp, 2026-12-05).

## Entry points

| Import | What |
|---|---|
| `@wrackline/sdk` | Everything below. A bundler drops what you do not import (`sideEffects: false`). |
| `@wrackline/sdk/breaker`, `/clearing`, `/settlement`, `/saga` | One slice each, for smaller imports. The same functions as the namespaces. |
| `@wrackline/sdk/errors` | `WracklineError`, `isWracklineError`, `describeError` and the JSON helpers. |
| `@wrackline/sdk/abis` | The generated contract ABIs (also the `abis` namespace). They follow the contracts and can change in any 0.x release. |

## Modules

| Page | Source files | Exports |
|---|---|---|
| [Release](sdk/release.md) | `wrackline.ts` | 39 |
| [Evidence and receipts](sdk/evidence.md) | `evidence.ts` | 9 |
| [Simulate and send](sdk/relay.md) | `relay.ts` | 22 |
| [Monitoring and funding](sdk/monitor.md) | `monitor.ts`, `reactive.ts` | 7 |
| [Breaker](sdk/breaker.md) | `breaker.ts` | 34 |
| [Clearing](sdk/clearing.md) | `clearing.ts` | 36 |
| [Origins and TestUSD](sdk/origins.md) | `settlement.ts`, `saga.ts`, `testusd.ts` | 21 |
| [Clients and chains](sdk/clients-chains.md) | `clients.ts`, `chains.ts` | 12 |
| [Deployments and configuration](sdk/deployments-config.md) | `deployments.ts`, `config.ts`, `targets.ts` | 12 |
| [Events and ids](sdk/events-ids.md) | `events.ts`, `ids.ts` | 9 |
| [Types, errors and limits](sdk/types-errors.md) | `types.ts`, `prepared.ts`, `errors.ts`, `limits.ts` | 26 |

The `abis` namespace holds 15 ABIs: `wracklineGateAbi`, `wracklineWatchAbi`, `settlementDeskAbi`, `sagaDeskAbi`, `testUsdAbi`, `guardianControllerAbi`, `breakerWatchAbi`, `breakerReceiverAbi`, `freezableVaultAbi`, `detectionWatchAbi`, `playgroundTripperAbi`, `playgroundGuardianAbi`, `obligationLedgerAbi`, `clearingEngineAbi`, `settlementVaultAbi`. Their functions, events and errors are listed per contract under [Contracts](contracts.md).
