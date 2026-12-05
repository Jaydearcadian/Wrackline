import { encodeAbiParameters, encodeFunctionData, keccak256, stringToHex, type Address, type Hex } from "viem";
import { settlementDeskAbi, testUsdAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { WracklineError } from "./errors.js";
import type { PreparedTx } from "./types.js";

/**
 * Settlement origin: Wrackline's `SettlementDesk` on Ethereum Sepolia. A debtor settles an obligation by paying its
 * creditor through the desk, which emits `SettlementExecuted`, the event the release watch hears. The obligation id is
 * derived from the debtor, the creditor, the token and a label ({@link obligationIdOf}), so only that debtor can produce
 * it, and only by paying that creditor in that token (audit O-01).
 */

/** A label as the contracts take it: UTF-8, at most 31 bytes, right-padded to bytes32 (like `cast format-bytes32-string`). */
export function labelBytes(label: string): Hex {
  if (typeof label !== "string" || label.length === 0) throw new WracklineError("INVALID_ARGUMENT", "label must be a non-empty string");
  if (new TextEncoder().encode(label).length > 31) throw new WracklineError("INVALID_ARGUMENT", `label "${label}" is longer than 31 bytes`);
  return stringToHex(label, { size: 32 });
}

/**
 * `SettlementDesk.obligationIdOf(debtor, creditor, token, label)`:
 * keccak256(abi.encode(chainId, desk, debtor, creditor, token, label)). The id a payout is keyed on names who pays whom,
 * in which token; a settlement to another creditor or in another token carries another id and releases nothing.
 */
export function obligationIdOf(p: { desk: Address; debtor: Address; creditor: Address; token: Address; label: string; chainId?: number }): Hex {
  if (!p.creditor || !p.token) throw new WracklineError("INVALID_ARGUMENT", "obligationIdOf needs the creditor and the token: the obligation id binds both (audit O-01).");
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "bytes32" }],
      [BigInt(p.chainId ?? CHAINS.sepolia.chain.id), p.desk, p.debtor, p.creditor, p.token, labelBytes(p.label)],
    ),
  );
}

/** Whether an obligation is settled, read from the desk. `settledAt` is unix seconds, 0 when not settled. */
export async function getObligation(clients: Clients, desk: Address, obligationId: Hex): Promise<{ obligationId: Hex; settled: boolean; settledAt: bigint }> {
  let at: bigint;
  try {
    at = await clients.sepolia.readContract({ address: desk, abi: settlementDeskAbi, functionName: "settledAt", args: [obligationId] });
  } catch (e) {
    throw new WracklineError("READ_FAILED", `Could not read settledAt(${obligationId}) from ${desk}.`, { cause: e });
  }
  return { obligationId, settled: at !== 0n, settledAt: at };
}

const tx = (to: Address, data: Hex, description: string, requires: string[]): PreparedTx => ({
  chain: "sepolia", chainId: CHAINS.sepolia.chain.id, to, data, value: 0n, description, requires,
});

/** An unsigned `TestUSD.approve(desk, amount)` on Ethereum Sepolia: the debtor lets the desk pull the settlement. */
export function prepareApproveSettlement(token: Address, desk: Address, amount: bigint): PreparedTx {
  return tx(token, encodeFunctionData({ abi: testUsdAbi, functionName: "approve", args: [desk, amount] }),
    `Allow the SettlementDesk ${desk} to move ${amount} base units of TestUSD ${token} from the sender.`, ["The sender is the debtor that will settle."]);
}

/**
 * An unsigned `settle(label, creditor, token, amount)`: pay the creditor and emit `SettlementExecuted` under the
 * sender's obligation id `obligationIdOf({ debtor: sender, creditor, token, label })`. Each obligation settles once.
 */
export function prepareSettle(desk: Address, p: { label: string; creditor: Address; token: Address; amount: bigint }): PreparedTx {
  return tx(desk, encodeFunctionData({ abi: settlementDeskAbi, functionName: "settle", args: [labelBytes(p.label), p.creditor, p.token, p.amount] }),
    `Settle obligation "${p.label}": pay ${p.amount} base units of ${p.token} to ${p.creditor} through the SettlementDesk ${desk}. This emits SettlementExecuted, which releases any Wrackline payout committed to the obligation id.`,
    ["The sender approved the desk for `amount` and holds it.", "The creditor is not the sender.", "This obligation id has not been settled."]);
}
