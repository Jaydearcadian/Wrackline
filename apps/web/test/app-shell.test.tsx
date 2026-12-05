/**
 * The app shell: wagmi 2 + RainbowKit, the top bar with the theme toggle and the connect-wallet widget at the top right,
 * no footer, the sidebar's collapse toggle at the top (remembered), the theme toggle (remembered under "wl-theme"),
 * and the command palette from the keyboard (Cmd/Ctrl+K and "/", arrows, Enter, Escape with focus returned). Chain
 * reads are mocked; no network.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clients } from "@wrackline/sdk";
import * as sdk from "@wrackline/sdk";
import { App } from "../src/App";
import * as gateLog from "../src/lib/gateLog";
import { routeOf } from "../src/routes";
import { WALLET_CHAINS } from "../src/wallet/chains";
import { createWalletConfig } from "../src/wallet/root";
import { AppProvider, NO_NETWORK } from "./providers";

vi.mock("@wrackline/sdk", async (orig) => {
  const real = await orig<typeof import("@wrackline/sdk")>();
  return { ...real, monitorAll: vi.fn(), diagnoseWatch: vi.fn() };
});
vi.mock("../src/lib/gateLog", async (orig) => {
  const real = await orig<typeof import("../src/lib/gateLog")>();
  return { ...real, readGateIndex: vi.fn() };
});
const m = vi.mocked(sdk);
const g = vi.mocked(gateLog);

const EMPTY_INDEX: gateLog.GateIndex = { fromBlock: 1n, scannedTo: 10n, head: 10n, events: [], times: { "1": 1_796_400_000 }, complete: true, missing: [], capped: false, readAt: 0 };

function renderApp(hash = "#/overview") {
  window.location.hash = hash;
  return render(<AppProvider clients={{ baseSepolia: { getBalance: vi.fn() } } as unknown as Clients} provider={null} rules={[]}><App /></AppProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  m.monitorAll.mockResolvedValue({ checkedAt: new Date().toISOString(), network: "testnet", overall: "ok", limits: sdk.LIMITS, components: [] });
  m.diagnoseWatch.mockRejectedValue(new Error("offline"));
  g.readGateIndex.mockResolvedValue(EMPTY_INDEX);
});
afterEach(() => { window.location.hash = ""; });

describe("the shell", () => {
  it("renders the sidebar, the top bar with one Connect wallet pill, and no footer", async () => {
    renderApp();
    expect(await screen.findByRole("heading", { level: 1, name: /Home/ })).toBeTruthy();
    const side = screen.getByRole("complementary", { name: "Sidebar" });
    expect(within(side).getByText("When it happens there, it happens here.")).toBeTruthy();
    // The wallet lives in the top bar only: no account card, no sign-in button in the sidebar.
    expect(within(side).queryByRole("button", { name: /Connect wallet|Sign in|browser wallet/i })).toBeNull();
    const bar = document.querySelector<HTMLElement>("header.appbar")!;
    expect(within(bar).getAllByRole("button", { name: "Connect wallet" })).toHaveLength(1);
    expect(within(bar).getByRole("button", { name: "Switch to the light theme" })).toBeTruthy();
    // The app has no footer (the landing and the docs keep theirs).
    expect(screen.queryByRole("contentinfo")).toBeNull();
    expect(document.querySelector(".ft, #site-foot")).toBeNull();
    // Get set up: step 1 is connecting a wallet (create one with a passkey, or a browser wallet).
    expect(screen.getByRole("heading", { name: /Connect a wallet/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/GitHub sign-in|Sign in with GitHub|Privy/);
    // The palette shortcut: "Ctrl K" off Apple platforms (jsdom is Linux), never a glyph Geist lacks.
    const search = within(side).getByRole("button", { name: /Search/ });
    expect(search.querySelector("kbd")?.textContent).toBe("CtrlK");
    expect(search.querySelector("kbd")?.getAttribute("data-platform")).toBe("other");
  });

  it("Connect wallet opens RainbowKit's wallet list with Coinbase Smart Wallet", async () => {
    // The app's real wallet list (src/wallet/wallets.ts), with no network and no EIP-6963 discovery.
    const config = createWalletConfig({ discovery: false, transports: Object.fromEntries(WALLET_CHAINS.map((c) => [c.id, NO_NETWORK])) });
    window.location.hash = "#/home";
    render(<AppProvider clients={{ baseSepolia: { getBalance: vi.fn() } } as unknown as Clients} config={config} rules={[]}><App /></AppProvider>);
    fireEvent.click(await within(document.querySelector<HTMLElement>("header.appbar")!).findByRole("button", { name: "Connect wallet" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Coinbase Smart Wallet")).toBeTruthy();
    expect(within(dialog).getByText("Create a wallet")).toBeTruthy();
    // No WalletConnect project id in tests: no WalletConnect wallets.
    expect(within(dialog).queryByText("WalletConnect")).toBeNull();
  });

  it("the theme toggle switches <html data-theme>, remembers it under wl-theme, and follows the stored value", async () => {
    document.documentElement.setAttribute("data-theme", "dark");
    renderApp();
    await screen.findByRole("heading", { level: 1 });
    const bar = document.querySelector<HTMLElement>("header.appbar")!;
    fireEvent.click(within(bar).getByRole("button", { name: "Switch to the light theme" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(window.localStorage.getItem("wl-theme")).toBe("light");
    // RainbowKit's light variables are on <html> (CSSOM, not an inline <style>: the CSP forbids that).
    expect(document.documentElement.style.getPropertyValue("--rk-colors-accentColor")).toBe("var(--ink)");
    expect(document.querySelector("style")).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: "Switch to the dark theme" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(window.localStorage.getItem("wl-theme")).toBe("dark");
  });

  it("keeps the old hash routes working", () => {
    expect(routeOf("#/monitor").path).toBe("home");
    expect(routeOf("#/overview").path).toBe("home");
    expect(routeOf("#/release").path).toBe("payouts/new");
    expect(routeOf("#/release/lock").path).toBe("payouts/new");
    expect(routeOf("#/nope").path).toBe("home");
    expect(routeOf("#/release/mine").path).toBe("payouts");
    expect(routeOf("#/release/find").path).toBe("payouts");
  });
});

describe("sidebar", () => {
  it("collapses to an icon rail with named icons, remembers it, and expands again", async () => {
    const { unmount } = renderApp();
    const side = await screen.findByRole("complementary", { name: "Sidebar" });
    expect(within(side).getByText("Create a payout")).toBeTruthy();
    // The toggle is at the top, next to the logo, in both states.
    const top = side.querySelector(".side-top")!;
    expect(within(top as HTMLElement).getByRole("button", { name: "Collapse sidebar" })).toBeTruthy();
    fireEvent.click(within(side).getByRole("button", { name: "Collapse sidebar" }));
    expect(window.localStorage.getItem("wrackline.sidebar.collapsed")).toBe("1");
    expect(within(side).queryByText("Create a payout")).toBeNull();
    // Icon-only items keep their names for screen readers and tooltips.
    expect(within(side).getByRole("link", { name: "Home" })).toBeTruthy();
    expect(within(side).getByRole("link", { name: "Payouts" })).toBeTruthy();
    expect(within(side).getByRole("link", { name: "Freeze" })).toBeTruthy();
    unmount();

    renderApp();
    const again = await screen.findByRole("complementary", { name: "Sidebar" });
    expect(within(again.querySelector(".side-top") as HTMLElement).getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
    fireEvent.click(within(again).getByRole("button", { name: "Expand sidebar" }));
    expect(window.localStorage.getItem("wrackline.sidebar.collapsed")).toBe("0");
    expect(within(again).getByText("Create a payout")).toBeTruthy();
  });

  it("survives blocked storage", async () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("SecurityError"); });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("SecurityError"); });
    try {
      renderApp();
      const side = await screen.findByRole("complementary", { name: "Sidebar" });
      fireEvent.click(within(side).getByRole("button", { name: "Collapse sidebar" }));
      expect(within(side).getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });

  it("expandable groups toggle with aria-expanded and mark the current page", async () => {
    renderApp("#/payouts");
    const side = await screen.findByRole("complementary", { name: "Sidebar" });
    const release = within(side).getByRole("button", { name: /^Payouts/ });
    expect(release.getAttribute("aria-expanded")).toBe("true");
    expect(within(side).getByRole("link", { name: "My payouts" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(release);
    expect(release.getAttribute("aria-expanded")).toBe("false");
    expect(within(side).queryByRole("link", { name: "My payouts" })).toBeNull();
    expect(within(side).queryByText("Soon")).toBeNull();
  });
});

describe("guide and the way back to the website", () => {
  it("the sidebar links to the website (the landing page) and the docs", async () => {
    renderApp();
    const side = await screen.findByRole("complementary", { name: "Sidebar" });
    expect(within(side).getByRole("link", { name: "Website" }).getAttribute("href")).toBe("../landing/index.html");
    expect(within(side).getByRole("link", { name: /Docs/ })).toBeTruthy();
  });
  it("the guide has six tracks with links to the pages they use, and Home points to it", async () => {
    renderApp("#/guide");
    expect(await screen.findByRole("heading", { level: 1, name: /Use it end to end/ })).toBeTruthy();
    const tracks = screen.getAllByRole("region").filter((r) => r.classList.contains("guide-track"));
    expect(tracks.map((t) => within(t).getByRole("heading", { level: 2 }).textContent)).toEqual([
      "0. Get set up", "1. A payout that waits for a payment", "2. A payout that waits for a job to end", "3. Freeze a vault on another chain", "4. Net debts", "5. Check it yourself",
    ]);
    expect(within(tracks[1]!).getByRole("link", { name: "Create a payout" }).getAttribute("href")).toBe("#/payouts/new");
    expect(within(tracks[0]!).getByRole("heading", { name: /Connect a wallet \(to do\)/ })).toBeTruthy();
    fireEvent.click(within(tracks[3]!).getAllByRole("checkbox")[0]!);
    expect(JSON.parse(window.localStorage.getItem("wrackline.guide.v1")!)["fz-deposit"]).toBe(true);
    window.location.hash = "#/home";
    expect(await screen.findByRole("link", { name: /Follow the guide/ })).toBeTruthy();
  });
});

describe("command palette", () => {
  it("opens with Ctrl+K and Cmd+K, filters, moves with arrows, runs with Enter", async () => {
    renderApp();
    await screen.findByRole("heading", { level: 1, name: /Home/ });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByRole("combobox", { name: "Search pages and actions" });
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: "my pay" } });
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([expect.stringMatching(/My payouts/)]);
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0]!.id);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(window.location.hash).toBe("#/payouts"));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const again = await screen.findByRole("combobox", { name: "Search pages and actions" });
    fireEvent.change(again, { target: { value: "" } });
    const first = screen.getAllByRole("option")[0]!;
    expect(first.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(again, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]!.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(again, { key: "ArrowUp" });
    fireEvent.keyDown(again, { key: "ArrowUp" });
    expect(screen.getAllByRole("option").at(-1)!.getAttribute("aria-selected")).toBe("true"); // wraps
  });

  it('opens with "/" outside text fields only, and Escape closes it and returns focus', async () => {
    renderApp("#/payouts");
    const field = await screen.findByLabelText("Payout id");
    field.focus();
    fireEvent.keyDown(field, { key: "/" });
    expect(screen.queryByRole("dialog")).toBeNull();

    const docsLink = screen.getAllByRole("link", { name: /Docs/ })[0]!;
    docsLink.focus();
    fireEvent.keyDown(docsLink, { key: "/" });
    const input = await screen.findByRole("combobox", { name: "Search pages and actions" });
    await act(async () => { fireEvent.keyDown(input, { key: "Escape" }); });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(docsLink);
  });

  it("offers Connect a wallet and the theme switch, and no GitHub sign-in", async () => {
    renderApp();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await screen.findByRole("combobox", { name: "Search pages and actions" });
    const labels = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(labels.some((l) => /Connect a wallet/.test(l))).toBe(true);
    expect(labels.some((l) => /Switch to the light theme/.test(l))).toBe(true);
    expect(labels.some((l) => /GitHub/.test(l))).toBe(false);
  });
});
