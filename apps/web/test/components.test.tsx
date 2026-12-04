import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Clients, MonitorReport, PreparedTx } from "@wrackline/sdk";
import * as sdk from "@wrackline/sdk";
import { TxRunner } from "../src/components/TxRunner";
import { AppProvider } from "../src/lib/context";
import { InputError } from "../src/lib/format";
import type { Eip1193 } from "../src/lib/wallet";
import { MonitorPage } from "../src/pages/Monitor";

vi.mock("@wrackline/sdk", async (orig) => {
  const real = await orig<typeof import("@wrackline/sdk")>();
  return { ...real, simulateTransaction: vi.fn(), getTransactionStatus: vi.fn(), monitorAll: vi.fn() };
});
const m = vi.mocked(sdk);

const ME = "0x1d771Ec828755949f4D3701647667F1F17051239";
const HASH = `0x${"cd".repeat(32)}`;

function wallet() {
  const sent: unknown[] = [];
  const p: Eip1193 = {
    request: vi.fn(async ({ method, params }: { method: string; params?: unknown[] }) => {
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [ME];
      if (method === "eth_chainId") return "0x14a34"; // Base Sepolia
      if (method === "eth_sendTransaction") { sent.push(params![0]); return HASH; }
      throw new Error(`unexpected ${method}`);
    }),
  };
  return { p, sent };
}

const TX: PreparedTx = { chain: "baseSepolia", chainId: 84532, to: "0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8", data: "0x2e1a7d4d", value: 0n, description: "Withdraw 1.", requires: ["The scope is not frozen."] };

async function renderRunner(props: Partial<Parameters<typeof TxRunner>[0]> = {}) {
  const w = wallet();
  render(
    <AppProvider clients={{} as Clients} provider={w.p} rules={[]}>
      <TxRunner label="withdraw" build={() => [TX]} {...props} />
    </AppProvider>,
  );
  // The provider reads the account silently on mount.
  await waitFor(() => expect(w.p.request).toHaveBeenCalledWith({ method: "eth_accounts" }));
  fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
  return w;
}

beforeEach(() => vi.clearAllMocks());

describe("TxRunner", () => {
  it("shows what the transaction does before anything is signed", async () => {
    await renderRunner();
    expect(screen.getByText(/Withdraw 1\./)).toBeTruthy();
    expect(screen.getByText("The scope is not frozen.")).toBeTruthy();
    expect(m.simulateTransaction).not.toHaveBeenCalled();
  });

  it("stops at a simulated revert and never asks the wallet to send", async () => {
    m.simulateTransaction.mockResolvedValue({ ok: false, allowed: true, reasons: [], revert: { raw: "0x", name: "Frozen", message: "Frozen(0xd6df…)" } });
    const w = await renderRunner();
    fireEvent.click(await screen.findByRole("button", { name: /Simulate and send/ }));
    expect(await screen.findByText(/Would revert: Frozen\(0xd6df…\)\. Nothing was sent\./)).toBeTruthy();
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
    const w = wallet();
    render(
      <AppProvider clients={{} as Clients} provider={w.p} rules={[]}>
        <TxRunner label="x" build={() => { throw new InputError("amount: enter a positive decimal number"); }} />
      </AppProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Review: x/ }));
    expect(await screen.findByText("amount: enter a positive decimal number")).toBeTruthy();
  });
});

describe("Monitor board", () => {
  const report = (overall: MonitorReport["overall"], status: MonitorReport["overall"]): MonitorReport => ({
    checkedAt: new Date().toISOString(), network: "testnet", overall, limits: sdk.LIMITS,
    components: [{ id: "clearing", slice: "clearing", name: "Clearing", status, headline: status === "unknown" ? "Could not read this component. Treat it as unverified, not healthy." : "Cleared 1 epoch.", metrics: { epochsCleared: "1" }, findings: [], addresses: { engine: "0xa2509cd51B69da47837DfeF553231A3033efcB3B" } }],
  });

  it("shows an unreadable component as Unverified, never as OK", async () => {
    m.monitorAll.mockResolvedValue(report("unknown", "unknown"));
    render(<AppProvider clients={{} as Clients} provider={null} rules={[]}><MonitorPage /></AppProvider>);
    expect(await screen.findByText(/could not be read\. Unread is not healthy/)).toBeTruthy();
    const tile = screen.getByTestId("tile-clearing");
    expect(tile.textContent).toContain("Unverified");
    expect(tile.textContent).not.toContain("OK");
  });

  it("links each address to the explorer of the chain it lives on", async () => {
    m.monitorAll.mockResolvedValue(report("ok", "ok"));
    render(<AppProvider clients={{} as Clients} provider={null} rules={[]}><MonitorPage /></AppProvider>);
    const link = (await screen.findByTitle("0xa2509cd51B69da47837DfeF553231A3033efcB3B")) as HTMLAnchorElement;
    expect(link.href).toBe("https://lasna.reactscan.net/address/0xa2509cd51B69da47837DfeF553231A3033efcB3B");
  });

  it("re-reads every 30 seconds", async () => {
    vi.useFakeTimers();
    try {
      m.monitorAll.mockResolvedValue(report("ok", "ok"));
      render(<AppProvider clients={{} as Clients} provider={null} rules={[]}><MonitorPage /></AppProvider>);
      expect(m.monitorAll).toHaveBeenCalledTimes(1);
      await act(async () => { vi.advanceTimersByTime(30_000); });
      expect(m.monitorAll).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
