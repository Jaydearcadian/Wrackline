import type { Address, Hex } from "viem";
import type { ChainKey } from "./chains.js";

/**
 * An UNSIGNED transaction. The SDK, the MCP server and the API never sign and never hold a key. They return one of
 * these and the caller's own wallet signs and sends it.
 */
export interface PreparedTx {
  chain: ChainKey;
  chainId: number;
  to: Address;
  data: Hex;
  /** Wei. Zero unless the call is payable and needs value. */
  value: bigint;
  /** What this does, in one sentence, for a human or an agent to read before signing. */
  description: string;
  /** What must be true for this to succeed, as a plain-language list. */
  requires: string[];
}

export type Severity = "ok" | "info" | "warning" | "critical";

export interface Finding {
  severity: Severity;
  code: string;
  message: string;
  /** Present when there is a concrete fix the caller can prepare. */
  fix?: string;
}

export type CheckStatus = "OK" | "FAIL" | "UNVERIFIED" | "NOTE";
export interface CheckRow {
  status: CheckStatus;
  hop: string;
  detail: string;
}
