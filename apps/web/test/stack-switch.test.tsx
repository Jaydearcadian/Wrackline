// W-02: after a stack switch the previous stack's data is never shown or used (useAsync directly, and the Freeze page,
// which has two stacks). W-13: the lookup error names the field.
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Address } from "viem";
import type { Clients } from "@wrackline/sdk";
import * as sdk from "@wrackline/sdk";
import { useAsync } from "../src/lib/useAsync";
import { FreezePage } from "../src/pages/Freeze";
import { NewPayoutPage } from "../src/pages/payouts/NewPayout";
import { MyPayoutsPage } from "../src/pages/payouts/MyPayouts";
import { GateDataProvider } from "../src/lib/data";
import { AppProvider, fakeWallet } from "./providers";

vi.mock("@wrackline/sdk", async (orig) => {
  const real = await orig<typeof import("@wrackline/sdk")>();
  return {
    ...real, diagnoseWatch: vi.fn(), getCommitmentById: vi.fn(),
    breaker: { ...real.breaker, diagnoseBreaker: vi.fn(), getScopeState: vi.fn(), getGuardedVault: vi.fn(), isGuardian: vi.fn(), getControllerState: vi.fn(), getEmitterOwner: vi.fn() },
  };
});
const m = vi.mocked(sdk, true);

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("W-02: useAsync keys every result by its deps", () => {
  it("never returns the previous deps' data, even when the new read fails", async () => {
    const reads: Record<string, ReturnType<typeof deferred<string>>> = { a: deferred(), b: deferred() };
    const { result, rerender } = renderHook(({ k }) => useAsync(() => reads[k]!.promise, [k]), { initialProps: { k: "a" } });
    expect(result.current).toMatchObject({ loading: true, data: undefined });
    await act(async () => { reads.a!.resolve("data for a"); });
    expect(result.current).toMatchObject({ loading: false, data: "data for a" });

    rerender({ k: "b" });
    expect(result.current.data).toBeUndefined();
    expect(result.current.loading).toBe(true);
    await act(async () => { reads.b!.reject(new Error("HTTP 429")); });
    expect(result.current).toMatchObject({ loading: false, data: undefined, error: "HTTP 429" });
  });

  it("discards a superseded read and aborts its signal", async () => {
    const a = deferred<string>();
    const signals: AbortSignal[] = [];
    const { result, rerender } = renderHook(({ k }) => useAsync((s) => { signals.push(s); return k === "a" ? a.promise : Promise.resolve("b"); }, [k]), { initialProps: { k: "a" } });
    rerender({ k: "b" });
    await waitFor(() => expect(result.current.data).toBe("b"));
    expect(signals[0]!.aborted).toBe(true);
    await act(async () => { a.resolve("late a"); });
    expect(result.current.data).toBe("b");
  });

  it("keeps the last good data next to an error on a refresh of the same deps", async () => {
    let n = 0;
    const { result } = renderHook(() => useAsync(() => (++n === 1 ? Promise.resolve("ok") : Promise.reject(new Error("down"))), ["same"]));
    await waitFor(() => expect(result.current.data).toBe("ok"));
    await act(async () => { result.current.refresh(); });
    await waitFor(() => expect(result.current.error).toBe("down"));
    expect(result.current.data).toBe("ok");
  });
});

const D = sdk.DEPLOYMENTS;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const LIVE_EMITTER = D.live.sepolia.settlementDesk;
const diag = (emitter: string, kind: number) => ({
  severity: "ok", findings: [], estimatedEventsRemaining: 10n,
  watch: { watch: D.live.lasna.watch, active: true, hasCode: true, balance: 0n, reserves: 0n, debt: 0n, counters: { seen: 3n, requested: 2n }, origins: [{ chainId: 11155111n, emitter, kind, topic0: 0n, minOriginAmount: 0n }] },
  gate: { releasedCount: 1n, minReclaimDelaySeconds: 3600n },
});

function clients(): Clients {
  const readContract = vi.fn(async ({ functionName }: { functionName: string }) => (functionName === "symbol" ? "tUSDC" : functionName === "decimals" ? 6 : 0n));
  return { baseSepolia: { readContract }, sepolia: { readContract }, lasna: { readContract } } as unknown as Clients;
}

// The Freeze page has two stacks (guardian decision, automatic detection) on one selector, so it carries the W-02
// page-level checks. The Release page has a single stack and no selector.
const STACK_OF = { [D.breaker.lasna.watch]: D.breaker, [D.detection.lasna.watch]: D.detection } as const;
const health = { address: D.breaker.lasna.watch, hasCode: true, balance: 0n, reserves: 10n ** 18n, debt: 0n, estimatedEventsRemaining: 50n };
function breakerDiag(watch: Address, kind: "decision" | "detection") {
  const st = STACK_OF[watch]!;
  return {
    severity: "ok", healthy: true, findings: [], limits: sdk.LIMITS,
    watch: {
      watch, kind, hasCode: true, active: true, destinationsSet: true, destinations: [{ chainId: 84532n, receiver: st.baseSepolia.receiver }], destinationCount: 1n,
      destinationsTruncated: false, seen: kind === "decision" ? 7n : 4n, fired: kind === "decision" ? 6n : 3n, skipped: 0n, health,
      ...(kind === "detection" ? { latched: false, rule: { perEventCap: 1_000_000n, cumulativeCap: 0n, windowSeconds: 0n }, windowSum: 0n } : {}),
    },
    receivers: [{ receiver: st.baseSepolia.receiver, hasCode: true, callbackSender: watch, serviceProvider: ZERO, guardian: ZERO, pendingGuardian: ZERO, unfreezeDelaySeconds: 600n, tripsReceived: 0n, globalFrozen: false, ethBalance: 1n, proxyDebt: 0n, proxyReserves: 0n }],
  };
}
function mockBreakerReads(opts: { failDetection?: boolean } = {}) {
  m.breaker.diagnoseBreaker.mockImplementation(async (_c, watch, kind) => {
    if (kind === "detection" && opts.failDetection) throw new Error("HTTP 429 Too Many Requests");
    return breakerDiag(watch, kind) as never;
  });
  m.breaker.getScopeState.mockImplementation(async (_c, receiver, scope) => ({ receiver, scope, frozen: false, frozenDirectly: false, since: 0n, originChainId: 0n, originController: ZERO, originTxHash: `0x${"00".repeat(32)}`, unfreezeReadyAt: 0n, unfreezeExecutable: false, chainTime: 1n }) as never);
  m.breaker.getGuardedVault.mockImplementation(async (_c, vault) => ({ vault, frozen: false, scope: D.breaker.scope, breaker: D.breaker.baseSepolia.receiver, token: D.live.baseSepolia.testUsd, balance: 0n }) as never);
  m.breaker.getControllerState.mockResolvedValue({ controller: D.breaker.sepolia.controller, owner: ZERO, pendingOwner: ZERO });
  // The connected account is the decision stack's guardian and the detection emitter's owner, so both stacks show
  // their (role-gated) forms.
  m.breaker.isGuardian.mockResolvedValue(true);
  m.breaker.getEmitterOwner.mockResolvedValue(ME);
}
const ME = "0x1d771Ec828755949f4D3701647667F1F17051239" as Address;
async function mountFreeze() {
  const w = fakeWallet(ME);
  render(<AppProvider clients={clients()} provider={w.p} rules={[]}><FreezePage /></AppProvider>);
  await screen.findByTestId("connected");
}
const REASON = "e.g. suspected exploit on the bridge";
const switchTo = (v: "decision" | "detection") => fireEvent.change(screen.getByRole("combobox", { name: "Breaker" }), { target: { value: v } });

describe("W-02: Freeze page after a stack switch", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows none of the decision stack's data or forms when the detection read fails", async () => {
    mockBreakerReads({ failDetection: true });
    await mountFreeze();
    expect(await screen.findByText("Trip (the decision)")).toBeTruthy();
    expect(screen.getByText("7 / 6")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(REASON), { target: { value: "typed for decision" } });

    switchTo("detection");
    expect(await screen.findByText(/Couldn't read: HTTP 429/)).toBeTruthy();
    expect(screen.getByText(/Couldn't read the breaker/)).toBeTruthy();
    // Nothing from the decision stack: no counters, no trip form, nothing typed.
    expect(screen.queryByText("7 / 6")).toBeNull();
    expect(screen.queryByText("Trip (the decision)")).toBeNull();
    expect(screen.queryByPlaceholderText(REASON)).toBeNull();
    expect(screen.queryByDisplayValue("typed for decision")).toBeNull();
    // Every read of the failed attempt was for the detection stack.
    expect(m.breaker.diagnoseBreaker).toHaveBeenLastCalledWith(expect.anything(), D.detection.lasna.watch, "detection");
  });

  it("shows the new stack's data and clears typed inputs when switching back", async () => {
    mockBreakerReads();
    await mountFreeze();
    fireEvent.change(await screen.findByPlaceholderText(REASON), { target: { value: "typed for decision" } });

    switchTo("detection");
    expect(await screen.findByText("Exercise the detector")).toBeTruthy();
    expect(screen.getByText("4 / 3")).toBeTruthy();
    expect(screen.queryByText("7 / 6")).toBeNull();

    switchTo("decision");
    expect(await screen.findByPlaceholderText(REASON)).toBeTruthy();
    expect(screen.queryByDisplayValue("typed for decision")).toBeNull();
    expect(screen.getByText("7 / 6")).toBeTruthy();
  });
});

describe("Release has a single stack", () => {
  beforeEach(() => vi.clearAllMocks());
  it("offers no stack selector and reads only the live watch and gate", async () => {
    m.diagnoseWatch.mockResolvedValue(diag(LIVE_EMITTER, 1) as never);
    render(<AppProvider clients={clients()} provider={null} rules={[]}><NewPayoutPage /></AppProvider>);
    await screen.findByText("When a payment is made");
    expect(screen.queryByRole("combobox", { name: "Breaker" })).toBeNull();
    expect(m.diagnoseWatch).toHaveBeenCalledTimes(1);
    expect(m.diagnoseWatch).toHaveBeenCalledWith(expect.anything(), D.live.lasna.watch, D.live.baseSepolia.gate);
  });
});

describe("W-13: payout lookup errors", () => {
  it("a malformed payout id says so, and nothing is read", async () => {
    m.diagnoseWatch.mockResolvedValue(diag(LIVE_EMITTER, 1) as never);
    render(<AppProvider clients={clients()} provider={null} rules={[]}><GateDataProvider enabled={false}><MyPayoutsPage /></GateDataProvider></AppProvider>);
    fireEvent.change(screen.getByLabelText("Payout id"), { target: { value: "0x1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(await screen.findByText("payout id: expected 0x followed by 64 hex characters")).toBeTruthy();
    expect(m.getCommitmentById).not.toHaveBeenCalled();
  });
});
