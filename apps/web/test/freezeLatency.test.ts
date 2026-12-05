import { describe, expect, it } from "vitest";
import { freezeLatency } from "../src/pages/Playground";

// The playground's stopwatch: seconds from the trip (Ethereum Sepolia block time) to the freeze (Base Sepolia block time).
const state = (o: Record<string, unknown>) => ({ frozen: true, trips: 1n, frozenAt: 1_000_002n, nextTripAt: 1_000_300n, cooldownSeconds: 300, ...o }) as never;

describe("freezeLatency", () => {
  it("is the freeze time minus the last trip time", () => {
    // last trip = nextTripAt - cooldown = 1_000_000; frozen at 1_000_002
    expect(freezeLatency(state({}))).toBe(2);
    expect(freezeLatency(state({ frozenAt: 1_000_000n }))).toBe(0);
  });
  it("shows nothing before there is a freeze", () => {
    expect(freezeLatency(undefined)).toBeUndefined();
    expect(freezeLatency(state({ frozen: false }))).toBeUndefined();
    expect(freezeLatency(state({ trips: 0n }))).toBeUndefined();
    expect(freezeLatency(state({ frozenAt: 0n }))).toBeUndefined();
  });
  it("refuses a freeze that is not from the latest trip", () => {
    expect(freezeLatency(state({ frozenAt: 999_000n }))).toBeUndefined(); // frozen before the last trip
    expect(freezeLatency(state({ frozenAt: 1_000_601n }))).toBeUndefined(); // more than ten minutes later
    expect(freezeLatency(state({ frozenAt: 1_000_600n }))).toBe(600); // the edge is still shown
  });
});
