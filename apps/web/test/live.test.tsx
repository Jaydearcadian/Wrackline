import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { AppProvider } from "../src/lib/context";

/**
 * Renders every page against the real testnets (public RPCs), with no wallet. Opt in with WRACKLINE_LIVE=1.
 * It checks the reads the pages depend on actually resolve in a DOM environment and show the recorded state.
 */
// The web tsconfig carries browser types only; read the Node environment without pulling Node's globals into src/.
const live = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.WRACKLINE_LIVE === "1";
const T = 120_000;

function at(path: string) {
  window.location.hash = `#/${path}`;
  render(<AppProvider provider={null}><App /></AppProvider>);
}

describe.skipIf(!live)("web app against the live testnets", () => {
  it("monitor board reads all five components", async () => {
    at("monitor");
    await screen.findByRole("status", {}, { timeout: T });
    for (const id of ["wrackline-live", "wrackline-failure-demo", "breaker-decision", "breaker-detection", "clearing"]) {
      expect(screen.getByTestId(`tile-${id}`)).toBeTruthy();
    }
    // Every watch tile states whether it is active (paused watches are warnings since the audit fixes).
    expect(screen.getByTestId("tile-breaker-detection").textContent).toMatch(/Armed|PAUSED|latched|frozen/i);
  }, T);

  it("release page reads the live watch and its origins", async () => {
    at("release");
    // Each origin appears twice: in the watch card and in the commit form's origin list.
    expect((await screen.findAllByText(/Cleara settlement on Sepolia/, {}, { timeout: 60_000 })).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Talos/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Only this outcome").length).toBeGreaterThan(0);
    expect(screen.getByText("Look up, release or reclaim a commitment")).toBeTruthy();
  }, T);

  it("freeze page shows the decision vault open and its guardian", async () => {
    at("freeze");
    const card = (await screen.findByText(/Scope on Base Sepolia/, {}, { timeout: T })).closest("section")!;
    expect(within(card).getByText("Open")).toBeTruthy();
    expect(within(card).getByText(/Local guardian/)).toBeTruthy();
    expect(within(card).getByText(/Guardian handover/)).toBeTruthy();
    expect(screen.getByText("Guardian controller ownership (Sepolia)")).toBeTruthy();
  }, T);

  it("net page reads the ledger and the engine", async () => {
    at("net");
    const card = (await screen.findByText("Ledger (Base Sepolia)", {}, { timeout: T })).closest("section")!;
    expect(within(card).getByText("Open epoch")).toBeTruthy();
    expect(within(card).getByText("Participants in it")).toBeTruthy();
    // The ledger is bound to the vault after the redeploy (deploy.sh runs bindVault).
    expect(within(card).queryByText(/not bound/)).toBeNull();
    expect(await screen.findByText("Epochs cleared / failed")).toBeTruthy();
  }, T);
});
