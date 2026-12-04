import { encodeFunctionData, type Address, type Hex } from "viem";
import { talosSagaVaultAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import type { PreparedTx } from "./types.js";

/**
 * Talos "recoverability" slice: escrow a saga's collateral, release part of it as a forward effect, and unwind the
 * rest back to the agent if a dependent leg fails.
 *
 * Which event a full unwind emits depends on what happened first, and Wrackline reacts to two of the three:
 *   forward effect + full unwind  -> SagaRecovered   (watched)
 *   no forward effect + full unwind -> SagaRolledBack (watched)
 *   partial unwind                -> SagaContained   (deliberately NOT watched: its amount is what is still unresolved)
 */
/** Talos saga states, indexed by the on-chain enum value. */
export const SAGA_STATE = ["NON_EXISTENT", "ESCROWED", "DISPATCHED", "CONFIRMED", "UNWINDING", "ROLLED_BACK", "CONTAINED", "RECOVERED"] as const;
/** One of {@link SAGA_STATE}. */
export type SagaStateName = (typeof SAGA_STATE)[number];

/** States in which the saga can no longer change. */
export const TERMINAL_STATES: readonly SagaStateName[] = ["CONFIRMED", "ROLLED_BACK", "RECOVERED"];

/** A Talos saga, as `getSaga` reads it. */
export interface Saga {
  sagaId: Hex;
  exists: boolean;
  state: SagaStateName;
  /** Which Wrackline-watched event this saga's terminal state emits, if any. */
  emits: "SagaRecovered" | "SagaRolledBack" | "SagaContained" | "SagaConfirmed" | null;
  agent: Address;
  recoveryRecipient: Address;
  recoveryRouteId: Hex;
  /** Unix seconds. */
  deadline: bigint;
  /** All amounts are in the collateral token's units (6 decimals for the demo token). */
  reservedAmount: bigint;
  remainingAmount: bigint;
  forwardEffect: bigint;
  validFees: bigint;
}

/** Read a saga on a Talos vault (Base Sepolia): state, accounting, deadline, and which event its terminal state emits. */
export async function getSaga(clients: Clients, vault: Address, sagaId: Hex): Promise<Saga> {
  const c = clients.baseSepolia;
  const [s, acc] = await Promise.all([
    c.readContract({ address: vault, abi: talosSagaVaultAbi, functionName: "getSagaState", args: [sagaId] }),
    c.readContract({ address: vault, abi: talosSagaVaultAbi, functionName: "getSagaAccounting", args: [sagaId] }),
  ]);
  const state = SAGA_STATE[s[0]] ?? "NON_EXISTENT";
  const emits: Saga["emits"] =
    state === "RECOVERED" ? "SagaRecovered" : state === "ROLLED_BACK" ? "SagaRolledBack" : state === "CONTAINED" ? "SagaContained" : state === "CONFIRMED" ? "SagaConfirmed" : null;
  return {
    sagaId, exists: state !== "NON_EXISTENT", state, emits,
    agent: s[3], recoveryRecipient: s[4], recoveryRouteId: s[5], deadline: s[2],
    reservedAmount: acc[1], remainingAmount: acc[2], forwardEffect: acc[3], validFees: acc[4],
  };
}

const tx = (to: Address, data: Hex, description: string, requires: string[]): PreparedTx => ({
  chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to, data, value: 0n, description, requires,
});

/** The caller becomes the saga's agent and recovery recipient. The vault pulls `amount` of `token` from the caller. */
export function prepareInitiateSaga(
  vault: Address,
  p: { sagaId: Hex; covenantId: Hex; token: Address; amount: bigint; timeoutSeconds: bigint; settlementRecipient: Address; forwardRecipient: Address; feeRecipient: Address },
): PreparedTx {
  return tx(
    vault,
    encodeFunctionData({ abi: talosSagaVaultAbi, functionName: "initiateSagaWithCovenant", args: [p.sagaId, p.covenantId, p.token, p.amount, p.timeoutSeconds, p.settlementRecipient, p.forwardRecipient, p.feeRecipient] }),
    `Escrow ${p.amount} base units of ${p.token} from the sender in the Talos vault ${vault} for saga ${p.sagaId} (covenant ${p.covenantId}, timeout ${p.timeoutSeconds} s). The escrow can later pay the settlement recipient ${p.settlementRecipient}, the forward recipient ${p.forwardRecipient} and the fee recipient ${p.feeRecipient}. The sender becomes the agent and the recovery recipient.`,
    ["The sender approved the vault for exactly `amount` of the token.", "The sagaId is unused.", "No recipient is the vault itself."],
  );
}

/** An unsigned `dispatchSaga(sagaId)`: move the saga from ESCROWED to DISPATCHED. Relayer only. */
export const prepareDispatchSaga = (vault: Address, sagaId: Hex): PreparedTx =>
  tx(vault, encodeFunctionData({ abi: talosSagaVaultAbi, functionName: "dispatchSaga", args: [sagaId] }), `Move the saga ${sagaId} on the Talos vault ${vault} from ESCROWED to DISPATCHED.`, ["The sender is a relayer.", "The saga is ESCROWED and before its deadline."]);

/** An unsigned `executeForwardEffect`: pay the forward and fee recipients out of escrow. Relayer only. */
export const prepareForwardEffect = (vault: Address, p: { sagaId: Hex; forwardAmount: bigint; feeAmount: bigint; evidenceHash: Hex }): PreparedTx =>
  tx(vault, encodeFunctionData({ abi: talosSagaVaultAbi, functionName: "executeForwardEffect", args: [p.sagaId, p.forwardAmount, p.feeAmount, p.evidenceHash] }),
    `Move ${p.forwardAmount} base units to the forward recipient and ${p.feeAmount} to the fee recipient out of the escrow of saga ${p.sagaId} on the Talos vault ${vault} (evidence ${p.evidenceHash}).`,
    ["The sender is a relayer.", "The saga is DISPATCHED and before its deadline.", "evidenceHash is non-zero.", "forward + fee does not exceed what is still escrowed."]);

/**
 * Unwind `deltaAmount` back to the agent. If it empties the escrow this emits SagaRecovered (after a forward effect) or
 * SagaRolledBack (with none). If it leaves a remainder it emits SagaContained, which Wrackline does not act on.
 */
export const prepareRollbackByCommittedRoute = (vault: Address, p: { sagaId: Hex; deltaAmount: bigint; faultReason: string }): PreparedTx =>
  tx(vault, encodeFunctionData({ abi: talosSagaVaultAbi, functionName: "triggerRollbackByCommittedRoute", args: [p.sagaId, p.deltaAmount, p.faultReason] }),
    `Return ${p.deltaAmount} base units of saga ${p.sagaId} on the Talos vault ${vault} to the agent. A full unwind emits SagaRecovered or SagaRolledBack. A partial one emits SagaContained.`,
    ["The sender is a relayer.", "The saga is ESCROWED, DISPATCHED or UNWINDING.", "deltaAmount is non-zero and no more than the committed bounds."]);
