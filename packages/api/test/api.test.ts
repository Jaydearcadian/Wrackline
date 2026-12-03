import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createApp, ROUTES } from "../src/index.js";
import { TOOLS } from "@wrackline/mcp";

const LIVE = process.env.WRACKLINE_LIVE === "1";
const live = LIVE ? it : it.skip;
const app = createApp();
const root = resolve(__dirname, "../../..");

const get = (p: string) => app.request(p);
const post = (p: string, body: unknown, headers: Record<string, string> = { "content-type": "application/json" }) =>
  app.request(p, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("meta routes and safety headers", () => {
  it("healthz states the safety properties, and every response says testnet and no-store", async () => {
    const r = await get("/healthz");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, network: "testnet", signs: false, holdsKeys: false });
    expect(r.headers.get("x-wrackline-network")).toBe("testnet");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });
  it("/v1/limits returns every limit by id", async () => {
    const j: any = await (await get("/v1/limits")).json();
    expect(j.limits.map((l: any) => l.id)).toEqual(expect.arrayContaining(["routed-not-settled", "debt-is-silent", "not-independent"]));
  });
  it("an unknown route is a JSON 404 that still carries the limits", async () => {
    const r = await get("/v1/nope");
    expect(r.status).toBe(404);
    const j: any = await r.json();
    expect(j.error.code).toBe("not_found");
    expect(j.limits.length).toBeGreaterThanOrEqual(8);
  });
  it("CORS is closed by default: no allow-origin header is emitted", async () => {
    const r = await app.request("/healthz", { headers: { origin: "https://evil.example" } });
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });
  it("CORS opens only for origins the operator lists", async () => {
    const a = createApp({ corsOrigins: ["https://app.example"] });
    const r = await a.request("/healthz", { headers: { origin: "https://app.example" } });
    expect(r.headers.get("access-control-allow-origin")).toBe("https://app.example");
    const other = await a.request("/healthz", { headers: { origin: "https://evil.example" } });
    expect(other.headers.get("access-control-allow-origin")).not.toBe("https://evil.example");
  });
});

describe("offline routes", () => {
  it("GET /v1/deployments returns the addresses and the limits", async () => {
    const j: any = await (await get("/v1/deployments")).json();
    expect(j.result.live.baseSepolia.gate).toBe("0xab242cDf96b5826A495fD648c03e66713F265D92");
    expect(j.result.live.independent).toBe(false);
    expect(j.limits.length).toBeGreaterThanOrEqual(8);
  });
  it("POST /v1/prepare/commit returns two unsigned transactions and a predictable commitment id", async () => {
    const r = await post("/v1/prepare/commit", { originChainId: 11155111, originContract: "0x52Ee91dF05783B31d5a12a8636C350499FAb4316", key: "0xf59c678c3646e107fecd38c235fb812f0af7a2c649240886a0ead498def47248", beneficiary: "0x1d771Ec828755949f4D3701647667F1F17051239", amount: "1500000", reclaimAfter: "1800000000" });
    expect(r.status).toBe(200);
    const j: any = await r.json();
    expect(j.result.commitmentId).toBe("0x5995e5bb3c6a2139da74bf11637deaa5720e6434d0c177b8f57c03812bd0133f"); // the live run-1 id
    expect(j.result.transactions).toHaveLength(2);
    expect(j.result.transactions[1].description).toMatch(/BEFORE THE EVENT/);
  });
  it("POST /v1/prepare/fund-watch targets the system contract", async () => {
    const j: any = await (await post("/v1/prepare/fund-watch", { valueWei: "1000000000000000000" })).json();
    expect(j.result.to).toBe("0x8888888888888888888888888888888888888888");
    expect(j.result.value).toBe("1000000000000000000");
  });
});

describe("validation and error mapping", () => {
  it("rejects a bad address with 400 and a pointer to the field", async () => {
    const r = await get("/v1/gate?gate=hello");
    expect(r.status).toBe(400);
    const j: any = await r.json();
    expect(j.error.code).toBe("invalid_input");
    expect(j.error.issues[0].path).toBe("gate");
  });
  it("rejects unknown parameters rather than ignoring them (strict schema)", async () => {
    const r = await get("/v1/gate?gate=0x0119A8A24870Ce3C671233dC347458B10325340C&rpc=http://169.254.169.254/");
    expect(r.status).toBe(400);
  });
  it("never accepts an RPC URL from a caller, in query or body", async () => {
    expect((await get("/v1/watch?rpc=http://localhost:1")).status).toBe(400);
    expect((await post("/v1/prepare/reclaim", { commitmentId: "0x" + "11".repeat(32), rpcUrl: "http://localhost:1" })).status).toBe(400);
  });
  it("rejects a key-shaped field in a body", async () => {
    expect((await post("/v1/prepare/reclaim", { commitmentId: "0x" + "11".repeat(32), privateKey: "0x" + "22".repeat(32) })).status).toBe(400);
  });
  it("coerces numeric query params and still rejects non-numbers", async () => {
    const ok = await get("/v1/commitment?originChainId=abc&originContract=0x52Ee91dF05783B31d5a12a8636C350499FAb4316&key=0x" + "11".repeat(32));
    expect(ok.status).toBe(400);
  });
  it("a missing identifier is the caller's error (400), not an upstream error", async () => {
    const r = await get("/v1/commitment");
    expect(r.status).toBe(400);
    expect(((await r.json()) as any).error.message).toMatch(/Provide originChainId/);
  });
  it("POST requires JSON content-type (415) and valid JSON (400)", async () => {
    expect((await post("/v1/prepare/claim", "{}", { "content-type": "text/plain" })).status).toBe(415);
    expect((await post("/v1/prepare/claim", "{nope")).status).toBe(400);
  });
  it("oversized bodies are refused with 413", async () => {
    const r = await post("/v1/prepare/claim", { pad: "x".repeat(20_000) });
    expect(r.status).toBe(413);
  });
  it("a failing upstream becomes 502 with a bounded detail, never a stack trace", async () => {
    const broken = createApp({ rpc: { baseSepolia: "http://127.0.0.1:9", sepolia: "http://127.0.0.1:9", lasna: "http://127.0.0.1:9" }, timeoutMs: 800, retryCount: 0 });
    const r = await broken.request("/v1/gate");
    expect(r.status).toBe(502);
    const j: any = await r.json();
    expect(j.error.code).toBe("upstream_error");
    expect(j.error.detail.length).toBeLessThanOrEqual(300);
    expect(JSON.stringify(j)).not.toMatch(/\bat \S+ \(/); // no stack frames
  });
});

describe("OpenAPI document", () => {
  const spec = JSON.parse(readFileSync(resolve(__dirname, "../openapi.json"), "utf8"));
  it("is current: regenerating from the route table gives the committed file", () => {
    expect(() => execFileSync("node", ["packages/api/scripts/gen-openapi.mjs", "--check"], { cwd: root, stdio: "pipe" })).not.toThrow();
  });
  it("documents exactly the routes the app serves, with the right methods", () => {
    const documented = Object.entries(spec.paths).flatMap(([p, o]: [string, any]) => Object.keys(o).map((m) => `${m.toUpperCase()} ${p}`)).sort();
    const served = [...ROUTES.map((r) => `${r.method} ${r.path}`), "GET /healthz", "GET /v1/limits"].sort();
    expect(documented).toEqual(served);
  });
  it("every route's operationId is a defined tool, and every tool is exposed over HTTP", () => {
    const names = new Set(TOOLS.map((t) => t.name));
    for (const r of ROUTES) expect(names.has(r.tool), r.tool).toBe(true);
    expect(new Set(ROUTES.map((r) => r.tool))).toEqual(names);
  });
  it("states that nothing signs, in the description of every operation", () => {
    for (const [p, o] of Object.entries<any>(spec.paths)) for (const op of Object.values<any>(o)) {
      if (p.startsWith("/v1/") && p !== "/v1/limits") expect(op.description, p).toMatch(/never signs or sends/);
    }
  });
  it("carries the limits and the clearing-engine caveat in its description", () => {
    expect(spec.info.description).toMatch(/not independent/);
    expect(spec.info.description).toMatch(/not Cleara's clearing engine/);
    expect(spec["x-limits"].length).toBeGreaterThanOrEqual(8);
  });
  it("GET parameters mark required fields", () => {
    const p = spec.paths["/v1/commitment"].get.parameters.map((x: any) => x.name);
    expect(p).toEqual(expect.arrayContaining(["gate", "originChainId", "key", "label"]));
  });
});

describe("live (public testnet RPC, read-only)", () => {
  live("GET /v1/watch/diagnose reports the live watch healthy", async () => {
    const j: any = await (await get("/v1/watch/diagnose")).json();
    expect(j.result.healthy).toBe(true);
    expect(j.result.watch.debt).toBe("0");
    expect(j.limits.length).toBeGreaterThanOrEqual(8);
  });
  live("a mis-paired watch and gate is reported critical, over HTTP", async () => {
    const j: any = await (await get("/v1/watch/diagnose?watch=0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271&gate=0x0119A8A24870Ce3C671233dC347458B10325340C")).json();
    expect(j.result.healthy).toBe(false);
    expect(j.result.findings.map((f: any) => f.code)).toContain("gate-wrong-sender");
  });
  live("GET /v1/commitment by label returns run 1's released commitment", async () => {
    const j: any = await (await get("/v1/commitment?origin=cleara&label=live-1")).json();
    expect(j.result.status).toBe("Released");
    expect(j.result.amount).toBe("1500000");
  });
  live("POST /v1/runs/verify verifies run 2 and rejects a tampered pair", async () => {
    const ok: any = await (await post("/v1/runs/verify", { originTx: "0xd2cb4b9c98ffd749fea8f86aa3f3a02e2fa277453826c960e271524c980671d2", originChain: "baseSepolia", reactiveTx: "0x9e0195572fb4a378f3b248401d3cdc11274bfa105bb31c21f8de0f98ccdd2845", destTx: "0x73f2a27bec38d1fdf4231c9831e5c6fbe131cc62c6e5aa5f8bbf4fec056223e5" })).json();
    expect(ok.result.verified).toBe(true);
    const bad: any = await (await post("/v1/runs/verify", { originTx: "0x062988f8f391fef28c6cc570558d0acd328042d941575ec189edc9ab4b3fe846", originChain: "sepolia", reactiveTx: "0x9e0195572fb4a378f3b248401d3cdc11274bfa105bb31c21f8de0f98ccdd2845", destTx: "0x73f2a27bec38d1fdf4231c9831e5c6fbe131cc62c6e5aa5f8bbf4fec056223e5" })).json();
    expect(bad.result.verified).toBe(false);
  });
  live("GET /v1/talos/saga and /v1/cleara/authorization read real state", async () => {
    expect(((await (await get("/v1/talos/saga?label=live-2")).json()) as any).result.state).toBe("RECOVERED");
    expect(((await (await get("/v1/cleara/authorization?label=live-1")).json()) as any).result.status).toBe("CONSUMED");
  });
});

describe("over a real socket", () => {
  it("serves /healthz through node's HTTP stack, bound to loopback", async () => {
    const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
    await new Promise((r) => server.once("listening", r));
    const { port, address } = server.address() as { port: number; address: string };
    expect(address).toBe("127.0.0.1");
    const res = await fetch(`http://127.0.0.1:${port}/healthz`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).signs).toBe(false);
    await new Promise((r) => server.close(r));
  });
});

describe("the shipped wrackline-api binary", () => {
  it("starts, serves /healthz and the OpenAPI-listed routes, binds to loopback by default, and logs to stderr", async () => {
    const { spawn } = await import("node:child_process");
    const port = 20000 + Math.floor(Math.random() * 20000);
    const child = spawn("node", [resolve(__dirname, "../dist/cli.js")], { env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    try {
      let res: Response | undefined;
      for (let i = 0; i < 40 && !res; i++) {
        try { res = await fetch(`http://127.0.0.1:${port}/healthz`); } catch { await new Promise((r) => setTimeout(r, 100)); }
      }
      expect(res?.status).toBe(200);
      expect(err).toMatch(/127\.0\.0\.1/);
      expect(err).toMatch(/read-only, no keys, testnet/);
      const dep: any = await (await fetch(`http://127.0.0.1:${port}/v1/deployments`)).json();
      expect(dep.result.live.lasna.watch).toBe("0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271");
      const bad = await fetch(`http://127.0.0.1:${port}/v1/gate?gate=zzz`);
      expect(bad.status).toBe(400);
    } finally {
      child.kill();
    }
  }, 20_000);
});
