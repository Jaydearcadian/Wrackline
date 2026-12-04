# Talos and Cleara

> SDK reference: talos.ts, cleara.ts.

The `talos` and `cleara` namespaces, or the subpaths `@wrackline/sdk/talos` and `@wrackline/sdk/cleara`.

20 documented exports. Generated from [`packages/sdk/src/talos.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts), [`packages/sdk/src/cleara.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737) (devtools-webapp, 2026-12-04).

## talos.ts

### SAGA_STATE

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts#L17)

```ts
const SAGA_STATE = [ … ]
```

Talos saga states, indexed by the on-chain enum value.

### SagaStateName

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts#L19)

```ts
type SagaStateName = (typeof SAGA_STATE)[number]
```

One of [`SAGA_STATE`](talos-cleara.md#SAGA_STATE).

### TERMINAL_STATES

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts#L22)

```ts
const TERMINAL_STATES: readonly SagaStateName[]
```

States in which the saga can no longer change.

### Saga

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts#L25)

```ts
interface Saga
```

A Talos saga, as `getSaga` reads it.

| Member | Description |
|---|---|
| `sagaId: Hex` |   |
| `exists: boolean` |   |
| `state: SagaStateName` |   |
| `emits: "SagaRecovered" \| "SagaRolledBack" \| "SagaContained" \| "SagaConfirmed" \| null` | Which Wrackline-watched event this saga's terminal state emits, if any. |
| `agent: Address` |   |
| `recoveryRecipient: Address` |   |
| `recoveryRouteId: Hex` |   |
| `deadline: bigint` | Unix seconds. |
| `reservedAmount: bigint` | All amounts are in the collateral token's units (6 decimals for the demo token). |
| `remainingAmount: bigint` |   |
| `forwardEffect: bigint` |   |
| `validFees: bigint` |   |

### getSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts#L44)

```ts
async function getSaga(clients: Clients, vault: Address, sagaId: Hex): Promise<Saga>
```

Read a saga on a Talos vault (Base Sepolia): state, accounting, deadline, and which event its terminal state emits.

### prepareInitiateSaga

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts#L65)

```ts
function prepareInitiateSaga(
  vault: Address,
  p: { sagaId: Hex; covenantId: Hex; token: Address; amount: bigint; timeoutSeconds: bigint; settlementRecipient: Address; forwardRecipient: Address; feeRecipient: Address },
): PreparedTx
```

The caller becomes the saga's agent and recovery recipient. The vault pulls `amount` of `token` from the caller.

### prepareDispatchSaga

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts#L78)

```ts
const prepareDispatchSaga = (vault: Address, sagaId: Hex): PreparedTx => …
```

An unsigned `dispatchSaga(sagaId)`: move the saga from ESCROWED to DISPATCHED. Relayer only.

### prepareForwardEffect

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts#L82)

```ts
const prepareForwardEffect = (vault: Address, p: { sagaId: Hex; forwardAmount: bigint; feeAmount: bigint; evidenceHash: Hex }): PreparedTx => …
```

An unsigned `executeForwardEffect`: pay the forward and fee recipients out of escrow. Relayer only.

### prepareRollbackByCommittedRoute

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/talos.ts#L91)

```ts
const prepareRollbackByCommittedRoute = (vault: Address, p: { sagaId: Hex; deltaAmount: bigint; faultReason: string }): PreparedTx => …
```

Unwind `deltaAmount` back to the agent. If it empties the escrow this emits SagaRecovered (after a forward effect) or
SagaRolledBack (with none). If it leaves a remainder it emits SagaContained, which Wrackline does not act on.

## cleara.ts

### AUTH_STATUS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L18)

```ts
const AUTH_STATUS = ["NONE", "AUTHORIZED", "CONSUMED", "CANCELLED"]
```

Cleara authorization statuses, indexed by the on-chain enum value.

### AuthStatusName

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L20)

```ts
type AuthStatusName = (typeof AUTH_STATUS)[number]
```

One of [`AUTH_STATUS`](talos-cleara.md#AUTH_STATUS).

### SettlementAuthorization

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L23)

```ts
interface SettlementAuthorization
```

The fields of a Cleara EIP-712 settlement authorization.

| Member | Description |
|---|---|
| `obligationId: Hex` |   |
| `settlementId: Hex` |   |
| `residualId: Hex` |   |
| `debtor: Address` |   |
| `creditor: Address` |   |
| `assetClassId: Hex` |   |
| `token: Address` |   |
| `amount: bigint` | In the token's units. Cleara's mock token is 18 decimals. |
| `expiresAt: bigint` | Unix seconds. |

### AuthorizationState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L38)

```ts
interface AuthorizationState extends SettlementAuthorization
```

An authorization as `getAuthorization` reads it. A never-authorized obligation reads as `status: "NONE"`.

| Member | Description |
|---|---|
| `exists: boolean` |   |
| `status: AuthStatusName` |   |
| `canExecute: boolean` |   |

### getAuthorization

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L65)

```ts
async function getAuthorization(clients: Clients, adapter: Address, obligationId: Hex): Promise<AuthorizationState>
```

Read an authorization on the Sepolia settlement adapter. "Never authorized" (the adapter's `UnknownAuthorization`
revert) is `status: "NONE"`. Any other failure (RPC error, timeout, a different revert, no contract) throws: it is
"could not read", not "does not exist".

**Throws:** [`WracklineError`](types-errors.md#WracklineError) `READ_FAILED`, with the underlying error as `cause`.

### authorizationTypedData

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L88)

```ts
function authorizationTypedData(adapter: Address, a: SettlementAuthorization, chainId = CHAINS.sepolia.chain.id)
```

EIP-712 typed data for an authorization. The domain matches what the adapter reports from `eip712Domain()`.

### authorizationDigest

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L104)

```ts
function authorizationDigest(adapter: Address, a: SettlementAuthorization, chainId?: number): Hex
```

The digest the adapter will check. Computed locally, and tested to equal the adapter's own `authorizationDigest`.

### signAuthorization

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L112)

```ts
async function signAuthorization(signer: LocalAccount, adapter: Address, a: SettlementAuthorization, chainId?: number): Promise<Hex>
```

Sign an authorization with the authorizationSigner's local account. The SDK never creates or stores a key: the
caller passes an account it already controls. Returns a signature the adapter's `authorizeSettlement` accepts.

### recoverAuthorizationSigner

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L117)

```ts
async function recoverAuthorizationSigner(adapter: Address, a: SettlementAuthorization, signature: Hex, chainId?: number): Promise<Address>
```

Recover the address that signed an authorization (compare it with the adapter's authorizationSigner).

### prepareAuthorizeSettlement

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L126)

```ts
function prepareAuthorizeSettlement(adapter: Address, a: SettlementAuthorization, signature: Hex): PreparedTx
```

An unsigned `authorizeSettlement(...)` that records a signed authorization. Anyone may submit it.

### prepareExecuteSettlement

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/cleara.ts#L134)

```ts
function prepareExecuteSettlement(adapter: Address, obligationId: Hex): PreparedTx
```

Only the authorization's debtor can send this. It moves `amount` from the debtor to the creditor and emits SettlementExecuted.
