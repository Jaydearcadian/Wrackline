import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { defaultClients } from "../src/lib/context";
import { commitmentsOf, readGateIndex } from "../src/lib/gateLog";
import { AppProvider } from "./providers";

/**
 * Renders the app against the real testnets (public RPCs), with no wallet. Opt in with WRACKLINE_LIVE=1, and run it
 * one file at a time: the public RPCs rate-limit. The shell's gate log walk is off here (gateData={false}) except in
 * the last test, which reads the gate's events on its own.
 */
// The web tsconfig carries browser types only; read the Node environment without pulling Node's globals into src/.
const live = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.WRACKLINE_LIVE === "1";
const T = 120_000;

function at(path: string) {
  window.location.hash = `#/${path}`;
  render(<AppProvider provider={null}><App gateData={false} /></AppProvider>);
}

describe.skipIf(!live)("web app against the live testnets", () => {
  it("overview reads all four watchers", async () => {
    at("overview");
    await screen.findByTestId("tile-wrackline-live", {}, { timeout: T });
    for (const id of ["wrackline-live", "breaker-decision", "breaker-detection", "clearing"]) {
      expect(screen.getByTestId(`tile-${id}`)).toBeTruthy();
    }
    expect(screen.getByTestId("tile-breaker-detection").textContent).toMatch(/Armed|PAUSED|latched|frozen/i);
    const seen = screen.getByRole("region", { name: "Events seen by the watch" });
    expect(await within(seen).findByText(/^\d+$/, {}, { timeout: T })).toBeTruthy();
  }, T);

  it("lock a payout reads the live watch's origins", async () => {
    at("release/lock");
    expect(await screen.findByText(/SettlementExecuted on Ethereum Sepolia · 0x/, {}, { timeout: 60_000 })).toBeTruthy();
    expect(screen.getByText(/SagaRecovered or SagaRolledBack on Base Sepolia · 0x/)).toBeTruthy();
  }, T);

  it("freeze status shows the decision scope and who may act", async () => {
    at("freeze");
    const card = (await screen.findByText(/Scope on Base Sepolia/, {}, { timeout: T })).closest("section")!;
    expect(within(card).getByText(/Open|Frozen/)).toBeTruthy();
    const who = screen.getByText("Who can act").closest("section")!;
    expect(within(who).getByText(/Unfreezes \(Base Sepolia\)/)).toBeTruthy();
  }, T);

  it("net reads the ledger and the engine", async () => {
    at("net");
    const card = (await screen.findByText("Ledger (Base Sepolia)", {}, { timeout: T })).closest("section")!;
    expect(within(card).getByText("Open epoch")).toBeTruthy();
    expect(within(card).queryByText(/not bound/)).toBeNull();
    expect(await screen.findByText("Epochs cleared / failed")).toBeTruthy();
  }, T);

  it("the gate's event index finds the recorded post-audit commitments", async () => {
    const idx = await readGateIndex(defaultClients(), { useCache: false });
    const cs = commitmentsOf(idx);
    // Runs 1b, 2b and Db committed on this gate (docs/EVIDENCE.md): at least four commitments, some released and reclaimed.
    expect(cs.length).toBeGreaterThanOrEqual(4);
    expect(cs.some((c) => c.state === "released")).toBe(true);
    expect(cs.some((c) => c.state === "reclaimed")).toBe(true);
    expect(idx.missing).toEqual([]);
  }, 600_000);
});
