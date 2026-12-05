# Settlement and saga origins

> SDK reference: settlement.ts, saga.ts.

The `settlement` and `saga` namespaces, or the subpaths `@wrackline/sdk/settlement` and `@wrackline/sdk/saga`.

14 documented exports. Generated from [`packages/sdk/src/settlement.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts), [`packages/sdk/src/saga.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts) at [`496da30`](https://github.com/Jaydearcadian/Wrackline/tree/496da30ac3bded2bf07b41afc40854d8538879aa) (devtools-webapp, 2026-12-05).

## settlement.ts

### labelBytes

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L15)

```ts
function labelBytes(label: string): Hex
```

A label as the contracts take it: UTF-8, at most 31 bytes, right-padded to bytes32 (like `cast format-bytes32-string`).

### obligationIdOf

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L22)

```ts
function obligationIdOf(p: { desk: Address; debtor: Address; label: string; chainId?: number }): Hex
```

`SettlementDesk.obligationIdOf(debtor, label)`: keccak256(abi.encode(chainId, desk, debtor, label)).

### getObligation

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L32)

```ts
async function getObligation(clients: Clients, desk: Address, obligationId: Hex): Promise<{ obligationId: Hex; settled: boolean; settledAt: bigint }>
```

Whether an obligation is settled, read from the desk. `settledAt` is unix seconds, 0 when not settled.

### prepareApproveSettlement

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L47)

```ts
function prepareApproveSettlement(token: Address, desk: Address, amount: bigint): PreparedTx
```

An unsigned `TestUSD.approve(desk, amount)` on Ethereum Sepolia: the debtor lets the desk pull the settlement.

### prepareSettle

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L56)

```ts
function prepareSettle(desk: Address, p: { label: string; creditor: Address; token: Address; amount: bigint }): PreparedTx
```

An unsigned `settle(label, creditor, token, amount)`: pay the creditor and emit `SettlementExecuted` under the
sender's obligation id `obligationIdOf(sender, label)`. Each obligation settles once.

## saga.ts

### SAGA_STATUS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L19)

```ts
const SAGA_STATUS = ["NONE", "OPEN", "COMPLETED", "RECOVERED", "ROLLED_BACK"]
```

Saga statuses, indexed by the on-chain enum value.

### SagaStatusName

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L21)

```ts
type SagaStatusName = (typeof SAGA_STATUS)[number]
```

One of [`SAGA_STATUS`](origins.md#SAGA_STATUS).

### Saga

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L24)

```ts
interface Saga
```

A saga as `getSaga` reads it.

| Member | Description |
|---|---|
| `sagaId: Hex` |   |
| `exists: boolean` |   |
| `status: SagaStatusName` |   |
| `emitted: "SagaRecovered" \| "SagaRolledBack" \| null` | The watched event its end emitted, if any. |
| `agent: Address` |   |
| `token: Address` |   |
| `amount: bigint` | In the token's units (TestUSD: 6 decimals). |
| `deadline: bigint` | Unix seconds. After it, anyone may roll the saga back. |

### sagaIdOf

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L39)

```ts
function sagaIdOf(p: { desk: Address; agent: Address; label: string; chainId?: number }): Hex
```

`SagaDesk.sagaIdOf(agent, label)`: keccak256(abi.encode(chainId, desk, agent, label)).

### getSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L49)

```ts
async function getSaga(clients: Clients, desk: Address, sagaId: Hex): Promise<Saga>
```

Read a saga on the SagaDesk (Base Sepolia).

### prepareApproveSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L69)

```ts
function prepareApproveSaga(token: Address, desk: Address, amount: bigint): PreparedTx
```

An unsigned `TestUSD.approve(desk, amount)` on Base Sepolia, before `open`.

### prepareOpenSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L75)

```ts
function prepareOpenSaga(desk: Address, p: { label: string; token: Address; amount: bigint; timeoutSeconds: bigint }): PreparedTx
```

An unsigned `open(label, token, amount, timeout)`: escrow the job's funds. The sender becomes the agent.

### prepareRecoverSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L82)

```ts
function prepareRecoverSaga(desk: Address, sagaId: Hex, reason: string): PreparedTx
```

An unsigned `recover(sagaId, reason)`: return the escrow to the agent and emit `SagaRecovered`. Agent only.

### prepareRollBackSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L89)

```ts
function prepareRollBackSaga(desk: Address, sagaId: Hex, reason: string): PreparedTx
```

An unsigned `rollBack(sagaId, reason)`: return the escrow to the agent and emit `SagaRolledBack`.
