/**
 * The app shell without Privy (the build has no VITE_PRIVY_APP_ID): it renders with plain wagmi, the account area says
 * GitHub sign-in is off, the sidebar collapses to an icon rail and remembers it, and the command palette works from the
 * keyboard (Cmd/Ctrl+K and "/", arrows, Enter, Escape with focus returned). Chain reads are mocked; no network.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clients } from "@wrackline/sdk";
import * as sdk from "@wrackline/sdk";
import { App } from "../src/App";
import * as gateLog from "../src/lib/gateLog";
import { routeOf } from "../src/routes";
import { AppProvider } from "./providers";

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

describe("no Privy app id: the plain wagmi fallback", () => {
  it("renders the whole shell, says GitHub sign-in is off, and offers browser wallets", async () => {
    renderApp();
    expect(await screen.findByRole("heading", { level: 1, name: /Overview/ })).toBeTruthy();
    const side = screen.getByRole("complementary", { name: "Sidebar" });
    expect(within(side).getByText("GitHub sign-in is off in this build (no Privy app id)")).toBeTruthy();
    expect(within(side).queryByRole("button", { name: /Sign in with GitHub/ })).toBeNull();
    expect(within(side).getByRole("button", { name: "Use a browser wallet" })).toBeTruthy();
    expect(within(side).getByText("When it happens there, it happens here.")).toBeTruthy();
    // Get started follows the same mode: step 1 is a browser wallet here.
    expect(screen.getByRole("heading", { name: /Connect a browser wallet/ })).toBeTruthy();
    // The palette shortcut: "Ctrl K" off Apple platforms (jsdom is Linux), never a glyph Geist lacks.
    const search = within(side).getByRole("button", { name: /Search/ });
    expect(search.querySelector("kbd")?.textContent).toBe("CtrlK");
    expect(search.querySelector("kbd")?.getAttribute("data-platform")).toBe("other");
  });

  it("has the site footer: brand, Project, Built on, the two pills, Quick links and the chips, with relative links", async () => {
    renderApp();
    const footer = await screen.findByRole("contentinfo");
    for (const t of ["Project", "Built on", "Quick links"]) expect(within(footer).getByRole("heading", { level: 2, name: t })).toBeTruthy();
    for (const t of ["Testnet only", "Not independently audited", "© 2026 Wrackline"]) expect(within(footer).getByText(t)).toBeTruthy();
    expect(within(footer).getByText("When it happens there, it happens here.")).toBeTruthy();
    const href = (name: RegExp | string) => within(footer).getByRole("link", { name }).getAttribute("href");
    // The app lives at docs/moodboard/app/: the landing and the docs are its siblings, so these are relative.
    expect(href(/Open the landing page/)).toBe("../landing/index.html");
    expect(href(/Read the docs/)).toBe("../docs/index.html");
    expect(href("Docs")).toBe("../docs/index.html");
    expect(href("Evidence")).toBe("../docs/evidence/post-audit.html");
    expect(href("Release")).toBe("../docs/learn/release.html");
    expect(href("Board")).toBe("../landing/index.html#board");
    expect(href("Limits")).toBe("../docs/learn/limits.html");
    expect(href("Not independently audited")).toBe("../docs/learn/security.html");
    // GitHub stays absolute.
    expect(href(/GitHub repo/)).toBe("https://github.com/Jaydearcadian/Wrackline");
    expect(href(/Audit/)).toBe("https://github.com/Jaydearcadian/Wrackline/blob/devtools-webapp/docs/AUDIT.md");
    for (const [name, url] of [["Reactive Network", "https://reactive.network"], ["Base", "https://base.org"], ["Ethereum", "https://ethereum.org"]]) {
      const a = within(footer).getByRole("link", { name });
      expect(a.getAttribute("href")).toBe(url);
      expect(a.querySelector("img")?.getAttribute("alt")).toBe("");
    }
    expect(within(footer).queryByText("Open the board")).toBeNull();
    // No glyphs the vendored Geist subsets lack: the arrows are SVG.
    expect(footer.textContent).not.toMatch(/[\u2192\u2197\u2318\u2713]/);
  });

  it("keeps the old hash routes working", () => {
    expect(routeOf("#/monitor").path).toBe("overview");
    expect(routeOf("#/release").path).toBe("release/lock");
    expect(routeOf("#/nope").path).toBe("overview");
    expect(routeOf("#/release/mine").path).toBe("release/mine");
  });
});

describe("sidebar", () => {
  it("collapses to an icon rail with named icons, remembers it, and expands again", async () => {
    const { unmount } = renderApp();
    const side = await screen.findByRole("complementary", { name: "Sidebar" });
    expect(within(side).getByText("Lock a payout")).toBeTruthy();
    fireEvent.click(within(side).getByRole("button", { name: "Collapse sidebar" }));
    expect(window.localStorage.getItem("wrackline.sidebar.collapsed")).toBe("1");
    expect(within(side).queryByText("Lock a payout")).toBeNull();
    // Icon-only items keep their names for screen readers and tooltips.
    expect(within(side).getByRole("link", { name: "Overview" })).toBeTruthy();
    expect(within(side).getByRole("link", { name: "Release" })).toBeTruthy();
    unmount();

    renderApp();
    const again = await screen.findByRole("complementary", { name: "Sidebar" });
    expect(within(again).getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
    fireEvent.click(within(again).getByRole("button", { name: "Expand sidebar" }));
    expect(window.localStorage.getItem("wrackline.sidebar.collapsed")).toBe("0");
    expect(within(again).getByText("Lock a payout")).toBeTruthy();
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
    renderApp("#/release/find");
    const side = await screen.findByRole("complementary", { name: "Sidebar" });
    const release = within(side).getByRole("button", { name: /^Release/ });
    expect(release.getAttribute("aria-expanded")).toBe("true");
    expect(within(side).getByRole("link", { name: "Find a proof" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(release);
    expect(release.getAttribute("aria-expanded")).toBe("false");
    expect(within(side).queryByRole("link", { name: "Find a proof" })).toBeNull();
    expect(within(side).getByText("Soon")).toBeTruthy();
  });
});

describe("command palette", () => {
  it("opens with Ctrl+K and Cmd+K, filters, moves with arrows, runs with Enter", async () => {
    renderApp();
    await screen.findByRole("heading", { level: 1, name: /Overview/ });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByRole("combobox", { name: "Search pages and actions" });
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: "commit" } });
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([expect.stringMatching(/My commitments/)]);
    expect(input.getAttribute("aria-activedescendant")).toBe(options[0]!.id);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(window.location.hash).toBe("#/release/mine"));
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
    renderApp("#/release/find");
    const field = await screen.findByLabelText("Commitment id");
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

  it("offers the sign-in actions that exist in this build", async () => {
    renderApp();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await screen.findByRole("combobox", { name: "Search pages and actions" });
    const labels = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(labels.some((l) => /Use a browser wallet/.test(l))).toBe(true);
    expect(labels.some((l) => /Sign in with GitHub/.test(l))).toBe(false);
  });
});
