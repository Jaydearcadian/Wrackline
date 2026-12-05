import { encodeAbiParameters, encodeFunctionData, keccak256, type Address, type Hex } from "viem";
import { sagaDeskAbi, testUsdAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { WracklineError } from "./errors.js";
import { labelBytes } from "./settlement.js";
import type { PreparedTx } from "./types.js";

/**
 * Saga origin: Wrackline's `SagaDesk` on Base Sepolia. An agent escrows funds for a multi-step job; the saga then ends
 * one of three ways, and the release watch hears two of them:
 *   complete  -> SagaCompleted  (not watched: the job finished)
 *   recover   -> SagaRecovered  (watched)
 *   rollBack  -> SagaRolledBack (watched; anyone may roll back once the deadline has passed)
 * The saga id is derived from the agent and a label ({@link sagaIdOf}), so only that agent can open and end it.
 */

/** Saga statuses, indexed by the on-chain enum value. */
export const SAGA_STATUS = ["NONE", "OPEN", "COMPLETED", "RECOVERED", "ROLLED_BACK"] as const;
/** One of {@link SAGA_STATUS}. */
export type SagaStatusName = (typeof SAGA_STATUS)[number];

/** A saga as `getSaga` reads it. */
export interface Saga {
  sagaId: Hex;
  exists: boolean;
  status: SagaStatusName;
  /** The watched event its end emitted, if any. */
  emitted: "SagaRecovered" | "SagaRolledBack" | null;
  agent: Address;
  token: Address;
  /** In the token's units (TestUSD: 6 decimals). */
  amount: bigint;
  /** Unix seconds. After it, anyone may roll the saga back. */
  deadline: bigint;
}

/** `SagaDesk.sagaIdOf(agent, label)`: keccak256(abi.encode(chainId, desk, agent, label)). */
export function sagaIdOf(p: { desk: Address; agent: Address; label: string; chainId?: number }): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "bytes32" }],
      [BigInt(p.chainId ?? CHAINS.baseSepolia.chain.id), p.desk, p.agent, labelBytes(p.label)],
    ),
  );
}

/** Read a saga on the SagaDesk (Base Sepolia). */
export async function getSaga(clients: Clients, desk: Address, sagaId: Hex): Promise<Saga> {
  let s: { agent: Address; token: Address; amount: bigint; deadline: bigint; status: number };
  try {
    s = await clients.baseSepolia.readContract({ address: desk, abi: sagaDeskAbi, functionName: "sagaOf", args: [sagaId] });
  } catch (e) {
    throw new WracklineError("READ_FAILED", `Could not read saga ${sagaId} from ${desk}.`, { cause: e });
  }
  const status = SAGA_STATUS[s.status] ?? "NONE";
  return {
    sagaId, exists: status !== "NONE", status,
    emitted: status === "RECOVERED" ? "SagaRecovered" : status === "ROLLED_BACK" ? "SagaRolledBack" : null,
    agent: s.agent, token: s.token, amount: s.amount, deadline: BigInt(s.deadline),
  };
}

const tx = (to: Address, data: Hex, description: string, requires: string[]): PreparedTx => ({
  chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to, data, value: 0n, description, requires,
});

/** An unsigned `TestUSD.approve(desk, amount)` on Base Sepolia, before `open`. */
export function prepareApproveSaga(token: Address, desk: Address, amount: bigint): PreparedTx {
  return tx(token, encodeFunctionData({ abi: testUsdAbi, functionName: "approve", args: [desk, amount] }),
    `Allow the SagaDesk ${desk} to escrow ${amount} base units of TestUSD ${token} from the sender.`, ["The sender is the agent that will open the saga."]);
}

/** An unsigned `open(label, token, amount, timeout)`: escrow the job's funds. The sender becomes the agent. */
export function prepareOpenSaga(desk: Address, p: { label: string; token: Address; amount: bigint; timeoutSeconds: bigint }): PreparedTx {
  return tx(desk, encodeFunctionData({ abi: sagaDeskAbi, functionName: "open", args: [labelBytes(p.label), p.token, p.amount, p.timeoutSeconds] }),
    `Open saga "${p.label}" on the SagaDesk ${desk}: escrow ${p.amount} base units of ${p.token} for at most ${p.timeoutSeconds} s. The sender is the agent.`,
    ["The sender approved the desk for `amount`.", "The timeout is 1 s to 30 days.", "The saga id is unused."]);
}

/**
 * An unsigned `complete(sagaId, recipient)`: the job finished, so the escrow goes to `recipient` and `SagaCompleted` is
 * emitted. Agent only. The release watch does NOT hear `SagaCompleted`: a completed saga releases no Wrackline payout.
 */
export function prepareCompleteSaga(desk: Address, sagaId: Hex, recipient: Address): PreparedTx {
  return tx(desk, encodeFunctionData({ abi: sagaDeskAbi, functionName: "complete", args: [sagaId, recipient] }),
    `End saga ${sagaId} as completed: pay its escrow to ${recipient}. This emits SagaCompleted, which Wrackline does not watch, so no payout is released by it.`,
    ["The sender is the saga's agent.", "The saga is open.", "The recipient is not the zero address."]);
}

/** An unsigned `recover(sagaId, reason)`: return the escrow to the agent and emit `SagaRecovered`. Agent only. */
export function prepareRecoverSaga(desk: Address, sagaId: Hex, reason: string): PreparedTx {
  return tx(desk, encodeFunctionData({ abi: sagaDeskAbi, functionName: "recover", args: [sagaId, reason] }),
    `End saga ${sagaId} as recovered: return its escrow to the agent and emit SagaRecovered, which releases Wrackline payouts committed to it (any outcome, or recovery only).`,
    ["The sender is the saga's agent.", "The saga is open.", "The reason is at most 256 bytes."]);
}

/** An unsigned `rollBack(sagaId, reason)`: return the escrow to the agent and emit `SagaRolledBack`. */
export function prepareRollBackSaga(desk: Address, sagaId: Hex, reason: string): PreparedTx {
  return tx(desk, encodeFunctionData({ abi: sagaDeskAbi, functionName: "rollBack", args: [sagaId, reason] }),
    `End saga ${sagaId} as rolled back: return its escrow to the agent and emit SagaRolledBack, which releases Wrackline payouts committed to it (any outcome, or roll-back only).`,
    ["The sender is the saga's agent, or anyone after the deadline.", "The saga is open.", "The reason is at most 256 bytes."]);
}
