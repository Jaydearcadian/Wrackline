/**
 * MCP side of A-12 (deadlines), A-13 (target checks), A-18 (logging) and S-26 (custom deployments). Offline.
 */
import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { DEPLOYMENTS, WracklineError, defineDeployment, type Address } from "@wrackline/sdk";
import {
  TOOLS, createScopedClients, createWracklineServer, jsonLineLogger, loadDeploymentFile, parseExtraTargets, runWithDeadline, toolContextFromEnv,
  type LogEntry, type ServerOptions,
} from "../src/index.js";

async function connect(opts: ServerOptions) {
  const server = createWracklineServer(opts);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}
const body = (r: any) => JSON.parse(r.content[0].text);
const addr = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;

describe("A-12: a tool call has a deadline that reaches its RPC calls", () => {
  it("runWithDeadline rejects with DEADLINE_EXCEEDED and counts the calls made in scope", async () => {
    let calls = 0;
    const err = await runWithDeadline(50, undefined, async () => { calls++; await new Promise((r) => setTimeout(r, 1_000)); }).catch((e) => e);
    expect(err).toBeInstanceOf(WracklineError);
    expect(err.code).toBe("DEADLINE_EXCEEDED");
    expect(calls).toBe(1);
    const parent = new AbortController();
    parent.abort();
    await expect(runWithDeadline(10_000, parent.signal, async () => 1)).rejects.toMatchObject({ code: "ABORTED" });
  });

  it("a tool against a stalling RPC returns deadline_exceeded quickly, and later RPC calls are not made", async () => {
    let calls = 0;
    const rpc = createServer((req, res) => {
      let b = "";
      req.on("data", (d) => (b += d));
      req.on("end", () => {
        calls++;
        const m = JSON.parse(b);
        if (m.method === "eth_chainId") return res.end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: "0x14a34" }));
        setTimeout(() => res.end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: "0x1" })), 30_000).unref();
      });
    });
    await new Promise<void>((r) => rpc.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(rpc.address() as AddressInfo).port}`;
    try {
      const logs: LogEntry[] = [];
      const client = await connect({ rpc: { sepolia: url, baseSepolia: url, lasna: url }, retryCount: 0, toolTimeoutMs: 300, logger: (e) => logs.push(e) });
      const t0 = Date.now();
      const r: any = await client.callTool({ name: "wrackline_find_receipts", arguments: { lookbackSeconds: 86_400 } });
      expect(Date.now() - t0).toBeLessThan(5_000);
      expect(r.isError).toBe(true);
      expect(body(r).error.code).toBe("deadline_exceeded");
      const after = calls;
      await new Promise((res) => setTimeout(res, 400));
      expect(calls).toBe(after);
      expect(logs.find((l) => l.event === "tool_call")).toMatchObject({ tool: "wrackline_find_receipts", outcome: "error", errorCode: "deadline_exceeded" });
      expect(JSON.stringify(logs)).not.toContain(url);
      await client.close();
    } finally {
      rpc.closeAllConnections();
      await new Promise((r) => rpc.close(r));
    }
  });

  it("scoped clients count RPC requests per call", async () => {
    const clients = createScopedClients({ rpc: { sepolia: "http://127.0.0.1:9", baseSepolia: "http://127.0.0.1:9", lasna: "http://127.0.0.1:9" }, retryCount: 0, timeoutMs: 200 });
    const err = await runWithDeadline(5_000, undefined, () => clients.lasna.getBlockNumber()).catch((e) => e);
    expect(err.rpcCalls).toBeGreaterThanOrEqual(1);
  });
});

describe("A-13: prepare tools label targets that are not known deployments", () => {
  it("warn (default): target.known=false and the WARNING comes first; refuse: an invalid_input error", async () => {
    const warn = await connect({});
    const ok = body(await warn.callTool({ name: "wrackline_prepare_claim", arguments: {} }));
    expect(ok.result.target).toMatchObject({ known: true, relayAllowed: true });
    const bad = body(await warn.callTool({ name: "wrackline_prepare_claim", arguments: { gate: addr(0xbad) } }));
    expect(bad.result.target.known).toBe(false);
    expect(bad.result.description).toMatch(/^WARNING: /);
    const refuse = await connect({ targetPolicy: "refuse" });
    const r: any = await refuse.callTool({ name: "wrackline_prepare_claim", arguments: { gate: addr(0xbad) } });
    expect(r.isError).toBe(true);
    expect(body(r).error.code).toBe("invalid_input");
  });
});

describe("S-26: the MCP server can serve your own deployment", () => {
  const mine = defineDeployment({ infrastructure: DEPLOYMENTS.infrastructure, live: { baseSepolia: { gate: addr(0x6a7e) }, lasna: { watch: addr(0x7a7c) } } });
  it("defaults come from it, the target check trusts it, and a missing section is the caller's error", async () => {
    const client = await connect({ deployments: mine });
    expect(body(await client.callTool({ name: "wrackline_get_deployments", arguments: {} })).result.live.baseSepolia.gate).toBe(addr(0x6a7e));
    const claim = body(await client.callTool({ name: "wrackline_prepare_reclaim", arguments: { commitmentId: "0x" + "11".repeat(32) } }));
    expect(claim.result).toMatchObject({ to: addr(0x6a7e), target: { known: true } });
    const r: any = await client.callTool({ name: "breaker_prepare_rearm", arguments: {} });
    expect(r.isError).toBe(true);
    expect(body(r).error).toMatchObject({ code: "invalid_input", message: expect.stringMatching(/no default detection watch/) });
  });
  it("tools called directly (without a context) use the recorded deployment", async () => {
    const t = TOOLS.find((x) => x.name === "wrackline_get_deployments")!;
    expect(((await t.run({} as never, {})) as any).result.live.baseSepolia.gate).toBe(DEPLOYMENTS.live.baseSepolia.gate);
  });
  it("loads a deployment file and the target settings from the environment", () => {
    const dir = mkdtempSync(join(tmpdir(), "wl-"));
    const file = join(dir, "d.json");
    writeFileSync(file, JSON.stringify({ infrastructure: { system: DEPLOYMENTS.infrastructure.system, callbackProxy: { baseSepolia: DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia } }, clearing: { baseSepolia: { ledger: addr(1), vault: addr(2) }, lasna: { engine: addr(3) }, ledgerDeployedAtBlock: "123" } }));
    const d = loadDeploymentFile(file);
    expect(d.clearing?.ledgerDeployedAtBlock).toBe(123n);
    expect(Object.isFrozen(d)).toBe(true);
    const ctx = toolContextFromEnv({ WRACKLINE_DEPLOYMENTS_FILE: file, WRACKLINE_TARGET_POLICY: "refuse", WRACKLINE_EXTRA_TARGETS: `baseSepolia:${addr(9)}:my vault` });
    expect(ctx).toMatchObject({ targetPolicy: "refuse", extraTargets: [{ chain: "baseSepolia", address: addr(9), label: "my vault" }] });
    expect(() => toolContextFromEnv({ WRACKLINE_TARGET_POLICY: "maybe" })).toThrow();
    expect(() => parseExtraTargets("mainnet:0x00:x")).toThrow();
  });
});

describe("A-18: the JSON-lines logger scrubs every string", () => {
  it("removes URLs and control characters, caps length, and never throws", () => {
    const lines: string[] = [];
    const log = jsonLineLogger((l) => lines.push(l));
    log({ ts: "t", level: "warn", event: "x", detail: "failed https://rpc.example/v2/KEY\u202e", nested: { u: "wss://a.b/c" }, n: 5n });
    const e = JSON.parse(lines[0]!);
    expect(e.detail).toBe("failed [url]");
    expect(e.nested.u).toBe("[url]");
    expect(e.n).toBe("5");
    expect(() => jsonLineLogger(() => { throw new Error("disk full"); })({ ts: "t", level: "info", event: "x" })).not.toThrow();
  });
});
