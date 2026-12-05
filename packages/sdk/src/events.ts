import { toEventSelector, type Hex } from "viem";

/** Event identities Wrackline subscribes to or emits, derived from their signatures (never pasted). */
export const EVENT_SIGNATURES = {
  settlementExecuted: "SettlementExecuted(bytes32,address,address,address,uint256)",
  sagaRecovered: "SagaRecovered(bytes32,address,uint256,string)",
  sagaRolledBack: "SagaRolledBack(bytes32,address,uint256,string)",
  /** The gate's payout receipt. Emitted in the RELEASE transaction (`release`), not in the callback. */
  wracklined: "Wracklined(bytes32,bytes32,address,address,uint128,uint256,bytes32,bool)",
  /** The gate's proof that an origin event was delivered. Emitted in the CALLBACK transaction (`route`). */
  proven: "Proven(bytes32,bytes32,uint256,uint256,bytes32)",
  /** A sponsor funded a commitment. The trailing uint256 is `requiredTopic0` (0 = any watched event for the key). */
  committed: "Committed(bytes32,address,address,uint256,address,bytes32,address,uint128,uint128,uint64,uint256)",
} as const;

/** topic0 of each event in {@link EVENT_SIGNATURES}, computed from the signature. */
export const TOPICS: Readonly<Record<keyof typeof EVENT_SIGNATURES, Hex>> = /* @__PURE__ */ Object.freeze({
  settlementExecuted: toEventSelector(EVENT_SIGNATURES.settlementExecuted),
  sagaRecovered: toEventSelector(EVENT_SIGNATURES.sagaRecovered),
  sagaRolledBack: toEventSelector(EVENT_SIGNATURES.sagaRolledBack),
  wracklined: toEventSelector(EVENT_SIGNATURES.wracklined),
  proven: toEventSelector(EVENT_SIGNATURES.proven),
  committed: toEventSelector(EVENT_SIGNATURES.committed),
});

/** The three origin events the watch acts on. */
export const WATCHED_ORIGIN_TOPICS: readonly Hex[] = [TOPICS.settlementExecuted, TOPICS.sagaRecovered, TOPICS.sagaRolledBack];

/** ABI item of the gate's `Wracklined` receipt event (release transaction), for `decodeEventLog` and `getLogs`. */
export const WRACKLINED_EVENT = {
  type: "event", name: "Wracklined",
  inputs: [
    { name: "commitmentId", type: "bytes32", indexed: true },
    { name: "eventId", type: "bytes32", indexed: true },
    { name: "beneficiary", type: "address", indexed: true },
    { name: "token", type: "address", indexed: false },
    { name: "amount", type: "uint128", indexed: false },
    { name: "originAmount", type: "uint256", indexed: false },
    { name: "originTxHash", type: "bytes32", indexed: false },
    { name: "delivered", type: "bool", indexed: false },
  ],
} as const;

/**
 * ABI item of the gate's `Proven` event (callback transaction), for `decodeEventLog` and `getLogs`. `originAmount` here is
 * the full uint256 the origin reported; the stored proof (`getProof`) saturates it at 2^128-1.
 */
export const PROVEN_EVENT = {
  type: "event", name: "Proven",
  inputs: [
    { name: "eventId", type: "bytes32", indexed: true },
    { name: "keyId", type: "bytes32", indexed: true },
    { name: "topic0", type: "uint256", indexed: true },
    { name: "originAmount", type: "uint256", indexed: false },
    { name: "originTxHash", type: "bytes32", indexed: false },
  ],
} as const;

/** ABI item of the gate's `Committed` event, including the trailing `requiredTopic0`. */
export const COMMITTED_EVENT = {
  type: "event", name: "Committed",
  inputs: [
    { name: "commitmentId", type: "bytes32", indexed: true },
    { name: "sponsor", type: "address", indexed: true },
    { name: "beneficiary", type: "address", indexed: true },
    { name: "originChainId", type: "uint256", indexed: false },
    { name: "originContract", type: "address", indexed: false },
    { name: "key", type: "bytes32", indexed: false },
    { name: "token", type: "address", indexed: false },
    { name: "amount", type: "uint128", indexed: false },
    { name: "minOriginAmount", type: "uint128", indexed: false },
    { name: "reclaimAfter", type: "uint64", indexed: false },
    { name: "requiredTopic0", type: "uint256", indexed: false },
  ],
} as const;
