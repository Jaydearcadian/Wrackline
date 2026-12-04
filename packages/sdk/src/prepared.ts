import type { Address, Hex } from "viem";
import type { PreparedTx } from "./types.js";

/** The fields of a PreparedTx that a wallet needs, and nothing else. */
export interface TransactionRequestFields {
  to: Address;
  data: Hex;
  value: bigint;
  chainId: number;
}

/**
 * Strip a PreparedTx down to `{ to, data, value, chainId }` for viem's `signTransaction` / `sendTransaction` (or any
 * wallet). Do not spread a PreparedTx into a wallet call: its `chain` field is a chain KEY ("baseSepolia"), while viem
 * reads `chain` as a Chain object and throws a chain-mismatch error. Add nonce, gas and fees yourself.
 */
export function toTransactionRequest(tx: PreparedTx): TransactionRequestFields {
  return { to: tx.to, data: tx.data, value: tx.value, chainId: tx.chainId };
}
