/**
 * Turning errors into text that is safe to hand to a caller.
 *
 * Two problems this solves:
 *  - viem's transport errors embed the RPC URL ("URL: https://…/v2/<api key>") and the request body. An operator's keyed
 *    RPC URL must never reach a response, a dashboard tile or an agent.
 *  - Revert reasons and other decoded strings are written by whoever deployed the contract. They are DATA, and can be
 *    crafted to read like instructions. They are kept apart from SDK-authored text, cleaned and bounded.
 */

// ---------------------------------------------------------------------------------------------------------------
// The error model: one typed error class with stable codes, JSON-serialisable.
// ---------------------------------------------------------------------------------------------------------------

/**
 * Stable codes of {@link WracklineError}. Match on these, never on message text.
 *
 * - `INVALID_ARGUMENT`: the caller passed something malformed or out of range.
 * - `UNSUPPORTED_CHAIN`: a chain id or chain key this SDK does not know.
 * - `READ_FAILED`: a chain read failed (RPC error, timeout, or an unexpected revert). This is "could not read", never
 *   "does not exist". The underlying error is in `cause`.
 * - `RELAY_REJECTED`: the relay policy refused a signed transaction ({@link RelayRejected}).
 * - `BROADCAST_FAILED`: the node refused a broadcast for a reason other than "already known".
 * - `NONCE_CONFLICT`: the node said "already known / nonce too low", but the transaction's hash is not known, so another
 *   transaction probably used the nonce.
 * - `HASH_MISMATCH`: the node returned a different hash than the signed bytes hash to.
 * - `ABORTED`: the caller's `AbortSignal` fired.
 * - `DEADLINE_EXCEEDED`: a deadline set by the caller (for example a server's per-request deadline) passed.
 * - `CONFIG_ERROR`: a configuration object (relay rules, deployments) is inconsistent.
 */
export type WracklineErrorCode =
  | "INVALID_ARGUMENT"
  | "UNSUPPORTED_CHAIN"
  | "READ_FAILED"
  | "RELAY_REJECTED"
  | "BROADCAST_FAILED"
  | "NONCE_CONFLICT"
  | "HASH_MISMATCH"
  | "ABORTED"
  | "DEADLINE_EXCEEDED"
  | "CONFIG_ERROR";

/** The JSON form of a {@link WracklineError}. `cause` is deliberately left out: it can carry an RPC URL. */
export interface WracklineErrorJSON {
  name: string;
  code: WracklineErrorCode;
  message: string;
  details?: unknown;
}

const BRAND = Symbol.for("@wrackline/sdk/WracklineError");

/**
 * The one error class the SDK throws on purpose. `code` is stable; `message` is SDK-written, never contains an RPC URL
 * or on-chain text, and may change between versions. `details` holds structured, bigint-safe context. `cause` is the
 * underlying error (often a viem error, which CAN contain the RPC URL: do not forward it to an untrusted party; use
 * {@link describeError} instead). `JSON.stringify(err)` works and omits `cause`.
 *
 * Use {@link isWracklineError} rather than `instanceof`: it also recognises errors from a second copy of the package
 * (the ESM and CommonJS builds loaded side by side).
 */
export class WracklineError extends Error {
  /** Stable, machine-readable class of the failure. */
  readonly code: WracklineErrorCode;
  /** Structured context, for example the refused transaction's inspection. bigint values are kept as bigint. */
  readonly details?: Record<string, unknown>;

  /**
   * @param code - A stable {@link WracklineErrorCode}.
   * @param message - SDK-written text. Must not contain URLs or on-chain text.
   * @param opts - `cause`: the underlying error. `details`: structured context.
   */
  constructor(code: WracklineErrorCode, message: string, opts: { cause?: unknown; details?: Record<string, unknown> } = {}) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = "WracklineError";
    this.code = code;
    if (opts.details) this.details = opts.details;
    Object.defineProperty(this, BRAND, { value: true });
  }

  /** `{ name, code, message, details }` with bigint as decimal strings. Never includes `cause` or the stack. */
  toJSON(): WracklineErrorJSON {
    const out: WracklineErrorJSON = { name: this.name, code: this.code, message: this.message };
    if (this.details !== undefined) out.details = toJSONSafe(this.details);
    return out;
  }
}

/**
 * True if `e` is a {@link WracklineError} (from any copy of this package), optionally with one of the given codes.
 *
 * @example
 * ```ts
 * try { await getTransactionStatus(clients, "baseSepolia", hash) }
 * catch (e) { if (isWracklineError(e, "READ_FAILED")) retryLater(); else throw e }
 * ```
 */
export function isWracklineError(e: unknown, ...codes: WracklineErrorCode[]): e is WracklineError {
  if (!e || typeof e !== "object" || !(e as Record<symbol, unknown>)[BRAND]) return false;
  return codes.length === 0 || codes.includes((e as WracklineError).code);
}

/**
 * A `JSON.stringify` replacer for SDK results: bigint becomes a decimal string, a `Map` becomes a plain object, a `Set`
 * an array, and an `Error` its safe description (a {@link WracklineError} uses its own `toJSON`).
 */
export function jsonReplacer(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Map) return Object.fromEntries([...value.entries()].map(([k, v]) => [String(k), v]));
  if (value instanceof Set) return [...value];
  if (value instanceof Error && !isWracklineError(value)) {
    const d = describeError(value);
    return { name: "Error", code: d.code, message: d.message };
  }
  return value;
}

/**
 * Turn any SDK result into plain JSON data (bigint as decimal strings, Maps as objects). JSON has no bigint, and a JS
 * number would silently lose precision on wei amounts, so amounts come back as strings.
 */
export function toJSONSafe<T = unknown>(value: unknown): T {
  const s = JSON.stringify(value, jsonReplacer);
  return (s === undefined ? undefined : JSON.parse(s)) as T;
}

/** Stable, machine-readable classes produced by {@link describeError}. */
export type ErrorCode =
  | "upstream_http"
  | "upstream_timeout"
  | "upstream_rpc_error"
  | "contract_reverted"
  | "contract_no_data"
  | "invalid_argument"
  | "aborted"
  | "deadline_exceeded"
  | "upstream_error"
  | "error";

/** The safe description of any error, from {@link describeError}. */
export interface DescribedError {
  /** Stable class of the failure. */
  code: ErrorCode;
  /** Safe to show: no URL, no request body, no on-chain text, bounded length. */
  message: string;
  /** Text that came from a chain or contract (a revert reason, a decoded error). Untrusted data, cleaned and bounded. */
  untrusted?: string;
  /** HTTP status, when the upstream answered with one. */
  status?: number;
}

const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi;
// C0/C1 controls, DEL, zero-width characters, bidirectional overrides and isolates, BOM.
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
// viem appends these detail lines to its messages. "URL:" and "Request body:" carry the endpoint and the call.
const DETAIL_LINE_RE = /^[ \t]*(URL|Request body|Raw Call Arguments|Contract Call|Details|Version|Docs|Request Arguments):.*$/gim;

const cap = (s: string, max: number) => (s.length > max ? `${s.slice(0, Math.max(0, max - 1))}…` : s);

/**
 * Remove URLs (any scheme), viem's detail lines and control characters from a message, collapse whitespace and cap it.
 * Use it on any error text before it leaves the process.
 */
export function scrubErrorText(text: string, max = 200): string {
  const s = String(text).replace(DETAIL_LINE_RE, " ").replace(URL_RE, "[url]").replace(CONTROL_RE, " ").replace(/\s+/g, " ").trim();
  return cap(s, max);
}

/**
 * Clean text that a chain or a contract produced (revert reasons, decoded strings): strip control, zero-width and bidi
 * characters, replace URLs, collapse whitespace, cap the length. The result is still untrusted: show it as data only.
 */
export function cleanUntrustedText(text: string, max = 160): string {
  return scrubErrorText(text, max);
}

type Node = { name?: unknown; message?: unknown; shortMessage?: unknown; cause?: unknown; [k: string]: unknown };

function chainOf(e: unknown): Node[] {
  const out: Node[] = [];
  let cur: unknown = e;
  for (let i = 0; i < 12 && cur && typeof cur === "object"; i++) {
    out.push(cur as Node);
    cur = (cur as Node).cause;
  }
  return out;
}

const ENCODING_ERRORS = new Set([
  "IntegerOutOfRangeError", "InvalidAddressError", "SizeOverflowError", "AbiEncodingLengthMismatchError", "AbiEncodingArrayLengthMismatchError",
  "AbiEncodingBytesSizeMismatchError", "InvalidAbiEncodingTypeError", "InvalidArrayError", "InvalidBytesBooleanError", "InvalidHexBooleanError",
  "BytesSizeMismatchError", "InvalidLegacyVError", "InvalidChainIdError", "FeeCapTooHighError",
]);

function decodedErrorText(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const d = data as { errorName?: unknown; args?: unknown };
  if (typeof d.errorName !== "string") return undefined;
  const args = Array.isArray(d.args) ? d.args.map((a) => (typeof a === "bigint" ? a.toString() : String(a))).join(", ") : "";
  return `${d.errorName}(${args})`;
}

/**
 * Classify an error and produce a message that is safe to return. Never includes the transport URL, the request body,
 * or any on-chain text in `message`. A revert reason, if there is one, is returned separately in `untrusted`.
 */
export function describeError(input: unknown): DescribedError {
  // viem wraps whatever a transport throws, so an abort or deadline raised under a read can sit deeper in the chain.
  const stop = isWracklineError(input) ? undefined : chainOf(input).find((n) => isWracklineError(n, "ABORTED", "DEADLINE_EXCEEDED"));
  const e: unknown = stop ?? input;
  if (isWracklineError(e)) {
    switch (e.code) {
      case "INVALID_ARGUMENT":
      case "UNSUPPORTED_CHAIN":
        return { code: "invalid_argument", message: scrubErrorText(e.message, 200) };
      case "ABORTED":
        return { code: "aborted", message: "The operation was aborted." };
      case "DEADLINE_EXCEEDED":
        return { code: "deadline_exceeded", message: scrubErrorText(e.message, 200) };
      case "READ_FAILED":
        // Describe the underlying failure (HTTP status, timeout, revert), never the wrapper's prose alone.
        if (e.cause !== undefined) {
          const inner = describeError(e.cause);
          return inner.code === "error" ? { ...inner, code: "upstream_error" } : inner;
        }
        return { code: "upstream_error", message: scrubErrorText(e.message, 200) };
      default:
        return { code: "error", message: scrubErrorText(e.message, 200) };
    }
  }
  const nodes = chainOf(e);
  const find = (...names: string[]) => nodes.find((n) => typeof n.name === "string" && names.includes(n.name));
  const fnNode = find("ContractFunctionExecutionError");
  const fn = typeof fnNode?.functionName === "string" ? ` "${scrubErrorText(fnNode.functionName, 64)}"` : "";

  const http = find("HttpRequestError");
  if (http) {
    const status = typeof http.status === "number" ? http.status : undefined;
    return { code: "upstream_http", status, message: status ? `The upstream RPC answered HTTP ${status}.` : "The upstream RPC request failed." };
  }
  if (find("TimeoutError")) return { code: "upstream_timeout", message: "The upstream RPC request timed out." };
  if (find("WebSocketRequestError", "SocketClosedError")) return { code: "upstream_http", message: "The upstream RPC connection failed." };

  const reverted = find("ContractFunctionRevertedError");
  if (reverted) {
    const reason = typeof reverted.reason === "string" && reverted.reason ? reverted.reason : decodedErrorText(reverted.data) ?? (typeof reverted.signature === "string" ? reverted.signature : undefined);
    return { code: "contract_reverted", message: `The contract call${fn} reverted.`, untrusted: reason ? cleanUntrustedText(reason) : undefined };
  }
  const execReverted = find("ExecutionRevertedError");
  if (execReverted) {
    const details = typeof execReverted.details === "string" ? execReverted.details : undefined;
    return { code: "contract_reverted", message: `The call${fn} reverted.`, untrusted: details ? cleanUntrustedText(details) : undefined };
  }
  if (find("ContractFunctionZeroDataError")) {
    return { code: "contract_no_data", message: `The contract call${fn} returned no data: no contract at that address on this chain, or not the expected contract.` };
  }
  const enc = nodes.find((n) => typeof n.name === "string" && ENCODING_ERRORS.has(n.name));
  if (enc) return { code: "invalid_argument", message: scrubErrorText(String(enc.shortMessage ?? enc.message ?? "An argument is out of range or malformed."), 200) };

  const rpc = nodes.find((n) => typeof n.code === "number" && (n.name === "RpcRequestError" || String(n.name ?? "").endsWith("RpcError")));
  if (rpc) return { code: "upstream_rpc_error", message: `The upstream RPC returned error ${rpc.code}.` };

  const top = nodes[0];
  const isViem = !!top && typeof top.shortMessage === "string";
  const raw = isViem ? String(top!.shortMessage) : e instanceof Error ? e.message : String(e);
  // Unknown shapes: if it mentions a revert, the rest may be contract text, so keep it out of `message`.
  if (/revert/i.test(raw)) return { code: "contract_reverted", message: `The call${fn} reverted.`, untrusted: cleanUntrustedText(raw) };
  return { code: isViem ? "upstream_error" : "error", message: scrubErrorText(raw, 200) };
}
