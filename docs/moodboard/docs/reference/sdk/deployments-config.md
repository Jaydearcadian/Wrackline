# Deployments and configuration

> SDK reference: deployments.ts, config.ts, targets.ts.

Exported at the root.

12 documented exports. Generated from [`packages/sdk/src/deployments.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/deployments.ts), [`packages/sdk/src/config.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/config.ts), [`packages/sdk/src/targets.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/targets.ts) at [`76cd8e2`](https://github.com/Jaydearcadian/Wrackline/tree/76cd8e2bbb2164bd1984a449b2588cd4160e5780) (devtools-webapp, 2026-12-05).

## deployments.ts

### DEPLOYMENTS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/deployments.ts#L11)

```ts
const DEPLOYMENTS = { … }
```

Addresses of the live testnet deployments, all deployed 2026-12-05 on Wrackline's own origin contracts and TestUSD.
Every binding was read back from the chains (deployments/*.env, docs/EVIDENCE.md). All are TESTNET contracts. None
has had an independent audit. Earlier deployments are in [`RETIRED_DEPLOYMENTS`](deployments-config.md#RETIRED_DEPLOYMENTS); this SDK's ABIs do not fit them.

### Deployments

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/deployments.ts#L101)

```ts
type Deployments = typeof DEPLOYMENTS
```

The exact type of the recorded deployment. For your own deployment use the wider `Deployment` type.

### DELIVER_CALLBACK_SELECTOR

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/deployments.ts#L104)

```ts
const DELIVER_CALLBACK_SELECTOR = "0x8d1f0fa1"
```

Selector of the callback proxy's delivery entry point, `deliverCallback(uint8,bytes)`. Observed on live deliveries.

### RETIRED_DEPLOYMENTS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/deployments.ts#L112)

```ts
const RETIRED_DEPLOYMENTS = …
```

Earlier deployments, kept so the evidence of earlier runs stays checkable on an explorer. **Do not use them with this
SDK**: their ABIs differ, and they carry the bugs listed in docs/AUDIT.md (`preAudit`) or used earlier origin
contracts and token (`postAudit`, 2026-12-04, before Wrackline's own SettlementDesk, SagaDesk and TestUSD), or used the
SettlementDesk whose ids did not bind the creditor and token (`nativeV1`, audit O-01).

## config.ts

### Deployment

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/config.ts#L20)

```ts
interface Deployment
```

"Bring your own deployment."

Every SDK function that needs an address it does not take as an argument (the Reactive system contract, the callback
proxy, the recorded origins, the components `monitorAll` checks, the relay's default allowlist) reads it from a
[`Deployment`](deployments-config.md#Deployment). The default is [`DEPLOYMENTS`](deployments-config.md#DEPLOYMENTS), the recorded testnet stack. Pass your own with
`{ deployments }` to point the SDK at your contracts.

Every section except `infrastructure` is optional. A function that needs a missing section says so
(`CONFIG_ERROR`); `monitorAll` and `defaultRelayRules` simply skip it.

Chains are still the three testnets in [`ChainKey`](clients-chains.md#ChainKey): your gates, receivers, ledgers and vaults are read on Base
Sepolia and your reactive contracts on Lasna.

| Member | Description |
|---|---|
| `infrastructure: { /** Reactive system contract on Lasna (pays for and records `react()`; holds debt and reserves). */ system: Address; /** Callback proxies on the destination chains. Every callback contract owes and is funded here. */ callbackProxy: { baseSepolia: Address; sepolia?: Address }; /** Sepolia faucet that credits REACT on Lasna. */ reactFaucetSepolia?: Address; }` | Reactive and destination-chain infrastructure. Required. |
| `live?: { independent?: boolean; sepolia?: { testUsd?: Address; settlementDesk?: Address }; baseSepolia?: { testUsd?: Address; sagaDesk?: Address; gate?: Address }; lasna?: { watch?: Address }; }` | A Wrackline release stack and the origin contracts it watches. |
| `failureDemo?: { baseSepolia: { gate: Address }; lasna: { watch: Address } }` | A second Wrackline release stack, checked by `monitorAll` and allowlisted by the relay when present. The recorded deployment has none since the post-audit redeploy (the pre-audit failure-demonstration stack is in `RETIRED_DEPLOYMENTS`). |
| `breaker?: { sepolia: { controller: Address }; lasna: { watch: Address }; baseSepolia: { receiver: Address; vault: Address }; scope: Hex }` | A decision-triggered circuit breaker. |
| `playground?: { sepolia: { controller: Address; tripper: Address }; lasna: { watch: Address }; baseSepolia: { receiver: Address; vault: Address; guardian: Address }; scope: Hex; cooldownSeconds: number }` | The public playground breaker (anyone trips its one scope, with a cooldown, and anyone unfreezes it). |
| `detection?: { sepolia: { metricEmitter: Address }; lasna: { watch: Address }; baseSepolia: { receiver: Address; vault: Address }; scope: Hex }` | A detection-triggered circuit breaker. |
| `clearing?: { baseSepolia: { ledger: Address; vault: Address }; lasna: { engine: Address }; ledgerDeployedAtBlock?: bigint }` | A clearing stack. `ledgerDeployedAtBlock` bounds log walks. |
| `callbackGasLimit?: number` | The callback gas limit the watch requests. |

### DeploymentOptions

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/config.ts#L57)

```ts
interface DeploymentOptions
```

The option every deployment-aware SDK function accepts. Omit it to use [`DEPLOYMENTS`](deployments-config.md#DEPLOYMENTS).

| Member | Description |
|---|---|
| `deployments?: Deployment` | Your own deployment. Default: the recorded testnet stack, [`DEPLOYMENTS`](deployments-config.md#DEPLOYMENTS). |

### resolveDeployment

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/config.ts#L63)

```ts
function resolveDeployment(opts?: DeploymentOptions): Deployment
```

The deployment to use: the caller's, or the recorded default.

### defineDeployment

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/config.ts#L96)

```ts
function defineDeployment<T extends Deployment>(d: T): Readonly<T>
```

Validate and freeze your own deployment. Checks that `infrastructure.system` and `infrastructure.callbackProxy
.baseSepolia` exist and that every 20-byte value is a valid address (mixed-case values must carry a correct EIP-55
checksum). Returns the same object, deeply frozen, so the relay policy built from it cannot change at runtime.

**Example**

```ts
const mine = defineDeployment({
  infrastructure: DEPLOYMENTS.infrastructure,
  live: { baseSepolia: { gate: "0x…" }, lasna: { watch: "0x…" } },
});
const d = await diagnoseWatch(clients, mine.live!.lasna!.watch!, undefined, { deployments: mine });
const report = await monitorAll(clients, { deployments: mine });
```

**Throws:** [`WracklineError`](types-errors.md#WracklineError) `INVALID_ARGUMENT` or `CONFIG_ERROR`.

## targets.ts

### KnownTarget

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/targets.ts#L8)

```ts
interface KnownTarget
```

A contract an operator vouches for in addition to the deployment (for example their own gate).

| Member | Description |
|---|---|
| `chain: ChainKey` |   |
| `address: Address` |   |
| `label: string` | Shown instead of "unknown contract". |

### TargetCheckOptions

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/targets.ts#L16)

```ts
interface TargetCheckOptions extends DeploymentOptions
```

Options for [`checkPreparedTarget`](deployments-config.md#checkPreparedTarget).

| Member | Description |
|---|---|
| `rules?: CompiledRule[]` | The allowlist to check against. Default: the relay rules of `deployments` (or of the recorded stack). |
| `extraKnown?: readonly KnownTarget[]` | Further contracts to treat as known. |

### TargetCheck

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/targets.ts#L24)

```ts
interface TargetCheck
```

What [`checkPreparedTarget`](deployments-config.md#checkPreparedTarget) found about a prepared transaction's target.

| Member | Description |
|---|---|
| `known: boolean` | True if `to` is a contract of the deployment (or of `extraKnown`) on that chain. |
| `label?: string` | The contract's label, when known. |
| `relayAllowed: boolean` | True if the relay's allowlist permits this exact call (contract, function, canonical calldata, value). |
| `functionName?: string` | The decoded function name, when the target is in the allowlist. |
| `spender?: { address: Address; known: boolean; label?: string }` | For an ERC-20 `approve`: who may spend the tokens, and whether that is a known contract. |
| `warnings: string[]` | Plain-language warnings to show BEFORE the description. Empty when the target and spender are known. |

### checkPreparedTarget

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/targets.ts#L49)

```ts
function checkPreparedTarget(tx: Pick<PreparedTx, "chain" | "to" | "data" | "value">, opts: TargetCheckOptions = {}): TargetCheck
```

Check a prepared transaction's target (and, for an ERC-20 approval, its spender) against the known deployment. Every
`prepare*` function takes the contract address from its caller, so an agent fed a hostile address would build a
perfectly valid transaction to the wrong contract. This says so in words a user reads before signing.

It never throws and never reads a chain.
