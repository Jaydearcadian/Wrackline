import {
  decodeErrorResult, decodeFunctionData, encodeFunctionData, erc20Abi, getAbiItem, keccak256, parseTransaction, recoverTransactionAddress, toFunctionSelector,
  type Abi, type Address, type Hex,
} from "viem";
import {
  breakerReceiverAbi, breakerWatchAbi, clearaSettlementAdapterAbi, clearingEngineAbi, detectionWatchAbi, freezableVaultAbi,
  guardianControllerAbi, obligationLedgerAbi, settlementVaultAbi, talosSagaVaultAbi, wracklineGateAbi, wracklineWatchAbi,
} from "./abis.js";
import { CHAINS, CHAIN_BY_ID, type ChainKey } from "./chains.js";
import type { Clients } from "./clients.js";
import { DEPLOYMENTS } from "./deployments.js";
import { cleanUntrustedText, describeError, scrubErrorText } from "./errors.js";
import { callbackProxyAbi, systemContractAbi } from "./wrackline.js";

/**
 * The WRITE path, without custody.
 *
 * The SDK never holds a key and never signs. To write, you sign a transaction with your own wallet and hand the signed
 * bytes to `sendSignedTransaction`, which checks them against a policy and broadcasts them. The sender pays for their
 * own transaction, so this is not a gas sponsor and not a signer. It is a guarded broadcast.
 *
 * The policy is an allowlist of (chain, contract, function). Anything else is refused, which stops the relay being used
 * as an open broadcast proxy for arbitrary transactions.
 */
export interface RelayRule {
  label: string;
  chain: ChainKey;
  address: Address;
  abi: Abi;
  /** Function names allowed on this contract. */
  functions: readonly string[];
  /** Function names that may carry value. Everything else must send zero. */
  payable?: readonly string[];
}

export interface CompiledRule extends RelayRule {
  selectors: Map<Hex, { name: string; payable: boolean }>;
}

const D = DEPLOYMENTS;

/** The contracts and functions this stack uses. Operators may extend it. It is the whole of what can be written. */
export function defaultRelayRules(): RelayRule[] {
  return [
    { label: "WracklineGate (live)", chain: "baseSepolia", address: D.live.baseSepolia.gate, abi: wracklineGateAbi, functions: ["commit", "reclaim", "claim", "coverDebt"] },
    { label: "WracklineGate (failure demo)", chain: "baseSepolia", address: D.failureDemo.baseSepolia.gate, abi: wracklineGateAbi, functions: ["commit", "reclaim", "claim", "coverDebt"] },
    { label: "WracklineWatch (live)", chain: "lasna", address: D.live.lasna.watch, abi: wracklineWatchAbi, functions: ["coverDebt", "pause", "resume", "setGate"] },
    { label: "WracklineWatch (failure demo)", chain: "lasna", address: D.failureDemo.lasna.watch, abi: wracklineWatchAbi, functions: ["coverDebt", "pause", "resume", "setGate"] },
    { label: "Reactive system contract", chain: "lasna", address: D.infrastructure.system, abi: systemContractAbi, functions: ["depositTo"], payable: ["depositTo"] },
    { label: "Callback proxy (Base Sepolia)", chain: "baseSepolia", address: D.infrastructure.callbackProxy.baseSepolia, abi: callbackProxyAbi, functions: ["depositTo"], payable: ["depositTo"] },
    { label: "Callback proxy (Sepolia)", chain: "sepolia", address: D.infrastructure.callbackProxy.sepolia, abi: callbackProxyAbi, functions: ["depositTo"], payable: ["depositTo"] },
    { label: "Talos demo USDC (approve only)", chain: "baseSepolia", address: D.live.baseSepolia.talosTestUsdc, abi: erc20Abi, functions: ["approve"] },
    { label: "Talos vault", chain: "baseSepolia", address: D.live.baseSepolia.talosSagaVault, abi: talosSagaVaultAbi, functions: ["initiateSagaWithCovenant", "dispatchSaga", "executeForwardEffect", "triggerRollbackByCommittedRoute"] },
    { label: "Cleara settlement adapter", chain: "sepolia", address: D.live.sepolia.clearaSettlementAdapter, abi: clearaSettlementAdapterAbi, functions: ["authorizeSettlement", "executeSettlement"] },
    { label: "Cleara mock token (approve only)", chain: "sepolia", address: D.live.sepolia.clearaMockToken, abi: erc20Abi, functions: ["approve"] },
    // Circuit breaker. Note what is absent: no cross-chain unfreeze exists, and `trip` on a receiver is callback-proxy only.
    { label: "Breaker GuardianController", chain: "sepolia", address: D.breaker.sepolia.controller, abi: guardianControllerAbi, functions: ["trip"] },
    { label: "Breaker receiver (decision)", chain: "baseSepolia", address: D.breaker.baseSepolia.receiver, abi: breakerReceiverAbi, functions: ["requestUnfreeze", "executeUnfreeze", "cancelUnfreeze", "coverDebt"] },
    { label: "Breaker receiver (detection)", chain: "baseSepolia", address: D.detection.baseSepolia.receiver, abi: breakerReceiverAbi, functions: ["requestUnfreeze", "executeUnfreeze", "cancelUnfreeze", "coverDebt"] },
    { label: "Guarded vault (decision)", chain: "baseSepolia", address: D.breaker.baseSepolia.vault, abi: freezableVaultAbi, functions: ["deposit", "withdraw"] },
    { label: "Guarded vault (detection)", chain: "baseSepolia", address: D.detection.baseSepolia.vault, abi: freezableVaultAbi, functions: ["deposit", "withdraw"] },
    { label: "Detection watch", chain: "lasna", address: D.detection.lasna.watch, abi: detectionWatchAbi, functions: ["rearm", "coverDebt"] },
    { label: "Breaker watch", chain: "lasna", address: D.breaker.lasna.watch, abi: breakerWatchAbi, functions: ["coverDebt"] },
    // Clearing.
    { label: "Obligation ledger", chain: "baseSepolia", address: D.clearing.baseSepolia.ledger, abi: obligationLedgerAbi, functions: ["register", "requestClearing"] },
    { label: "Settlement vault", chain: "baseSepolia", address: D.clearing.baseSepolia.vault, abi: settlementVaultAbi, functions: ["deposit", "withdraw", "coverShortfall", "coverDebt"] },
    { label: "Clearing engine", chain: "lasna", address: D.clearing.lasna.engine, abi: clearingEngineAbi, functions: ["coverDebt"] },
  ];
}

export function compileRules(rules: RelayRule[] = defaultRelayRules()): CompiledRule[] {
  return rules.map((r) => {
    const selectors = new Map<Hex, { name: string; payable: boolean }>();
    for (const fn of r.functions) {
      const item = getAbiItem({ abi: r.abi, name: fn } as never) as { type: string; name: string; inputs: never[] } | undefined;
      if (!item || item.type !== "function") throw new Error(`relay rule ${r.label}: ${fn} is not a function in the ABI`);
      selectors.set(toFunctionSelector(item as never), { name: fn, payable: !!r.payable?.includes(fn) });
    }
    return { ...r, selectors };
  });
}

const MAX_RAW_BYTES = 8 * 1024;
const lc = (s: string) => s.toLowerCase();

export interface RelayInspection {
  /** True only if the transaction is well-formed, signed, on a supported chain, and permitted by the policy. */
  ok: boolean;
  /** Why it was refused. Empty when ok. */
  reasons: string[];
  txHash: Hex;
  chain?: ChainKey;
  from?: Address;
  to?: Address;
  contract?: string;
  functionName?: string;
  selector?: Hex;
  nonce?: number;
  value?: bigint;
}

/** Transaction types the relay broadcasts. Blob (EIP-4844) and set-code (EIP-7702) transactions are refused. */
export const ALLOWED_TX_TYPES = ["legacy", "eip2930", "eip1559"] as const;

/**
 * The call-level policy shared by inspection and simulation: an allowed function, value only where payable and never
 * negative, and calldata that decodes AND re-encodes to exactly the same bytes (no trailing payload, no dirty padding).
 * Returns the reasons it fails; empty means allowed.
 */
export function checkCall(rule: CompiledRule, data: Hex, value: bigint): { reasons: string[]; functionName?: string; selector?: Hex } {
  const reasons: string[] = [];
  if (typeof data !== "string" || !/^0x([0-9a-fA-F]{2})*$/.test(data)) return { reasons: ["the calldata is not hex"] };
  const sel = data.slice(0, 10).toLowerCase() as Hex;
  const fn = rule.selectors.get(sel);
  if (!fn) return { reasons: [`function ${data.slice(0, 10)} is not allowed on ${rule.label}. Allowed: ${rule.functions.join(", ")}`] };
  if (value < 0n) reasons.push("value is negative");
  if (value > 0n && !fn.payable) reasons.push(`${fn.name} is not payable, but the transaction sends value`);
  try {
    const dec = decodeFunctionData({ abi: rule.abi, data });
    const again = encodeFunctionData({ abi: rule.abi, functionName: dec.functionName, args: dec.args } as never);
    if (again.toLowerCase() !== data.toLowerCase()) reasons.push(`the calldata is not the canonical ABI encoding of ${fn.name} (trailing bytes or non-zero padding)`);
  } catch {
    reasons.push(`the calldata does not decode as ${fn.name}`);
  }
  return { reasons, functionName: fn.name, selector: sel };
}

/** Decide, without sending anything, whether a signed transaction is one this relay will broadcast. */
export async function inspectSignedTransaction(raw: Hex, rules: CompiledRule[] = compileRules()): Promise<RelayInspection> {
  const reasons: string[] = [];
  if (typeof raw !== "string") return { ok: false, reasons: ["not a hex string"], txHash: "0x" };
  const base: RelayInspection = { ok: false, reasons, txHash: keccak256(raw.startsWith("0x") ? raw : (`0x${raw}` as Hex)) };

  if (!/^0x[0-9a-fA-F]+$/.test(raw) || raw.length % 2 !== 0) return { ...base, reasons: ["not a hex string"] };
  if ((raw.length - 2) / 2 > MAX_RAW_BYTES) return { ...base, reasons: [`larger than ${MAX_RAW_BYTES} bytes`] };

  let tx: ReturnType<typeof parseTransaction>;
  try {
    tx = parseTransaction(raw);
  } catch {
    return { ...base, reasons: ["not a parseable serialized transaction"] };
  }

  // Transaction type. Only plain calls: a 7702 authorization list would write delegation code onto every authority's
  // account, pointing at contracts outside the allowlist, and blob transactions have no place here.
  const t = tx as { type?: string; authorizationList?: readonly unknown[]; blobVersionedHashes?: readonly unknown[]; sidecars?: unknown; maxFeePerBlobGas?: bigint };
  if (t.type === "eip7702") reasons.push("EIP-7702 (type 4, set-code) transactions are not allowed: their authorization list delegates accounts to code outside the allowlist");
  else if (t.type === "eip4844") reasons.push("EIP-4844 (type 3, blob) transactions are not allowed");
  else if (!(ALLOWED_TX_TYPES as readonly string[]).includes(t.type ?? "")) reasons.push(`transaction type ${t.type ?? "unknown"} is not allowed (allowed: ${ALLOWED_TX_TYPES.join(", ")})`);
  if (Array.isArray(t.authorizationList) && t.authorizationList.length > 0) reasons.push("an authorization list is not allowed");
  if (Array.isArray(t.blobVersionedHashes) && t.blobVersionedHashes.length > 0) reasons.push("blob versioned hashes are not allowed");
  if (t.sidecars !== undefined && t.sidecars !== false && !(Array.isArray(t.sidecars) && t.sidecars.length === 0)) reasons.push("blob sidecars are not allowed");

  let from: Address;
  try {
    from = await recoverTransactionAddress({ serializedTransaction: raw as never });
  } catch {
    return { ...base, reasons: [...reasons, "not signed, or the signature is invalid"] };
  }

  const info = tx.chainId !== undefined ? CHAIN_BY_ID[Number(tx.chainId)] : undefined;
  if (!info) reasons.push(`chain id ${tx.chainId ?? "missing"} is not supported (supported: ${Object.values(CHAINS).map((c) => c.chain.id).join(", ")}). Unprotected (no chain id) transactions are refused`);
  if (!tx.to) reasons.push("contract creation is not allowed");

  const out: RelayInspection = { ...base, from, to: tx.to as Address | undefined, chain: info?.key, nonce: tx.nonce, value: tx.value ?? 0n };

  if (info && tx.to) {
    const rule = rules.find((r) => r.chain === info.key && lc(r.address) === lc(tx.to!));
    if (!rule) {
      reasons.push(`${tx.to} on ${info.key} is not an allowed contract`);
    } else {
      out.contract = rule.label;
      const call = checkCall(rule, (tx.data ?? "0x") as Hex, tx.value ?? 0n);
      reasons.push(...call.reasons);
      if (call.functionName) { out.functionName = call.functionName; out.selector = call.selector; }
    }
  }
  return { ...out, ok: reasons.length === 0, reasons };
}

export class RelayRejected extends Error {
  constructor(public readonly inspection: RelayInspection) {
    super(`The relay refused this transaction: ${inspection.reasons.join("; ")}`);
    this.name = "RelayRejected";
  }
}

export type TxStatus = { status: "success" | "reverted" | "pending" | "not-found"; blockNumber?: bigint; gasUsed?: bigint };

export async function getTransactionStatus(clients: Clients, chain: ChainKey, hash: Hex): Promise<TxStatus & { chain: ChainKey; hash: Hex }> {
  const c = clients[chain];
  try {
    const r = await c.getTransactionReceipt({ hash });
    return { chain, hash, status: r.status === "success" ? "success" : "reverted", blockNumber: r.blockNumber, gasUsed: r.gasUsed };
  } catch {
    /* no receipt yet */
  }
  try {
    await c.getTransaction({ hash });
    return { chain, hash, status: "pending" };
  } catch {
    return { chain, hash, status: "not-found" };
  }
}

/** The node's own words for a failed broadcast, without the transport URL or request body (they may carry an API key). */
function nodeText(e: unknown, max: number): string {
  const d = describeError(e);
  if (d.code === "upstream_http" || d.code === "upstream_timeout") return d.message;
  const n = e as { details?: unknown; shortMessage?: unknown; message?: unknown };
  const text = typeof n?.details === "string" && n.details ? n.details : typeof n?.shortMessage === "string" ? n.shortMessage : e instanceof Error ? e.message : String(e);
  return scrubErrorText(text, max);
}

export interface SendResult {
  inspection: RelayInspection;
  hash: Hex;
  /** "submitted": accepted by the node. "already-known": the node already had it, or it was already mined. */
  outcome: "submitted" | "already-known";
  status: TxStatus & { chain: ChainKey; hash: Hex };
}

/**
 * Broadcast a transaction YOU signed. Refuses anything outside the policy. Idempotent: sending the same bytes twice
 * returns the same hash. Waits up to `waitSeconds` (default 0) for a receipt, but a pending result is not a failure.
 */
export async function sendSignedTransaction(
  clients: Clients,
  raw: Hex,
  opts: { rules?: CompiledRule[]; waitSeconds?: number } = {},
): Promise<SendResult> {
  const inspection = await inspectSignedTransaction(raw, opts.rules);
  if (!inspection.ok || !inspection.chain) throw new RelayRejected(inspection);
  const chain = inspection.chain;
  const hash = inspection.txHash;

  let outcome: SendResult["outcome"] = "submitted";
  try {
    const returned = (await clients[chain].request({ method: "eth_sendRawTransaction", params: [raw] } as never)) as Hex;
    if (returned && lc(returned) !== lc(hash)) throw new Error(`node returned hash ${returned}, expected ${hash}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/already known|known transaction|already imported|nonce too low|replacement transaction/i.test(msg)) {
      const st = await getTransactionStatus(clients, chain, hash);
      if (st.status === "not-found") throw new Error(`the node reported "${nodeText(e, 120)}", and the transaction ${hash} is not known. Another transaction probably used this nonce.`);
      outcome = "already-known";
    } else {
      throw new Error(`broadcast failed: ${nodeText(e, 200)}`);
    }
  }

  const deadline = Date.now() + Math.min(Math.max(opts.waitSeconds ?? 0, 0), 60) * 1000;
  let status = await getTransactionStatus(clients, chain, hash);
  while (status.status !== "success" && status.status !== "reverted" && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    status = await getTransactionStatus(clients, chain, hash);
  }
  return { inspection, hash, outcome, status };
}

// ---------------------------------------------------------------------------------------------------------------
// Simulation: see whether a prepared transaction would succeed BEFORE anyone signs it.
// ---------------------------------------------------------------------------------------------------------------

const errorAbi = [wracklineGateAbi, wracklineWatchAbi, talosSagaVaultAbi, clearaSettlementAdapterAbi, guardianControllerAbi, breakerReceiverAbi, freezableVaultAbi, detectionWatchAbi, obligationLedgerAbi, settlementVaultAbi].flatMap((a) => (a as readonly { type: string }[]).filter((x) => x.type === "error")) as unknown as Abi;

export interface Revert { raw: Hex; name?: string; args?: unknown[]; message: string }

function findRevertData(e: unknown): Hex | undefined {
  let cur: any = e;
  for (let i = 0; i < 8 && cur; i++) {
    const d = cur.data;
    if (typeof d === "string" && /^0x[0-9a-fA-F]*$/.test(d) && d.length >= 10) return d as Hex;
    if (d && typeof d === "object" && typeof d.data === "string" && d.data.startsWith("0x")) return d.data as Hex;
    cur = cur.cause;
  }
  return undefined;
}

export function decodeRevert(raw: Hex): Revert {
  try {
    const dec = decodeErrorResult({ abi: errorAbi, data: raw });
    // Decoded arguments can be contract-written strings: clean and bound them (they stay untrusted data).
    return { raw, name: dec.errorName, args: dec.args as unknown[] | undefined, message: cleanUntrustedText(`${dec.errorName}${dec.args?.length ? `(${dec.args.map(String).join(", ")})` : ""}`, 240) };
  } catch {
    return { raw, message: `reverted with unrecognised data ${raw.slice(0, 18)}` };
  }
}

export interface Simulation {
  ok: boolean;
  allowed: boolean;
  reasons: string[];
  gasEstimate?: bigint;
  revert?: Revert;
  /** The sender's chain-side nonce, so the caller can sign with the right one. */
  nonce?: number;
}

/**
 * Run a prepared transaction as `from` against the chain's current state, without sending it. The same policy applies:
 * simulating is not a way around the allowlist. A revert comes back decoded (for example `ReclaimLocked(1796330859)`).
 */
export async function simulateTransaction(
  clients: Clients,
  args: { chain: ChainKey; from: Address; to: Address; data: Hex; value?: bigint },
  rules: CompiledRule[] = compileRules(),
): Promise<Simulation> {
  const rule = rules.find((r) => r.chain === args.chain && lc(r.address) === lc(args.to));
  if (!rule) return { ok: false, allowed: false, reasons: [`${args.to} on ${args.chain} is not an allowed contract`] };
  // The same call-level policy the relay applies to signed bytes. The transaction type cannot be checked here: a
  // simulation has none. inspectSignedTransaction refuses blob and set-code transactions at send time.
  const call = checkCall(rule, args.data, args.value ?? 0n);
  if (call.reasons.length) return { ok: false, allowed: false, reasons: call.reasons };

  const c = clients[args.chain];
  const nonce = await c.getTransactionCount({ address: args.from, blockTag: "pending" }).catch(() => undefined);
  try {
    await c.call({ account: args.from, to: args.to, data: args.data, value: args.value ?? 0n });
    const gasEstimate = await c.estimateGas({ account: args.from, to: args.to, data: args.data, value: args.value ?? 0n }).catch(() => undefined);
    return { ok: true, allowed: true, reasons: [], gasEstimate, nonce };
  } catch (e) {
    const data = findRevertData(e);
    if (data) return { ok: false, allowed: true, reasons: [], revert: decodeRevert(data), nonce };
    // No revert data: say what kind of failure it was, never the transport's text (it can carry the RPC URL).
    const d = describeError(e);
    return { ok: false, allowed: true, reasons: [], revert: { raw: "0x", message: d.untrusted ? `${d.message} ${d.untrusted}` : d.message }, nonce };
  }
}
