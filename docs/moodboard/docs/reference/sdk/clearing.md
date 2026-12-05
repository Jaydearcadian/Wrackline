# Clearing

> SDK reference: clearing.ts.

The `clearing` namespace, or the subpath `@wrackline/sdk/clearing`.

36 documented exports. Generated from [`packages/sdk/src/clearing.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee) (devtools-webapp, 2026-12-05).

## clearing.ts

### Obligation

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L31)

```ts
interface Obligation
```

One registered obligation: the debtor owes the creditor `amount` (token base units) in `epoch`.

| Member | Description |
|---|---|
| `epoch: bigint` |   |
| `seq: bigint` |   |
| `debtor: Address` |   |
| `creditor: Address` |   |
| `amount: bigint` |   |

### Payment

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L40)

```ts
interface Payment
```

One payment of a netting result.

| Member | Description |
|---|---|
| `from: Address` |   |
| `to: Address` |   |
| `amount: bigint` |   |

### netPositions

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L51)

```ts
function netPositions(obligations: Pick<Obligation, "debtor" | "creditor" | "amount">[]): Map<Address, bigint>
```

The same multilateral netting the engine runs on-chain (`ClearingMath.clear`), in TypeScript, so a UI or an agent can
show the expected result BEFORE an epoch is closed. Greedy largest-payer to largest-receiver; at most n-1 payments.
A test checks it gives the same answer as the contract for the live epoch.

### ENGINE_MAX_OBLIGATIONS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L69)

```ts
const ENGINE_MAX_OBLIGATIONS = 32
```

The engine's hard cap on obligations in one epoch (`ClearingEngine.MAX_OBLIGATIONS`, and the ledger's `MAX_OBLIGATIONS_LIMIT`).

### MAX_OBLIGATION_AMOUNT

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L71)

```ts
const MAX_OBLIGATION_AMOUNT = 2n ** 128n - 1n
```

Largest obligation amount the ledger accepts and the engine clears: 2^128-1 (`MAX_AMOUNT`).

### ClearingRefusal

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L78)

```ts
type ClearingRefusal =
  | "NoObligations" | "TooManyObligations" | "TooManyParticipants" | "AmountOutOfRange" | "InvalidParty" | "AmountTooSmall"
```

Why an epoch would not clear normally. The ledger's reasons (`refusedBy: "ledger"`) are reverts at registration; the
engine's (`refusedBy: "engine"`) make it mark the epoch FAILED and request an empty settlement, so every lock is
returned and nothing moves.

### ClearingPreview

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L82)

```ts
interface ClearingPreview
```

The result of [`previewClearing`](clearing.md#previewClearing).

| Member | Description |
|---|---|
| `ok: boolean` | False if the ledger would refuse these obligations or the engine would fail the epoch (`reason` says why). |
| `reason?: ClearingRefusal` | Why it would not clear. The netting fields are still computed, but a failed epoch moves NOTHING. |
| `refusedBy?: "ledger" \| "engine"` | Who refuses: the ledger reverts the registration; the engine fails the epoch and returns every lock. |
| `participants: number` | Distinct parties after address normalisation. |
| `gross: bigint` | Sum of every obligation. |
| `net: Map<Address, bigint>` | Each party's net position (negative pays, positive receives), keyed by checksummed address. |
| `payments: Payment[]` | The payments the engine would make: at most participants - 1. Empty for a balanced epoch (it still gets one settlement callback). |
| `moved: bigint` | Sum of the payments. |

### ClearingLimits

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L102)

```ts
interface ClearingLimits
```

Limits [`previewClearing`](clearing.md#previewClearing) checks. Pass what `getLedgerState` and `getEngineState` read for the real stack.

| Member | Description |
|---|---|
| `maxParticipants?: number \| bigint` | The engine's `MAX_PARTICIPANTS` (the ledger's is never larger). |
| `maxObligations?: number \| bigint` | The ledger's `MAX_OBLIGATIONS_PER_EPOCH`. Always capped at [`ENGINE_MAX_OBLIGATIONS`](clearing.md#ENGINE_MAX_OBLIGATIONS). |
| `minAmount?: bigint` | The ledger's `MIN_AMOUNT`. |

### previewClearing

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L119)

```ts
function previewClearing(obligations: Pick<Obligation, "debtor" | "creditor" | "amount">[], opts: ClearingLimits = {}): ClearingPreview
```

Preview the engine's multilateral netting for a set of obligations, offline. Addresses are normalised, so differently
cased spellings of one address are one party. With the stack's limits (see [`ClearingLimits`](clearing.md#ClearingLimits)) it also says
whether the ledger would refuse the obligations (too small, too many) or the engine would fail the epoch (more than
the participant cap, more than 32 obligations, an amount outside 1..2^128-1, a zero or self party).

### LedgerState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L155)

```ts
interface LedgerState
```

An obligation ledger, as `getLedgerState` reads it.

| Member | Description |
|---|---|
| `ledger: Address` |   |
| `token: Address` |   |
| `clearer: Address` |   |
| `vault: Address` | The settlement vault collateral is locked in. The zero address until the deployer calls `bindVault`: `register` reverts. |
| `vaultBound: boolean` | True once `bindVault` has run. |
| `maxObligationsPerEpoch: bigint` |   |
| `maxParticipants: bigint` | Distinct addresses (debtors and creditors) allowed in one epoch. |
| `minAmount: bigint` | Smallest obligation, in token units. |
| `currentEpoch: bigint` | The epoch new obligations go into. Closed epochs are all below this. |
| `currentEpochCount: bigint` |   |
| `currentEpochParticipants: bigint` | Distinct participants in the open epoch so far. |
| `openClosableAt: bigint` | Unix seconds when anyone (not only the clearer) may close the open epoch. 0 while it is empty. |

### getLedgerState

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L178)

```ts
async function getLedgerState(clients: Clients, ledger: Address): Promise<LedgerState>
```

Read a ledger on Base Sepolia: token, clearer, bound vault, caps, minimum, and the open epoch's counts.

### EPOCH_SCAN_MAX_WINDOWS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L196)

```ts
const EPOCH_SCAN_MAX_WINDOWS = { withFromBlock: 2000, withoutFromBlock: 600 }
```

Window caps for getEpochObligations: with a `fromBlock` floor (the ledger's deployment block) and without one.

### EpochObligations

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L199)

```ts
interface EpochObligations
```

The result of [`getEpochObligations`](clearing.md#getEpochObligations).

| Member | Description |
|---|---|
| `obligations: Obligation[]` |   |
| `complete: boolean` | True only if every obligation the ledger counts for this epoch was found. |
| `expected: bigint` | `obligationCount(epoch)` read from the ledger. |
| `scannedFromBlock: bigint` | The lowest block actually queried (the scan walks backwards from `scannedToBlock`). |
| `scannedToBlock: bigint` |   |
| `requestedFromBlock: bigint` | The floor the scan was asked to reach. |
| `windows: number` |   |
| `truncated: "window-cap" \| null` | "window-cap": the scan stopped at its window cap before reaching `requestedFromBlock`. null: it was not cut short. |

### getEpochObligations

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L222)

```ts
async function getEpochObligations(clients: Clients, ledger: Address, epoch: bigint, opts: { lookbackSeconds?: number; fromBlock?: bigint; toBlock?: bigint; maxWindows?: number; signal?: AbortSignal } = {}): Promise<EpochObligations>
```

Read an epoch's obligations from the ledger's logs, walking back in windows the RPC accepts (Base Sepolia's public RPC
allows 200 blocks per query, about 40 seconds). `lookbackSeconds` bounds how far back to look. The walk is capped at
`maxWindows` RPC calls (default 2,000 with `fromBlock`, 600 without, which covers the 6 h default look-back). If the cap
stops it, `truncated` is "window-cap" and `scannedFromBlock` says how far back it got.

### EngineEpochState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L263)

```ts
interface EngineEpochState
```

The engine's progress on one epoch, as `getEngineEpoch` reads it.

| Member | Description |
|---|---|
| `engine: Address` |   |
| `epoch: bigint` |   |
| `obligationsSeen: bigint` | Distinct obligations (by seq) the engine has seen, including rejected ones. |
| `closeSeen: boolean` |   |
| `announcedCount: bigint` |   |
| `cleared: boolean` | True once the epoch is FINALISED: cleared, or failed (see `failed`). |
| `failed: boolean` | The engine failed the epoch (a rejected obligation, an out-of-range count, or the clearing math reverted). It requested an empty settlement, so the vault returns every lock and nothing moves. |
| `waiting: boolean` | The close was seen but some obligations have not reached the engine yet. |

### getEngineEpoch

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L279)

```ts
async function getEngineEpoch(clients: Clients, engine: Address, epoch: bigint): Promise<EngineEpochState>
```

Read the engine's progress on one epoch: obligations seen, close seen, announced count, cleared, failed.

### EngineState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L292)

```ts
interface EngineState
```

A clearing engine on Lasna, as `getEngineState` reads it.

| Member | Description |
|---|---|
| `engine: Address` |   |
| `originChainId: bigint` |   |
| `ledger: Address` |   |
| `destinationChainId: bigint` |   |
| `vault: Address` |   |
| `seen: bigint` |   |
| `epochsCleared: bigint` | Epochs cleared normally (payments, or a balanced epoch with none). |
| `epochsFailed: bigint` | Epochs the engine failed (collateral returned, nothing moved). |
| `maxParticipants: bigint \| null` | The engine's `MAX_PARTICIPANTS` (pass it to `previewClearing`). `null` if it could not be read. |
| `health: ReactiveHealth` |   |

### getEngineState

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L309)

```ts
async function getEngineState(clients: Clients, engine: Address, opts?: DeploymentOptions): Promise<EngineState>
```

Read a clearing engine on Lasna: its bindings, counters (cleared and failed), participant cap and REACT funding.

### MAX_LOCKERS_READ

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L323)

```ts
const MAX_LOCKERS_READ = 32
```

How many entries of a vault's `lockersOf(epoch)` are returned at most. The ledger allows at most 8 participants.

### SettlementView

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L326)

```ts
interface SettlementView
```

A settlement vault's view of one epoch, as `getSettlement` reads it.

| Member | Description |
|---|---|
| `vault: Address` |   |
| `engine: Address` |   |
| `token: Address` |   |
| `settled: boolean` | The settlement callback landed: payments made and every remaining lock returned. |
| `unwound: boolean` | Nobody settled it in time and someone called `unwind`: every lock returned, nothing moved. |
| `closedAt: bigint` | Unix seconds the ledger closed the epoch. 0 while it is open. |
| `unwindableAt: bigint` | Unix seconds from which anyone may `unwind` it. 0 while it is open. |
| `settlementTimeout: bigint` | The vault's `SETTLEMENT_TIMEOUT` in seconds. |
| `chainTime: bigint` | Chain time read at the same moment. |
| `unwindable: boolean` | True only if it is closed, neither settled nor unwound, and the chain's clock has reached `unwindableAt`. |
| `lockers: Address[]` | Accounts that locked collateral for this epoch (at most [`MAX_LOCKERS_READ`](clearing.md#MAX_LOCKERS_READ)). |
| `balances: { account: Address; balance: bigint; locked: bigint }[]` | For each account asked about: FREE (withdrawable) balance, and what it has locked in THIS epoch. |

### getSettlement

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L355)

```ts
async function getSettlement(clients: Clients, vault: Address, epoch: bigint, accounts: Address[] = []): Promise<SettlementView>
```

Read a vault's view of one epoch: settled, unwound, closed/unwindable times by the chain's clock, the lockers, and for
each given account its free balance and its lock in this epoch. An account's total held is its free balance plus its
locks across every unsettled epoch (see [`getCollateral`](clearing.md#getCollateral)).

### CollateralLock

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L385)

```ts
interface CollateralLock
```

One epoch in which an account has collateral locked, as [`getCollateral`](clearing.md#getCollateral) reads it.

| Member | Description |
|---|---|
| `epoch: bigint` |   |
| `amount: bigint` |   |
| `closedAt: bigint` | 0 while the epoch is open. |
| `unwindableAt: bigint` | 0 while the epoch is open. |
| `unwindable: boolean` | True if the chain's clock has reached `unwindableAt` and the epoch is still unsettled: `prepareUnwind` returns the lock. |

### Collateral

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L397)

```ts
interface Collateral
```

An account's collateral in a settlement vault, as [`getCollateral`](clearing.md#getCollateral) reads it.

| Member | Description |
|---|---|
| `vault: Address` |   |
| `account: Address` |   |
| `free: bigint` | Withdrawable now, and what `register` locks from. |
| `locks: CollateralLock[]` | Locks found in the epochs scanned, newest first. Settled and unwound epochs hold no lock. |
| `lockedTotal: bigint` | Sum of `locks`. |
| `total: bigint` | `free + lockedTotal`. |
| `fromEpoch: bigint` | The epochs scanned: `[fromEpoch, toEpoch]`. Locks in older epochs are not included. |
| `toEpoch: bigint` |   |
| `chainTime: bigint` |   |

### getCollateral

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L419)

```ts
async function getCollateral(clients: Clients, vault: Address, account: Address, currentEpoch: bigint, opts: { epochs?: number } = {}): Promise<Collateral>
```

Read an account's FREE balance in a settlement vault and its LOCKED collateral in the most recent epochs. The vault has
no per-account total-locked getter (it would cost gas inside the settlement callback), so this reads `lockedOf` for
`epochs` epochs ending at `currentEpoch` (default 8, at most 64). Pass the ledger's `currentEpoch` from `getLedgerState`.

### VaultCallbackState

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L452)

```ts
interface VaultCallbackState extends ProxyFunding
```

The settlement vault as diagnoseClearing reads it: its bindings and its callback funding at the proxy.

| Member | Description |
|---|---|
| `vault: Address` |   |
| `hasCode: boolean` |   |
| `callbackSender: Address` |   |
| `ledger: Address` | The vault's `LEDGER()`. Zero if it has no code. |
| `settlementTimeout: bigint` | The vault's `SETTLEMENT_TIMEOUT` in seconds. 0 if it has no code. |

### RecentEpoch

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L463)

```ts
interface RecentEpoch
```

One recent epoch's state, as `diagnoseClearing` checks it.

| Member | Description |
|---|---|
| `epoch: bigint` |   |
| `failed: boolean` |   |
| `settled: boolean` |   |
| `unwound: boolean` |   |
| `unwindable: boolean` |   |
| `unwindableAt: bigint` |   |

### ClearingDiagnosis

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L473)

```ts
interface ClearingDiagnosis extends DiagnosisBase
```

The result of [`diagnoseClearing`](clearing.md#diagnoseClearing).

| Member | Description |
|---|---|
| `engine: EngineState` |   |
| `vault?: VaultCallbackState` | The vault the engine settles into, when the engine could be read. |
| `ledger?: LedgerState` | The ledger the engine watches, when it could be read. |
| `recentEpochs: RecentEpoch[]` | The closed epochs checked (the most recent [`DIAGNOSE_RECENT_EPOCHS`](clearing.md#DIAGNOSE_RECENT_EPOCHS)), newest first. |

### DIAGNOSE_RECENT_EPOCHS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L484)

```ts
const DIAGNOSE_RECENT_EPOCHS = 4
```

How many of the most recent closed epochs `diagnoseClearing` checks for failure and missed settlement.

### diagnoseClearing

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L492)

```ts
async function diagnoseClearing(clients: Clients, engine: Address, expected?: { ledger?: Address; vault?: Address }, opts?: DeploymentOptions): Promise<ClearingDiagnosis>
```

Check a clearing engine: its REACT funding on Lasna, that the engine, ledger and vault are bound to each other (including
the one-shot `ledger.bindVault`), the vault's callback funding at the Base Sepolia proxy (a vault in debt there never
receives the settlement callback), and the most recent closed epochs: a FAILED epoch and an epoch whose settlement
deadline has passed (anyone can `unwind` it) are warnings.

### prepareRegisterObligation

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L560)

```ts
function prepareRegisterObligation(ledger: Address, creditor: Address, amount: bigint): PreparedTx
```

An unsigned `register(creditor, amount)`. The sender is always the debtor: nobody can register a debt in someone else's
name. Registering LOCKS `amount` from the sender's FREE balance in the ledger's vault, so the sender must deposit first.
Use [`prepareRegister`](clearing.md#prepareRegister) to check the balance and get the deposit steps too.

### RegisterPlan

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L573)

```ts
interface RegisterPlan
```

The result of [`prepareRegister`](clearing.md#prepareRegister).

| Member | Description |
|---|---|
| `ok: boolean` | True if the registration should succeed once `transactions` are sent in order. |
| `problems: string[]` | Why it would revert (empty when ok). Nothing is returned to send when not ok. |
| `transactions: PreparedTx[]` | [approve, deposit, register] when the free balance is short, else [register]. Empty when not ok. |
| `freeBalance: bigint` | The debtor's free balance in the vault now. |
| `depositNeeded: bigint` | How much must be deposited first (0 if the free balance covers it). |
| `ledger: LedgerState` |   |

### prepareRegister

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L593)

```ts
async function prepareRegister(clients: Clients, args: { ledger: Address; debtor: Address; creditor: Address; amount: bigint }): Promise<RegisterPlan>
```

Plan an obligation registration with every check the ledger makes, read from the chain: vault bound, amount within
[MIN_AMOUNT, 2^128-1], epoch not full, participants within MAX_PARTICIPANTS, and the debtor's FREE vault balance. If
the free balance is short, the plan deposits the difference first (approve + deposit of `depositNeeded`), then
registers. `debtor` must be the account that will sign.

### prepareRequestClearing

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L629)

```ts
function prepareRequestClearing(ledger: Address): PreparedTx
```

An unsigned `requestClearing()`: close the current epoch for netting.

### prepareSettlementDeposit

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L636)

```ts
function prepareSettlementDeposit(vault: Address, token: Address, amount: bigint): PreparedTx[]
```

Two unsigned transactions: approve the settlement vault for `amount` of `token`, then deposit it as free clearing collateral.

### prepareSettlementWithdraw

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L644)

```ts
function prepareSettlementWithdraw(vault: Address, amount: bigint): PreparedTx
```

An unsigned `withdraw(amount)` of FREE balance from the settlement vault. Locked collateral is not withdrawable.

### prepareUnwind

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clearing.ts#L653)

```ts
function prepareUnwind(vault: Address, epoch: bigint): PreparedTx
```

An unsigned `unwind(epoch)`: return every lock of a closed epoch whose settlement did not land by its deadline. Anyone
may call it once the chain's clock reaches `unwindableAt(epoch)` (see `getSettlement`). Nothing is paid; a settlement
callback that arrives later is ignored.
