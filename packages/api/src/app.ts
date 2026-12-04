import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { createClients, type Clients, type ClientOptions, LIMITS } from "@wrackline/sdk";
import { TOOLS, type ToolDef, toJson } from "@wrackline/mcp";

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
export interface AppOptions extends ClientOptions {
  /** Allowed CORS origins. Default: none (same-origin only). Use ["*"] only for a deployment with writes off. */
  corsOrigins?: string[];
  /** Inject clients (tests). */
  clients?: Clients;
  /** Enable the write route. Default: WRACKLINE_ENABLE_WRITE=1, else off. */
  enableWrite?: boolean;
  /** Writes allowed per client per minute. Default 10. */
  writesPerMinute?: number;
  /** Trust X-Forwarded-For for the rate-limit key. Only set this behind a proxy you control. */
  trustProxy?: boolean;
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
  { method: "GET", path: "/v1/talos/saga", tool: "talos_get_saga", summary: "Read a Talos saga (recoverability slice)" },
  { method: "GET", path: "/v1/cleara/authorization", tool: "cleara_get_authorization", summary: "Read a Cleara settlement authorization (settlement slice only)" },
  { method: "POST", path: "/v1/transactions/simulate", tool: "wrackline_simulate_transaction", summary: "Simulate a transaction before anyone signs it (decoded revert, gas, nonce)" },
  { method: "GET", path: "/v1/transaction", tool: "wrackline_get_transaction", summary: "Status of a transaction: success, reverted, pending or not-found" },
  { method: "POST", path: "/v1/transactions/send", tool: "wrackline_send_signed_transaction", summary: "WRITE: broadcast a transaction you already signed (off unless the operator enables it)" },
  { method: "GET", path: "/v1/monitor", tool: "wrackline_monitor", summary: "Health of every component at once (the monitoring board's data)" },
  { method: "GET", path: "/v1/breaker/diagnose", tool: "breaker_diagnose", summary: "Diagnose a circuit breaker (decision or detection) and its receivers" },
  { method: "GET", path: "/v1/breaker/scope", tool: "breaker_get_scope", summary: "Is a scope frozen, by whom, and is an unfreeze pending" },
  { method: "GET", path: "/v1/breaker/vault", tool: "breaker_get_vault", summary: "Read a guarded vault" },
  { method: "POST", path: "/v1/breaker/prepare/trip", tool: "breaker_prepare_trip", summary: "Prepare an unsigned breaker trip (no remote undo)" },
  { method: "POST", path: "/v1/breaker/prepare/unfreeze", tool: "breaker_prepare_unfreeze", summary: "Prepare an unsigned local unfreeze step" },
  { method: "POST", path: "/v1/breaker/prepare/rearm", tool: "breaker_prepare_rearm", summary: "Prepare an unsigned detector re-arm" },
  { method: "GET", path: "/v1/clearing/diagnose", tool: "clearing_diagnose", summary: "Diagnose the clearing engine and its bindings" },
  { method: "GET", path: "/v1/clearing/epoch", tool: "clearing_get_epoch", summary: "Read a clearing epoch: obligations, expected netting, engine progress, settlement" },
  { method: "POST", path: "/v1/clearing/preview", tool: "clearing_preview", summary: "Preview multilateral netting for supplied obligations (offline)" },
  { method: "POST", path: "/v1/clearing/prepare/register", tool: "clearing_prepare_register", summary: "Prepare an unsigned obligation registration (sender is the debtor)" },
  { method: "POST", path: "/v1/clearing/prepare/close", tool: "clearing_prepare_close", summary: "Prepare an unsigned epoch close" },
  { method: "POST", path: "/v1/clearing/prepare/deposit", tool: "clearing_prepare_deposit", summary: "Prepare unsigned settlement deposit or withdrawal" },
  { method: "POST", path: "/v1/clearing/prepare/cover-shortfall", tool: "clearing_prepare_cover_shortfall", summary: "Prepare an unsigned shortfall cover" },
  { method: "POST", path: "/v1/prepare/commit", tool: "wrackline_prepare_commit", summary: "Prepare unsigned approve + commit transactions" },
  { method: "POST", path: "/v1/prepare/reclaim", tool: "wrackline_prepare_reclaim", summary: "Prepare an unsigned reclaim" },
  { method: "POST", path: "/v1/prepare/claim", tool: "wrackline_prepare_claim", summary: "Prepare an unsigned claim of escrowed payout" },
  { method: "POST", path: "/v1/prepare/fund-watch", tool: "wrackline_prepare_fund_watch", summary: "Prepare an unsigned REACT deposit for a watch" },
  { method: "POST", path: "/v1/prepare/fund-gate", tool: "wrackline_prepare_fund_gate", summary: "Prepare an unsigned ETH deposit for a gate" },
];

const MAX_BODY_BYTES = 20 * 1024;

/** Query strings are all strings. Coerce only the shapes the tool schemas ask for. */
function coerceQuery(raw: Record<string, string>, shape: z.ZodRawShape): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const field = shape[k];
    if (!field) { out[k] = v; continue; } // unknown keys are rejected by the strict schema below
    let inner: z.ZodTypeAny = field as z.ZodTypeAny;
    while (inner instanceof z.ZodOptional || inner instanceof z.ZodNullable || inner instanceof z.ZodDefault) inner = inner._def.innerType;
    if (inner instanceof z.ZodNumber) out[k] = v === "" ? v : Number(v);
    else if (inner instanceof z.ZodBoolean) out[k] = v === "true" ? true : v === "false" ? false : v;
    else out[k] = v;
  }
  return out;
}

function problem(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return { status, body: { error: { code, message, ...extra }, limits: LIMITS.map((l) => l.text) } };
}

/** A small fixed-window limiter. In memory, per process. Enough to stop a loop, not a substitute for a real gateway. */
function makeLimiter(perMinute: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string, now = Date.now()): { ok: boolean; retryAfter: number } => {
    const h = hits.get(key);
    if (!h || now >= h.reset) { hits.set(key, { n: 1, reset: now + 60_000 }); return { ok: true, retryAfter: 0 }; }
    if (h.n >= perMinute) return { ok: false, retryAfter: Math.ceil((h.reset - now) / 1000) };
    h.n++;
    if (hits.size > 5_000) for (const [k, v] of hits) if (now >= v.reset) hits.delete(k);
    return { ok: true, retryAfter: 0 };
  };
}

export function createApp(opts: AppOptions = {}): Hono {
  const clients = opts.clients ?? createClients(opts);
  const writeEnabled = opts.enableWrite ?? process.env.WRACKLINE_ENABLE_WRITE === "1";
  const limiter = makeLimiter(opts.writesPerMinute ?? 10);
  const app = new Hono();

  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", "no-store");
    c.header("X-Wrackline-Network", "testnet");
  });
  if (opts.corsOrigins?.length) app.use("*", cors({ origin: opts.corsOrigins.includes("*") ? "*" : opts.corsOrigins, allowMethods: ["GET", "POST", "OPTIONS"] }));
  app.use("/v1/*", bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(problem(413, "payload_too_large", `Request body exceeds ${MAX_BODY_BYTES} bytes.`).body, 413) }));

  const byName = new Map<string, ToolDef>(TOOLS.map((t) => [t.name, t]));

  for (const r of ROUTES) {
    const tool = byName.get(r.tool);
    if (!tool) throw new Error(`route ${r.path} references unknown tool ${r.tool}`);
    const schema = z.object(tool.input).strict();

    app.on(r.method, r.path, async (c) => {
      if (tool.kind === "write") {
        if (!writeEnabled) {
          const p = problem(403, "writes_disabled", "Writes are disabled on this server. The operator can enable them with WRACKLINE_ENABLE_WRITE=1. Reads and prepare routes are unaffected.");
          return c.json(p.body, 403);
        }
        const fwd = opts.trustProxy ? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() : undefined;
        const remote = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress;
        const rl = limiter(fwd ?? remote ?? "unknown");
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
        const ct = c.req.header("content-type") ?? "";
        if (!ct.includes("application/json")) { const p = problem(415, "unsupported_media_type", "Send Content-Type: application/json."); return c.json(p.body, 415); }
        try { input = await c.req.json(); } catch { const p = problem(400, "invalid_json", "The request body is not valid JSON."); return c.json(p.body, 400); }
      }
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        const p = problem(400, "invalid_input", "The input did not match the schema.", { issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
        return c.json(p.body, 400);
      }
      try {
        const out = await tool.run(clients, parsed.data);
        return c.json(toJson(out) as object);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // Input-shaped failures raised by tools ("Provide ...") are the caller's, everything else is upstream.
        const callerError = /^Provide /.test(msg);
        const p = callerError ? problem(400, "invalid_input", msg) : problem(502, "upstream_error", "A chain RPC call failed or returned something unexpected.", { detail: msg.slice(0, 300) });
        return c.json(p.body, p.status as 400 | 502);
      }
    });
  }

  app.get("/healthz", (c) => c.json({ ok: true, service: "wrackline-api", network: "testnet", signs: false, holdsKeys: false, writes: writeEnabled ? "enabled (broadcasts caller-signed, allowlisted transactions only)" : "disabled" }));
  app.get("/v1/limits", (c) => c.json({ limits: LIMITS }));
  app.notFound((c) => { const p = problem(404, "not_found", "No such route. See /openapi.json."); return c.json(p.body, 404); });
  app.onError((_e, c) => { const p = problem(500, "internal_error", "Unexpected error."); return c.json(p.body, 500); });
  return app;
}
