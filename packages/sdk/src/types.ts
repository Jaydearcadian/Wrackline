import type { Address, Hex } from "viem";
import type { ChainKey } from "./chains.js";
import type { LIMITS } from "./limits.js";

/**
 * An UNSIGNED transaction. The SDK, the MCP server and the API never sign and never hold a key. They return one of
 * these and the caller's own wallet signs and sends it.
 *
 * Do not spread it into a viem wallet call: `chain` here is a chain KEY, while viem reads `chain` as a Chain object.
 * Use {@link toTransactionRequest} to get exactly `{ to, data, value, chainId }`.
 */
export interface PreparedTx {
  /** Which chain to send it on, as an SDK chain key ("sepolia", "baseSepolia", "lasna"). */
  chain: ChainKey;
  /** The EIP-155 chain id the signature must commit to. */
  chainId: number;
  /** The contract called. */
  to: Address;
  /** ABI-encoded calldata. */
  data: Hex;
  /** Wei. Zero unless the call is payable and needs value. */
  value: bigint;
  /**
   * What this does, in one sentence, for a human or an agent to read before signing. It names every value-moving
   * parameter: the amount (base units or wei), the token, the spender or recipients.
   */
  description: string;
  /** What must be true for this to succeed, as a plain-language list. */
  requires: string[];
}

/** How bad a finding is. `warning` and `critical` make a diagnosis unhealthy. */
export type Severity = "ok" | "info" | "warning" | "critical";

/** Order of severities, lowest first. */
export const SEVERITY_RANK: Readonly<Record<Severity, number>> = Object.freeze({ ok: 0, info: 1, warning: 2, critical: 3 });

/** The worst severity among `findings` (`ok` for none). */
export function worstSeverity(findings: readonly { severity: Severity }[]): Severity {
  return findings.reduce<Severity>((w, f) => (SEVERITY_RANK[f.severity] > SEVERITY_RANK[w] ? f.severity : w), "ok");
}

/** True if nothing is at `warning` or above. */
export function isHealthy(severity: Severity): boolean {
  return SEVERITY_RANK[severity] < SEVERITY_RANK.warning;
}

/** One observation from a diagnosis. */
export interface Finding {
  severity: Severity;
  /** Stable, machine-readable id, for example `watch-in-debt`. */
  code: string;
  /** SDK-written sentence for a human. */
  message: string;
  /** Present when there is a concrete fix the caller can prepare. */
  fix?: string;
}

/** What every diagnosis (`diagnoseWatch`, `breaker.diagnoseBreaker`, `clearing.diagnoseClearing`) has in common. */
export interface DiagnosisBase {
  /** Worst severity among the findings. */
  severity: Severity;
  /**
   * True only if there is nothing at `warning` or above. It means "configured as intended and funded", as far as the SDK
   * could read. It does not mean the next event will be delivered (see LIMITS).
   */
  healthy: boolean;
  findings: Finding[];
  /** The limits every consumer must repeat. */
  limits: typeof LIMITS;
}

/** Status of one row of a run verification. NOTE rows never gate. */
export type CheckStatus = "OK" | "FAIL" | "UNVERIFIED" | "NOTE";

/** One checked hop of a run verification (`verifyRun`). */
export interface CheckRow {
  status: CheckStatus;
  /** Which hop or check, for example "4 destination tx (Base Sepolia 84532)". */
  hop: string;
  /** What was found. SDK-written; hashes and numbers only from the chain. */
  detail: string;
}
