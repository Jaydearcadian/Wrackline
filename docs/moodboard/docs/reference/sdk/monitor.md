# Monitoring and funding

> SDK reference: monitor.ts, reactive.ts.

Exported at the root.

7 documented exports. Generated from [`packages/sdk/src/monitor.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/monitor.ts), [`packages/sdk/src/reactive.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/reactive.ts) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737) (devtools-webapp, 2026-12-04).

## monitor.ts

### ComponentStatus

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/monitor.ts#L19)

```ts
type ComponentStatus = Severity | "unknown"
```

A component's status on the board: a severity, or `unknown` when its reads failed. `unknown` is never healthy.

### ComponentReport

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/monitor.ts#L22)

```ts
interface ComponentReport
```

One tile of the monitoring board.

| Member | Description |
|---|---|
| `id: string` |   |
| `slice: "wrackline" \| "breaker" \| "clearing"` |   |
| `name: string` |   |
| `status: ComponentStatus` |   |
| `headline: string` | One plain sentence for a dashboard tile. |
| `metrics: Record<string, string \| number \| boolean>` | Small, display-ready facts. Amounts are decimal strings. |
| `findings: Finding[]` |   |
| `addresses: Record<string, Address>` |   |
| `error?: string` | Why the component could not be read. Safe to display: never contains the RPC URL or on-chain text. |
| `errorCode?: ErrorCode` | Stable class of `error` (for example "upstream_http", "upstream_timeout", "contract_reverted"). |

### MonitorReport

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/monitor.ts#L40)

```ts
interface MonitorReport
```

The result of [`monitorAll`](monitor.md#monitorAll).

| Member | Description |
|---|---|
| `checkedAt: string` |   |
| `network: "testnet"` |   |
| `overall: ComponentStatus` | The worst status across components. `unknown` counts as worse than `warning`, because silence is the failure. |
| `components: ComponentReport[]` |   |
| `limits: typeof LIMITS` |   |

### monitorAll

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/monitor.ts#L72)

```ts
async function monitorAll(clients: Clients, opts: DeploymentOptions = {}): Promise<MonitorReport>
```

Check every component of a deployment at once (default: the recorded testnet stack). Each component is read
independently; one whose reads fail is `unknown`, never healthy. A section your deployment lacks is skipped.
About 100 RPC calls for the full recorded stack.

## reactive.ts

### ReactiveHealth

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/reactive.ts#L16)

```ts
interface ReactiveHealth
```

Funding health for ANY reactive contract on Lasna: a Wrackline watch, a breaker watch, a detector, or a clearing engine.

They all share one failure mode, observed live (docs/EVIDENCE.md Run E): a reactive contract that owes the system
contract stops receiving events with no error anywhere. For a breaker that means a trip that never freezes. For a
detector it means going blind. For a clearing engine it means an epoch that never clears. This is the one check that
catches all of them.

| Member | Description |
|---|---|
| `address: Address` |   |
| `hasCode: boolean` |   |
| `balance: bigint` | REACT held by the contract itself. |
| `reserves: bigint` | REACT credited at the system contract. This pays for `react()` after a deposit. |
| `debt: bigint` | REACT owed to the system contract. Non-zero means NO further events are delivered. |
| `estimatedEventsRemaining: bigint` | Rough count of further events it can pay for, from live measurements (~0.02 REACT each). An estimate. |

### getReactiveHealth

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/reactive.ts#L30)

```ts
async function getReactiveHealth(clients: Clients, address: Address, opts?: DeploymentOptions): Promise<ReactiveHealth>
```

Read any reactive contract's REACT balance, reserves and debt at the Lasna system contract.

### fundingFindings

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/reactive.ts#L49)

```ts
function fundingFindings(h: ReactiveHealth, role: string, silentMeaning: string): Finding[]
```

Turn funding health into findings. `role` names what goes silent, so the message says what the failure means for
this particular contract ("a trip that never freezes", "an epoch that never clears").
