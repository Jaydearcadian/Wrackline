import { decodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import type { ChainKey } from "./chains.js";
import type { DeploymentOptions } from "./config.js";
import { checkCall, rulesFor, type CompiledRule } from "./relay.js";
import type { PreparedTx } from "./types.js";

/** A contract an operator vouches for in addition to the deployment (for example their own gate). */
export interface KnownTarget {
  chain: ChainKey;
  address: Address;
  /** Shown instead of "unknown contract". */
  label: string;
}

/** Options for {@link checkPreparedTarget}. */
export interface TargetCheckOptions extends DeploymentOptions {
  /** The allowlist to check against. Default: the relay rules of `deployments` (or of the recorded stack). */
  rules?: CompiledRule[];
  /** Further contracts to treat as known. */
  extraKnown?: readonly KnownTarget[];
}

/** What {@link checkPreparedTarget} found about a prepared transaction's target. */
export interface TargetCheck {
  /** True if `to` is a contract of the deployment (or of `extraKnown`) on that chain. */
  known: boolean;
  /** The contract's label, when known. */
  label?: string;
  /** True if the relay's allowlist permits this exact call (contract, function, canonical calldata, value). */
  relayAllowed: boolean;
  /** The decoded function name, when the target is in the allowlist. */
  functionName?: string;
  /** For an ERC-20 `approve`: who may spend the tokens, and whether that is a known contract. */
  spender?: { address: Address; known: boolean; label?: string };
  /** Plain-language warnings to show BEFORE the description. Empty when the target and spender are known. */
  warnings: string[];
}

const lc = (s: string) => s.toLowerCase();
const APPROVE = "0x095ea7b3";

/**
 * Check a prepared transaction's target (and, for an ERC-20 approval, its spender) against the known deployment. Every
 * `prepare*` function takes the contract address from its caller, so an agent fed a hostile address would build a
 * perfectly valid transaction to the wrong contract. This says so in words a user reads before signing.
 *
 * It never throws and never reads a chain.
 */
export function checkPreparedTarget(tx: Pick<PreparedTx, "chain" | "to" | "data" | "value">, opts: TargetCheckOptions = {}): TargetCheck {
  const rules = opts.rules ?? rulesFor(opts);
  const find = (chain: ChainKey, address: string): { label: string; rule?: CompiledRule } | undefined => {
    const rule = rules.find((r) => r.chain === chain && lc(r.address) === lc(address));
    if (rule) return { label: rule.label, rule };
    const extra = opts.extraKnown?.find((k) => k.chain === chain && lc(k.address) === lc(address));
    return extra ? { label: extra.label } : undefined;
  };
  const warnings: string[] = [];
  const hit = find(tx.chain, tx.to);
  const out: TargetCheck = { known: !!hit, relayAllowed: false, warnings };
  if (hit) out.label = hit.label;
  else warnings.push(`WARNING: ${tx.to} on ${tx.chain} is not a known Wrackline deployment. Check what this contract is before signing.`);
  if (hit?.rule) {
    const call = checkCall(hit.rule, tx.data, tx.value);
    out.relayAllowed = call.reasons.length === 0;
    if (call.functionName) out.functionName = call.functionName;
  }
  if (typeof tx.data === "string" && lc(tx.data).startsWith(APPROVE)) {
    try {
      const dec = decodeFunctionData({ abi: erc20Abi, data: tx.data as Hex });
      const spender = dec.args[0] as Address;
      const s = find(tx.chain, spender);
      out.spender = s ? { address: spender, known: true, label: s.label } : { address: spender, known: false };
      if (!s) warnings.push(`WARNING: this approves ${spender}, which is not a known Wrackline deployment on ${tx.chain}, to spend your tokens.`);
    } catch {
      /* not an ERC-20 approve after all */
    }
  }
  return out;
}
