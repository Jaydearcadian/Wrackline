import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { createClients, type Clients, type ClientOptions, LIMITS } from "@wrackline/sdk";
import { TOOLS, type ToolDef, toJson } from "@wrackline/mcp";

/**
 * Read-only HTTP/REST API over the Wrackline SDK.
 *
 * What it will never do: sign, send, hold a key, accept a private key, or accept an RPC URL from a caller (that would
 * be a server-side request forgery vector, so RPC endpoints come from the operator's environment only).
 * "prepare" routes return UNSIGNED transactions as data.
 */
export interface AppOptions extends ClientOptions {
  /** Allowed CORS origins. Default: none (same-origin only). Use ["*"] only for a public read-only deployment. */
  corsOrigins?: string[];
  /** Inject clients (tests). */
  clients?: Clients;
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
  { method: "POST", path: "/v1/prepare/commit", tool: "wrackline_prepare_commit", summary: "Prepare unsigned approve + commit transactions" },
  { method: "POST", path: "/v1/prepare/reclaim", tool: "wrackline_prepare_reclaim", summary: "Prepare an unsigned reclaim" },
  { method: "POST", path: "/v1/prepare/claim", tool: "wrackline_prepare_claim", summary: "Prepare an unsigned claim of escrowed payout" },
  { method: "POST", path: "/v1/prepare/fund-watch", tool: "wrackline_prepare_fund_watch", summary: "Prepare an unsigned REACT deposit for a watch" },
  { method: "POST", path: "/v1/prepare/fund-gate", tool: "wrackline_prepare_fund_gate", summary: "Prepare an unsigned ETH deposit for a gate" },
];

const MAX_BODY_BYTES = 8 * 1024;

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

export function createApp(opts: AppOptions = {}): Hono {
  const clients = opts.clients ?? createClients(opts);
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

  app.get("/healthz", (c) => c.json({ ok: true, service: "wrackline-api", network: "testnet", signs: false, holdsKeys: false }));
  app.get("/v1/limits", (c) => c.json({ limits: LIMITS }));
  app.notFound((c) => { const p = problem(404, "not_found", "No such route. See /openapi.json."); return c.json(p.body, 404); });
  app.onError((_e, c) => { const p = problem(500, "internal_error", "Unexpected error."); return c.json(p.body, 500); });
  return app;
}
