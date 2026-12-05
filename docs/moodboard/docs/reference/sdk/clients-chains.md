# Clients and chains

> SDK reference: clients.ts, chains.ts.

Exported at the root.

12 documented exports. Generated from [`packages/sdk/src/clients.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clients.ts), [`packages/sdk/src/chains.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/chains.ts) at [`623e692`](https://github.com/Jaydearcadian/Wrackline/tree/623e692ad4aafb62aadfead41bb7ac7e9f67974a) (devtools-webapp, 2026-12-05).

## clients.ts

### Clients

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clients.ts#L6)

```ts
type Clients = Record<ChainKey, PublicClient>
```

One viem public client per supported chain. Every reader takes this.

### RpcRequestInfo

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clients.ts#L9)

```ts
interface RpcRequestInfo
```

What [`ClientOptions.onRequest`](clients-chains.md#ClientOptions) is told about each JSON-RPC request. Never the URL, never the parameters.

| Member | Description |
|---|---|
| `chain: ChainKey` |   |
| `method: string` |   |

### ClientOptions

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clients.ts#L15)

```ts
interface ClientOptions
```

Options for [`createClients`](clients-chains.md#createClients).

| Member | Description |
|---|---|
| `rpc?: Partial<Record<ChainKey, string>>` | Override the RPC URL per chain. Falls back to the WRACKLINE_RPC_* environment variable, then the public default. |
| `transports?: Partial<Record<ChainKey, Transport>>` | Your own viem transport per chain: `custom(window.ethereum)` for an EIP-1193 provider, `fallback([...])`, `webSocket(...)`. Takes precedence over `rpc` for that chain. `timeoutMs`, `retryCount` and `batch` apply only to the http transports this function builds. |
| `timeoutMs?: number` | Per-request timeout in milliseconds. Default 20000. |
| `retryCount?: number` | Retries on transport errors. Default 2. |
| `batch?: boolean` | Group concurrent reads into JSON-RPC batch requests. Default off. The web app turns it on: a monitor sweep issues dozens of reads at once, and Base Sepolia's public RPC answers bursts with HTTP 429. All three default RPCs accept batches (checked 2026-12-04). |
| `signal?: AbortSignal \| (() => AbortSignal \| undefined)` | Cancel RPC work. Once the signal fires, every later request fails at once with a `WracklineError` (`ABORTED`, or the signal's reason if that is a `WracklineError`, such as `DEADLINE_EXCEEDED`), and in-flight requests are abandoned. So a loop over many reads stops at its next read. Pass a function to choose the signal per request: a server passes `() => currentRequest.signal`, so one set of clients serves many requests, each with its own deadline. |
| `onRequest?: (info: RpcRequestInfo) => void` | Called before every JSON-RPC request, after the abort check. For metering and logging. |

### createClients

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/clients.ts#L84)

```ts
function createClients(opts: ClientOptions = {}): Clients
```

Read clients for the three chains. The SDK never creates a wallet client and never reads a private key. The one write
path is `sendSignedTransaction` (relay.ts), which broadcasts bytes the caller already signed.
Anything that must be signed is returned as an unsigned `PreparedTx` for the caller's own wallet.

Works in Node and in browsers (the environment is read only where `process` exists).

**Example**

```ts
const clients = createClients({ rpc: { baseSepolia: "https://my-node.example" } });
const ctl = new AbortController();
const scoped = createClients({ signal: ctl.signal }); // ctl.abort() stops every pending and later read
```

## chains.ts

### lasna

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/chains.ts#L6)

```ts
const lasna: Chain
```

Reactive Lasna testnet (chain id 5318007). Not in viem's chain list.

### ChainKey

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/chains.ts#L20)

```ts
type ChainKey = "sepolia" | "baseSepolia" | "lasna"
```

The chains the SDK reads and writes: Ethereum Sepolia, Base Sepolia and Reactive Lasna. A closed set in 0.x: gates,
receivers, ledgers and vaults are read on Base Sepolia, reactive contracts on Lasna.

### ChainInfo

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/chains.ts#L23)

```ts
interface ChainInfo
```

Static facts about one supported chain.

| Member | Description |
|---|---|
| `key: ChainKey` |   |
| `chain: Chain` | The viem chain object. |
| `defaultRpc: string` | Default public RPC. Override with an environment variable or `createClients({ rpc })`. |
| `envVar: string` | Environment variable read (in Node) for this chain's RPC URL. |
| `maxLogRange: bigint` | Widest `eth_getLogs` range the default public RPC accepts. |
| `blocksPerSecond: number` | Approximate blocks per second, measured. Used to turn a time window into a block window. |

### CHAINS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/chains.ts#L41)

```ts
const CHAINS: Readonly<Record<ChainKey, Readonly<ChainInfo>>>
```

Every supported chain by key. Frozen: the relay policy reads it, so code in the same process cannot change it at
runtime. (The viem `Chain` objects inside are viem's own and are not frozen.)

### CHAIN_BY_ID

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/chains.ts#L71)

```ts
const CHAIN_BY_ID: Readonly<Record<number, Readonly<ChainInfo>>>
```

Every supported chain by numeric chain id. Frozen, like [`CHAINS`](clients-chains.md#CHAINS).

### isChainKey

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/chains.ts#L76)

```ts
function isChainKey(key: unknown): key is ChainKey
```

True if `key` is one of the supported chain keys.

### chainKeyForId

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/chains.ts#L85)

```ts
function chainKeyForId(id: number | bigint): ChainKey
```

The chain key for a numeric chain id.

**Throws:** [`WracklineError`](types-errors.md#WracklineError) `UNSUPPORTED_CHAIN` for any other id.

### assertChainKey

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/chains.ts#L96)

```ts
function assertChainKey(key: unknown): asserts key is ChainKey
```

Throw unless `key` is a supported chain key.

**Throws:** [`WracklineError`](types-errors.md#WracklineError) `UNSUPPORTED_CHAIN`.
