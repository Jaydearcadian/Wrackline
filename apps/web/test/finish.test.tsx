/**
 * The finishing pass: plain review sentences (src/lib/plain.ts), the board's retry after a rate-limited read
 * (src/lib/monitor.ts), the over-time chart (columns, local time with the zone, the tooltip inside the plot), the
 * palette shortcut per platform, the account card signed in with GitHub, and Get started in both builds.
 * No network: chain reads are mocked.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeFunctionData, erc20Abi, parseEther, type Address, type Hex } from "viem";
import * as sdk from "@wrackline/sdk";
import type { Clients, ComponentReport, MonitorReport, PreparedTx } from "@wrackline/sdk";
import { AccountCard } from "../src/components/Account";
import { bucketLabel, OverTimeChart, zoneName } from "../src/components/Chart";
import { isApplePlatform, PaletteShortcut } from "../src/components/Shortcut";
import { hourlySeries, type GateEvent, type GateIndex } from "../src/lib/gateLog";
import { prepareMintTestUsdc } from "../src/lib/harness";
import { monitorWithRetry, onlySections, retryOnce } from "../src/lib/monitor";
import { humanAmount, localTime, plainStep, plainText } from "../src/lib/plain";
import { OverviewPage } from "../src/pages/Overview";
import { AppProvider, fakeWallet } from "./providers";

vi.mock("@wrackline/sdk", async (orig) => {
  const real = await orig<typeof import("@wrackline/sdk")>();
  return { ...real, monitorAll: vi.fn(), diagnoseWatch: vi.fn() };
});
const m = vi.mocked(sdk);

const D = sdk.DEPLOYMENTS;
const ME = "0x1d771Ec828755949f4D3701647667F1F17051239" as Address;
const OTHER = "0x00000000000000000000000000000000000Fa110" as Address;
const NOW = 1_796_400_000; // a fixed "now" for times

describe("plain review sentences (problem 2)", () => {
  const commit = (label: string, topic0: bigint | Hex = 0n, source: "cleara" | "talos" = "cleara", ben = ME) => {
    const originChainId = source === "cleara" ? 11155111n : 84532n;
    const originContract = source === "cleara" ? D.live.sepolia.clearaSettlementAdapter : D.live.baseSepolia.talosSagaVault;
    const key = source === "cleara" ? sdk.clearaObligationKey(label) : sdk.talosSagaKey(label);
    return {
      key,
      steps: sdk.prepareCommit(D.live.baseSepolia.gate, { originChainId, originContract, key, sponsor: ME, beneficiary: ben, token: D.live.baseSepolia.talosTestUsdc, amount: 1_000_000n, minOriginAmount: 0n, reclaimAfter: BigInt(NOW + 900), requiredTopic0: topic0 }),
    };
  };

  it("lock: a human amount, a short address, the label, the origin chain and a local time; no hex dump, no caps", () => {
    const { key, steps } = commit("audit-3");
    const ctx = { me: ME, keyLabels: { [key.toLowerCase()]: "audit-3" }, nowSeconds: NOW };
    const approve = plainStep(steps[0]!, ctx);
    expect(plainText(approve)).toBe("Allow the Wrackline gate to take 1.00 test USDC from your wallet. Needed for the next step; nothing moves yet.");
    const lock = plainStep(steps[1]!, ctx);
    expect(plainText(lock)).toBe(`Lock 1.00 test USDC for 0x1d77…1239 (you). Pays out when Cleara settles obligation 'audit-3' on Ethereum Sepolia. You can take it back after ${localTime(NOW + 900, undefined, NOW)} if nothing happens.`);
    expect(lock.text).toContainEqual({ addr: ME, chain: "baseSepolia" });
    expect(lock.note).toBe("Lock it before the event happens: a proof recorded before this lock can never release it.");
    for (const p of [approve, lock]) expect(plainText(p)).not.toMatch(/0x[0-9a-fA-F]{12,}|COMMIT|AFTER|base units|requiredTopic0/);
    // The SDK's developer description is unchanged (it goes to Developer details).
    expect(steps[1]!.description).toMatch(/COMMIT BEFORE THE EVENT/);
  });

  it("lock: Talos outcomes, someone else as beneficiary, and a raw key without a label", () => {
    expect(plainText(plainStep(commit("s-1", sdk.TOPICS.talosSagaRecovered, "talos").steps[1]!, { me: ME, keyLabels: { [sdk.talosSagaKey("s-1").toLowerCase()]: "s-1" }, nowSeconds: NOW })))
      .toMatch(/Pays out when Talos saga 's-1' recovers on Base Sepolia\./);
    expect(plainText(plainStep(commit("s-1", sdk.TOPICS.talosSagaRolledBack, "talos").steps[1]!, { nowSeconds: NOW }))).toMatch(/Talos saga with key 0x[0-9a-f]{4}…[0-9a-f]{4} rolls back on Base Sepolia/);
    expect(plainText(plainStep(commit("s-1", 0n, "talos").steps[1]!, { nowSeconds: NOW }))).toMatch(/ends \(recovered or rolled back\)/);
    expect(plainText(plainStep(commit("x", 0n, "cleara", OTHER).steps[1]!, { me: ME, nowSeconds: NOW }))).toMatch(/^Lock 1\.00 test USDC for 0x0000…a110\. /);
  });

  it("release, reclaim, claim, mint, watch and gate top-ups", () => {
    const gate = D.live.baseSepolia.gate;
    const id = `0x${"ab".repeat(32)}` as Hex;
    const commitment = { amount: 2_500_000n, token: D.live.baseSepolia.talosTestUsdc, beneficiary: OTHER, reclaimAfter: BigInt(NOW - 60) };
    expect(plainText(plainStep(sdk.prepareRelease(gate, id, id), { me: ME, commitment }))).toBe("Release 2.50 test USDC to 0x0000…a110. The proof is on the gate, so anyone may send this; it can only pay the beneficiary.");
    expect(plainText(plainStep(sdk.prepareReclaim(gate, id), { me: ME, commitment, nowSeconds: NOW }))).toBe(`Take back 2.50 test USDC you locked. Allowed because the reclaim time (${localTime(NOW - 60, undefined, NOW)}) has passed and no proof has landed.`);
    expect(plainText(plainStep(sdk.prepareClaim(gate, D.live.baseSepolia.talosTestUsdc), { amount: 1_000_000n }))).toBe("Claim 1.00 test USDC the gate is holding for you. It was released to you but could not be sent directly.");
    expect(plainText(plainStep(prepareMintTestUsdc(ME, 100_000_000n), { me: ME }))).toBe("Mint 100.00 test USDC to 0x1d77…1239 (you). Free testnet tokens with no value.");
    const watch = plainStep(sdk.prepareDepositToWatch(D.live.lasna.watch, parseEther("0.5")));
    expect(plainText(watch)).toMatch(/^Add 0\.50 REACT to the gas balance of the release watch 0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4} on Reactive Lasna\. It pays off any debt first\./);
    expect(plainText(watch)).not.toMatch(/Sends/); // the amount is already in the sentence
    expect(plainText(plainStep(sdk.prepareDepositToGate(gate, parseEther("0.001"))))).toMatch(/^Add 0\.001 ETH to the callback gas of the Wrackline gate 0x.{4}….{4} on Base Sepolia\./);
  });

  it("an unknown call names the function and contract, and any value is always said (W-07)", () => {
    const tx: PreparedTx = { chain: "baseSepolia", chainId: 84532, to: OTHER, value: 10n ** 17n, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [ME, 1n] }), description: "x", requires: [] };
    expect(plainText(plainStep(tx))).toBe("Call transfer on the contract 0x0000…a110. Sends 0.10 ETH with it.");
    expect(plainText(plainStep({ ...tx, data: "0xdeadbeef" }))).toBe("Send a transaction to the contract 0x0000…a110. Sends 0.10 ETH with it.");
  });

  it("amounts and times read like people write them", () => {
    expect(humanAmount(1_000_000n, 6)).toBe("1.00");
    expect(humanAmount(1_250_750_000n, 6)).toBe("1,250.75");
    expect(humanAmount(1n, 6)).toBe("0.000001");
    expect(localTime(NOW, "en-GB", NOW)).toMatch(/^\d\d:\d\d \S+/); // today: just the time and the zone
    expect(localTime(NOW + 3 * 86_400, "en-US", NOW)).toMatch(/^[A-Z][a-z]{2} \d{1,2}, /); // another day: the date too
  });
});

describe("the board retries a rate-limited read once (problem 3)", () => {
  const comp = (id: string, status: ComponentReport["status"], metrics: Record<string, string> = {}): ComponentReport =>
    ({ id, slice: id, name: id, status, findings: [], headline: "", metrics, addresses: {}, ...(status === "unknown" ? { error: "The upstream RPC answered HTTP 429." } : {}) }) as unknown as ComponentReport;
  const report = (components: ComponentReport[]): MonitorReport => ({ checkedAt: "t", network: "testnet", overall: components.some((c) => c.status === "unknown") ? "unknown" : "ok", components, limits: sdk.LIMITS });

  it("a component that failed with 429 and answers the second time shows the number", async () => {
    const read = vi.fn()
      .mockResolvedValueOnce(report([comp("wrackline-live", "ok"), comp("clearing", "unknown")]))
      .mockResolvedValueOnce(report([comp("wrackline-live", "unknown"), comp("clearing", "ok", { epochsCleared: "1" })]));
    const r = await monitorWithRetry({} as Clients, { delayMs: 0, read });
    expect(read).toHaveBeenCalledTimes(2);
    expect(r.components.map((c) => c.status)).toEqual(["ok", "ok"]); // the first good read is kept, the retry fills the gap
    expect(r.components[1]!.metrics.epochsCleared).toBe("1");
    expect(r.overall).toBe("ok");
    // The retry reads only the failed section: a dozen calls, not the full hundred into the same rate limit.
    const retried = read.mock.calls[1]![1].deployments;
    expect(Object.keys(retried).filter((k) => ["live", "failureDemo", "breaker", "detection", "clearing"].includes(k))).toEqual(["clearing"]);
    expect(retried.infrastructure).toEqual(D.infrastructure);
    expect(onlySections(["wrackline-live", "breaker-detection"]).live).toBe(D.live);
  });

  it("unknown twice stays Unverified; all good reads once; a failing retry keeps the first report", async () => {
    const bad = report([comp("clearing", "unknown")]);
    expect((await monitorWithRetry({} as Clients, { delayMs: 0, read: vi.fn().mockResolvedValue(bad) })).components[0]!.status).toBe("unknown");
    const once = vi.fn().mockResolvedValue(report([comp("clearing", "ok")]));
    await monitorWithRetry({} as Clients, { delayMs: 0, read: once });
    expect(once).toHaveBeenCalledTimes(1);
    const throws = vi.fn().mockResolvedValueOnce(bad).mockRejectedValueOnce(new Error("429"));
    expect((await monitorWithRetry({} as Clients, { delayMs: 0, read: throws })).overall).toBe("unknown");
  });

  it("retryOnce: one more try after a throw, then the error", async () => {
    const f = vi.fn().mockRejectedValueOnce(new Error("429")).mockResolvedValueOnce(7);
    expect(await retryOnce(f, { delayMs: 0 })).toBe(7);
    await expect(retryOnce(vi.fn().mockRejectedValue(new Error("down")), { delayMs: 0 })).rejects.toThrow("down");
  });
});

describe("the over-time chart (problem 4)", () => {
  // The live gate after the redeploy (read from Base Sepolia's logs): deployed in block 67,410,466 at 17:06:02 UTC on
  // 2026-12-04; Proven at 17:31:11 and 17:31:43, Wracklined at 17:32:51 and 17:45:35.
  const T = (hms: string) => Date.parse(`2026-12-04T${hms}Z`) / 1000;
  const ev = (kind: GateEvent["kind"], block: bigint): GateEvent => ({ kind, block, logIndex: 0, tx: "0x" as Hex, args: {} });
  const idx: GateIndex = {
    fromBlock: 67_410_466n, scannedTo: 67_529_371n, head: 67_529_371n, complete: true, missing: [], capped: false, readAt: 0,
    events: [ev("Committed", 67_417_678n), ev("Proven", 67_418_014n), ev("Proven", 67_418_175n), ev("Wracklined", 67_418_511n), ev("Wracklined", 67_422_331n), ev("Reclaimed", 67_422_464n)],
    times: { "67410466": T("17:06:02"), "67417678": T("17:30:04"), "67418014": T("17:31:11"), "67418175": T("17:31:43"), "67418511": T("17:32:51"), "67422331": T("17:45:35"), "67422464": T("17:46:01") },
  };

  it("puts the 2 proofs and 2 payouts since the redeploy in the 17:00 UTC hour, and nothing after", () => {
    const s = hourlySeries(idx, T("23:20:00"));
    expect(s.unplaced).toBe(0);
    expect(s.buckets[0]).toEqual({ start: T("17:00:00"), proven: 2, released: 2 });
    expect(s.buckets).toHaveLength(7); // 17:00 to 23:00
    expect(s.buckets.slice(1).every((b) => b.proven === 0 && b.released === 0)).toBe(true);
  });

  it("draws one column per series per hour with events, names the zone, and reads each hour from the keyboard", () => {
    const { buckets } = hourlySeries(idx, T("23:20:00"));
    const { container } = render(<OverTimeChart buckets={buckets} />);
    expect(container.querySelectorAll("rect.bar-blue")).toHaveLength(1);
    expect(container.querySelectorAll("rect.bar-green")).toHaveLength(1);
    expect(container.querySelector("path")).toBeNull(); // no line drawn between hours
    const zone = zoneName(buckets[0]!.start);
    expect(screen.getByText(`Hours in your time zone (${zone})`)).toBeTruthy();
    const svg = screen.getByRole("img", { name: new RegExp(`times in ${zone}`) });
    fireEvent.keyDown(svg, { key: "Home" });
    expect(screen.getByText(`${bucketLabel(buckets[0]!.start)}: 2 proven, 2 released.`)).toBeTruthy();
    // The tooltip sits right of the guide on the left, and left of it on the right: it never leaves the plot.
    const tip = () => container.querySelector(".chart-tip") as HTMLElement;
    expect(tip().style.left).not.toBe("");
    fireEvent.keyDown(svg, { key: "End" });
    expect(tip().style.right).not.toBe("");
    expect(tip().style.left).toBe("");
  });
});

describe("the palette shortcut per platform (problem 1)", () => {
  it("is ⌘K (drawn) on Apple platforms and Ctrl K elsewhere", () => {
    expect(isApplePlatform({ platform: "MacIntel", userAgent: "" })).toBe(true);
    expect(isApplePlatform({ platform: "", userAgent: "", userAgentData: { platform: "macOS" } })).toBe(true);
    expect(isApplePlatform({ platform: "iPhone", userAgent: "" })).toBe(true);
    expect(isApplePlatform({ platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0)" })).toBe(false);
    expect(isApplePlatform({ platform: "Linux x86_64", userAgent: "" })).toBe(false);
    const { container, rerender } = render(<PaletteShortcut apple />);
    expect(container.querySelector("svg.cmd-glyph")).toBeTruthy();
    expect(container.textContent).toBe("K");
    rerender(<PaletteShortcut apple={false} />);
    expect(container.textContent).toBe("CtrlK");
  });

  it("no source file prints a glyph the vendored Geist subsets lack (→ ↗ ⌘ ✓, checked against their cmap)", () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|css)$/.test(f)) files.push(p); } };
    walk(resolve(__dirname, "../src"));
    const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
    const bad = files.filter((f) => /[\u2192\u2197\u2318\u2713\u2714]/.test(strip(readFileSync(f, "utf8"))));
    expect(bad).toEqual([]);
  });
});

describe("account card and Get started (problem 6 and the DoD)", () => {
  const clients = () => ({ baseSepolia: { getBalance: vi.fn().mockResolvedValue(parseEther("0.002")) } }) as unknown as Clients;

  it("signed in with GitHub: avatar, @handle, short address; menu has copy, explorer, Get test ETH, sign out", async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    render(
      <AppProvider clients={clients()} provider={fakeWallet(ME).p} auth={{ mode: "privy", signedIn: true, github: "octocat", githubAvatar: "https://avatars.githubusercontent.com/u/583231?s=64&v=4", embedded: true, signOut }}>
        <AccountCard collapsed={false} />
      </AppProvider>,
    );
    expect(await screen.findByText("@octocat")).toBeTruthy();
    expect(screen.getByText(/0x1d77…1239/)).toBeTruthy();
    expect(document.querySelector("img.avatar-img")?.getAttribute("src")).toBe("https://avatars.githubusercontent.com/u/583231?s=64&v=4");
    fireEvent.click(screen.getByRole("button", { name: /Account menu for @octocat/ }));
    const menu = screen.getByRole("menu", { name: "Account" });
    expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent?.trim())).toEqual(["Copy address", "View on explorer", "Get test ETH", "Sign out"]);
    expect(within(menu).getByRole("menuitem", { name: /View on explorer/ }).getAttribute("href")).toBe(`https://sepolia.basescan.org/address/${ME}`);
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Get test ETH/ }));
    expect(await screen.findByText("You have 0.002 ETH on Base Sepolia.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Base Sepolia faucets/ }).getAttribute("href")).toBe("https://docs.base.org/base-chain/tools/network-faucets");
    fireEvent.click(screen.getByRole("button", { name: /Account menu/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Sign out/ }));
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("a browser wallet: the drawn avatar and 'Browser wallet', no remote image", async () => {
    render(<AppProvider clients={clients()} provider={fakeWallet(ME).p}><AccountCard collapsed={false} /></AppProvider>);
    expect(await screen.findByText("Browser wallet")).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector(".avatar")).toBeTruthy();
  });

  describe("Get started step 1 follows the build", () => {
    beforeEach(() => {
      m.monitorAll.mockResolvedValue({ checkedAt: "t", network: "testnet", overall: "ok", components: [], limits: sdk.LIMITS });
      m.diagnoseWatch.mockRejectedValue(new Error("offline"));
    });
    const step1 = () => within(screen.getByRole("region", { name: "Get started" })).getAllByRole("heading", { level: 3 })[0]!;

    it("no Privy app id: Connect a browser wallet, with the reason GitHub is off", async () => {
      render(<AppProvider clients={clients()} provider={null}><OverviewPage /></AppProvider>);
      await waitFor(() => expect(step1().textContent).toMatch(/^Connect a browser wallet/));
      expect(screen.getByText(/GitHub sign-in is off in this build \(no Privy app id\)\./)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Use a browser wallet" })).toBeTruthy();
    });

    it("Privy build: Sign in with GitHub, and the button opens Privy's login", async () => {
      const signInWithGitHub = vi.fn();
      render(<AppProvider clients={clients()} provider={null} auth={{ mode: "privy", note: undefined, signInWithGitHub }}><OverviewPage /></AppProvider>);
      await waitFor(() => expect(step1().textContent).toMatch(/^Sign in with GitHub/));
      expect(screen.queryByText(/Connect a browser wallet/)).toBeNull();
      fireEvent.click(within(screen.getByRole("region", { name: "Get started" })).getByRole("button", { name: "Sign in" }));
      expect(signInWithGitHub).toHaveBeenCalledOnce();
    });

    it("Privy build, signed in: done, with the GitHub handle", async () => {
      render(<AppProvider clients={clients()} provider={fakeWallet(ME).p} auth={{ mode: "privy", signedIn: true, github: "octocat", signInWithGitHub: vi.fn() }}><OverviewPage /></AppProvider>);
      expect(await screen.findByText("Signed in as @octocat.")).toBeTruthy();
      expect(step1().textContent).toMatch(/^Sign in with GitHub \(done\)/);
    });
  });
});
