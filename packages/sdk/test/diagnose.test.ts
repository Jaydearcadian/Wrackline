import { describe, expect, it } from "vitest";
import { diagnoseWatch, DEPLOYMENTS, MAX_ENUMERATED, type Clients, type Address } from "../src/index.js";

/**
 * A stubbed chain, so every branch of the silent-failure detector is exercised offline, including the one a live test
 * can no longer reach (a watch currently in debt). The default numbers reproduce the live failure in docs/EVIDENCE.md
 * Run E: debt 18,833,400,000,000,000 wei after the first event on an unfunded watch.
 */
const W = DEPLOYMENTS.live.lasna.watch;
const G = DEPLOYMENTS.live.baseSepolia.gate;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;

interface Scenario {
  watchCode?: boolean; active?: boolean; gate?: Address; balance?: bigint; reserves?: bigint; debt?: bigint;
  seen?: bigint; requested?: bigint; skippedMalformed?: bigint; skippedUnrecognised?: bigint; skippedDust?: bigint; skippedPaused?: bigint;
  gateCode?: boolean; gateSender?: Address; gateProvider?: Address; gateEth?: bigint; proxyDebt?: bigint; proxyReserves?: bigint;
  /** How many origins the watch reports. Default 3, like the live watch. */
  originCount?: bigint; proxyReadFails?: boolean;
}

/** Calls made to `originAt`, to check the enumeration cap. */
let originAtCalls = 0;

function stub(s: Scenario = {}): Clients {
  const sc = { watchCode: true, active: true, gate: G, balance: 0n, reserves: 0n, debt: 0n, seen: 0n, requested: 0n, skippedMalformed: 0n, skippedUnrecognised: 0n, skippedDust: 0n, skippedPaused: 0n,
    gateCode: true, gateSender: W, gateProvider: DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia, gateEth: 5n * 10n ** 15n, proxyDebt: 0n, proxyReserves: 0n, originCount: 3n, proxyReadFails: false, ...s };
  originAtCalls = 0;
  const lasna = {
    getCode: async () => (sc.watchCode ? "0x6080" : "0x"),
    getBalance: async () => sc.balance,
    readContract: async ({ functionName }: { functionName: string }) => {
      switch (functionName) {
        case "active": return sc.active;
        case "gate": return sc.gate;
        case "originCount": return sc.originCount;
        case "originAt": originAtCalls++; return { chainId: 11155111n, emitter: DEPLOYMENTS.live.sepolia.clearaSettlementAdapter, topic0: 1n, kind: 0, minOriginAmount: 0n };
        case "seen": return sc.seen;
        case "requested": return sc.requested;
        case "skippedUnrecognised": return sc.skippedUnrecognised;
        case "skippedMalformed": return sc.skippedMalformed;
        case "skippedDust": return sc.skippedDust;
        case "skippedNoGate": return 0n;
        case "skippedPaused": return sc.skippedPaused;
        case "reserves": return sc.reserves;
        case "debt": return sc.debt;
      }
      throw new Error("unexpected lasna read " + functionName);
    },
  };
  const base = {
    getCode: async () => (sc.gateCode ? "0x6080" : "0x"),
    getBalance: async () => sc.gateEth,
    readContract: async ({ functionName }: { functionName: string }) => {
      switch (functionName) {
        case "_CALLBACK_SENDER": return sc.gateSender;
        case "_SERVICE_PROVIDER": return sc.gateProvider;
        case "MIN_RECLAIM_DELAY": return 3600n;
        case "releasedCount": return 2n;
        case "debt": if (sc.proxyReadFails) throw new Error("rpc flake"); return sc.proxyDebt;
        case "reserves": if (sc.proxyReadFails) throw new Error("rpc flake"); return sc.proxyReserves;
      }
      throw new Error("unexpected base read " + functionName);
    },
  };
  return { lasna, baseSepolia: base, sepolia: {} } as unknown as Clients;
}

const codes = (d: Awaited<ReturnType<typeof diagnoseWatch>>) => d.findings.map((f) => f.code);

describe("diagnoseWatch: the silent-failure detector", () => {
  it("DEBT is critical, says no further events arrive, says missed events are not replayed, and offers the fix", async () => {
    // The exact state observed live after the first event on an unfunded watch.
    const d = await diagnoseWatch(stub({ debt: 18_833_400_000_000_000n, seen: 1n, requested: 1n }), W);
    expect(d.severity).toBe("critical");
    expect(d.healthy).toBe(false);
    const f = d.findings.find((x) => x.code === "watch-in-debt")!;
    expect(f.severity).toBe("critical");
    expect(f.message).toMatch(/NO further events/);
    expect(f.message).toMatch(/not replayed/);
    expect(f.fix).toMatch(/depositTo/);
    expect(d.estimatedEventsRemaining).toBe(0n);
  });
  it("debt wins even when the contract also holds some balance (balance is not reserves)", async () => {
    const d = await diagnoseWatch(stub({ debt: 1n, balance: 5n * 10n ** 18n }), W);
    expect(codes(d)).toContain("watch-in-debt");
    expect(d.healthy).toBe(false);
    expect(d.estimatedEventsRemaining).toBe(0n);
  });
  it("UNFUNDED with zero debt is still critical: the precursor of the failure (it works once, then goes silent)", async () => {
    const d = await diagnoseWatch(stub({ balance: 0n, reserves: 0n, debt: 0n }), W);
    expect(codes(d)).toContain("watch-unfunded");
    expect(d.severity).toBe("critical");
    expect(d.findings.find((f) => f.code === "watch-unfunded")!.message).toMatch(/first event|one event|later event/i);
  });
  it("LOW funds is a warning, not healthy", async () => {
    const d = await diagnoseWatch(stub({ reserves: 3n * 20_000_000_000_000_000n }), W); // enough for ~3 events
    expect(codes(d)).toContain("watch-low-funds");
    expect(d.severity).toBe("warning");
    expect(d.healthy).toBe(false);
    expect(d.estimatedEventsRemaining).toBe(3n);
  });
  it("well funded is healthy and estimates the remaining events", async () => {
    const d = await diagnoseWatch(stub({ reserves: 2_965_000_000_000_000_000n, seen: 5n, requested: 5n }), W, G);
    expect(codes(d)).toContain("watch-funded");
    expect(d.healthy).toBe(true);
    expect(d.estimatedEventsRemaining).toBe(148n);
  });
  it("funds count whether held as balance or as reserves", async () => {
    const asReserves = await diagnoseWatch(stub({ reserves: 10n ** 18n, seen: 1n }), W);
    const asBalance = await diagnoseWatch(stub({ balance: 10n ** 18n, seen: 1n }), W);
    expect(asReserves.estimatedEventsRemaining).toBe(50n);
    expect(asBalance.estimatedEventsRemaining).toBe(50n);
  });
  it("a missing contract is critical and does not throw", async () => {
    const d = await diagnoseWatch(stub({ watchCode: false }), W);
    expect(d.severity).toBe("critical");
    expect(codes(d)).toEqual(["no-code"]);
  });
  it("paused is a WARNING (audit C-15): nothing is delivered and missed events are not replayed", async () => {
    const d = await diagnoseWatch(stub({ active: false, reserves: 10n ** 18n, seen: 1n }), W);
    const f = d.findings.find((x) => x.code === "watch-paused")!;
    expect(f.severity).toBe("warning");
    expect(f.message).toMatch(/not replayed/);
    expect(f.fix).toMatch(/resume\(\)/);
    expect(d.healthy).toBe(false);
  });
  it("events skipped while paused are reported, and the counter is read", async () => {
    const d = await diagnoseWatch(stub({ skippedPaused: 3n, reserves: 10n ** 18n, seen: 4n }), W);
    expect(d.watch.counters.skippedPaused).toBe(3n);
    expect(d.findings.find((x) => x.code === "skipped-paused")!.severity).toBe("info");
  });
  it("an unset gate is a warning", async () => {
    const d = await diagnoseWatch(stub({ gate: ZERO, reserves: 10n ** 18n, seen: 1n }), W);
    expect(codes(d)).toContain("gate-not-set");
    expect(d.healthy).toBe(false);
  });
  it("malformed events are a warning that points at a layout mismatch", async () => {
    const d = await diagnoseWatch(stub({ reserves: 10n ** 18n, seen: 3n, skippedMalformed: 2n }), W);
    expect(codes(d)).toContain("skipped-malformed");
    expect(d.healthy).toBe(false);
  });
  it("never having seen an event is info, and explains the dead-subscription possibility", async () => {
    const d = await diagnoseWatch(stub({ reserves: 10n ** 18n, seen: 0n }), W);
    const f = d.findings.find((x) => x.code === "no-events-yet")!;
    expect(f.severity).toBe("info");
    expect(f.message).toMatch(/subscription may be dead/);
  });
  it("dust and unrecognised skips are info only", async () => {
    const d = await diagnoseWatch(stub({ reserves: 10n ** 18n, seen: 4n, skippedDust: 2n, skippedUnrecognised: 1n }), W);
    expect(d.healthy).toBe(true);
    expect(codes(d)).toEqual(expect.arrayContaining(["skipped-dust", "skipped-unrecognised"]));
  });
});

describe("diagnoseWatch: the gate cross-check", () => {
  const funded = { reserves: 10n ** 18n, seen: 1n };
  it("a gate in debt is critical, and says it receives no callbacks", async () => {
    const d = await diagnoseWatch(stub({ ...funded, proxyDebt: 123n }), W, G);
    const f = d.findings.find((x) => x.code === "gate-in-debt")!;
    expect(f.severity).toBe("critical");
    expect(f.message).toMatch(/NO callbacks/);
    expect(d.healthy).toBe(false);
  });
  it("a gate that trusts a different watch is critical", async () => {
    const d = await diagnoseWatch(stub({ ...funded, gateSender: "0x00000000000000000000000000000000000000A1" }), W, G);
    expect(codes(d)).toContain("gate-wrong-sender");
  });
  it("a watch pointing at a different gate is critical", async () => {
    const d = await diagnoseWatch(stub({ ...funded, gate: "0x00000000000000000000000000000000000000B2" }), W, G);
    expect(codes(d)).toContain("watch-wrong-gate");
  });
  it("a gate with the wrong service provider is critical", async () => {
    const d = await diagnoseWatch(stub({ ...funded, gateProvider: "0x00000000000000000000000000000000000000C3" }), W, G);
    expect(codes(d)).toContain("gate-wrong-proxy");
  });
  it("a gate with no code is critical", async () => {
    const d = await diagnoseWatch(stub({ ...funded, gateCode: false }), W, G);
    expect(codes(d)).toContain("gate-no-code");
  });
  it("an unfunded gate is a warning", async () => {
    const d = await diagnoseWatch(stub({ ...funded, gateEth: 0n, proxyReserves: 0n }), W, G);
    expect(codes(d)).toContain("gate-unfunded");
  });
  it("a healthy pair has no findings above info", async () => {
    const d = await diagnoseWatch(stub({ ...funded }), W, G);
    expect(d.findings.filter((f) => f.severity === "critical" || f.severity === "warning")).toEqual([]);
    expect(d.healthy).toBe(true);
  });
  it("every diagnosis carries the full limits", async () => {
    const d = await diagnoseWatch(stub({ debt: 1n }), W);
    expect(d.limits.length).toBeGreaterThanOrEqual(8);
  });
});

describe("diagnoseWatch: unchecked state is never reported healthy (audit S-04, S-05)", () => {
  const funded = { reserves: 10n ** 18n, seen: 1n };
  it("with no gate argument it checks the gate the watch is bound to, so a bound gate in debt is critical", async () => {
    const d = await diagnoseWatch(stub({ ...funded, proxyDebt: 7n }), W);
    expect(d.gateChecked).toBe("bound");
    expect(d.gate?.gate).toBe(G);
    expect(codes(d)).toContain("gate-in-debt");
    expect(d.healthy).toBe(false);
  });
  it("an explicit gate is reported as given; an unset gate means none was checked", async () => {
    expect((await diagnoseWatch(stub(funded), W, G)).gateChecked).toBe("given");
    expect((await diagnoseWatch(stub({ ...funded, gate: ZERO }), W)).gateChecked).toBe("none");
  });
  it("a failed proxy debt/reserves read is a warning-level 'unverified' finding, not silence", async () => {
    const d = await diagnoseWatch(stub({ ...funded, proxyReadFails: true }), W, G);
    expect(d.gate?.proxyDebt).toBeNull();
    const f = d.findings.find((x) => x.code === "gate-proxy-unverified")!;
    expect(f.severity).toBe("warning");
    expect(f.message).toMatch(/UNVERIFIED, not healthy/);
    expect(d.healthy).toBe(false);
  });
  it("a watch with no configured origins is a warning: it is subscribed to nothing", async () => {
    const d = await diagnoseWatch(stub({ ...funded, originCount: 0n }), W, G);
    expect(codes(d)).toContain("no-origins");
    expect(d.healthy).toBe(false);
  });
  it("an implausible origin count is capped at MAX_ENUMERATED reads, flagged truncated, and is a warning", async () => {
    const d = await diagnoseWatch(stub({ ...funded, originCount: 2n ** 64n }), W, G);
    expect(originAtCalls).toBe(MAX_ENUMERATED);
    expect(d.watch.origins).toHaveLength(MAX_ENUMERATED);
    expect(d.watch.originsTruncated).toBe(true);
    expect(d.watch.originCount).toBe(2n ** 64n);
    expect(d.findings.find((x) => x.code === "origins-truncated")!.severity).toBe("warning");
    expect(d.healthy).toBe(false);
  });
  it("a normal origin count is read in full and not truncated", async () => {
    const d = await diagnoseWatch(stub(funded), W, G);
    expect(d.watch.origins).toHaveLength(3);
    expect(d.watch.originsTruncated).toBe(false);
    expect(codes(d)).not.toContain("origins-truncated");
  });
});
