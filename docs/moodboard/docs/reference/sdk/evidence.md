# Evidence and receipts

> SDK reference: evidence.ts.

Exported at the root.

9 documented exports. Generated from [`packages/sdk/src/evidence.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts) at [`4cf4186`](https://github.com/Jaydearcadian/Wrackline/tree/4cf41867ad36a004b363285269637ba11d7997ee) (devtools-webapp, 2026-12-05).

## evidence.ts

### VerifyRunArgs

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts#L19)

```ts
interface VerifyRunArgs extends DeploymentOptions
```

Arguments of [`verifyRun`](evidence.md#verifyRun): the transactions of one run, and the watch and gate it ran through. A run has four
transactions: the origin event, the watch's `react()` on Lasna, the callback that records the proof (`Proven`) on Base
Sepolia, and the `release` that pays (`Wracklined`).

| Member | Description |
|---|---|
| `originTx: Hex` |   |
| `originChain: "sepolia" \| "baseSepolia"` |   |
| `reactiveTx: Hex` |   |
| `destTx: Hex` | The callback delivery on Base Sepolia (through the callback proxy). It carries the gate's `Proven` event. |
| `releaseTx?: Hex` | The `release` transaction on Base Sepolia, which carries the `Wracklined` receipt. Without it the payout is UNVERIFIED: the callback only records a proof. Find it with `findWracklined`. |
| `gate: Address` |   |
| `watch: Address` |   |
| `mock?: boolean` | Your assertion that the origin was the mock emitter. It never makes a run look more real: the label is derived from the origin log's emitter. `true` labels an unrecognised-but-configured emitter MOCK, and contradicting a recorded recorded origin (SettlementDesk or SagaDesk) is a FAIL row. |

### RunVerification

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts#L41)

```ts
interface RunVerification
```

The result of [`verifyRun`](evidence.md#verifyRun).

| Member | Description |
|---|---|
| `verified: boolean` | True only if no row is FAIL or UNVERIFIED. NOTE rows never gate. |
| `origin: "REAL ORIGIN" \| "MOCK ORIGIN" \| "UNVERIFIED ORIGIN"` | Derived from the origin log's EMITTER, not from the caller. REAL: the emitter is a recorded SettlementDesk/SagaDesk deployment, or a configured origin of the watch (see the NOTE row for the latter). MOCK: you said mock and the emitter is not a recorded live origin. UNVERIFIED: no origin log, or the emitter is not a configured origin of the watch. |
| `originEmitter?: Address` | The address that emitted the origin event, when one was found. |
| `rows: CheckRow[]` |   |
| `notice?: string` |   |

### knownOriginLabel

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts#L57)

```ts
function knownOriginLabel(chain: "sepolia" | "baseSepolia", emitter: Address, deployments: Deployment = resolveDeployment()): string | undefined
```

The origin contracts recorded in DEPLOYMENTS (SettlementDesk on Sepolia, SagaDesk on Base Sepolia).

### CALLBACK_REQUEST_TOPIC

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts#L70)

```ts
const CALLBACK_REQUEST_TOPIC = "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133"
```

topic0 of the Reactive system contract's callback-request log on Lasna. Observed on every live run (docs/EVIDENCE.md
Runs 1 and 2). Its other topics are (destination chain id, requesting reactive contract, destination contract).

### verifyRun

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts#L97)

```ts
async function verifyRun(clients: Clients, a: VerifyRunArgs): Promise<RunVerification>
```

Read one end-to-end run back from the chains and check every hop. Nothing you pass in is trusted: each row is checked
against chain state, and anything that cannot be confirmed is UNVERIFIED, never OK.

This is a port of `script/evidence.sh`. Since the audit fixes (C-05) a run has two Base Sepolia transactions: the
callback records a `Proven` proof, and a separate `release` pays and emits `Wracklined`. Both are checked and bound:
the proof's `eventId` and `keyId` are recomputed from the origin log, the release must use that proof, and the
released commitment's id must recompute from the origin key and its recorded sponsor and outcome.

`getCallbacks` on the system contract is reported as a NOTE and never gates. It returned empty for two live
deliveries that the callback-proxy row proves happened (docs/EVIDENCE.md).

### WracklinedReceipt

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts#L328)

```ts
interface WracklinedReceipt
```

One `Wracklined` receipt (a released payout) found by [`findWracklined`](evidence.md#findWracklined).

| Member | Description |
|---|---|
| `commitmentId: Hex` |   |
| `eventId: Hex` |   |
| `beneficiary: Address` |   |
| `token: Address` |   |
| `amount: bigint` |   |
| `originAmount: bigint` |   |
| `originTxHash: Hex` |   |
| `delivered: boolean` |   |
| `txHash: Hex` |   |
| `blockNumber: bigint` |   |

### RECEIPT_SCAN_MAX_WINDOWS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts#L342)

```ts
const RECEIPT_SCAN_MAX_WINDOWS = 400
```

Default cap on `eth_getLogs` calls per findWracklined scan: 400 windows of 200 blocks, about 4.4 hours of Base Sepolia.

### WracklinedScan

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts#L345)

```ts
interface WracklinedScan
```

The result of [`findWracklined`](evidence.md#findWracklined).

| Member | Description |
|---|---|
| `receipts: WracklinedReceipt[]` |   |
| `scannedFromBlock: bigint` | The lowest block actually queried. Compare with `requestedFromBlock`: anything below this was NOT scanned. |
| `scannedToBlock: bigint` |   |
| `requestedFromBlock: bigint` | The floor the scan was asked to reach (from `fromBlock` or the look-back). |
| `windows: number` |   |
| `complete: boolean` | True only if the whole requested range was scanned and every receipt found in it is returned. |
| `truncated: "window-cap" \| "limit" \| null` | Why the scan is incomplete. "window-cap": it stopped at `maxWindows` before reaching `requestedFromBlock`. "limit": it found more than `limit` receipts, or stopped at `limit` before reaching the floor. null: not cut short. |

### findWracklined

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/evidence.ts#L369)

```ts
async function findWracklined(
  clients: Clients,
  gate: Address,
  opts: { lookbackSeconds?: number; limit?: number; commitmentId?: Hex; fromBlock?: bigint; toBlock?: bigint; maxWindows?: number; signal?: AbortSignal } = {},
): Promise<WracklinedScan>
```

Find `Wracklined` receipts on a gate, scanning backwards in windows the RPC will accept. Base Sepolia produces about
5 blocks per second and the public RPC allows 200 blocks per query, so one window covers only about 40 seconds.
Guessing a window is how a receipt gets missed. This walks back `lookbackSeconds` (or to `fromBlock`), stopping after
`limit` receipts or `maxWindows` queries (default 400, about 4.4 h). It reports honestly where it stopped: `complete`
is true only if the requested floor was reached, and `truncated` says why not.
