/**
 * A-02, A-09, A-12, A-13, A-15, A-18 (docs/audit/mcp-api.md). Offline: chains are stubs or a local mock RPC.
 */
import { describe, expect, it } from "vitest";
import { createServer, request as httpRequest, type Server } from "node:http";
import { connect } from "node:net";
import { type AddressInfo } from "node:net";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { DEPLOYMENTS, prepareReclaim, type Clients, type Hex } from "@wrackline/sdk";
import type { LogEntry } from "@wrackline/mcp";
import { createApp, isHostAllowed, makeBudget, parseHostHeader, startServer } from "../src/index.js";

const json = { "content-type": "application/json" };
const dead = { sepolia: "http://127.0.0.1:9", baseSepolia: "http://127.0.0.1:9", lasna: "http://127.0.0.1:9" };

/** A JSON-RPC server that answers eth_chainId and stalls (or errors) on everything else, counting calls. */
async function mockRpc(behaviour: "stall" | "error" = "stall"): Promise<{ url: string; calls: () => number; close: () => Promise<void> }> {
  let calls = 0;
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      calls++;
      const msg = JSON.parse(body || "{}");
      const answer = (result: unknown) => res.end(JSON.stringify(Array.isArray(msg) ? msg.map((m: { id: number }) => ({ jsonrpc: "2.0", id: m.id, result })) : { jsonrpc: "2.0", id: msg.id, result }));
      if (!Array.isArray(msg) && msg.method === "eth_chainId") return answer("0x14a34");
      if (behaviour === "error") { res.statusCode = 429; return res.end("rate limited, key=SECRETKEY"); }
      setTimeout(() => answer("0x1"), 30_000).unref();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/v2/SECRETKEY`, calls: () => calls, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

describe("A-02: reads spend a per-client, cost-weighted budget", () => {
  it("the bucket refills over time and says when to come back", () => {
    const take = makeBudget(10, 2);
    expect(take("a", 8, 0).ok).toBe(true);
    const r = take("a", 5, 0);
    expect(r).toMatchObject({ ok: false, remaining: 2, retryAfter: 2 });
    expect(take("a", 5, 1_500).ok).toBe(true); // 2 + 3 refilled
    expect(take("b", 10, 0).ok).toBe(true); // clients are independent
  });
  it("heavy routes cost more: a monitor sweep exhausts a small budget that cheap reads do not, with 429 and Retry-After", async () => {
    const app = createApp({ rpc: dead, timeoutMs: 200, retryCount: 0, readBudget: { capacity: 25, refillPerSecond: 0.01 } });
    for (let i = 0; i < 10; i++) expect((await app.request("/v1/deployments")).status).toBe(200);
    expect((await app.request("/v1/monitor")).status).toBe(200); // costs 10: 15 left
    const r = await app.request("/v1/monitor");
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    const j: any = await r.json();
    expect(j.error).toMatchObject({ code: "rate_limited", cost: 10 });
    expect(j.error.message).toMatch(/costs 10/);
    // A cheap read still fits.
    expect((await app.request("/v1/deployments")).status).toBe(200);
  });
  it("costs are configurable, the budget can be turned off, and a capacity below the largest cost is refused", async () => {
    const app = createApp({ readBudget: { capacity: 30, refillPerSecond: 0.01, costs: { wrackline_get_deployments: 30 } } });
    expect((await app.request("/v1/deployments")).status).toBe(200);
    expect((await app.request("/v1/deployments")).status).toBe(429);
    const off = createApp({ readBudget: false });
    for (let i = 0; i < 200; i++) expect((await off.request("/v1/deployments")).status).toBe(200);
    expect(() => createApp({ readBudget: { capacity: 5 } })).toThrow(/below the largest route cost/);
  });
  it("invalid requests are refused before they are charged", async () => {
    const app = createApp({ readBudget: { capacity: 25, refillPerSecond: 0.01 } });
    for (let i = 0; i < 50; i++) expect((await app.request("/v1/watch?watch=nope")).status).toBe(400);
    expect((await app.request("/v1/deployments")).status).toBe(200);
  });
});

describe("A-09: Host allowlist and cross-origin POSTs", () => {
  it("parses and matches Host headers", () => {
    expect(parseHostHeader("[::1]:8787")).toEqual({ hostname: "[::1]", port: "8787" });
    expect(parseHostHeader("Example.COM")).toEqual({ hostname: "example.com", port: undefined });
    expect(parseHostHeader("a@b")).toBeNull();
    expect(isHostAllowed("127.0.0.1:8787", ["127.0.0.1"])).toBe(true);
    expect(isHostAllowed("api.example:443", ["api.example:8443"])).toBe(false);
    expect(isHostAllowed(undefined, ["localhost"])).toBe(false);
    expect(isHostAllowed("anything", "*")).toBe(true);
  });
  it("by default only loopback hostnames are served: a DNS-rebinding Host gets 403", async () => {
    const app = createApp();
    expect((await app.request("http://127.0.0.1:8787/healthz")).status).toBe(200);
    expect((await app.request("http://localhost:8787/healthz")).status).toBe(200);
    expect((await app.request("http://[::1]:8787/healthz")).status).toBe(200);
    const r = await app.request("http://attacker.example:8787/v1/deployments");
    expect(r.status).toBe(403);
    expect(((await r.json()) as any).error.code).toBe("host_not_allowed");
  });
  it("the allowlist is configurable", async () => {
    const app = createApp({ allowedHosts: ["api.wrackline.example"] });
    expect((await app.request("http://api.wrackline.example/healthz")).status).toBe(200);
    expect((await app.request("http://localhost/healthz")).status).toBe(403);
    expect((await createApp({ allowedHosts: "*" }).request("http://whatever.example/healthz")).status).toBe(200);
  });
  it("a POST carrying an Origin that is not listed (and not same-origin) is refused, even without a preflight", async () => {
    const app = createApp({ corsOrigins: ["https://app.example"] });
    const body = JSON.stringify({ obligations: [{ debtor: "0x" + "11".repeat(20), creditor: "0x" + "22".repeat(20), amount: "1" }] });
    const evil = await app.request("/v1/clearing/preview", { method: "POST", headers: { ...json, origin: "https://evil.example" }, body });
    expect(evil.status).toBe(403);
    expect(((await evil.json()) as any).error.code).toBe("origin_not_allowed");
    expect((await app.request("/v1/clearing/preview", { method: "POST", headers: { ...json, origin: "https://app.example" }, body })).status).toBe(200);
    expect((await app.request("http://localhost/v1/clearing/preview", { method: "POST", headers: { ...json, origin: "http://localhost" }, body })).status).toBe(200);
    expect((await app.request("/v1/clearing/preview", { method: "POST", headers: json, body })).status).toBe(200); // no Origin: not a browser
  });
});

describe("A-15: CORS * with writes on", () => {
  it("is refused at startup, unless explicitly overridden (then it logs a warning)", () => {
    expect(() => createApp({ enableWrite: true, corsOrigins: ["*"] })).toThrow(/Refusing to start/);
    const logs: LogEntry[] = [];
    expect(() => createApp({ enableWrite: true, corsOrigins: ["*"], allowWildcardCorsWithWrites: true, logger: (e) => logs.push(e) })).not.toThrow();
    expect(logs.some((l) => l.level === "warn" && l.event === "config")).toBe(true);
    expect(() => createApp({ enableWrite: false, corsOrigins: ["*"] })).not.toThrow();
    expect(() => createApp({ enableWrite: true, corsOrigins: ["https://app.example"] })).not.toThrow();
  });
});

describe("A-12: per-request deadlines reach the RPC calls; server timeouts are tight", () => {
  it("a read that outlives the deadline is 504 deadline_exceeded, and its RPC loop stops", async () => {
    const rpc = await mockRpc("stall");
    try {
      const app = createApp({ rpc: { sepolia: rpc.url, baseSepolia: rpc.url, lasna: rpc.url }, requestTimeoutMs: 300, retryCount: 0, timeoutMs: 20_000, readBudget: false });
      const t0 = Date.now();
      const r = await app.request("/v1/receipts?lookbackSeconds=86400");
      expect(Date.now() - t0).toBeLessThan(5_000);
      expect(r.status).toBe(504);
      const j: any = await r.json();
      expect(j.error.code).toBe("deadline_exceeded");
      const after = rpc.calls();
      await new Promise((res) => setTimeout(res, 500));
      expect(rpc.calls()).toBe(after); // nothing keeps querying after the response
    } finally {
      await rpc.close();
    }
  });
  it("startServer applies headersTimeout, requestTimeout, keepAliveTimeout, maxHeaderSize and maxConnections", async () => {
    const s = startServer({ port: 0, readBudget: false, maxConnections: 7 });
    await new Promise((r) => s.server.once("listening", r));
    try {
      expect(s.server.headersTimeout).toBe(10_000);
      expect(s.server.requestTimeout).toBe(30_000);
      expect(s.server.keepAliveTimeout).toBe(5_000);
      expect(s.server.maxConnections).toBe(7);
      const port = (s.server.address() as AddressInfo).port;
      // A header block over 16 KiB is refused by Node (431) before the app runs.
      const status = await new Promise<number>((resolve) => {
        const req = httpRequest({ host: "127.0.0.1", port, path: "/healthz", headers: { "x-big": "a".repeat(20_000) } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
        req.on("error", () => resolve(-1));
        req.end();
      });
      expect([431, -1]).toContain(status);
      expect((await fetch(`http://127.0.0.1:${port}/healthz`)).status).toBe(200);
    } finally {
      await s.close(1_000);
    }
  });
  it("a slow client that never finishes its headers is cut off by headersTimeout", async () => {
    const s = startServer({ port: 0, readBudget: false, headersTimeoutMs: 300, nodeRequestTimeoutMs: 400 });
    await new Promise((r) => s.server.once("listening", r));
    try {
      const port = (s.server.address() as AddressInfo).port;
      const closedAfter = await new Promise<number>((resolve) => {
        const t0 = Date.now();
        const sock = connect(port, "127.0.0.1", () => sock.write("GET /healthz HTTP/1.1\r\nHost: 127.0.0.1\r\n"));
        sock.on("data", () => undefined);
        sock.on("close", () => resolve(Date.now() - t0));
      });
      expect(closedAfter).toBeLessThan(5_000);
    } finally {
      await s.close(1_000);
    }
  });
  it("a send waits at most maxWaitSeconds (waitSeconds is clamped)", async () => {
    const acct = privateKeyToAccount(generatePrivateKey());
    const raw = await acct.signTransaction({ type: "eip1559", chainId: 84532, nonce: 0, to: DEPLOYMENTS.live.baseSepolia.gate, data: prepareReclaim(DEPLOYMENTS.live.baseSepolia.gate, ("0x" + "11".repeat(32)) as Hex).data, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, gas: 100_000n });
    const notFound = () => { throw Object.assign(new Error("nf"), { name: "TransactionReceiptNotFoundError" }); };
    const stub = { request: async () => (await import("viem")).keccak256(raw), getTransactionReceipt: async () => notFound(), getTransaction: async () => ({}) };
    const app = createApp({ enableWrite: true, maxWaitSeconds: 1, clients: { sepolia: stub, baseSepolia: stub, lasna: stub } as unknown as Clients });
    const t0 = Date.now();
    const r = await app.request("/v1/transactions/send", { method: "POST", headers: json, body: JSON.stringify({ signedTransaction: raw, waitSeconds: 60 }) });
    expect(r.status).toBe(200);
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(((await r.json()) as any).result.status.status).toBe("pending");
  });
});

describe("A-13: prepare routes say when a target is not a known deployment", () => {
  const commit = { originChainId: 11155111, originContract: "0x52Ee91dF05783B31d5a12a8636C350499FAb4316", key: "0x" + "11".repeat(32), sponsor: "0x1d771Ec828755949f4D3701647667F1F17051239", beneficiary: "0x1d771Ec828755949f4D3701647667F1F17051239", amount: "1", reclaimAfter: "1800000000" };
  it("the live gate is known; an attacker's gate gets target.known=false and a WARNING first, for both steps", async () => {
    const app = createApp();
    const ok: any = await (await app.request("/v1/prepare/commit", { method: "POST", headers: json, body: JSON.stringify(commit) })).json();
    expect(ok.result.transactions.map((t: any) => t.target.known)).toEqual([true, true]);
    expect(ok.result.transactions[0].target.spender).toMatchObject({ known: true });
    const bad: any = await (await app.request("/v1/prepare/commit", { method: "POST", headers: json, body: JSON.stringify({ ...commit, gate: "0x" + "ba".repeat(20) }) })).json();
    const [approve, c] = bad.result.transactions;
    expect(approve.target).toMatchObject({ known: true, spender: { known: false } });
    expect(approve.description).toMatch(/^WARNING: this approves/);
    expect(c.target.known).toBe(false);
    expect(c.description).toMatch(/^WARNING: 0x[bB][aA]/);
  });
  it("targetPolicy 'refuse' turns an unknown target into a 400; extraTargets makes an operator's own contract known", async () => {
    const strict = createApp({ targetPolicy: "refuse" });
    const r = await strict.request("/v1/prepare/reclaim", { method: "POST", headers: json, body: JSON.stringify({ gate: "0x" + "ba".repeat(20), commitmentId: "0x" + "11".repeat(32) }) });
    expect(r.status).toBe(400);
    expect(((await r.json()) as any).error.message).toMatch(/not a known Wrackline deployment/);
    const mine = createApp({ targetPolicy: "refuse", extraTargets: [{ chain: "baseSepolia", address: ("0x" + "ba".repeat(20)) as `0x${string}`, label: "my gate" }] });
    const j: any = await (await mine.request("/v1/prepare/reclaim", { method: "POST", headers: json, body: JSON.stringify({ gate: "0x" + "ba".repeat(20), commitmentId: "0x" + "11".repeat(32) }) })).json();
    expect(j.result.target).toMatchObject({ known: true, label: "my gate" });
  });
});

describe("A-18: one structured, secret-free log line per request", () => {
  it("logs route, tool, status, latency, a hashed client and the RPC count; never the URL, query, body or key", async () => {
    const rpc = await mockRpc("error");
    const logs: LogEntry[] = [];
    try {
      const app = createApp({ rpc: { sepolia: rpc.url, baseSepolia: rpc.url, lasna: rpc.url }, retryCount: 0, timeoutMs: 2_000, logger: (e) => logs.push(e), logSalt: "s" });
      await app.request("/v1/watch?watch=0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271");
      await app.request("/v1/clearing/preview", { method: "POST", headers: json, body: JSON.stringify({ obligations: [{ debtor: "0x" + "11".repeat(20), creditor: "0x" + "22".repeat(20), amount: "123456789" }] }) });
      await app.request("/v1/nope?privateKey=0xabc");
    } finally {
      await rpc.close();
    }
    const [read, post, nf] = logs.filter((l) => l.event === "request");
    expect(read).toMatchObject({ level: "error", method: "GET", route: "/v1/watch", tool: "wrackline_get_watch_state", status: 502, errorCode: "upstream_http" });
    expect(read!.rpcCalls).toBeGreaterThan(0);
    expect(read!.client).toMatch(/^[0-9a-f]{16}$/);
    expect(post).toMatchObject({ route: "/v1/clearing/preview", status: 200, rpcCalls: 0, cost: 1 });
    expect(nf).toMatchObject({ route: "unmatched", status: 404, path: "/v1/nope" });
    const text = JSON.stringify(logs);
    for (const secret of ["SECRETKEY", "127.0.0.1:", "privateKey", "123456789", "0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271"]) expect(text).not.toContain(secret);
  });
  it("a broadcast is logged with hash, chain, sender, target and selector, never the raw bytes", async () => {
    const acct = privateKeyToAccount(generatePrivateKey());
    const gate = DEPLOYMENTS.live.baseSepolia.gate;
    const raw = await acct.signTransaction({ type: "eip1559", chainId: 84532, nonce: 0, to: gate, data: prepareReclaim(gate, ("0x" + "11".repeat(32)) as Hex).data, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n, gas: 100_000n });
    const { keccak256 } = await import("viem");
    const stub = { request: async () => keccak256(raw), getTransactionReceipt: async () => ({ status: "success", blockNumber: 1n, gasUsed: 1n }) };
    const logs: LogEntry[] = [];
    const app = createApp({ enableWrite: true, logger: (e) => logs.push(e), clients: { sepolia: stub, baseSepolia: stub, lasna: stub } as unknown as Clients });
    expect((await app.request("/v1/transactions/send", { method: "POST", headers: json, body: JSON.stringify({ signedTransaction: raw }) })).status).toBe(200);
    const entry = logs.find((l) => l.event === "request")!;
    expect(entry.send).toMatchObject({ hash: keccak256(raw), chain: "baseSepolia", from: acct.address, to: gate, selector: expect.stringMatching(/^0x[0-9a-f]{8}$/), outcome: "submitted", status: "success" });
    expect(JSON.stringify(logs)).not.toContain(raw.slice(2, 60));
  });
});

describe("A-12: a client that disconnects cancels its request's RPC work", () => {
  it("over a real socket, the log walk stops when the caller goes away", async () => {
    let calls = 0;
    const rpc = createServer((req, res) => {
      let b = "";
      req.on("data", (d) => (b += d));
      req.on("end", () => {
        calls++;
        const m = JSON.parse(b);
        const result = m.method === "eth_chainId" ? "0x14a34" : m.method === "eth_blockNumber" ? "0x1000000" : [];
        setTimeout(() => res.end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result })), m.method === "eth_getLogs" ? 100 : 0);
      });
    });
    await new Promise<void>((r) => rpc.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(rpc.address() as AddressInfo).port}`;
    const s = startServer({ port: 0, rpc: { sepolia: url, baseSepolia: url, lasna: url }, retryCount: 0, readBudget: false });
    await new Promise((r) => s.server.once("listening", r));
    try {
      const ctl = new AbortController();
      const p = fetch(`http://127.0.0.1:${(s.server.address() as AddressInfo).port}/v1/receipts?lookbackSeconds=86400`, { signal: ctl.signal }).catch((e) => e.name);
      await new Promise((r) => setTimeout(r, 600));
      ctl.abort();
      expect(await p).toBe("AbortError");
      const atAbort = calls;
      expect(atAbort).toBeGreaterThan(2);
      await new Promise((r) => setTimeout(r, 800));
      expect(calls).toBeLessThanOrEqual(atAbort + 1); // at most the one already in flight
    } finally {
      await s.close(500);
      rpc.closeAllConnections();
      await new Promise((r) => rpc.close(r));
    }
  });
});
