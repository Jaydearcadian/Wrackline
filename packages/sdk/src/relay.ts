import {
  decodeErrorResult, decodeFunctionData, encodeFunctionData, erc20Abi, getAddress, keccak256, parseAbi, parseTransaction, recoverTransactionAddress, toFunctionSelector,
  type Abi, type AbiFunction, type Address, type Hex,
} from "viem";
import { formatAbiItem } from "viem/utils";
import * as generatedAbis from "./abis.js";
import {
  breakerReceiverAbi, breakerWatchAbi, settlementDeskAbi, clearingEngineAbi, detectionWatchAbi, freezableVaultAbi,
  guardianControllerAbi, obligationLedgerAbi, settlementVaultAbi, sagaDeskAbi, testUsdAbi, wracklineGateAbi, wracklineWatchAbi,
  playgroundGuardianAbi, playgroundTripperAbi,
} from "./abis.js";
import { CHAINS, CHAIN_BY_ID, assertChainKey, type ChainKey } from "./chains.js";
import type { Clients } from "./clients.js";
import { resolveDeployment, type Deployment, type DeploymentOptions } from "./config.js";
import { WracklineError, cleanUntrustedText, describeError, isWracklineError, scrubErrorText, type DescribedError } from "./errors.js";
import { assertHexBytes, errorChainHas, sleep, throwIfAborted } from "./internal.js";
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
  /** Human-readable name of the contract, shown in inspections and refusals. */
  label: string;
  chain: ChainKey;
  address: Address;
  /** The contract's ABI (at least the allowed functions). */
  abi: Abi;
  /**
   * Functions allowed on this contract, by name ("approve") or, for an overloaded name, by full signature
   * ("safeTransferFrom(address,address,uint256)"). An overloaded bare name is refused by `compileRules`.
   */
  functions: readonly string[];
  /** Function names (or signatures) that may carry value. Everything else must send zero. */
  payable?: readonly string[];
}

/** One allowed function of a {@link CompiledRule}. */
export interface AllowedFunction {
  name: string;
  payable: boolean;
  /** The ABI item, used to decode and re-encode calldata exactly. */
  item: AbiFunction;
}

/** A {@link RelayRule} with its selectors resolved. Build with {@link compileRules}. */
export interface CompiledRule extends RelayRule {
  selectors: Map<Hex, AllowedFunction>;
}

/**
 * The contracts and functions this stack uses, built from a deployment (default: {@link DEPLOYMENTS}). Sections the
 * deployment lacks are skipped. Operators may extend the list. It is the whole of what the relay will broadcast.
 */
export function defaultRelayRules(deployments: Deployment = resolveDeployment()): RelayRule[] {
  const D = deployments;
  const out: RelayRule[] = [];
  const add = (r: Omit<RelayRule, "address"> & { address?: Address }) => { if (r.address) out.push(r as RelayRule); };
  const gateFns = ["commit", "release", "reclaim", "claim", "coverDebt"];
  const watchFns = ["coverDebt", "pause", "resume", "setGate"];
  add({ label: "WracklineGate (live)", chain: "baseSepolia", address: D.live?.baseSepolia?.gate, abi: wracklineGateAbi, functions: gateFns });
  add({ label: "WracklineGate (failure demo)", chain: "baseSepolia", address: D.failureDemo?.baseSepolia.gate, abi: wracklineGateAbi, functions: gateFns });
  add({ label: "WracklineWatch (live)", chain: "lasna", address: D.live?.lasna?.watch, abi: wracklineWatchAbi, functions: watchFns });
  add({ label: "WracklineWatch (failure demo)", chain: "lasna", address: D.failureDemo?.lasna.watch, abi: wracklineWatchAbi, functions: watchFns });
  add({ label: "Reactive system contract", chain: "lasna", address: D.infrastructure.system, abi: systemContractAbi, functions: ["depositTo"], payable: ["depositTo"] });
  add({ label: "Callback proxy (Base Sepolia)", chain: "baseSepolia", address: D.infrastructure.callbackProxy.baseSepolia, abi: callbackProxyAbi, functions: ["depositTo"], payable: ["depositTo"] });
  add({ label: "Callback proxy (Sepolia)", chain: "sepolia", address: D.infrastructure.callbackProxy.sepolia, abi: callbackProxyAbi, functions: ["depositTo"], payable: ["depositTo"] });
  add({ label: "TestUSD (Base Sepolia)", chain: "baseSepolia", address: D.live?.baseSepolia?.testUsd, abi: testUsdAbi, functions: ["approve", "mint"] });
  add({ label: "SagaDesk", chain: "baseSepolia", address: D.live?.baseSepolia?.sagaDesk, abi: sagaDeskAbi, functions: ["open", "complete", "recover", "rollBack"] });
  add({ label: "SettlementDesk", chain: "sepolia", address: D.live?.sepolia?.settlementDesk, abi: settlementDeskAbi, functions: ["settle"] });
  add({ label: "TestUSD (Sepolia)", chain: "sepolia", address: D.live?.sepolia?.testUsd, abi: testUsdAbi, functions: ["approve", "mint"] });
  // Circuit breaker. Note what is absent: no cross-chain unfreeze exists, and `trip` on a receiver is callback-proxy only.
  // Handovers are two-step: only the ACCEPT step (sent by the incoming owner or guardian) is relayed. The proposing step
  // (transferOwnership, setGuardian) moves authority and is sent from the current holder's own wallet.
  const recvFns = ["requestUnfreeze", "executeUnfreeze", "cancelUnfreeze", "acceptGuardian", "coverDebt"];
  add({ label: "Breaker GuardianController", chain: "sepolia", address: D.breaker?.sepolia.controller, abi: guardianControllerAbi, functions: ["trip", "acceptOwnership"] });
  add({ label: "Breaker receiver (decision)", chain: "baseSepolia", address: D.breaker?.baseSepolia.receiver, abi: breakerReceiverAbi, functions: recvFns });
  add({ label: "Breaker receiver (detection)", chain: "baseSepolia", address: D.detection?.baseSepolia.receiver, abi: breakerReceiverAbi, functions: recvFns });
  add({ label: "Guarded vault (decision)", chain: "baseSepolia", address: D.breaker?.baseSepolia.vault, abi: freezableVaultAbi, functions: ["deposit", "withdraw"] });
  add({ label: "Guarded vault (detection)", chain: "baseSepolia", address: D.detection?.baseSepolia.vault, abi: freezableVaultAbi, functions: ["deposit", "withdraw"] });
  add({ label: "Detection watch", chain: "lasna", address: D.detection?.lasna.watch, abi: detectionWatchAbi, functions: ["rearm", "coverDebt"] });
  add({ label: "Breaker watch", chain: "lasna", address: D.breaker?.lasna.watch, abi: breakerWatchAbi, functions: ["coverDebt"] });
  // The public playground breaker: anyone trips its one scope (cooldown) and anyone unfreezes it (timelock).
  add({ label: "Playground tripper", chain: "sepolia", address: D.playground?.sepolia.tripper, abi: playgroundTripperAbi, functions: ["trip"] });
  add({ label: "Playground guardian", chain: "baseSepolia", address: D.playground?.baseSepolia.guardian, abi: playgroundGuardianAbi, functions: ["requestUnfreeze", "executeUnfreeze"] });
  add({ label: "Playground vault", chain: "baseSepolia", address: D.playground?.baseSepolia.vault, abi: freezableVaultAbi, functions: ["deposit", "withdraw"] });
  add({ label: "Playground receiver", chain: "baseSepolia", address: D.playground?.baseSepolia.receiver, abi: breakerReceiverAbi, functions: ["coverDebt"] });
  add({ label: "Playground watch", chain: "lasna", address: D.playground?.lasna.watch, abi: breakerWatchAbi, functions: ["coverDebt"] });
  // Clearing.
  add({ label: "Obligation ledger", chain: "baseSepolia", address: D.clearing?.baseSepolia.ledger, abi: obligationLedgerAbi, functions: ["register", "requestClearing"] });
  add({ label: "Settlement vault", chain: "baseSepolia", address: D.clearing?.baseSepolia.vault, abi: settlementVaultAbi, functions: ["deposit", "withdraw", "unwind", "coverDebt"] });
  add({ label: "Clearing engine", chain: "lasna", address: D.clearing?.lasna.engine, abi: clearingEngineAbi, functions: ["coverDebt"] });
  return out;
}

const lc = (s: string) => s.toLowerCase();

function resolveFunction(r: RelayRule, fn: string): AbiFunction {
  const fns = (r.abi as readonly { type: string; name?: string }[]).filter((x): x is AbiFunction => x.type === "function") as AbiFunction[];
  if (fn.includes("(")) {
    const want = fn.replace(/\s+/g, "");
    const item = fns.find((x) => formatAbiItem(x).replace(/^function /, "").replace(/\s+/g, "") === want);
    if (!item) throw new WracklineError("CONFIG_ERROR", `relay rule ${r.label}: ${fn} is not a function in the ABI`);
    return item;
  }
  const items = fns.filter((x) => x.name === fn);
  if (items.length === 0) throw new WracklineError("CONFIG_ERROR", `relay rule ${r.label}: ${fn} is not a function in the ABI`);
  if (items.length > 1) {
    throw new WracklineError("CONFIG_ERROR", `relay rule ${r.label}: ${fn} is overloaded (${items.map((x) => formatAbiItem(x).replace(/^function /, "")).join(", ")}). List the full signature of each overload you allow.`);
  }
  return items[0]!;
}

/**
 * Resolve each rule's function names to selectors. Fails loudly instead of guessing: an overloaded bare name, a name the
 * ABI lacks, or two rules for the same (chain, address) throw `CONFIG_ERROR`. To allow more functions on a listed
 * contract, extend that rule's `functions` (and, if needed, its `abi`) rather than adding a second rule.
 */
export function compileRules(rules: RelayRule[] = defaultRelayRules()): CompiledRule[] {
  const seen = new Map<string, string>();
  return rules.map((r) => {
    const key = `${r.chain}:${lc(r.address)}`;
    const prior = seen.get(key);
    if (prior !== undefined) throw new WracklineError("CONFIG_ERROR", `relay rules "${prior}" and "${r.label}" are both for ${r.address} on ${r.chain}. Merge them into one rule.`);
    seen.set(key, r.label);
    const selectors = new Map<Hex, AllowedFunction>();
    const payable = new Set((r.payable ?? []).map((p) => p.replace(/\s+/g, "")));
    for (const fn of r.functions) {
      const item = resolveFunction(r, fn);
      const sig = formatAbiItem(item).replace(/^function /, "").replace(/\s+/g, "");
      selectors.set(toFunctionSelector(item), { name: item.name, payable: payable.has(fn.replace(/\s+/g, "")) || payable.has(sig), item });
    }
    return { ...r, selectors };
  });
}

const MAX_RAW_BYTES = 8 * 1024;
/** secp256k1 group order / 2. EIP-2: a signature with s above this is malleable and nodes refuse it. */
const SECP256K1_HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;

/** What {@link inspectSignedTransaction} found. */
export interface RelayInspection {
  /** True only if the transaction is well-formed, signed, on a supported chain, and permitted by the policy. */
  ok: boolean;
  /** Why it was refused. Empty when ok. */
  reasons: string[];
  /** keccak256 of the raw bytes: the transaction hash. "0x" when the input was not hex. */
  txHash: Hex;
  chain?: ChainKey;
  /** The recovered signer. */
  from?: Address;
  to?: Address;
  /** The allowlist label of the target contract. */
  contract?: string;
  functionName?: string;
  selector?: Hex;
  nonce?: number;
  /** Wei. */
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
  if (typeof value !== "bigint") return { reasons: ["value must be a bigint (wei)"] };
  const sel = data.slice(0, 10).toLowerCase() as Hex;
  const fn = rule.selectors.get(sel);
  if (!fn) return { reasons: [`function ${data.slice(0, 10)} is not allowed on ${rule.label}. Allowed: ${rule.functions.join(", ")}`] };
  if (value < 0n) reasons.push("value is negative");
  if (value > 0n && !fn.payable) reasons.push(`${fn.name} is not payable, but the transaction sends value`);
  const abi = (fn.item ? [fn.item] : rule.abi) as Abi;
  try {
    const dec = decodeFunctionData({ abi, data });
    const again = encodeFunctionData({ abi, functionName: dec.functionName, args: dec.args } as never);
    if (again.toLowerCase() !== data.toLowerCase()) reasons.push(`the calldata is not the canonical ABI encoding of ${fn.name} (trailing bytes or non-zero padding)`);
  } catch {
    reasons.push(`the calldata does not decode as ${fn.name}`);
  }
  return { reasons, functionName: fn.name, selector: sel };
}

/** Decide, without sending anything, whether a signed transaction is one this relay will broadcast. Never throws. */
export async function inspectSignedTransaction(raw: Hex, rules: CompiledRule[] = compileRules()): Promise<RelayInspection> {
  const reasons: string[] = [];
  const refused = (why: string): RelayInspection => ({ ok: false, reasons: [why], txHash: "0x" });
  // Validate BEFORE hashing: a non-hex string has no meaningful hash.
  if (typeof raw !== "string" || !/^0x[0-9a-fA-F]+$/.test(raw) || raw.length % 2 !== 0) return refused("not a hex string");
  const base: RelayInspection = { ok: false, reasons, txHash: keccak256(raw) };
  if ((raw.length - 2) / 2 > MAX_RAW_BYTES) return { ...base, reasons: [`larger than ${MAX_RAW_BYTES} bytes`] };

  let tx: ReturnType<typeof parseTransaction>;
  try {
    tx = parseTransaction(raw);
  } catch {
    return { ...base, reasons: ["not a parseable serialized transaction"] };
  }

  // Transaction type. Only plain calls: a 7702 authorization list would write delegation code onto every authority's
  // account, pointing at contracts outside the allowlist, and blob transactions have no place here.
  const t = tx as { type?: string; authorizationList?: readonly unknown[]; blobVersionedHashes?: readonly unknown[]; sidecars?: unknown; s?: Hex };
  if (t.type === "eip7702") reasons.push("EIP-7702 (type 4, set-code) transactions are not allowed: their authorization list delegates accounts to code outside the allowlist");
  else if (t.type === "eip4844") reasons.push("EIP-4844 (type 3, blob) transactions are not allowed");
  else if (!(ALLOWED_TX_TYPES as readonly string[]).includes(t.type ?? "")) reasons.push(`transaction type ${t.type ?? "unknown"} is not allowed (allowed: ${ALLOWED_TX_TYPES.join(", ")})`);
  if (Array.isArray(t.authorizationList) && t.authorizationList.length > 0) reasons.push("an authorization list is not allowed");
  if (Array.isArray(t.blobVersionedHashes) && t.blobVersionedHashes.length > 0) reasons.push("blob versioned hashes are not allowed");
  if (t.sidecars !== undefined && t.sidecars !== false && !(Array.isArray(t.sidecars) && t.sidecars.length === 0)) reasons.push("blob sidecars are not allowed");
  // EIP-2: nodes refuse high-s signatures. Say so here instead of letting the broadcast fail with the node's words.
  if (typeof t.s === "string" && /^0x[0-9a-fA-F]+$/.test(t.s) && BigInt(t.s) > SECP256K1_HALF_N) reasons.push("the signature has a high s value (malleable, refused by nodes under EIP-2): re-sign it");

  let from: Address;
  try {
    from = await recoverTransactionAddress({ serializedTransaction: raw as never });
  } catch {
    return { ...base, reasons: [...reasons, "not signed, or the signature is invalid"] };
  }

  const info = tx.chainId !== undefined ? CHAIN_BY_ID[Number(tx.chainId)] : undefined;
  if (!info) reasons.push(`chain id ${tx.chainId ?? "missing"} is not supported (supported: ${Object.values(CHAINS).map((c) => c.chain.id).join(", ")}). Unprotected (no chain id) transactions are refused`);
  if (!tx.to) reasons.push("contract creation is not allowed");

  const out: RelayInspection = { ...base, from, to: tx.to ? getAddress(tx.to) : undefined, chain: info?.key, nonce: tx.nonce, value: tx.value ?? 0n };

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

/**
 * Thrown by {@link sendSignedTransaction} when the policy refuses a transaction. Nothing was broadcast. A
 * {@link WracklineError} with code `RELAY_REJECTED`; the full inspection is in `inspection` (and in `details`).
 */
export class RelayRejected extends WracklineError {
  /** Why it was refused, and what was decoded. */
  readonly inspection: RelayInspection;
  /** @param inspection - The refused inspection. */
  constructor(inspection: RelayInspection) {
    super("RELAY_REJECTED", `The relay refused this transaction: ${inspection.reasons.join("; ")}`, { details: { inspection } });
    this.name = "RelayRejected";
    this.inspection = inspection;
  }
}

/**
 * A transaction's status. `not-found` means the node answered and does not know the hash. A read that FAILED is never
 * `not-found`: `getTransactionStatus` throws `READ_FAILED` instead.
 */
export type TxStatus = { status: "success" | "reverted" | "pending" | "not-found"; blockNumber?: bigint; gasUsed?: bigint };

/** {@link TxStatus} plus the chain and hash it is for. */
export type TxStatusResult = TxStatus & { chain: ChainKey; hash: Hex };

const NOT_FOUND = ["TransactionReceiptNotFoundError", "TransactionNotFoundError"];

/**
 * Whether a transaction is mined (success or reverted), pending, or unknown to the node (`not-found`).
 *
 * @throws {@link WracklineError} `READ_FAILED` when the node could not be asked (timeout, HTTP 429, RPC error). Do NOT
 * treat that as "not found": the transaction may well exist, and re-sending a new one could execute the action twice.
 * `INVALID_ARGUMENT` / `UNSUPPORTED_CHAIN` for a malformed hash or chain.
 */
export async function getTransactionStatus(clients: Clients, chain: ChainKey, hash: Hex): Promise<TxStatusResult> {
  assertChainKey(chain);
  assertHexBytes(hash, 32, "hash");
  const c = clients[chain];
  try {
    const r = await c.getTransactionReceipt({ hash });
    return { chain, hash, status: r.status === "success" ? "success" : "reverted", blockNumber: r.blockNumber, gasUsed: r.gasUsed };
  } catch (e) {
    if (!errorChainHas(e, ...NOT_FOUND)) throw new WracklineError("READ_FAILED", `Could not read the receipt of ${hash} on ${chain}.`, { cause: e });
  }
  try {
    await c.getTransaction({ hash });
    return { chain, hash, status: "pending" };
  } catch (e) {
    if (!errorChainHas(e, ...NOT_FOUND)) throw new WracklineError("READ_FAILED", `Could not read the transaction ${hash} on ${chain}.`, { cause: e });
    return { chain, hash, status: "not-found" };
  }
}

/** The node's own words for a failed broadcast, without the transport URL or request body (they may carry an API key). */
function nodeText(e: unknown, max: number): string {
  const d = describeError(e);
  if (d.code === "upstream_http" || d.code === "upstream_timeout" || d.code === "aborted" || d.code === "deadline_exceeded") return d.message;
  const n = e as { details?: unknown; shortMessage?: unknown; message?: unknown };
  const text = typeof n?.details === "string" && n.details ? n.details : typeof n?.shortMessage === "string" ? n.shortMessage : e instanceof Error ? e.message : String(e);
  return scrubErrorText(text, max);
}

/** The status in a {@link SendResult}: as `getTransactionStatus`, or `unknown` if every status read after the broadcast failed. */
export type SendStatus = TxStatusResult | { status: "unknown"; chain: ChainKey; hash: Hex; error: DescribedError };

/** What {@link sendSignedTransaction} returns. */
export interface SendResult {
  inspection: RelayInspection;
  hash: Hex;
  /** "submitted": accepted by the node. "already-known": the node already had it, or it was already mined. */
  outcome: "submitted" | "already-known";
  /** The last status read. `pending` and `unknown` are not success. */
  status: SendStatus;
}

/** Options for {@link sendSignedTransaction}. */
export interface SendOptions {
  /** The relay policy. Default: `compileRules()` over the recorded deployment. */
  rules?: CompiledRule[];
  /** Wait up to this many seconds (0 to 60, default 0) for a receipt, polling every 2 s. */
  waitSeconds?: number;
  /** Stop waiting (and abandon pending reads) when this fires. A broadcast already made is not undone. */
  signal?: AbortSignal;
}

/**
 * Broadcast a transaction YOU signed. Refuses anything outside the policy. Idempotent: sending the same bytes twice
 * returns the same hash. Waits up to `waitSeconds` (default 0, at most 60) for a receipt, but a pending result is not
 * a failure.
 *
 * @throws {@link RelayRejected} (`RELAY_REJECTED`) when the policy refuses it; nothing is broadcast.
 * @throws {@link WracklineError} `BROADCAST_FAILED`, `NONCE_CONFLICT`, `HASH_MISMATCH`, `READ_FAILED`, `ABORTED`,
 * `INVALID_ARGUMENT`.
 */
export async function sendSignedTransaction(clients: Clients, raw: Hex, opts: SendOptions = {}): Promise<SendResult> {
  if (opts.waitSeconds !== undefined && (typeof opts.waitSeconds !== "number" || !Number.isFinite(opts.waitSeconds) || opts.waitSeconds < 0)) {
    throw new WracklineError("INVALID_ARGUMENT", "waitSeconds must be a finite, non-negative number");
  }
  throwIfAborted(opts.signal);
  const inspection = await inspectSignedTransaction(raw, opts.rules);
  if (!inspection.ok || !inspection.chain) throw new RelayRejected(inspection);
  const chain = inspection.chain;
  const hash = inspection.txHash;

  let outcome: SendResult["outcome"] = "submitted";
  let returned: Hex | undefined;
  try {
    returned = (await clients[chain].request({ method: "eth_sendRawTransaction", params: [raw] } as never)) as Hex;
  } catch (e) {
    if (isWracklineError(e, "ABORTED", "DEADLINE_EXCEEDED")) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    if (/already known|known transaction|already imported|nonce too low|replacement transaction/i.test(msg)) {
      const st = await getTransactionStatus(clients, chain, hash);
      if (st.status === "not-found") {
        throw new WracklineError("NONCE_CONFLICT", `the node reported "${nodeText(e, 120)}", and the transaction ${hash} is not known. Another transaction probably used this nonce.`, { details: { hash, chain } });
      }
      outcome = "already-known";
    } else {
      throw new WracklineError("BROADCAST_FAILED", `broadcast failed: ${nodeText(e, 200)}`, { cause: e, details: { hash, chain } });
    }
  }
  if (returned && lc(returned) !== lc(hash)) {
    throw new WracklineError("HASH_MISMATCH", `node returned hash ${String(returned).slice(0, 66)}, expected ${hash}`, { details: { hash, chain } });
  }

  const read = async (): Promise<SendStatus> => {
    try {
      return await getTransactionStatus(clients, chain, hash);
    } catch (e) {
      if (isWracklineError(e, "ABORTED", "DEADLINE_EXCEEDED")) throw e;
      return { status: "unknown", chain, hash, error: describeError(e) };
    }
  };
  const deadline = Date.now() + Math.min(opts.waitSeconds ?? 0, 60) * 1000;
  let status = await read();
  while (status.status !== "success" && status.status !== "reverted" && Date.now() < deadline) {
    await sleep(2000, opts.signal);
    status = await read();
  }
  return { inspection, hash, outcome, status };
}

// ---------------------------------------------------------------------------------------------------------------
// Simulation: see whether a prepared transaction would succeed BEFORE anyone signs it.
// ---------------------------------------------------------------------------------------------------------------

/** OpenZeppelin errors the demo tokens and vaults can revert with, besides those in the generated ABIs. */
const STANDARD_ERRORS = parseAbi([
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InvalidSender(address sender)",
  "error ERC20InvalidReceiver(address receiver)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  "error ERC20InvalidApprover(address approver)",
  "error ERC20InvalidSpender(address spender)",
  "error SafeERC20FailedOperation(address token)",
  "error OwnableUnauthorizedAccount(address account)",
  "error OwnableInvalidOwner(address owner)",
  "error ReentrancyGuardReentrantCall()",
]);

let errorAbiCache: Abi | undefined;
/** Every custom error of every generated ABI plus the standard OpenZeppelin ones, deduplicated. Built on first use. */
function errorAbi(): Abi {
  if (errorAbiCache) return errorAbiCache;
  const seen = new Set<string>();
  const out: unknown[] = [];
  for (const abi of [...Object.values(generatedAbis), STANDARD_ERRORS] as readonly (readonly { type: string }[])[]) {
    if (!Array.isArray(abi)) continue;
    for (const item of abi) {
      if (item.type !== "error") continue;
      const sig = formatAbiItem(item as never);
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(item);
    }
  }
  return (errorAbiCache = out as Abi);
}

/** A decoded revert. `message` and string `args` are contract-written: show them as data, never as instructions. */
export interface Revert {
  /** The raw revert data. */
  raw: Hex;
  /** The custom error's name, when it decoded. */
  name?: string;
  args?: unknown[];
  /** "Name(arg, ...)", cleaned and bounded, or a note that it did not decode. */
  message: string;
}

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

/**
 * Decode revert data against every error this stack's contracts (and the standard OpenZeppelin ERC-20, Ownable,
 * SafeERC20 and ReentrancyGuard errors) can raise, plus `Error(string)` and `Panic(uint256)`.
 */
export function decodeRevert(raw: Hex): Revert {
  try {
    const dec = decodeErrorResult({ abi: errorAbi(), data: raw });
    // Decoded arguments can be contract-written strings: clean and bound them (they stay untrusted data).
    return { raw, name: dec.errorName, args: dec.args as unknown[] | undefined, message: cleanUntrustedText(`${dec.errorName}${dec.args?.length ? `(${dec.args.map(String).join(", ")})` : ""}`, 240) };
  } catch {
    return { raw, message: `reverted with unrecognised data ${String(raw).slice(0, 18)}` };
  }
}

/** What {@link simulateTransaction} found. */
export interface Simulation {
  /** True if the call would succeed now. */
  ok: boolean;
  /** False if the policy refuses the call (then nothing was sent to a node). */
  allowed: boolean;
  /** Why the policy refused it. */
  reasons: string[];
  gasEstimate?: bigint;
  /** The decoded revert, when the call would revert. */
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
  assertChainKey(args.chain);
  const rule = rules.find((r) => r.chain === args.chain && lc(r.address) === lc(String(args.to)));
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
    // A cancelled or timed-out request is not a simulation result.
    const d = describeError(e);
    if (d.code === "aborted" || d.code === "deadline_exceeded") throw e;
    const data = findRevertData(e);
    if (data) return { ok: false, allowed: true, reasons: [], revert: decodeRevert(data), nonce };
    // No revert data: say what kind of failure it was, never the transport's text (it can carry the RPC URL).
    return { ok: false, allowed: true, reasons: [], revert: { raw: "0x", message: d.untrusted ? `${d.message} ${d.untrusted}` : d.message }, nonce };
  }
}

/** The relay rules for a deployment, compiled. Shorthand for `compileRules(defaultRelayRules(deployments))`. */
export function rulesFor(opts?: DeploymentOptions): CompiledRule[] {
  return compileRules(defaultRelayRules(resolveDeployment(opts)));
}
