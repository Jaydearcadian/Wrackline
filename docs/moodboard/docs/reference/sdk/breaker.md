# Breaker

> SDK reference: breaker.ts.

The `breaker` namespace (`import { breaker } from "@wrackline/sdk"`, then `breaker.diagnoseBreaker`), or the subpath `@wrackline/sdk/breaker`.

30 documented exports. Generated from [`packages/sdk/src/breaker.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts) at [`496da30`](https://github.com/Jaydearcadian/Wrackline/tree/496da30ac3bded2bf07b41afc40854d8538879aa) (devtools-webapp, 2026-12-05).

## breaker.ts

### GLOBAL_SCOPE

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L22)

```ts
const GLOBAL_SCOPE: Hex
```

The scope that, when frozen, freezes every guarded contract regardless of its own scope.

### scopeOf

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L25)

```ts
function scopeOf(label: string): Hex
```

Derive a scope from a human label, the convention the live deployments use (`keccak256(label)`).

### ScopeState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L30)

```ts
interface ScopeState
```

A scope on a breaker receiver, as `getScopeState` reads it.

| Member | Description |
|---|---|
| `receiver: Address` |   |
| `scope: Hex` |   |
| `frozen: boolean` | True if this scope OR the global scope is frozen. This is what a guarded contract sees. |
| `frozenDirectly: boolean` | True only if this exact scope has its own freeze record. False with `frozen` true means GLOBAL is what froze it. |
| `since: bigint` | Unix seconds when it was frozen. Zero if not directly frozen. |
| `originChainId: bigint` |   |
| `originController: Address` |   |
| `originTxHash: Hex` |   |
| `unfreezeReadyAt: bigint` | Unix seconds when a requested unfreeze becomes executable. Zero if none is pending. |
| `unfreezeExecutable: boolean` | True only if an unfreeze is pending AND the chain's own clock has passed `unfreezeReadyAt`. |
| `chainTime: bigint` |   |

### getScopeState

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L50)

```ts
async function getScopeState(clients: Clients, receiver: Address, scope: Hex): Promise<ScopeState>
```

Read a scope on a Base Sepolia receiver: frozen or not, who froze it, and any pending unfreeze judged by the chain clock.

### ReceiverState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L68)

```ts
interface ReceiverState extends ProxyFunding
```

A breaker receiver's configuration and callback funding, as `getReceiverState` reads it.

| Member | Description |
|---|---|
| `receiver: Address` |   |
| `hasCode: boolean` |   |
| `callbackSender: Address` |   |
| `serviceProvider: Address` |   |
| `guardian: Address` |   |
| `pendingGuardian: Address` | Proposed by `setGuardian`; becomes the guardian only when it calls `acceptGuardian`. Zero when none is pending. |
| `unfreezeDelaySeconds: bigint` |   |
| `tripsReceived: bigint` |   |
| `globalFrozen: boolean` |   |

### getReceiverState

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L82)

```ts
async function getReceiverState(clients: Clients, receiver: Address, opts?: DeploymentOptions): Promise<ReceiverState>
```

Read a breaker receiver on Base Sepolia, including its debt and reserves at the callback proxy.

### BreakerWatchState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L98)

```ts
interface BreakerWatchState
```

A breaker or detection watch on Lasna, as `getBreakerWatchState` reads it.

| Member | Description |
|---|---|
| `watch: Address` |   |
| `kind: "decision" \| "detection"` |   |
| `hasCode: boolean` |   |
| `active: boolean` | False while the owner has paused it (`pause()`): its subscriptions are removed and it reacts to nothing. |
| `destinationsSet: boolean` |   |
| `destinations: { chainId: bigint; receiver: Address }[]` | At most MAX_ENUMERATED destinations. |
| `destinationCount: bigint` | The count the contract reports. |
| `destinationsTruncated: boolean` | True if `destinationCount` exceeds MAX_ENUMERATED and only the first MAX_ENUMERATED were read. |
| `seen: bigint` |   |
| `fired: bigint` | decision: freeze callbacks requested. detection: trips. |
| `skipped: bigint` |   |
| `latched?: boolean` | detection only |
| `rule?: { perEventCap: bigint; cumulativeCap: bigint; windowSeconds: bigint }` |   |
| `windowSum?: bigint` |   |
| `scope?: Hex` |   |
| `health: ReactiveHealth` |   |

### getBreakerWatchState

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L124)

```ts
async function getBreakerWatchState(clients: Clients, watch: Address, kind: "decision" | "detection", opts?: DeploymentOptions): Promise<BreakerWatchState>
```

Read a breaker watch (`decision`) or detector (`detection`) on Lasna: destinations (at most MAX_ENUMERATED), counters, rule and funding.

### GuardedVaultState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L155)

```ts
interface GuardedVaultState
```

A guarded (freezable) vault, as `getGuardedVault` reads it.

| Member | Description |
|---|---|
| `vault: Address` |   |
| `frozen: boolean` |   |
| `scope: Hex` |   |
| `breaker: Address` |   |
| `token: Address` |   |
| `balance?: bigint` | The account's credited balance, when an account is given. |

### getGuardedVault

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L166)

```ts
async function getGuardedVault(clients: Clients, vault: Address, account?: Address): Promise<GuardedVaultState>
```

Read a guarded vault on Base Sepolia, and optionally one account's credited balance.

### ControllerState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L176)

```ts
interface ControllerState
```

A Sepolia guardian controller's ownership, as `getControllerState` reads it.

| Member | Description |
|---|---|
| `controller: Address` |   |
| `owner: Address` |   |
| `pendingOwner: Address` | Proposed by `transferOwnership`; becomes owner (and guardian) only when it calls `acceptOwnership`. Zero when none is pending. |

### getControllerState

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L184)

```ts
async function getControllerState(clients: Clients, controller: Address): Promise<ControllerState>
```

Read a guardian controller's owner and pending owner on Sepolia.

### emitterOwnerAbi

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L194)

```ts
const emitterOwnerAbi = [ … ]
```

Minimal ABI of the demo metric source (`MetricEmitter`) and the mock origin (`WracklineEmitter`): both are owner-only.

### getEmitterOwner

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L203)

```ts
async function getEmitterOwner(clients: Clients, chain: "sepolia" | "baseSepolia", emitter: Address): Promise<Address>
```

The only account that may emit on a demo `MetricEmitter` (Sepolia, detection breaker) or a mock `WracklineEmitter`: its
deployer (`OWNER()`, audit C-06/C-09). Any other sender reverts `NotOwner(caller)`.

### isGuardian

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L208)

```ts
async function isGuardian(clients: Clients, controller: Address, account: Address): Promise<boolean>
```

True if `account` is a guardian on the Sepolia guardian controller (may call `trip`).

### BreakerDiagnosis

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L217)

```ts
interface BreakerDiagnosis extends DiagnosisBase
```

The result of [`diagnoseBreaker`](breaker.md#diagnoseBreaker).

| Member | Description |
|---|---|
| `watch: BreakerWatchState` |   |
| `receivers: ReceiverState[]` | Every Base Sepolia receiver the watch fans out to. |

### diagnoseBreaker

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L227)

```ts
async function diagnoseBreaker(clients: Clients, watch: Address, kind: "decision" | "detection", opts?: DeploymentOptions): Promise<BreakerDiagnosis>
```

Check a breaker watch (decision or detection) and every receiver it fans out to. The worst failure for a breaker is a
trip that never freezes and nobody knowing, so an unfunded or indebted watch and a mis-bound receiver are critical.

### prepareTrip

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L274)

```ts
function prepareTrip(controller: Address, scope: Hex, reason: string): PreparedTx
```

The decision. Freezes `scope` on every destination of the watch subscribed to this controller. Irreversible remotely.

### prepareRequestUnfreeze

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L281)

```ts
function prepareRequestUnfreeze(receiver: Address, scope: Hex): PreparedTx
```

An unsigned `requestUnfreeze(scope)`: start the local unfreeze timelock on this receiver. Local guardian only.

### prepareExecuteUnfreeze

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L287)

```ts
function prepareExecuteUnfreeze(receiver: Address, scope: Hex): PreparedTx
```

An unsigned `executeUnfreeze(scope)`: lift the freeze once the timelock has passed. Local guardian only.

### prepareCancelUnfreeze

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L293)

```ts
function prepareCancelUnfreeze(receiver: Address, scope: Hex): PreparedTx
```

An unsigned `cancelUnfreeze(scope)`: abandon a pending unfreeze. Local guardian only.

### prepareRearmDetector

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L299)

```ts
function prepareRearmDetector(watch: Address): PreparedTx
```

An unsigned `rearm()` for a latched detector on Lasna. Owner only.

### prepareTransferOwnership

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L309)

```ts
function prepareTransferOwnership(controller: Address, next: Address): PreparedTx
```

Step 1 of 2 of a controller ownership handover: `transferOwnership(next)` from the current owner. It only PROPOSES:
the owner (and its guardian role) is unchanged until `next` calls `acceptOwnership` ([`prepareAcceptOwnership`](breaker.md#prepareAcceptOwnership)).
Not in the relay's default allowlist: send it from the owner's wallet directly.

### prepareAcceptOwnership

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L319)

```ts
function prepareAcceptOwnership(controller: Address): PreparedTx
```

Step 2 of 2: `acceptOwnership()` from the pending owner. It makes the sender owner, REVOKES the previous owner's
guardian role and grants the sender the guardian role.

### prepareProposeGuardian

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L330)

```ts
function prepareProposeGuardian(receiver: Address, next: Address): PreparedTx
```

Step 1 of 2 of a receiver guardian handover: `setGuardian(next)` from the current local guardian. It only PROPOSES:
the guardian is unchanged until `next` calls `acceptGuardian` ([`prepareAcceptGuardian`](breaker.md#prepareAcceptGuardian)). Not in the relay's
default allowlist: send it from the guardian's wallet directly.

### prepareAcceptGuardian

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L337)

```ts
function prepareAcceptGuardian(receiver: Address): PreparedTx
```

Step 2 of 2: `acceptGuardian()` from the pending guardian. The sender becomes the receiver's local guardian.

### preparePauseWatch

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L347)

```ts
function preparePauseWatch(watch: Address, kind: "decision" | "detection"): PreparedTx
```

An unsigned `pause()` (owner only) on a breaker watch or detector on Lasna. A paused watch is unsubscribed and reacts to
NOTHING: a trip or a breach while paused never freezes anything, and is not replayed on resume.

### prepareResumeWatch

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L354)

```ts
function prepareResumeWatch(watch: Address, kind: "decision" | "detection"): PreparedTx
```

An unsigned `resume()` (owner only): cover any debt and resubscribe. Events missed while paused are not replayed.

### prepareGuardedDeposit

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L361)

```ts
function prepareGuardedDeposit(vault: Address, token: Address, amount: bigint): PreparedTx[]
```

Guarded vault deposits are always open, even while frozen. Two transactions: approve, then deposit.

### prepareGuardedWithdraw

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/breaker.ts#L369)

```ts
function prepareGuardedWithdraw(vault: Address, amount: bigint): PreparedTx
```

An unsigned `withdraw(amount)` from a guarded vault. Reverts while the vault's scope or GLOBAL is frozen.
