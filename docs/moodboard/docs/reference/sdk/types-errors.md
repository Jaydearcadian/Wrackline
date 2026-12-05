# Types, errors and limits

> SDK reference: types.ts, prepared.ts, errors.ts, limits.ts.

Exported at the root. The errors are also the subpath `@wrackline/sdk/errors`.

26 documented exports. Generated from [`packages/sdk/src/types.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts), [`packages/sdk/src/prepared.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/prepared.ts), [`packages/sdk/src/errors.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts), [`packages/sdk/src/limits.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/limits.ts) at [`496da30`](https://github.com/Jaydearcadian/Wrackline/tree/496da30ac3bded2bf07b41afc40854d8538879aa) (devtools-webapp, 2026-12-05).

## types.ts

### PreparedTx

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts#L12)

```ts
interface PreparedTx
```

An UNSIGNED transaction. The SDK, the MCP server and the API never sign and never hold a key. They return one of
these and the caller's own wallet signs and sends it.

Do not spread it into a viem wallet call: `chain` here is a chain KEY, while viem reads `chain` as a Chain object.
Use [`toTransactionRequest`](types-errors.md#toTransactionRequest) to get exactly `{ to, data, value, chainId }`.

| Member | Description |
|---|---|
| `chain: ChainKey` | Which chain to send it on, as an SDK chain key ("sepolia", "baseSepolia", "lasna"). |
| `chainId: number` | The EIP-155 chain id the signature must commit to. |
| `to: Address` | The contract called. |
| `data: Hex` | ABI-encoded calldata. |
| `value: bigint` | Wei. Zero unless the call is payable and needs value. |
| `description: string` | What this does, in one sentence, for a human or an agent to read before signing. It names every value-moving parameter: the amount (base units or wei), the token, the spender or recipients. |
| `requires: string[]` | What must be true for this to succeed, as a plain-language list. |

### Severity

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts#L33)

```ts
type Severity = "ok" | "info" | "warning" | "critical"
```

How bad a finding is. `warning` and `critical` make a diagnosis unhealthy.

### SEVERITY_RANK

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts#L36)

```ts
const SEVERITY_RANK: Readonly<Record<Severity, number>>
```

Order of severities, lowest first.

### worstSeverity

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts#L39)

```ts
function worstSeverity(findings: readonly { severity: Severity }[]): Severity
```

The worst severity among `findings` (`ok` for none).

### isHealthy

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts#L44)

```ts
function isHealthy(severity: Severity): boolean
```

True if nothing is at `warning` or above.

### Finding

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts#L49)

```ts
interface Finding
```

One observation from a diagnosis.

| Member | Description |
|---|---|
| `severity: Severity` |   |
| `code: string` | Stable, machine-readable id, for example `watch-in-debt`. |
| `message: string` | SDK-written sentence for a human. |
| `fix?: string` | Present when there is a concrete fix the caller can prepare. |

### DiagnosisBase

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts#L60)

```ts
interface DiagnosisBase
```

What every diagnosis (`diagnoseWatch`, `breaker.diagnoseBreaker`, `clearing.diagnoseClearing`) has in common.

| Member | Description |
|---|---|
| `severity: Severity` | Worst severity among the findings. |
| `healthy: boolean` | True only if there is nothing at `warning` or above. It means "configured as intended and funded", as far as the SDK could read. It does not mean the next event will be delivered (see LIMITS). |
| `findings: Finding[]` |   |
| `limits: typeof LIMITS` | The limits every consumer must repeat. |

### CheckStatus

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts#L74)

```ts
type CheckStatus = "OK" | "FAIL" | "UNVERIFIED" | "NOTE"
```

Status of one row of a run verification. NOTE rows never gate.

### CheckRow

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/types.ts#L77)

```ts
interface CheckRow
```

One checked hop of a run verification (`verifyRun`).

| Member | Description |
|---|---|
| `status: CheckStatus` |   |
| `hop: string` | Which hop or check, for example "4 destination tx (Base Sepolia 84532)". |
| `detail: string` | What was found. SDK-written; hashes and numbers only from the chain. |

## prepared.ts

### TransactionRequestFields

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/prepared.ts#L5)

```ts
interface TransactionRequestFields
```

The fields of a PreparedTx that a wallet needs, and nothing else.

| Member | Description |
|---|---|
| `to: Address` |   |
| `data: Hex` |   |
| `value: bigint` |   |
| `chainId: number` |   |

### toTransactionRequest

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/prepared.ts#L17)

```ts
function toTransactionRequest(tx: PreparedTx): TransactionRequestFields
```

Strip a PreparedTx down to `{ to, data, value, chainId }` for viem's `signTransaction` / `sendTransaction` (or any
wallet). Do not spread a PreparedTx into a wallet call: its `chain` field is a chain KEY ("baseSepolia"), while viem
reads `chain` as a Chain object and throws a chain-mismatch error. Add nonce, gas and fees yourself.

## errors.ts

Turning errors into text that is safe to hand to a caller.

Two problems this solves:
 - viem's transport errors embed the RPC URL ("URL: https://…/v2/&lt;api key&gt;") and the request body. An operator's keyed
   RPC URL must never reach a response, a dashboard tile or an agent.
 - Revert reasons and other decoded strings are written by whoever deployed the contract. They are DATA, and can be
   crafted to read like instructions. They are kept apart from SDK-authored text, cleaned and bounded.

### WracklineErrorCode

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L31)

```ts
type WracklineErrorCode =
  | "INVALID_ARGUMENT"
  | "UNSUPPORTED_CHAIN"
  | "READ_FAILED"
  | "RELAY_REJECTED"
  | "BROADCAST_FAILED"
  | "NONCE_CONFLICT"
  | "HASH_MISMATCH"
  | "ABORTED"
  | "DEADLINE_EXCEEDED"
  | "CONFIG_ERROR"
```

Stable codes of [`WracklineError`](types-errors.md#WracklineError). Match on these, never on message text.

- `INVALID_ARGUMENT`: the caller passed something malformed or out of range.
- `UNSUPPORTED_CHAIN`: a chain id or chain key this SDK does not know.
- `READ_FAILED`: a chain read failed (RPC error, timeout, or an unexpected revert). This is "could not read", never
  "does not exist". The underlying error is in `cause`.
- `RELAY_REJECTED`: the relay policy refused a signed transaction ([`RelayRejected`](relay.md#RelayRejected)).
- `BROADCAST_FAILED`: the node refused a broadcast for a reason other than "already known".
- `NONCE_CONFLICT`: the node said "already known / nonce too low", but the transaction's hash is not known, so another
  transaction probably used the nonce.
- `HASH_MISMATCH`: the node returned a different hash than the signed bytes hash to.
- `ABORTED`: the caller's `AbortSignal` fired.
- `DEADLINE_EXCEEDED`: a deadline set by the caller (for example a server's per-request deadline) passed.
- `CONFIG_ERROR`: a configuration object (relay rules, deployments) is inconsistent.

### WracklineErrorJSON

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L44)

```ts
interface WracklineErrorJSON
```

The JSON form of a [`WracklineError`](types-errors.md#WracklineError). `cause` is deliberately left out: it can carry an RPC URL.

| Member | Description |
|---|---|
| `name: string` |   |
| `code: WracklineErrorCode` |   |
| `message: string` |   |
| `details?: unknown` |   |

### WracklineError

`class` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L62)

```ts
class WracklineError extends Error
```

The one error class the SDK throws on purpose. `code` is stable; `message` is SDK-written, never contains an RPC URL
or on-chain text, and may change between versions. `details` holds structured, bigint-safe context. `cause` is the
underlying error (often a viem error, which CAN contain the RPC URL: do not forward it to an untrusted party; use
[`describeError`](types-errors.md#describeError) instead). `JSON.stringify(err)` works and omits `cause`.

Use [`isWracklineError`](types-errors.md#isWracklineError) rather than `instanceof`: it also recognises errors from a second copy of the package
(the ESM and CommonJS builds loaded side by side).

| Member | Description |
|---|---|
| `readonly code: WracklineErrorCode` | Stable, machine-readable class of the failure. |
| `readonly details?: Record<string, unknown>` | Structured context, for example the refused transaction's inspection. bigint values are kept as bigint. |
| `constructor(code: WracklineErrorCode, message: string, opts: { cause?: unknown; details?: Record<string, unknown> } = {})` | **Parameters** - `code`: A stable [`WracklineErrorCode`](types-errors.md#WracklineErrorCode). - `message`: SDK-written text. Must not contain URLs or on-chain text. - `opts`: `cause`: the underlying error. `details`: structured context. |
| `toJSON(): WracklineErrorJSON` | `{ name, code, message, details }` with bigint as decimal strings. Never includes `cause` or the stack. |

### isWracklineError

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L98)

```ts
function isWracklineError(e: unknown, ...codes: WracklineErrorCode[]): e is WracklineError
```

True if `e` is a [`WracklineError`](types-errors.md#WracklineError) (from any copy of this package), optionally with one of the given codes.

**Example**

```ts
try { await getTransactionStatus(clients, "baseSepolia", hash) }
catch (e) { if (isWracklineError(e, "READ_FAILED")) retryLater(); else throw e }
```

### jsonReplacer

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L107)

```ts
function jsonReplacer(_key: string, value: unknown): unknown
```

A `JSON.stringify` replacer for SDK results: bigint becomes a decimal string, a `Map` becomes a plain object, a `Set`
an array, and an `Error` its safe description (a [`WracklineError`](types-errors.md#WracklineError) uses its own `toJSON`).

### toJSONSafe

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L122)

```ts
function toJSONSafe<T = unknown>(value: unknown): T
```

Turn any SDK result into plain JSON data (bigint as decimal strings, Maps as objects). JSON has no bigint, and a JS
number would silently lose precision on wei amounts, so amounts come back as strings.

### ErrorCode

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L128)

```ts
type ErrorCode =
  | "upstream_http"
  | "upstream_timeout"
  | "upstream_rpc_error"
  | "contract_reverted"
  | "contract_no_data"
  | "invalid_argument"
  | "aborted"
  | "deadline_exceeded"
  | "upstream_error"
  | "error"
```

Stable, machine-readable classes produced by [`describeError`](types-errors.md#describeError).

### DescribedError

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L141)

```ts
interface DescribedError
```

The safe description of any error, from [`describeError`](types-errors.md#describeError).

| Member | Description |
|---|---|
| `code: ErrorCode` | Stable class of the failure. |
| `message: string` | Safe to show: no URL, no request body, no on-chain text, bounded length. |
| `untrusted?: string` | Text that came from a chain or contract (a revert reason, a decoded error). Untrusted data, cleaned and bounded. |
| `status?: number` | HTTP status, when the upstream answered with one. |

### scrubErrorText

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L164)

```ts
function scrubErrorText(text: string, max = 200): string
```

Remove URLs (any scheme), viem's detail lines and control characters from a message, collapse whitespace and cap it.
Use it on any error text before it leaves the process.

### cleanUntrustedText

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L173)

```ts
function cleanUntrustedText(text: string, max = 160): string
```

Clean text that a chain or a contract produced (revert reasons, decoded strings): strip control, zero-width and bidi
characters, replace URLs, collapse whitespace, cap the length. The result is still untrusted: show it as data only.

### describeError

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/errors.ts#L207)

```ts
function describeError(input: unknown): DescribedError
```

Classify an error and produce a message that is safe to return. Never includes the transport URL, the request body,
or any on-chain text in `message`. A revert reason, if there is one, is returned separately in `untrusted`.

## limits.ts

What Wrackline does NOT guarantee. Every surface (SDK docs, MCP tool results, API responses, the agent skill) must
carry these. They live here so no surface can drop them quietly. Each is observed or enforced, not hypothetical.

### LIMITS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/limits.ts#L5)

```ts
const LIMITS = [ … ]
```

What Wrackline does NOT guarantee. Every surface (SDK docs, MCP tool results, API responses, the agent skill) must
carry these. They live here so no surface can drop them quietly. Each is observed or enforced, not hypothetical.

### LimitId

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/limits.ts#L45)

```ts
type LimitId = (typeof LIMITS)[number]["id"]
```

The id of one of the [`LIMITS`](types-errors.md#LIMITS).

### limitTexts

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/limits.ts#L48)

```ts
function limitTexts(): string[]
```

The limits as plain strings, for surfaces that want a flat list.

### OBSERVED_REACT_COST_PER_EVENT_WEI

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/limits.ts#L57)

```ts
const OBSERVED_REACT_COST_PER_EVENT_WEI = 20_000_000_000_000_000n
```

Observed cost of one `react()` on Reactive Lasna, in REACT wei. Four live measurements:
0.0172 and 0.0154 (funded watches), 0.0188 (the first run of an unfunded watch), 0.0154 (event 3 of the same).
Used only for the "events remaining" estimate. It is an estimate, not a quote.
