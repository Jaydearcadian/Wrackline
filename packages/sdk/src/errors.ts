/**
 * Turning errors into text that is safe to hand to a caller.
 *
 * Two problems this solves:
 *  - viem's transport errors embed the RPC URL ("URL: https://…/v2/<api key>") and the request body. An operator's keyed
 *    RPC URL must never reach a response, a dashboard tile or an agent.
 *  - Revert reasons and other decoded strings are written by whoever deployed the contract. They are DATA, and can be
 *    crafted to read like instructions. They are kept apart from SDK-authored text, cleaned and bounded.
 */

/** Stable, machine-readable error classes. */
export type ErrorCode =
  | "upstream_http"
  | "upstream_timeout"
  | "upstream_rpc_error"
  | "contract_reverted"
  | "contract_no_data"
  | "invalid_argument"
  | "upstream_error"
  | "error";

export interface DescribedError {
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
export function describeError(e: unknown): DescribedError {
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
