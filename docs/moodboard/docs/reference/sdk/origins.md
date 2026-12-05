# Origins and TestUSD

> SDK reference: settlement.ts, saga.ts, testusd.ts.

The `settlement` and `saga` namespaces, or the subpaths `@wrackline/sdk/settlement` and `@wrackline/sdk/saga`. The TestUSD faucet and balance helpers are exported at the root.

21 documented exports. Generated from [`packages/sdk/src/settlement.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts), [`packages/sdk/src/saga.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts), [`packages/sdk/src/testusd.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/testusd.ts) at [`76cd8e2`](https://github.com/Jaydearcadian/Wrackline/tree/76cd8e2bbb2164bd1984a449b2588cd4160e5780) (devtools-webapp, 2026-12-05).

## settlement.ts

### labelBytes

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L16)

```ts
function labelBytes(label: string): Hex
```

A label as the contracts take it: UTF-8, at most 31 bytes, right-padded to bytes32 (like `cast format-bytes32-string`).

### obligationIdOf

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L27)

```ts
function obligationIdOf(p: { desk: Address; debtor: Address; creditor: Address; token: Address; label: string; chainId?: number }): Hex
```

`SettlementDesk.obligationIdOf(debtor, creditor, token, label)`:
keccak256(abi.encode(chainId, desk, debtor, creditor, token, label)). The id a payout is keyed on names who pays whom,
in which token; a settlement to another creditor or in another token carries another id and releases nothing.

### getObligation

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L38)

```ts
async function getObligation(clients: Clients, desk: Address, obligationId: Hex): Promise<{ obligationId: Hex; settled: boolean; settledAt: bigint }>
```

Whether an obligation is settled, read from the desk. `settledAt` is unix seconds, 0 when not settled.

### prepareApproveSettlement

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L53)

```ts
function prepareApproveSettlement(token: Address, desk: Address, amount: bigint): PreparedTx
```

An unsigned `TestUSD.approve(desk, amount)` on Ethereum Sepolia: the debtor lets the desk pull the settlement.

### prepareSettle

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/settlement.ts#L62)

```ts
function prepareSettle(desk: Address, p: { label: string; creditor: Address; token: Address; amount: bigint }): PreparedTx
```

An unsigned `settle(label, creditor, token, amount)`: pay the creditor and emit `SettlementExecuted` under the
sender's obligation id `obligationIdOf({ debtor: sender, creditor, token, label })`. Each obligation settles once.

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

### prepareCompleteSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L85)

```ts
function prepareCompleteSaga(desk: Address, sagaId: Hex, recipient: Address): PreparedTx
```

An unsigned `complete(sagaId, recipient)`: the job finished, so the escrow goes to `recipient` and `SagaCompleted` is
emitted. Agent only. The release watch does NOT hear `SagaCompleted`: a completed saga releases no Wrackline payout.

### prepareRecoverSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L92)

```ts
function prepareRecoverSaga(desk: Address, sagaId: Hex, reason: string): PreparedTx
```

An unsigned `recover(sagaId, reason)`: return the escrow to the agent and emit `SagaRecovered`. Agent only.

### prepareRollBackSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/saga.ts#L99)

```ts
function prepareRollBackSaga(desk: Address, sagaId: Hex, reason: string): PreparedTx
```

An unsigned `rollBack(sagaId, reason)`: return the escrow to the agent and emit `SagaRolledBack`.

## testusd.ts

### TestUsdChain

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/testusd.ts#L15)

```ts
type TestUsdChain = "sepolia" | "baseSepolia"
```

The chains TestUSD is deployed on.

### TEST_USD_DECIMALS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/testusd.ts#L18)

```ts
const TEST_USD_DECIMALS = 6
```

TestUSD's decimals: 1 tUSD is 1,000,000 base units.

### TEST_USD_MAX_MINT

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/testusd.ts#L21)

```ts
const TEST_USD_MAX_MINT = 10_000_000_000n
```

Largest amount one `mint` call can create: 10,000 tUSD (10,000,000,000 base units). Larger calls revert `MintTooLarge`.

### prepareMintTestUsd

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/testusd.ts#L27)

```ts
function prepareMintTestUsd(p: { chain: TestUsdChain; token: Address; to: Address; amount: bigint }): PreparedTx
```

An unsigned `TestUSD.mint(to, amount)`: the faucet. Anyone may send it; it only creates test tokens. `amount` is in
base units (6 decimals) and must be 1 to [`TEST_USD_MAX_MINT`](origins.md#TEST_USD_MAX_MINT).

### getTestUsdBalance

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/testusd.ts#L44)

```ts
async function getTestUsdBalance(clients: Clients, chain: TestUsdChain, token: Address, account: Address): Promise<bigint>
```

The tUSD balance of `account`, in base units.

### formatTestUsd

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/testusd.ts#L53)

```ts
function formatTestUsd(amount: bigint): string
```

Base units to a decimal string with 2 to 6 places: 1500000n is "1.50", 1234567n is "1.234567".
