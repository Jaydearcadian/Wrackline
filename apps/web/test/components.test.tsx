import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Clients, MonitorReport, PreparedTx } from "@wrackline/sdk";
import * as sdk from "@wrackline/sdk";
import { TxRunner } from "../src/components/TxRunner";
import { InputError } from "../src/lib/format";
import { resetBaseline } from "../src/lib/baseline";
import { OverviewPage } from "../src/pages/Overview";
import { HelpPage } from "../src/pages/Help";
import { AppProvider, fakeWallet } from "./providers";

vi.mock("@wrackline/sdk", async (orig) => {
  const real = await orig<typeof import("@wrackline/sdk")>();
  return { ...real, simulateTransaction: vi.fn(), getTransactionStatus: vi.fn(), monitorAll: vi.fn(), diagnoseWatch: vi.fn() };
});
const m = vi.mocked(sdk);

const ME = "0x1d771Ec828755949f4D3701647667F1F17051239";
const HASH = `0x${"cd".repeat(32)}`;

const TX: PreparedTx = { chain: "baseSepolia", chainId: 84532, to: sdk.DEPLOYMENTS.breaker.baseSepolia.vault, data: "0x2e1a7d4d", value: 0n, description: "Withdraw 1.", requires: ["The scope is not frozen."] };

async function renderRunner(props: Partial<Parameters<typeof TxRunner>[0]> = {}) {
  const w = fakeWallet(ME);
  render(
    <AppProvider clients={{} as Clients} provider={w.p} rules={[]}>
      <TxRunner label="withdraw" build={() => [TX]} {...props} />
    </AppProvider>,
  );
  await screen.findByTestId("connected");
  fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
  return w;
}

beforeEach(() => { vi.clearAllMocks(); resetBaseline(); });

describe("TxRunner", () => {
  it("shows what the transaction does before anything is signed", async () => {
    await renderRunner();
    expect(screen.getByText(/Withdraw 1\./)).toBeTruthy();
    expect(screen.getByText("The scope is not frozen.")).toBeTruthy();
    expect(m.simulateTransaction).not.toHaveBeenCalled();
  });

  it("stops at a simulated revert and never asks the wallet to send", async () => {
    m.simulateTransaction.mockResolvedValue({ ok: false, allowed: true, reasons: [], revert: { raw: "0x", name: "Frozen", message: "Frozen(0x6206…)" } });
    const w = await renderRunner();
    fireEvent.click(await screen.findByRole("button", { name: /Simulate and send/ }));
    expect(await screen.findByText(/This would fail: Frozen\(0x6206…\)\. Nothing was sent\./)).toBeTruthy();
    expect(w.sent).toHaveLength(0);
  });

  it("stops at the allowlist", async () => {
    m.simulateTransaction.mockResolvedValue({ ok: false, allowed: false, reasons: ["function 0x2e1a7d4d is not allowed"] });
    const w = await renderRunner();
    fireEvent.click(await screen.findByRole("button", { name: /Simulate and send/ }));
    expect(await screen.findByText(/Refused by the allowlist/)).toBeTruthy();
    expect(w.sent).toHaveLength(0);
  });

  it("simulates as the connected account, sends through the wallet, and confirms the receipt", async () => {
    m.simulateTransaction.mockResolvedValue({ ok: true, allowed: true, reasons: [] });
    m.getTransactionStatus.mockResolvedValue({ chain: "baseSepolia", hash: HASH as `0x${string}`, status: "success" });
    const onDone = vi.fn();
    const w = await renderRunner({ onDone });
    fireEvent.click(await screen.findByRole("button", { name: /Simulate and send/ }));
    expect(await screen.findByText(/Done\. Every step is mined\./)).toBeTruthy();
    expect(m.simulateTransaction.mock.calls[0]![1]).toMatchObject({ chain: "baseSepolia", from: ME, to: TX.to, data: TX.data });
    expect(w.sent).toEqual([{ from: ME, to: TX.to, data: TX.data, value: "0x0", chainId: "0x14a34" }]);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("will not run a guarded action until the user confirms", async () => {
    m.simulateTransaction.mockResolvedValue({ ok: true, allowed: true, reasons: [] });
    await renderRunner({ confirm: "I understand there is no remote undo." });
    const run = (await screen.findByRole("button", { name: /Simulate and send/ })) as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(run.disabled).toBe(false);
  });

  it("reports a bad input instead of preparing anything", async () => {
    render(
      <AppProvider clients={{} as Clients} provider={null} rules={[]}>
        <TxRunner label="x" build={() => { throw new InputError("amount: enter a positive decimal number"); }} />
      </AppProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Review: x/ }));
    expect(await screen.findByText("amount: enter a positive decimal number")).toBeTruthy();
  });

  it("without a wallet, the review still shows and the send button asks to sign in", async () => {
    render(<AppProvider clients={{} as Clients} provider={null} rules={[]}><TxRunner label="withdraw" build={() => [TX]} /></AppProvider>);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    expect(screen.getByText(/Withdraw 1\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect a wallet to send" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Simulate and send/ })).toBeNull();
  });
});

describe("Overview dashboard", () => {
  const comp = (id: string, status: MonitorReport["overall"], metrics: Record<string, string> = {}) => ({
    id, slice: "wrackline" as const, name: id, status, metrics, findings: [], addresses: { engine: sdk.DEPLOYMENTS.clearing.lasna.engine },
    headline: status === "unknown" ? "Could not read this component. Treat it as unverified, not healthy." : "Fine.",
    ...(status === "unknown" ? { error: "HTTP 429" } : {}),
  });
  const report = (overall: MonitorReport["overall"], comps: ReturnType<typeof comp>[]): MonitorReport => ({ checkedAt: new Date().toISOString(), network: "testnet", overall, limits: sdk.LIMITS, components: comps });
  const watchDiag = (seen: bigint) => ({
    severity: "ok", findings: [], estimatedEventsRemaining: 12n,
    watch: { balance: 2n * 10n ** 17n, reserves: 10n ** 17n, debt: 0n, counters: { seen, requested: 3n } },
    gate: { releasedCount: 4n, minReclaimDelaySeconds: 600n },
  });
  const renderOverview = () => render(<AppProvider clients={{} as Clients} provider={null} rules={[]}><OverviewPage /></AppProvider>);

  it("shows a failed read as Unverified with no number, and the overall as the worst station", async () => {
    m.monitorAll.mockResolvedValue(report("unknown", [comp("wrackline-live", "unknown"), comp("clearing", "ok", { epochsCleared: "1", epochsFailed: "0" })]));
    m.diagnoseWatch.mockRejectedValue(new Error("HTTP 429"));
    renderOverview();
    const released = await screen.findByRole("region", { name: "Payouts released" });
    await within(released).findByText("Unverified");
    expect(within(released).getByText("–")).toBeTruthy();
    expect(within(released).getByText(/Couldn't read this\. We won't show a number\./)).toBeTruthy();
    const fuel = screen.getByRole("region", { name: "REACT fuel left" });
    await within(fuel).findByText("Unverified");
    const tile = screen.getByTestId("tile-wrackline-live");
    expect(tile.textContent).toContain("Unverified");
    expect(tile.textContent).not.toMatch(/\bOK\b/);
    expect(screen.getByText(/couldn't be read\. We won't call it healthy\./)).toBeTruthy();
    // Worst first: the unverified station is listed before the healthy one.
    const order = screen.getAllByTestId(/^tile-/).map((t) => t.dataset.testid);
    expect(order).toEqual(["tile-wrackline-live", "tile-clearing"]);
  });

  it("never invents a delta: none on the first read, a real one after a later read", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      m.monitorAll.mockResolvedValue(report("ok", [comp("wrackline-live", "ok", { released: "4" }), comp("clearing", "ok", { epochsCleared: "1", epochsFailed: "0" })]));
      m.diagnoseWatch.mockResolvedValue(watchDiag(10n) as never);
      renderOverview();
      const seen = await screen.findByRole("region", { name: "Events seen by the watch" });
      await within(seen).findByText("10");
      for (const name of ["Payouts released", "REACT fuel left", "Events seen by the watch", "Epochs cleared"]) {
        expect(screen.getByRole("region", { name }).querySelector(".delta")).toBeNull();
      }
      m.diagnoseWatch.mockResolvedValue(watchDiag(13n) as never);
      await act(async () => { vi.advanceTimersByTime(30_000); });
      await within(seen).findByText("13");
      expect(seen.querySelector(".delta")?.textContent).toBe("+3");
      expect(within(seen).getByText(/\+3 since/)).toBeTruthy();
      // Unchanged counters get "±0" (a real comparison), not a made-up trend.
      expect(screen.getByRole("region", { name: "Payouts released" }).querySelector(".delta")?.textContent).toBe("±0");
    } finally {
      vi.useRealTimers();
    }
  });

  it("re-reads the board every 30 seconds", async () => {
    vi.useFakeTimers();
    try {
      m.monitorAll.mockResolvedValue(report("ok", [comp("clearing", "ok")]));
      m.diagnoseWatch.mockResolvedValue(watchDiag(1n) as never);
      renderOverview();
      expect(m.monitorAll).toHaveBeenCalledTimes(1);
      await act(async () => { vi.advanceTimersByTime(30_000); });
      expect(m.monitorAll).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("links each address to the explorer of the chain it lives on", async () => {
    m.monitorAll.mockResolvedValue(report("ok", [comp("clearing", "ok")]));
    m.diagnoseWatch.mockResolvedValue(watchDiag(1n) as never);
    renderOverview();
    const engine = sdk.DEPLOYMENTS.clearing.lasna.engine;
    const link = (await screen.findByTitle(engine)) as HTMLAnchorElement;
    expect(link.href).toBe(`https://lasna.reactscan.net/address/${engine}`);
  });

  it("Home has no About card; Help lists all nine limits and says who holds the keys", async () => {
    m.monitorAll.mockResolvedValue(report("ok", []));
    m.diagnoseWatch.mockResolvedValue(watchDiag(1n) as never);
    renderOverview();
    expect(screen.queryByRole("region", { name: "About this app" })).toBeNull();
    cleanup();
    render(<AppProvider clients={{} as Clients} provider={null} rules={[]}><HelpPage /></AppProvider>);
    const keys = screen.getByRole("heading", { name: "Who holds the keys" }).closest("section")!;
    expect(within(keys).getByText(/No server holds a key or signs anything/)).toBeTruthy();
    expect(within(keys).getByText(/your key is a passkey on your device/)).toBeTruthy();
    const limits = screen.getByRole("heading", { name: "What it does not guarantee" }).closest("section")!;
    expect(within(limits).getAllByRole("listitem").length).toBe(sdk.LIMITS.length);
  });
});
