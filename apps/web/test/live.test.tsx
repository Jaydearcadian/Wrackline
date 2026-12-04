import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { AppProvider } from "../src/lib/context";

/**
 * Renders every page against the real testnets (public RPCs), with no wallet. Opt in with WRACKLINE_LIVE=1.
 * It checks the reads the pages depend on actually resolve in a DOM environment and show the recorded state.
 */
const live = process.env.WRACKLINE_LIVE === "1";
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
    // The detection demo was left frozen and latched after Run H; the board must say so, not report all-clear.
    expect(screen.getByTestId("tile-breaker-detection").textContent).toMatch(/latched|frozen/i);
  }, T);

  it("release page reads the live watch and its origins", async () => {
    at("release");
    // Each origin appears twice: in the watch card and in the commit form's origin list.
    expect((await screen.findAllByText(/Cleara settlement on Sepolia/, {}, { timeout: 60_000 })).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Talos/).length).toBeGreaterThan(0);
  }, T);

  it("freeze page shows the decision vault open and its guardian", async () => {
    at("freeze");
    const card = (await screen.findByText(/Scope on Base Sepolia/, {}, { timeout: T })).closest("section")!;
    expect(within(card).getByText("Open")).toBeTruthy();
    expect(within(card).getByText(/Local guardian/)).toBeTruthy();
  }, T);

  it("net page reads the ledger and the engine", async () => {
    at("net");
    const card = (await screen.findByText("Ledger (Base Sepolia)", {}, { timeout: T })).closest("section")!;
    expect(within(card).getByText("Open epoch")).toBeTruthy();
    expect(await screen.findByText("Epochs cleared")).toBeTruthy();
  }, T);
});
