// W-08 amount parsing, W-09 CSP and CCIP-read (plus Privy's documented origins), W-10 harness policy, W-12 wallet
// discovery (now wagmi's EIP-6963 multi-injected discovery).
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { encodeFunctionData, parseEther } from "viem";
import { describe, expect, it, vi } from "vitest";
import { abis, CHAINS, DEPLOYMENTS, simulateTransaction, type Clients } from "@wrackline/sdk";
import { AccountCard } from "../src/components/Account";
import { MAX_REACT_TOP_UP } from "../src/components/Funding";
import { AppProvider, defaultClients, useApp } from "../src/lib/context";
import { InputError, parseAmount, parseNativeAmount } from "../src/lib/format";
import { harnessPolicyReasons, MAX_HARNESS_MINT, prepareMintTestUsdc, WEB_RULES } from "../src/lib/harness";
import { checkRpcUrl, contentSecurityPolicy, DEFAULT_RPC, looksKeyed, PRIVY_CSP, rpcUrls } from "../src/lib/rpc";
import { MAX_GATE_TOP_UP } from "../src/pages/release";
import { WALLET_CHAINS } from "../src/wallet/chains";
import { createPlainConfig, PlainWalletRoot } from "../src/wallet/plain";
import { NO_NETWORK, type Eip1193 } from "./providers";

const ME = "0x1d771Ec828755949f4D3701647667F1F17051239" as const;
const OTHER = "0x2E882fD939866A5Af5e4812758778f2f28162340" as const;

describe("W-08: strict decimal amounts", () => {
  it("rejects exponent, hex, sign, separators, bare dots and non-ASCII digits", () => {
    for (const bad of ["1e18", "1E2", "0x10", "-1", "+1", "1,000", "1_000", ".5", "5.", "1..2", "1.2.3", "Infinity", "NaN", " ", "", "١", "１", "0.5 ETH"]) {
      expect(() => parseAmount(bad, 18), bad).toThrow(InputError);
    }
    expect(() => parseAmount("9".repeat(81), 18)).toThrow(InputError);
  });
  it("refuses more decimals than the token has instead of rounding to zero (the audit's repro)", () => {
    expect(() => parseAmount("0.0000000000000000004", 18)).toThrow(/at most 18 decimal places/);
    expect(parseAmount("0.000000000000000001", 18)).toBe(1n);
    expect(parseAmount(" 0.5 ", 18)).toBe(5n * 10n ** 17n);
    expect(() => parseAmount("0.000", 18)).toThrow(/more than zero/);
  });
  it("caps native top-ups as bigint, exactly at the bound", () => {
    expect(parseNativeAmount("10", "REACT", MAX_REACT_TOP_UP)).toBe(parseEther("10"));
    expect(() => parseNativeAmount("10.000000000000000001", "REACT", MAX_REACT_TOP_UP)).toThrow(/more than 10 REACT/);
    expect(parseNativeAmount("1", "ETH", MAX_GATE_TOP_UP)).toBe(parseEther("1"));
    expect(() => parseNativeAmount("1.000000000000000001", "ETH", MAX_GATE_TOP_UP)).toThrow(/more than 1 ETH/);
    expect(() => parseNativeAmount("1e1", "REACT", MAX_REACT_TOP_UP)).toThrow(InputError);
  });
});

describe("W-09: CSP, RPC endpoints and CCIP-read", () => {
  it("defaults are the SDK's public endpoints", () => {
    for (const k of ["sepolia", "baseSepolia", "lasna"] as const) expect(DEFAULT_RPC[k]).toBe(CHAINS[k].defaultRpc);
  });
  it("builds connect-src from exactly the endpoints in use, and locks everything else to self or none", () => {
    const csp = contentSecurityPolicy({});
    const dir = Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));
    expect(dir["connect-src"]).toEqual(["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.base.org", "https://lasna-rpc.rnk.dev"]);
    expect(dir["default-src"]).toEqual(["'none'"]);
    expect(dir["script-src"]).toEqual(["'self'"]);
    expect(dir["style-src"]).toEqual(["'self'"]);
    for (const d of ["object-src", "base-uri", "form-action", "frame-src"]) expect(dir[d]).toEqual(["'none'"]);
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/);

    const over = contentSecurityPolicy({ VITE_WRACKLINE_RPC_BASE_SEPOLIA: "https://base-sepolia.example.org/", VITE_WRACKLINE_RPC_LASNA: "http://127.0.0.1:8545" });
    expect(over).toContain("connect-src https://ethereum-sepolia-rpc.publicnode.com https://base-sepolia.example.org http://127.0.0.1:8545;");
    expect(over).not.toContain("sepolia.base.org");
  });
  it("refuses RPC URLs that are plain http off loopback or carry credentials", () => {
    expect(() => checkRpcUrl("X", "http://sepolia.base.org")).toThrow(/must be https/);
    expect(() => checkRpcUrl("X", "https://user:pw@rpc.example.org")).toThrow(/user or password/);
    expect(() => checkRpcUrl("X", "javascript:alert(1)")).toThrow(/must be https/);
    expect(() => checkRpcUrl("X", "not a url")).toThrow(/not a URL/);
    expect(() => contentSecurityPolicy({ VITE_WRACKLINE_RPC_SEPOLIA: "http://evil.example" })).toThrow(/VITE_WRACKLINE_RPC_SEPOLIA/);
    expect(rpcUrls({ VITE_WRACKLINE_RPC_SEPOLIA: "  " }).sepolia).toBe(DEFAULT_RPC.sepolia);
    expect(looksKeyed("https://eth-sepolia.g.alchemy.com/v2/abc")).toBe(true);
    expect(looksKeyed("https://sepolia.base.org")).toBe(false);
  });
  it("with a Privy app id, adds exactly the origins Privy's CSP guide lists, and nothing to the no-Privy build", () => {
    const plain = contentSecurityPolicy({});
    expect(plain).not.toMatch(/privy|walletconnect|walletlink|cloudflare|unsafe-inline|blob:|child-src/);
    const csp = contentSecurityPolicy({ VITE_PRIVY_APP_ID: "clxxxxxxxxxxxxxxxxxxxxxxx" });
    const dir = Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));
    expect(dir["connect-src"]).toEqual(["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.base.org", "https://lasna-rpc.rnk.dev", ...PRIVY_CSP.connect]);
    expect(dir["frame-src"]).toEqual([...PRIVY_CSP.frame]);
    expect(dir["child-src"]).toEqual([...PRIVY_CSP.child]);
    expect(dir["script-src"]).toEqual(["'self'", "https://challenges.cloudflare.com"]);
    expect(dir["style-src"]).toEqual(["'self'", "'unsafe-inline'"]);
    // blob: from Privy's guide; the GitHub avatar origin for the signed-in user's picture (the app's own use).
    expect(dir["img-src"]).toEqual(["'self'", "data:", "blob:", "https://avatars.githubusercontent.com"]);
    for (const d of ["default-src", "object-src", "base-uri", "form-action", "worker-src"]) expect(dir[d]).toEqual(["'none'"]);
    expect(csp).not.toMatch(/unsafe-eval/);
    expect(PRIVY_CSP.connect).toContain("https://auth.privy.io");
    expect(PRIVY_CSP.frame).toContain("https://auth.privy.io");
  });

  it("creates every read client with CCIP-read off", () => {
    const c = defaultClients();
    for (const k of ["sepolia", "baseSepolia", "lasna"] as const) {
      expect(c[k].ccipRead).toBe(false);
      expect(c[k].chain?.id).toBe(CHAINS[k].chain.id);
    }
  });
});

describe("W-10: demo harness scope", () => {
  const usdc = DEPLOYMENTS.live.baseSepolia.talosTestUsdc;
  const mintData = (to: string, n: bigint) => encodeFunctionData({ abi: abis.talosTestUsdcAbi, functionName: "mint", args: [to as `0x${string}`, n] });

  it("lets the demo mint go only to the connected account and caps it", () => {
    expect(harnessPolicyReasons({ chain: "baseSepolia", to: usdc, data: mintData(ME, 1n) }, ME)).toEqual([]);
    expect(harnessPolicyReasons({ chain: "baseSepolia", to: usdc, data: mintData(ME, MAX_HARNESS_MINT) }, ME.toLowerCase() as `0x${string}`)).toEqual([]);
    expect(harnessPolicyReasons({ chain: "baseSepolia", to: usdc, data: mintData(OTHER, 1n) }, ME).join()).toMatch(/only to the connected account/);
    expect(harnessPolicyReasons({ chain: "baseSepolia", to: usdc, data: mintData(ME, MAX_HARNESS_MINT + 1n) }, ME).join()).toMatch(/capped/);
    expect(() => prepareMintTestUsdc(ME, MAX_HARNESS_MINT + 1n)).toThrow(InputError);
    // Not a harness call: no extra rule (the allowlist decides).
    expect(harnessPolicyReasons({ chain: "baseSepolia", to: DEPLOYMENTS.breaker.baseSepolia.vault, data: "0x2e1a7d4d" }, ME)).toEqual([]);
  });

  it("the web allowlist refuses harness calldata that is not the canonical encoding", async () => {
    const data = `${mintData(ME, 1n)}00` as `0x${string}`;
    const sim = await simulateTransaction({} as Clients, { chain: "baseSepolia", from: ME, to: usdc, data }, WEB_RULES());
    expect(sim.allowed).toBe(false);
    expect(sim.reasons.join()).toMatch(/canonical|decode/);
    const emit = encodeFunctionData({ abi: [{ type: "function", name: "emitWithdrawal", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [], stateMutability: "nonpayable" }], functionName: "emitWithdrawal", args: [ME, 1n] });
    const sim2 = await simulateTransaction({} as Clients, { chain: "sepolia", from: ME, to: DEPLOYMENTS.detection.sepolia.metricEmitter, data: emit, value: 1n }, WEB_RULES());
    expect(sim2.allowed).toBe(false); // value on a non-payable harness call
  });
});

function fakeProvider(account: string) {
  const p: Eip1193 = {
    request: vi.fn(async ({ method }: { method: string }) => {
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [account];
      if (method === "eth_chainId") return "0x14a34";
      if (method === "wallet_requestPermissions") throw Object.assign(new Error("no"), { code: -32601 });
      throw new Error(`unexpected ${method}`);
    }),
    on: () => undefined,
    removeListener: () => undefined,
  };
  return p;
}

/** Make window answer eip6963:requestProvider with the given announcements, like installed extensions do. */
function announceOn(target: EventTarget, wallets: { uuid: string; name: string; rdns: string; provider: unknown }[]) {
  const answer = () => wallets.forEach((w) => target.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: w.uuid, name: w.name, rdns: w.rdns, icon: "data:image/svg+xml,<svg/>" }, provider: w.provider }) })));
  target.addEventListener("eip6963:requestProvider", answer);
  answer();
  return () => target.removeEventListener("eip6963:requestProvider", answer);
}

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe("W-12: wallet discovery through wagmi (EIP-6963)", () => {
  it("lists every announced wallet by name, connects the one picked, and switching drops the previous account", async () => {
    const first = fakeProvider(ME);
    const second = fakeProvider(OTHER);
    const stop = announceOn(window, [{ uuid: "a", name: "First wallet", rdns: "dev.test.first", provider: first }, { uuid: "b", name: "Second wallet", rdns: "dev.test.second", provider: second }]);
    function Who() { const { account } = useApp(); return <span data-testid="who">{account ?? "none"}</span>; }
    try {
      const config = createPlainConfig({ discovery: true, transports: Object.fromEntries(WALLET_CHAINS.map((c) => [c.id, NO_NETWORK])), storage: memory() });
      render(<PlainWalletRoot config={config}><AppProvider clients={{} as Clients} rules={[]}><AccountCard collapsed={false} /><Who /></AppProvider></PlainWalletRoot>);
      // No Privy app id in this build: the account area says so, calmly, and offers browser wallets.

      // A wallet that already authorised the site (eth_accounts answers) is reconnected silently, as before: no prompt.
      await waitFor(() => expect(screen.getByTestId("who").textContent).toBe(ME));
      expect(first.request).not.toHaveBeenCalledWith({ method: "eth_requestAccounts" });
      fireEvent.click(screen.getByRole("button", { name: /Account menu/ }));
      fireEvent.click(await screen.findByRole("menuitem", { name: /Use another wallet/ }));
      const list = await screen.findByRole("group", { name: "Browser wallets" });
      expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(["First wallet", "Second wallet"]);
      await act(async () => { fireEvent.click(within(list).getByRole("button", { name: "Second wallet" })); });
      await waitFor(() => expect(screen.getByTestId("who").textContent).toBe(OTHER));
      expect(screen.queryByText(ME)).toBeNull();
    } finally {
      stop();
    }
  });

  it("with no announcement and no window.ethereum there is no wallet to offer, and reading still works", async () => {
    const config = createPlainConfig({ discovery: true, transports: Object.fromEntries(WALLET_CHAINS.map((c) => [c.id, NO_NETWORK])), storage: memory() });
    render(<PlainWalletRoot config={config}><AppProvider clients={{} as Clients} rules={[]}><AccountCard collapsed={false} /></AppProvider></PlainWalletRoot>);
    fireEvent.click(screen.getByRole("button", { name: "Use a browser wallet" }));
    expect(await screen.findByText(/No browser wallet found\. Reading works without one\./)).toBeTruthy();
  });
});
