// W-02: after a stack switch the previous stack's data is never shown or used. W-13: the lookup error names the field.
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Clients } from "@wrackline/sdk";
import * as sdk from "@wrackline/sdk";
import { AppProvider } from "../src/lib/context";
import { useAsync } from "../src/lib/useAsync";
import { ReleasePage } from "../src/pages/Release";

vi.mock("@wrackline/sdk", async (orig) => {
  const real = await orig<typeof import("@wrackline/sdk")>();
  return { ...real, diagnoseWatch: vi.fn(), getCommitmentById: vi.fn() };
});
const m = vi.mocked(sdk);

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
const diag = (emitter: string, kind: number) => ({
  severity: "ok", findings: [], estimatedEventsRemaining: 10n,
  watch: { watch: D.live.lasna.watch, active: true, hasCode: true, balance: 0n, reserves: 0n, debt: 0n, counters: { seen: 3n, requested: 2n }, origins: [{ chainId: 11155111n, emitter, kind, topic0: 0n, minOriginAmount: 0n }] },
  gate: { releasedCount: 1n, minReclaimDelaySeconds: 3600n },
});
const LIVE_EMITTER = "0x52Ee91dF05783B31d5a12a8636C350499FAb4316";

function clients(): Clients {
  const readContract = vi.fn(async ({ functionName }: { functionName: string }) => (functionName === "symbol" ? "tUSDC" : functionName === "decimals" ? 6 : 0n));
  return { baseSepolia: { readContract } } as unknown as Clients;
}

describe("W-02: Release page after a stack switch", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows none of the live stack's origins or forms when the failure-demo read fails", async () => {
    m.diagnoseWatch.mockImplementation(async (_c, watch) => {
      if (watch === D.live.lasna.watch) return diag(LIVE_EMITTER, 1) as never;
      throw new Error("HTTP 429 Too Many Requests");
    });
    render(<AppProvider clients={clients()} provider={null} rules={[]}><ReleasePage /></AppProvider>);
    expect((await screen.findAllByText(/Cleara settlement on Sepolia/)).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByPlaceholderText("a label you will use on the origin"), { target: { value: "typed for live" } });

    fireEvent.change(screen.getByRole("combobox", { name: "stack" }), { target: { value: "failureDemo" } });
    expect(await screen.findByText(/Could not read: HTTP 429/)).toBeTruthy();
    // Nothing from the live stack: no origins, no badge counts, no commit form built from its origins.
    expect(screen.queryAllByText(/Cleara settlement on Sepolia/)).toHaveLength(0);
    expect(screen.queryByText("3 / 2")).toBeNull();
    expect(screen.queryByPlaceholderText("a label you will use on the origin")).toBeNull();
    expect(screen.queryByDisplayValue("typed for live")).toBeNull();
  });

  it("clears typed inputs when switching back", async () => {
    m.diagnoseWatch.mockImplementation(async (_c, watch) => diag(watch === D.live.lasna.watch ? LIVE_EMITTER : "0x0119a8a24870ce3c671233dc347458b10325340c", 1) as never);
    render(<AppProvider clients={clients()} provider={null} rules={[]}><ReleasePage /></AppProvider>);
    const label = await screen.findByPlaceholderText("a label you will use on the origin");
    fireEvent.change(label, { target: { value: "typed for live" } });
    fireEvent.change(screen.getByRole("combobox", { name: "stack" }), { target: { value: "failureDemo" } });
    await screen.findByPlaceholderText("a label you will use on the origin");
    expect(screen.queryByDisplayValue("typed for live")).toBeNull();
  });
});

describe("W-13: commitment lookup errors", () => {
  it("a malformed commitment id says so, instead of 'origin: pick one'", async () => {
    m.diagnoseWatch.mockResolvedValue(diag(LIVE_EMITTER, 1) as never);
    render(<AppProvider clients={clients()} provider={null} rules={[]}><ReleasePage /></AppProvider>);
    await screen.findAllByText(/Cleara settlement on Sepolia/);
    const origin = screen.getAllByRole("combobox").find((s) => [...(s as HTMLSelectElement).options].some((o) => o.value === "id"))!;
    fireEvent.change(origin, { target: { value: "id" } });
    fireEvent.change(screen.getByLabelText("Commitment id"), { target: { value: "0x1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    expect(await screen.findByText("commitment id: expected 0x followed by 64 hex characters")).toBeTruthy();
    expect(screen.queryByText(/origin: pick one/)).toBeNull();
    expect(m.getCommitmentById).not.toHaveBeenCalled();
  });
});
