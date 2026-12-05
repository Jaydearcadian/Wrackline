import { isIP } from "node:net";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { describeError, type Clients, type ClientOptions, LIMITS } from "@wrackline/sdk";
import {
  TOOLS, type ToolDef, type ToolContextOptions, type Logger, toJson, toolErrorBody, createScopedClients, makeToolContext, runWithDeadline,
  logEntry, makeClientHasher, silentLogger,
} from "@wrackline/mcp";

/**
 * HTTP/REST API over the Wrackline SDK.
 *
 * What it will never do: sign, hold a key, accept a private key, or accept an RPC URL from a caller (that would be a
 * server-side request forgery vector, so RPC endpoints come from the operator's environment only).
 *
 * Reads and "prepare" routes (unsigned transactions as data) are always available.
 * The one WRITE route, `POST /v1/transactions/send`, is OFF unless the operator enables it. When on, it broadcasts only a
 * transaction the caller already signed, and only calls to allowlisted functions of allowlisted contracts. The sender
 * pays their own gas. The server holds no key.
 */
export interface AppOptions extends ClientOptions, ToolContextOptions {
  /**
   * Allowed CORS origins. Default: none (same-origin only). `["*"]` with writes enabled is refused at startup unless
   * `allowWildcardCorsWithWrites` is set.
   */
  corsOrigins?: string[];
  /** Accept `corsOrigins: ["*"]` together with writes (logs a warning). Default false. */
  allowWildcardCorsWithWrites?: boolean;
  /**
   * Hostnames (any port) or `hostname:port` entries the Host header may name. Default: loopback only
   * (`localhost`, `127.0.0.1`, `[::1]`). `"*"` turns the check off. A public instance must list its own hostname.
   */
  allowedHosts?: readonly string[] | "*";
  /**
   * The per-client read budget (reads and prepares). Default: 120 units, refilled at 2 per second, with heavy routes
   * costing more (see DEFAULT_READ_COSTS). `false` turns it off.
   */
  readBudget?: ReadBudgetOptions | false;
  /**
   * Deadline per request in milliseconds. Default 15000, except the routes in DEFAULT_TOOL_TIMEOUTS_MS that walk logs.
   * RPC work still running at the deadline is abandoned.
   */
  requestTimeoutMs?: number;
  /** Deadline per tool name, in milliseconds. Merged over DEFAULT_TOOL_TIMEOUTS_MS. */
  toolTimeoutsMs?: Record<string, number>;
  /** The most a send may wait for a receipt (`waitSeconds` is clamped to this). Default 10, at most 60. */
  maxWaitSeconds?: number;
  /** Structured log sink (one entry per request). Default: none. The CLI logs JSON lines to stderr. */
  logger?: Logger;
  /** Salt for the client hash in logs. Default: random per process. */
  logSalt?: string;
  /** Inject clients (tests). */
  clients?: Clients;
  /** Enable the write route. Default: WRACKLINE_ENABLE_WRITE=1, else off. */
  enableWrite?: boolean;
  /** Writes allowed per client per minute. Default 10. */
  writesPerMinute?: number;
  /**
   * Trust X-Forwarded-For for the rate-limit key. Only set this behind a proxy you control. The key is then the entry
   * `trustedProxyHops` from the RIGHT (the address your own proxy appended), never the leftmost, client-written one.
   */
  trustProxy?: boolean;
  /** How many trusted proxies append to X-Forwarded-For in front of this server. Default 1. Used only with `trustProxy`. */
  trustedProxyHops?: number;
  /** Most clients the write limiter remembers at once. The oldest are evicted first. Default 50,000. */
  rateLimitMaxKeys?: number;
}

export interface RouteSpec {
  method: "GET" | "POST";
  path: string;
  tool: string;
  /** How GET query / POST body maps to tool input. Path params are merged in. */
  summary: string;
}

/** The route table. `openapi.json` and the consistency test are both generated from or checked against this. */
export const ROUTES: RouteSpec[] = [
  { method: "GET", path: "/v1/deployments", tool: "wrackline_get_deployments", summary: "Live testnet deployments and infrastructure addresses" },
  { method: "GET", path: "/v1/watch/diagnose", tool: "wrackline_diagnose_watch", summary: "Silent-failure detector for a watch (and optionally its gate)" },
  { method: "GET", path: "/v1/watch", tool: "wrackline_get_watch_state", summary: "Raw watch state" },
  { method: "GET", path: "/v1/gate", tool: "wrackline_get_gate_state", summary: "Raw gate state" },
  { method: "GET", path: "/v1/commitment", tool: "wrackline_get_commitment", summary: "Read a commitment" },
  { method: "GET", path: "/v1/receipts", tool: "wrackline_find_receipts", summary: "Find Wracklined receipts on a gate" },
  { method: "POST", path: "/v1/runs/verify", tool: "wrackline_verify_run", summary: "Verify an end-to-end run from chain state" },
  { method: "GET", path: "/v1/origins/saga", tool: "saga_get", summary: "Read a saga on the SagaDesk (Base Sepolia)" },
  { method: "GET", path: "/v1/origins/obligation", tool: "settlement_get_obligation", summary: "Read an obligation on the SettlementDesk (Ethereum Sepolia)" },
  { method: "POST", path: "/v1/origins/prepare/settle", tool: "settlement_prepare_settle", summary: "Prepare unsigned approve + settle on the SettlementDesk (sender is the debtor)" },
  { method: "POST", path: "/v1/origins/prepare/saga-open", tool: "saga_prepare_open", summary: "Prepare unsigned approve + open on the SagaDesk (sender is the agent)" },
  { method: "POST", path: "/v1/origins/prepare/saga-end", tool: "saga_prepare_end", summary: "Prepare an unsigned saga end: complete, recover or roll back" },
  { method: "POST", path: "/v1/testusd/prepare/mint", tool: "testusd_prepare_mint", summary: "Prepare an unsigned TestUSD mint (the faucet, up to 10,000 tUSD per call)" },
  { method: "POST", path: "/v1/transactions/simulate", tool: "wrackline_simulate_transaction", summary: "Simulate a transaction before anyone signs it (decoded revert, gas, nonce)" },
  { method: "GET", path: "/v1/transaction", tool: "wrackline_get_transaction", summary: "Status of a transaction: success, reverted, pending or not-found" },
  { method: "POST", path: "/v1/transactions/send", tool: "wrackline_send_signed_transaction", summary: "WRITE: broadcast a transaction you already signed (off unless the operator enables it)" },
  { method: "GET", path: "/v1/monitor", tool: "wrackline_monitor", summary: "Health of every component at once (the monitoring board's data)" },
  { method: "GET", path: "/v1/breaker/diagnose", tool: "breaker_diagnose", summary: "Diagnose a circuit breaker (decision or detection) and its receivers" },
  { method: "GET", path: "/v1/breaker/scope", tool: "breaker_get_scope", summary: "Is a scope frozen, by whom, and is an unfreeze pending" },
  { method: "GET", path: "/v1/breaker/vault", tool: "breaker_get_vault", summary: "Read a guarded vault" },
  { method: "GET", path: "/v1/playground", tool: "playground_get", summary: "Read the public playground breaker: frozen, timers, what a visitor can do next" },
  { method: "POST", path: "/v1/playground/prepare/trip", tool: "playground_prepare_trip", summary: "Prepare an unsigned trip of the public playground breaker (anyone, 300 s cooldown)" },
  { method: "POST", path: "/v1/playground/prepare/unfreeze", tool: "playground_prepare_unfreeze", summary: "Prepare an unsigned playground unfreeze step: request, or execute after the timelock" },
  { method: "POST", path: "/v1/breaker/prepare/trip", tool: "breaker_prepare_trip", summary: "Prepare an unsigned breaker trip (no remote undo)" },
  { method: "POST", path: "/v1/breaker/prepare/unfreeze", tool: "breaker_prepare_unfreeze", summary: "Prepare an unsigned local unfreeze step" },
  { method: "POST", path: "/v1/breaker/prepare/rearm", tool: "breaker_prepare_rearm", summary: "Prepare an unsigned detector re-arm" },
  { method: "POST", path: "/v1/breaker/prepare/handover", tool: "breaker_prepare_handover", summary: "Prepare one unsigned step (propose or accept) of a two-step owner or guardian handover" },
  { method: "GET", path: "/v1/clearing/diagnose", tool: "clearing_diagnose", summary: "Diagnose the clearing engine and its bindings" },
  { method: "GET", path: "/v1/clearing/epoch", tool: "clearing_get_epoch", summary: "Read a clearing epoch: obligations, expected netting, engine progress, settlement" },
  { method: "POST", path: "/v1/clearing/preview", tool: "clearing_preview", summary: "Preview multilateral netting for supplied obligations (offline)" },
  { method: "POST", path: "/v1/clearing/prepare/register", tool: "clearing_prepare_register", summary: "Prepare an unsigned obligation registration (sender is the debtor; deposits first if the free balance is short)" },
  { method: "POST", path: "/v1/clearing/prepare/close", tool: "clearing_prepare_close", summary: "Prepare an unsigned epoch close" },
  { method: "POST", path: "/v1/clearing/prepare/deposit", tool: "clearing_prepare_deposit", summary: "Prepare unsigned settlement deposit or withdrawal" },
  { method: "POST", path: "/v1/clearing/prepare/unwind", tool: "clearing_prepare_unwind", summary: "Prepare an unsigned unwind of an epoch whose settlement missed its deadline" },
  { method: "POST", path: "/v1/prepare/commit", tool: "wrackline_prepare_commit", summary: "Prepare unsigned approve + commit transactions (sponsor-bound id, optional required outcome)" },
  { method: "POST", path: "/v1/prepare/release", tool: "wrackline_prepare_release", summary: "Prepare an unsigned release against the gate's proof (finds the proof if no eventId is given)" },
  { method: "POST", path: "/v1/prepare/reclaim", tool: "wrackline_prepare_reclaim", summary: "Prepare an unsigned reclaim" },
  { method: "POST", path: "/v1/prepare/claim", tool: "wrackline_prepare_claim", summary: "Prepare an unsigned claim of escrowed payout" },
  { method: "POST", path: "/v1/prepare/fund-watch", tool: "wrackline_prepare_fund_watch", summary: "Prepare an unsigned REACT deposit for a watch" },
  { method: "POST", path: "/v1/prepare/fund-gate", tool: "wrackline_prepare_fund_gate", summary: "Prepare an unsigned ETH deposit for a gate" },
];

const MAX_BODY_BYTES = 20 * 1024;

/** The zod type under any optional / nullable / default wrappers ("number", "boolean", "string", ...). */
function baseKind(schema: z.ZodType): string {
  let def = (schema as unknown as { _zod: { def: { type: string; innerType?: z.ZodType } } })._zod.def;
  for (let i = 0; i < 8 && (def.type === "optional" || def.type === "nullable" || def.type === "default") && def.innerType; i++) {
    def = (def.innerType as unknown as { _zod: { def: typeof def } })._zod.def;
  }
  return def.type;
}

/** Query strings are all strings. Coerce only the shapes the tool schemas ask for. */
function coerceQuery(raw: Record<string, string>, shape: z.ZodRawShape): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const field = shape[k];
    if (!field) { out[k] = v; continue; } // unknown keys are rejected by the strict schema below
    const kind = baseKind(field as z.ZodType);
    // Only plain decimal integers become numbers: "1e3", "0x3c" and " 60" stay strings and fail validation.
    if (kind === "number") out[k] = /^-?[0-9]{1,16}$/.test(v) ? Number(v) : v;
    else if (kind === "boolean") out[k] = v === "true" ? true : v === "false" ? false : v;
    else out[k] = v;
  }
  return out;
}

function problem(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return { status, body: { error: { code, message, ...extra }, limits: LIMITS.map((l) => l.text) } };
}

/** `application/json`, optionally with `charset=utf-8`. Nothing else: a substring match lets `text/plain;x=application/json` through. */
export function isJsonContentType(ct: string | undefined): boolean {
  if (!ct) return false;
  const [essence, ...params] = ct.split(";");
  if (essence!.trim().toLowerCase() !== "application/json") return false;
  return params.every((p) => {
    if (!p.trim()) return true;
    const i = p.indexOf("=");
    const key = (i < 0 ? p : p.slice(0, i)).trim().toLowerCase();
    const val = (i < 0 ? "" : p.slice(i + 1)).trim().replace(/^"(.*)"$/, "$1").toLowerCase();
    return key === "charset" && (val === "utf-8" || val === "utf8");
  });
}

function expandIPv6(addr: string): number[] {
  let s = addr;
  const last = s.slice(s.lastIndexOf(":") + 1);
  if (last.includes(".")) {
    const p = last.split(".").map(Number);
    s = `${s.slice(0, s.lastIndexOf(":") + 1)}${((p[0]! << 8) | p[1]!).toString(16)}:${((p[2]! << 8) | p[3]!).toString(16)}`;
  }
  const [head, rest] = s.split("::") as [string, string | undefined];
  const h = head ? head.split(":") : [];
  const r = rest === undefined ? [] : rest ? rest.split(":") : [];
  const groups = rest === undefined ? h : [...h, ...Array<string>(8 - h.length - r.length).fill("0"), ...r];
  return groups.map((g) => parseInt(g, 16));
}

/**
 * Rate-limit key for an address: IPv4 as is, IPv4-mapped IPv6 unmapped, any other IPv6 address reduced to its /64 (one
 * host commonly holds a whole /64, so per-/128 keys would give it 2^64 buckets). Anything that is not an IP is `null`.
 */
export function normalizeClientKey(ip: string | undefined | null): string | null {
  if (!ip) return null;
  let s = ip.trim();
  if (s.startsWith("[")) s = s.slice(1, s.indexOf("]") > 0 ? s.indexOf("]") : undefined);
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(s)) s = s.slice(0, s.lastIndexOf(":"));
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  const v = isIP(s);
  if (v === 4) return s;
  if (v !== 6) return null;
  const g = expandIPv6(s);
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return `${g[6]! >> 8}.${g[6]! & 255}.${g[7]! >> 8}.${g[7]! & 255}`;
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
}

/**
 * The client a request is from. Without a trusted proxy: the socket address. Behind `hops` trusted proxies that each
 * APPEND to X-Forwarded-For: the entry `hops` from the right. Entries further left were written by the client and are
 * ignored. A missing or malformed entry falls back to the socket address (the proxy), which can only make the limit stricter.
 */
export function clientKeyOf(remoteAddress: string | undefined, forwardedFor: string | undefined, trustProxy: boolean, hops = 1): string {
  const socket = normalizeClientKey(remoteAddress) ?? "unknown";
  if (!trustProxy || !forwardedFor) return socket;
  const entries = forwardedFor.split(",").map((x) => x.trim()).filter(Boolean);
  const n = Math.max(1, Math.floor(hops));
  return normalizeClientKey(entries[entries.length - n]) ?? socket;
}

/**
 * A small fixed-window limiter. In memory, per process. Enough to stop a loop, not a substitute for a real gateway.
 * Bounded: at most `maxKeys` clients are remembered (oldest evicted first), and expired windows are swept from the front
 * of the map on every call. The map is in window-start order, so the sweep stops at the first live entry: O(1) amortised.
 */
export function makeLimiter(perMinute: number, maxKeys = 50_000) {
  const hits = new Map<string, { n: number; reset: number }>();
  const limiter = (key: string, now = Date.now()): { ok: boolean; retryAfter: number } => {
    for (const [k, v] of hits) {
      if (now >= v.reset) hits.delete(k);
      else break;
    }
    const h = hits.get(key);
    if (!h) {
      while (hits.size >= maxKeys) {
        const oldest = hits.keys().next().value;
        if (oldest === undefined) break;
        hits.delete(oldest);
      }
      hits.set(key, { n: 1, reset: now + 60_000 });
      return { ok: true, retryAfter: 0 };
    }
    if (h.n >= perMinute) return { ok: false, retryAfter: Math.max(1, Math.ceil((h.reset - now) / 1000)) };
    h.n++;
    return { ok: true, retryAfter: 0 };
  };
  return Object.assign(limiter, { size: () => hits.size });
}

// ---------------------------------------------------------------------------------------------------------------
// A-02: a cost-weighted read budget per client.
// ---------------------------------------------------------------------------------------------------------------

/**
 * Default cost of each tool, in budget units. One unit is roughly "a handful of RPC calls". Routes that fan out are
 * priced by their worst case: `wrackline_find_receipts` and `wrackline_prepare_release` (its proof search) walk up to 400
 * `eth_getLogs` windows, `clearing_get_epoch` up to 2,000, `wrackline_monitor` makes about 100 reads. Tools not listed
 * cost 1.
 */
export const DEFAULT_READ_COSTS: Readonly<Record<string, number>> = Object.freeze({
  wrackline_monitor: 10,
  wrackline_find_receipts: 20,
  wrackline_prepare_release: 20,
  clearing_get_epoch: 25,
  wrackline_verify_run: 5,
  breaker_diagnose: 4,
  wrackline_diagnose_watch: 3,
  clearing_diagnose: 4,
  clearing_prepare_register: 2,
  wrackline_get_watch_state: 2,
  wrackline_simulate_transaction: 2,
});

/** The read budget: a token bucket per client, refilled continuously. */
export interface ReadBudgetOptions {
  /** Bucket size: the most a client can spend in a burst. Default 120. Must be at least the largest cost. */
  capacity?: number;
  /** Units added back per second. Default 2 (120 units a minute). */
  refillPerSecond?: number;
  /** Cost per tool name. Merged over {@link DEFAULT_READ_COSTS}. */
  costs?: Record<string, number>;
  /** Most clients remembered at once (oldest evicted first). Default 50,000. */
  maxKeys?: number;
}

/**
 * A token bucket per client key. `take(key, cost)` spends `cost` units if the bucket has them; otherwise it says how
 * many seconds until it will. Bounded: at most `maxKeys` buckets (least recently used evicted), O(1) per call.
 */
export function makeBudget(capacity: number, refillPerSecond: number, maxKeys = 50_000) {
  if (!(capacity > 0) || !(refillPerSecond > 0)) throw new Error("read budget: capacity and refillPerSecond must be positive");
  const buckets = new Map<string, { tokens: number; at: number }>();
  const take = (key: string, cost: number, now = Date.now()): { ok: boolean; retryAfter: number; remaining: number } => {
    let b = buckets.get(key);
    if (b) {
      buckets.delete(key); // re-insert below: the map stays in least-recently-used order
      b.tokens = Math.min(capacity, b.tokens + ((now - b.at) / 1000) * refillPerSecond);
      b.at = now;
    } else {
      while (buckets.size >= maxKeys) {
        const oldest = buckets.keys().next().value;
        if (oldest === undefined) break;
        buckets.delete(oldest);
      }
      b = { tokens: capacity, at: now };
    }
    buckets.set(key, b);
    if (b.tokens >= cost) {
      b.tokens -= cost;
      return { ok: true, retryAfter: 0, remaining: Math.floor(b.tokens) };
    }
    return { ok: false, retryAfter: Math.max(1, Math.ceil((cost - b.tokens) / refillPerSecond)), remaining: Math.floor(b.tokens) };
  };
  return Object.assign(take, { size: () => buckets.size, capacity, refillPerSecond });
}

/**
 * Longer deadlines for the routes that walk block windows (they are also the most expensive in the read budget).
 * Everything else gets `requestTimeoutMs` (default 15 s).
 */
export const DEFAULT_TOOL_TIMEOUTS_MS: Readonly<Record<string, number>> = Object.freeze({
  clearing_get_epoch: 90_000,
  wrackline_find_receipts: 60_000,
  wrackline_monitor: 30_000,
  wrackline_verify_run: 30_000,
});

// ---------------------------------------------------------------------------------------------------------------
// A-09: Host and Origin checks.
// ---------------------------------------------------------------------------------------------------------------

/** Hostnames accepted by default: loopback only, on any port. A DNS-rebinding page arrives with its own hostname. */
export const DEFAULT_ALLOWED_HOSTS: readonly string[] = Object.freeze(["localhost", "127.0.0.1", "[::1]"]);

/** Split a Host header into a lower-cased hostname (IPv6 keeps its brackets) and an optional port. */
export function parseHostHeader(host: string): { hostname: string; port?: string } | null {
  const h = host.trim().toLowerCase();
  if (!h || h.length > 255 || /[\s/\\@?#]/.test(h)) return null;
  if (h.startsWith("[")) {
    const end = h.indexOf("]");
    if (end < 0) return null;
    const rest = h.slice(end + 1);
    if (rest && !/^:\d{1,5}$/.test(rest)) return null;
    return { hostname: h.slice(0, end + 1), port: rest ? rest.slice(1) : undefined };
  }
  const parts = h.split(":");
  if (parts.length > 2 || !parts[0]) return null;
  if (parts.length === 2 && !/^\d{1,5}$/.test(parts[1]!)) return null;
  return { hostname: parts[0], port: parts[1] };
}

/**
 * True if a Host header is allowed. Entries are hostnames (any port) or `hostname:port` (that port only); `"*"` allows
 * everything. A missing or malformed Host is refused.
 */
export function isHostAllowed(host: string | undefined, allowed: readonly string[] | "*"): boolean {
  if (allowed === "*") return true;
  if (!host) return false;
  const h = parseHostHeader(host);
  if (!h) return false;
  return allowed.some((entry) => {
    const e = parseHostHeader(entry);
    if (!e) return false;
    return e.hostname === h.hostname && (e.port === undefined || e.port === h.port);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// The app.
// ---------------------------------------------------------------------------------------------------------------

const MAX_ISSUES = 10;

/** HTTP status for a failed tool call, by its error code. */
function statusOf(code: string): 400 | 502 | 504 {
  if (code === "invalid_input" || code === "invalid_argument") return 400;
  if (code === "deadline_exceeded" || code === "aborted") return 504;
  return 502;
}

/** Safe facts about a broadcast, for the audit log. Never the raw bytes. */
function sendAudit(out: unknown): Record<string, unknown> | undefined {
  const r = (out as { result?: Record<string, any> } | undefined)?.result;
  if (!r || typeof r !== "object") return undefined;
  const i = r.inspection ?? {};
  return { hash: i.txHash ?? r.hash, chain: i.chain, from: i.from, to: i.to, selector: i.selector, contract: i.contract, refused: !!r.refused, outcome: r.outcome, status: r.status?.status };
}

/**
 * Build the Hono app. Throws on an unsafe configuration: `corsOrigins` containing `"*"` while writes are enabled,
 * unless `allowWildcardCorsWithWrites` is set (then it logs a warning).
 */
export function createApp(opts: AppOptions = {}): Hono {
  const clients = opts.clients ?? createScopedClients(opts);
  const writeEnabled = opts.enableWrite ?? process.env.WRACKLINE_ENABLE_WRITE === "1";
  const log = opts.logger ?? silentLogger;
  const corsOrigins = opts.corsOrigins ?? [];
  const wildcardCors = corsOrigins.includes("*");
  // A-15: a wildcard CORS policy with writes on lets any website spend the write quota from its visitors' browsers.
  if (writeEnabled && wildcardCors) {
    if (!opts.allowWildcardCorsWithWrites) {
      throw new Error("Refusing to start: CORS origin \"*\" with writes enabled lets any website broadcast through this server from its visitors' browsers. List the origins that need writes, turn writes off, or set allowWildcardCorsWithWrites (WRACKLINE_ALLOW_WILDCARD_CORS_WITH_WRITES=1) if you really mean it.");
    }
    log(logEntry("warn", "config", { message: "CORS origin * with writes enabled (explicit override). Any website can make its visitors' browsers call the write route." }));
  }
  const limiter = makeLimiter(opts.writesPerMinute ?? 10, opts.rateLimitMaxKeys ?? 50_000);
  const budgetOpts = opts.readBudget === false ? undefined : opts.readBudget ?? {};
  const costs: Record<string, number> = { ...DEFAULT_READ_COSTS, ...(budgetOpts?.costs ?? {}) };
  const budget = budgetOpts ? makeBudget(budgetOpts.capacity ?? 120, budgetOpts.refillPerSecond ?? 2, budgetOpts.maxKeys ?? opts.rateLimitMaxKeys ?? 50_000) : undefined;
  if (budget) {
    const max = Math.max(...Object.values(costs));
    if (max > budget.capacity) throw new Error(`read budget: capacity ${budget.capacity} is below the largest route cost ${max}; that route could never run`);
  }
  const allowedHosts = opts.allowedHosts ?? DEFAULT_ALLOWED_HOSTS;
  const deadlineMs = opts.requestTimeoutMs ?? 15_000;
  // An explicit requestTimeoutMs applies to every route (the per-tool defaults are dropped); toolTimeoutsMs still wins.
  const toolDeadlines: Record<string, number> = { ...(opts.requestTimeoutMs === undefined ? DEFAULT_TOOL_TIMEOUTS_MS : {}), ...(opts.toolTimeoutsMs ?? {}) };
  const maxWait = Math.min(Math.max(opts.maxWaitSeconds ?? 10, 0), 60);
  const toolCtx = makeToolContext(opts);
  const hashClient = makeClientHasher(opts.logSalt);
  const app = new Hono();

  const clientKey = (c: Context) => {
    const remote = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress;
    return clientKeyOf(remote, c.req.header("x-forwarded-for"), !!opts.trustProxy, opts.trustedProxyHops ?? 1);
  };

  // A-18: one structured line per request. Route pattern, never the query string or the body.
  app.use("*", async (c, next) => {
    const started = Date.now();
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", "no-store");
    c.header("X-Wrackline-Network", "testnet");
    const route = c.get("route" as never) as string | undefined;
    log(logEntry(c.res.status >= 500 ? "error" : c.res.status >= 400 ? "warn" : "info", "request", {
      method: c.req.method, route: route ?? "unmatched", ...(route ? {} : { path: c.req.path.slice(0, 100) }),
      tool: c.get("tool" as never) ?? null, status: c.res.status, ms: Date.now() - started, client: hashClient(clientKey(c)),
      rpcCalls: c.get("rpcCalls" as never) ?? 0, ...(c.get("errorCode" as never) ? { errorCode: c.get("errorCode" as never), upstream: c.get("upstream" as never) } : {}),
      ...(c.get("cost" as never) !== undefined ? { cost: c.get("cost" as never) } : {}),
      ...(c.get("send" as never) ? { send: c.get("send" as never) } : {}),
    }));
  });
  // A-09: refuse Hosts outside the allowlist (DNS rebinding), before anything else runs.
  app.use("*", async (c, next) => {
    const host = c.req.header("host") ?? new URL(c.req.url).host;
    if (!isHostAllowed(host, allowedHosts)) {
      const p = problem(403, "host_not_allowed", "This Host is not served here. The operator lists allowed hostnames in WRACKLINE_ALLOWED_HOSTS.");
      return c.json(p.body, 403);
    }
    await next();
  });
  if (corsOrigins.length) app.use("*", cors({ origin: wildcardCors ? "*" : corsOrigins, allowMethods: ["GET", "POST", "OPTIONS"] }));
  // A-09: a browser POST from an origin the operator did not list is refused, even if it needs no preflight.
  app.use("*", async (c, next) => {
    const origin = c.req.header("origin");
    if (c.req.method === "POST" && origin && !wildcardCors && !corsOrigins.includes(origin)) {
      let same = false;
      try { same = new URL(origin).host === (c.req.header("host") ?? new URL(c.req.url).host); } catch { same = false; }
      if (!same) {
        const p = problem(403, "origin_not_allowed", "Cross-origin POSTs are accepted only from origins the operator lists in WRACKLINE_CORS_ORIGINS.");
        return c.json(p.body, 403);
      }
    }
    await next();
  });
  app.use("/v1/*", bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(problem(413, "payload_too_large", `Request body exceeds ${MAX_BODY_BYTES} bytes.`).body, 413) }));

  const byName = new Map<string, ToolDef>(TOOLS.map((t) => [t.name, t]));

  for (const r of ROUTES) {
    const tool = byName.get(r.tool);
    if (!tool) throw new Error(`route ${r.path} references unknown tool ${r.tool}`);
    const schema = z.object(tool.input).strict();

    app.on(r.method, r.path, async (c) => {
      c.set("route" as never, r.path as never);
      c.set("tool" as never, tool.name as never);
      if (tool.kind === "write") {
        if (!writeEnabled) {
          const p = problem(403, "writes_disabled", "Writes are disabled on this server. The operator can enable them with WRACKLINE_ENABLE_WRITE=1. Reads and prepare routes are unaffected.");
          return c.json(p.body, 403);
        }
        const rl = limiter(clientKey(c));
        if (!rl.ok) {
          c.header("Retry-After", String(rl.retryAfter));
          const p = problem(429, "rate_limited", `Too many write requests. Try again in ${rl.retryAfter}s.`);
          return c.json(p.body, 429);
        }
      }
      let input: unknown;
      if (r.method === "GET") {
        input = coerceQuery(c.req.query(), tool.input);
      } else {
        if (!isJsonContentType(c.req.header("content-type"))) { const p = problem(415, "unsupported_media_type", "Send Content-Type: application/json (optionally ; charset=utf-8)."); return c.json(p.body, 415); }
        try { input = await c.req.json(); } catch { const p = problem(400, "invalid_json", "The request body is not valid JSON."); return c.json(p.body, 400); }
      }
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        // Bounded: a small body with many bad elements must not produce a large response.
        const all = parsed.error.issues;
        const issues = all.slice(0, MAX_ISSUES).map((i) => ({ path: i.path.map(String).join(".").slice(0, 100), message: i.message.slice(0, 200) }));
        const p = problem(400, "invalid_input", "The input did not match the schema.", all.length > MAX_ISSUES ? { issues, issuesTruncated: all.length - MAX_ISSUES } : { issues });
        return c.json(p.body, 400);
      }
      // A-02: reads and prepares spend the client's budget, weighted by what the route can cost upstream.
      if (budget && tool.kind !== "write") {
        const cost = costs[tool.name] ?? 1;
        c.set("cost" as never, cost as never);
        const b = budget(clientKey(c), cost);
        if (!b.ok) {
          c.header("Retry-After", String(b.retryAfter));
          const p = problem(429, "rate_limited", `Read budget exhausted: this route costs ${cost} and you have ${b.remaining} of ${budget.capacity} left. Try again in ${b.retryAfter}s.`, { cost, retryAfter: b.retryAfter });
          return c.json(p.body, 429);
        }
      }
      const args = { ...(parsed.data as Record<string, unknown>) };
      let deadline = toolDeadlines[tool.name] ?? deadlineMs;
      if (tool.kind === "write" && typeof args.waitSeconds === "number") {
        // A-12: a write holds a connection for at most maxWaitSeconds; the client polls GET /v1/transaction after that.
        args.waitSeconds = Math.min(args.waitSeconds, maxWait);
        deadline += (args.waitSeconds as number) * 1000;
      }
      try {
        const { value: out, scope } = await runWithDeadline(deadline, c.req.raw.signal, (signal) => tool.run(clients, args, { ...toolCtx, signal }));
        c.set("rpcCalls" as never, scope.rpcCalls as never);
        if (tool.kind === "write") c.set("send" as never, sendAudit(out) as never);
        return c.json(toJson(out) as object);
      } catch (e) {
        c.set("rpcCalls" as never, ((e as { rpcCalls?: number })?.rpcCalls ?? 0) as never);
        // Never forward the raw message: viem's transport errors carry the RPC URL (and any API key in it), and revert
        // reasons are contract-written text. `detail` is SDK-authored; on-chain text goes under a labelled `untrusted`.
        const b = toolErrorBody(tool.name, e);
        c.set("errorCode" as never, b.error.code as never);
        c.set("upstream" as never, describeError(e).code as never);
        const status = statusOf(b.error.code);
        const p = status === 400
          ? problem(400, "invalid_input", b.error.message)
          : status === 504
            ? problem(504, "deadline_exceeded", `The request did not finish within ${Math.round(deadline / 1000)} s and was stopped. Narrow it (a shorter look-back, an explicit block range) or try again.`, { reason: b.error.code })
            : problem(502, "upstream_error", "A chain RPC call failed or returned something unexpected.", { reason: b.error.code, detail: b.error.message, ...(b.untrusted ? { untrusted: b.untrusted } : {}) });
        return c.json(p.body, status);
      }
    });
  }

  app.get("/healthz", (c) => {
    c.set("route" as never, "/healthz" as never);
    return c.json({ ok: true, service: "wrackline-api", network: "testnet", signs: false, holdsKeys: false, writes: writeEnabled ? "enabled (broadcasts caller-signed, allowlisted transactions only)" : "disabled" });
  });
  app.get("/v1/limits", (c) => { c.set("route" as never, "/v1/limits" as never); return c.json({ limits: LIMITS }); });
  app.notFound((c) => { const p = problem(404, "not_found", "No such route. GET /healthz and GET /v1/limits always exist; every route is listed in the package's openapi.json."); return c.json(p.body, 404); });
  app.onError((_e, c) => { const p = problem(500, "internal_error", "Unexpected error."); return c.json(p.body, 500); });
  return app;
}
