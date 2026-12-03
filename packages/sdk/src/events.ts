import { toEventSelector, type Hex } from "viem";

/** Event identities Wrackline subscribes to, derived from their signatures (never pasted). */
export const EVENT_SIGNATURES = {
  clearaSettlementExecuted: "SettlementExecuted(bytes32,bytes32,bytes32,address,address,bytes32,address,uint256,uint64)",
  talosSagaRecovered: "SagaRecovered(bytes32,address,uint256,string)",
  talosSagaRolledBack: "SagaRolledBack(bytes32,address,uint256,string)",
  talosSagaContained: "SagaContained(bytes32,uint256,string)",
  wracklined: "Wracklined(bytes32,bytes32,address,address,uint128,uint256,bytes32,bool)",
} as const;

export const TOPICS: Record<keyof typeof EVENT_SIGNATURES, Hex> = {
  clearaSettlementExecuted: toEventSelector(EVENT_SIGNATURES.clearaSettlementExecuted),
  talosSagaRecovered: toEventSelector(EVENT_SIGNATURES.talosSagaRecovered),
  talosSagaRolledBack: toEventSelector(EVENT_SIGNATURES.talosSagaRolledBack),
  talosSagaContained: toEventSelector(EVENT_SIGNATURES.talosSagaContained),
  wracklined: toEventSelector(EVENT_SIGNATURES.wracklined),
};

/** The three origin events the watch acts on. SagaContained is deliberately absent. */
export const WATCHED_ORIGIN_TOPICS: readonly Hex[] = [TOPICS.clearaSettlementExecuted, TOPICS.talosSagaRecovered, TOPICS.talosSagaRolledBack];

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
