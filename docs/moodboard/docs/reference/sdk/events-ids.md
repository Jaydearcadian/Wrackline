# Events and ids

> SDK reference: events.ts, ids.ts.

Exported at the root.

11 documented exports. Generated from [`packages/sdk/src/events.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/events.ts), [`packages/sdk/src/ids.ts`](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/ids.ts) at [`3725f67`](https://github.com/Jaydearcadian/Wrackline/tree/3725f67aca107c2b218ce78dc92f2d83b28a3737) (devtools-webapp, 2026-12-04).

## events.ts

### EVENT_SIGNATURES

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/events.ts#L4)

```ts
const EVENT_SIGNATURES = { … }
```

Event identities Wrackline subscribes to or emits, derived from their signatures (never pasted).

### TOPICS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/events.ts#L18)

```ts
const TOPICS: Readonly<Record<keyof typeof EVENT_SIGNATURES, Hex>>
```

topic0 of each event in [`EVENT_SIGNATURES`](events-ids.md#EVENT_SIGNATURES), computed from the signature.

### WATCHED_ORIGIN_TOPICS

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/events.ts#L29)

```ts
const WATCHED_ORIGIN_TOPICS: readonly Hex[]
```

The three origin events the watch acts on. SagaContained is deliberately absent.

### WRACKLINED_EVENT

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/events.ts#L32)

```ts
const WRACKLINED_EVENT = { … }
```

ABI item of the gate's `Wracklined` receipt event (release transaction), for `decodeEventLog` and `getLogs`.

### PROVEN_EVENT

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/events.ts#L50)

```ts
const PROVEN_EVENT = { … }
```

ABI item of the gate's `Proven` event (callback transaction), for `decodeEventLog` and `getLogs`. `originAmount` here is
the full uint256 the origin reported; the stored proof (`getProof`) saturates it at 2^128-1.

### COMMITTED_EVENT

`const` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/events.ts#L62)

```ts
const COMMITTED_EVENT = { … }
```

ABI item of the gate's `Committed` event, including the trailing `requiredTopic0`.

## ids.ts

### keyIdOf

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/ids.ts#L10)

```ts
function keyIdOf(originChainId: bigint | number, originContract: Address, key: Hex): Hex
```

`keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key))`, identical to
`WracklineGate.keyIdOf`. Every commitment and every proof for the same origin key share this id: it is what `release`
matches, and what the gate's `Proven` event indexes as `keyId`.

### commitmentIdOf

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/ids.ts#L30)

```ts
function commitmentIdOf(originChainId: bigint | number, originContract: Address, key: Hex, sponsor: Address, requiredTopic0: bigint | Hex = 0n): Hex
```

`keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key, address sponsor, uint256 requiredTopic0))`,
identical to `WracklineGate.commitmentIdOf`. `sponsor` is the account that sends `commit` (its `msg.sender`), so two
sponsors committing to the same key get different ids. `requiredTopic0` is 0 for "any watched event for the key", or
the one origin event signature that may release it (for example `TOPICS.talosSagaRecovered`).

The gate before the 2026-12 audit fixes derived the id from (originChainId, originContract, key) only. Ids of
commitments on those older gates do not match this function.

**Throws:** [`WracklineError`](types-errors.md#WracklineError) `INVALID_ARGUMENT` if `sponsor` is missing or not an address, or `requiredTopic0` is malformed.

### eventIdOf

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/ids.ts#L46)

```ts
function eventIdOf(originChainId: bigint | number, originContract: Address, txHash: Hex, logIndex: bigint | number): Hex
```

`keccak256(abi.encode(originChainId, originContract, txHash, logIndex))`, identical to `WracklineGate.eventIdOf`.
The tx hash is taken as a uint256, as Reactive delivers it.

### clearaObligationKey

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/ids.ts#L56)

```ts
function clearaObligationKey(label: string): Hex
```

The key convention used by `origins/origins.sh`: a Cleara obligationId derived from a human label.

### talosSagaKey

`function` · [Source](https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/packages/sdk/src/ids.ts#L61)

```ts
function talosSagaKey(label: string): Hex
```

The key convention used by `origins/origins.sh`: a Talos sagaId derived from a human label.
