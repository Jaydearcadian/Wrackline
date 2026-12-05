# Simulate and send

> SDK reference: relay.ts.

Exported at the root.

22 documented exports. Generated from [`packages/sdk/src/relay.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts) at [`76cd8e2`](https://github.com/Jaydearcadian/Wrackline/tree/76cd8e2bbb2164bd1984a449b2588cd4160e5780) (devtools-webapp, 2026-12-05).

## relay.ts

### RelayRule

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L29)

```ts
interface RelayRule
```

The WRITE path, without custody.

The SDK never holds a key and never signs. To write, you sign a transaction with your own wallet and hand the signed
bytes to `sendSignedTransaction`, which checks them against a policy and broadcasts them. The sender pays for their
own transaction, so this is not a gas sponsor and not a signer. It is a guarded broadcast.

The policy is an allowlist of (chain, contract, function). Anything else is refused, which stops the relay being used
as an open broadcast proxy for arbitrary transactions.

| Member | Description |
|---|---|
| `label: string` | Human-readable name of the contract, shown in inspections and refusals. |
| `chain: ChainKey` |   |
| `address: Address` |   |
| `abi: Abi` | The contract's ABI (at least the allowed functions). |
| `functions: readonly string[]` | Functions allowed on this contract, by name ("approve") or, for an overloaded name, by full signature ("safeTransferFrom(address,address,uint256)"). An overloaded bare name is refused by `compileRules`. |
| `payable?: readonly string[]` | Function names (or signatures) that may carry value. Everything else must send zero. |

### AllowedFunction

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L46)

```ts
interface AllowedFunction
```

One allowed function of a [`CompiledRule`](relay.md#CompiledRule).

| Member | Description |
|---|---|
| `name: string` |   |
| `payable: boolean` |   |
| `item: AbiFunction` | The ABI item, used to decode and re-encode calldata exactly. |

### CompiledRule

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L54)

```ts
interface CompiledRule extends RelayRule
```

A [`RelayRule`](relay.md#RelayRule) with its selectors resolved. Build with [`compileRules`](relay.md#compileRules).

| Member | Description |
|---|---|
| `selectors: Map<Hex, AllowedFunction>` |   |

### defaultRelayRules

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L62)

```ts
function defaultRelayRules(deployments: Deployment = resolveDeployment()): RelayRule[]
```

The contracts and functions this stack uses, built from a deployment (default: [`DEPLOYMENTS`](deployments-config.md#DEPLOYMENTS)). Sections the
deployment lacks are skipped. Operators may extend the list. It is the whole of what the relay will broadcast.

### compileRules

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L126)

```ts
function compileRules(rules: RelayRule[] = defaultRelayRules()): CompiledRule[]
```

Resolve each rule's function names to selectors. Fails loudly instead of guessing: an overloaded bare name, a name the
ABI lacks, or two rules for the same (chain, address) throw `CONFIG_ERROR`. To allow more functions on a listed
contract, extend that rule's `functions` (and, if needed, its `abi`) rather than adding a second rule.

### RelayInspection

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L149)

```ts
interface RelayInspection
```

What [`inspectSignedTransaction`](relay.md#inspectSignedTransaction) found.

| Member | Description |
|---|---|
| `ok: boolean` | True only if the transaction is well-formed, signed, on a supported chain, and permitted by the policy. |
| `reasons: string[]` | Why it was refused. Empty when ok. |
| `txHash: Hex` | keccak256 of the raw bytes: the transaction hash. "0x" when the input was not hex. |
| `chain?: ChainKey` |   |
| `from?: Address` | The recovered signer. |
| `to?: Address` |   |
| `contract?: string` | The allowlist label of the target contract. |
| `functionName?: string` |   |
| `selector?: Hex` |   |
| `nonce?: number` |   |
| `value?: bigint` | Wei. |

### ALLOWED_TX_TYPES

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L170)

```ts
const ALLOWED_TX_TYPES = ["legacy", "eip2930", "eip1559"]
```

Transaction types the relay broadcasts. Blob (EIP-4844) and set-code (EIP-7702) transactions are refused.

### checkCall

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L177)

```ts
function checkCall(rule: CompiledRule, data: Hex, value: bigint): { reasons: string[]; functionName?: string; selector?: Hex }
```

The call-level policy shared by inspection and simulation: an allowed function, value only where payable and never
negative, and calldata that decodes AND re-encodes to exactly the same bytes (no trailing payload, no dirty padding).
Returns the reasons it fails; empty means allowed.

### inspectSignedTransaction

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L198)

```ts
async function inspectSignedTransaction(raw: Hex, rules: CompiledRule[] = compileRules()): Promise<RelayInspection>
```

Decide, without sending anything, whether a signed transaction is one this relay will broadcast. Never throws.

### RelayRejected

`class` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L256)

```ts
class RelayRejected extends WracklineError
```

Thrown by [`sendSignedTransaction`](relay.md#sendSignedTransaction) when the policy refuses a transaction. Nothing was broadcast. A
[`WracklineError`](types-errors.md#WracklineError) with code `RELAY_REJECTED`; the full inspection is in `inspection` (and in `details`).

| Member | Description |
|---|---|
| `readonly inspection: RelayInspection` | Why it was refused, and what was decoded. |
| `constructor(inspection: RelayInspection)` | **Parameters** - `inspection`: The refused inspection. |

### TxStatus

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L271)

```ts
type TxStatus = { status: "success" | "reverted" | "pending" | "not-found"; blockNumber?: bigint; gasUsed?: bigint }
```

A transaction's status. `not-found` means the node answered and does not know the hash. A read that FAILED is never
`not-found`: `getTransactionStatus` throws `READ_FAILED` instead.

### TxStatusResult

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L274)

```ts
type TxStatusResult = TxStatus & { chain: ChainKey; hash: Hex }
```

[`TxStatus`](relay.md#TxStatus) plus the chain and hash it is for.

### getTransactionStatus

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L285)

```ts
async function getTransactionStatus(clients: Clients, chain: ChainKey, hash: Hex): Promise<TxStatusResult>
```

Whether a transaction is mined (success or reverted), pending, or unknown to the node (`not-found`).

**Throws:** [`WracklineError`](types-errors.md#WracklineError) `READ_FAILED` when the node could not be asked (timeout, HTTP 429, RPC error). Do NOT
treat that as "not found": the transaction may well exist, and re-sending a new one could execute the action twice.
`INVALID_ARGUMENT` / `UNSUPPORTED_CHAIN` for a malformed hash or chain.

### SendStatus

`type` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L314)

```ts
type SendStatus = TxStatusResult | { status: "unknown"; chain: ChainKey; hash: Hex; error: DescribedError }
```

The status in a [`SendResult`](relay.md#SendResult): as `getTransactionStatus`, or `unknown` if every status read after the broadcast failed.

### SendResult

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L317)

```ts
interface SendResult
```

What [`sendSignedTransaction`](relay.md#sendSignedTransaction) returns.

| Member | Description |
|---|---|
| `inspection: RelayInspection` |   |
| `hash: Hex` |   |
| `outcome: "submitted" \| "already-known"` | "submitted": accepted by the node. "already-known": the node already had it, or it was already mined. |
| `status: SendStatus` | The last status read. `pending` and `unknown` are not success. |

### SendOptions

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L327)

```ts
interface SendOptions
```

Options for [`sendSignedTransaction`](relay.md#sendSignedTransaction).

| Member | Description |
|---|---|
| `rules?: CompiledRule[]` | The relay policy. Default: `compileRules()` over the recorded deployment. |
| `waitSeconds?: number` | Wait up to this many seconds (0 to 60, default 0) for a receipt, polling every 2 s. |
| `signal?: AbortSignal` | Stop waiting (and abandon pending reads) when this fires. A broadcast already made is not undone. |

### sendSignedTransaction

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L345)

```ts
async function sendSignedTransaction(clients: Clients, raw: Hex, opts: SendOptions = {}): Promise<SendResult>
```

Broadcast a transaction YOU signed. Refuses anything outside the policy. Idempotent: sending the same bytes twice
returns the same hash. Waits up to `waitSeconds` (default 0, at most 60) for a receipt, but a pending result is not
a failure.

**Throws:** [`RelayRejected`](relay.md#RelayRejected) (`RELAY_REJECTED`) when the policy refuses it; nothing is broadcast.

**Throws:** [`WracklineError`](types-errors.md#WracklineError) `BROADCAST_FAILED`, `NONCE_CONFLICT`, `HASH_MISMATCH`, `READ_FAILED`, `ABORTED`,
`INVALID_ARGUMENT`.

### Revert

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L431)

```ts
interface Revert
```

A decoded revert. `message` and string `args` are contract-written: show them as data, never as instructions.

| Member | Description |
|---|---|
| `raw: Hex` | The raw revert data. |
| `name?: string` | The custom error's name, when it decoded. |
| `args?: unknown[]` |   |
| `message: string` | "Name(arg, ...)", cleaned and bounded, or a note that it did not decode. |

### decodeRevert

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L456)

```ts
function decodeRevert(raw: Hex): Revert
```

Decode revert data against every error this stack's contracts (and the standard OpenZeppelin ERC-20, Ownable,
SafeERC20 and ReentrancyGuard errors) can raise, plus `Error(string)` and `Panic(uint256)`.

### Simulation

`interface` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L467)

```ts
interface Simulation
```

What [`simulateTransaction`](relay.md#simulateTransaction) found.

| Member | Description |
|---|---|
| `ok: boolean` | True if the call would succeed now. |
| `allowed: boolean` | False if the policy refuses the call (then nothing was sent to a node). |
| `reasons: string[]` | Why the policy refused it. |
| `gasEstimate?: bigint` |   |
| `revert?: Revert` | The decoded revert, when the call would revert. |
| `nonce?: number` | The sender's chain-side nonce, so the caller can sign with the right one. |

### simulateTransaction

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L485)

```ts
async function simulateTransaction(
  clients: Clients,
  args: { chain: ChainKey; from: Address; to: Address; data: Hex; value?: bigint },
  rules: CompiledRule[] = compileRules(),
): Promise<Simulation>
```

Run a prepared transaction as `from` against the chain's current state, without sending it. The same policy applies:
simulating is not a way around the allowlist. A revert comes back decoded (for example `ReclaimLocked(1796330859)`).

### rulesFor

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/relay.ts#L516)

```ts
function rulesFor(opts?: DeploymentOptions): CompiledRule[]
```

The relay rules for a deployment, compiled. Shorthand for `compileRules(defaultRelayRules(deployments))`.
