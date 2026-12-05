// W-08 amount parsing, W-09 CSP and CCIP-read (plus WalletConnect's origins only with a project id), W-10 harness
// policy, W-12 wallet discovery (wagmi's EIP-6963 multi-injected discovery, listed by RainbowKit).
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { encodeFunctionData, parseEther } from "viem";
import { describe, expect, it, vi } from "vitest";
import { abis, CHAINS, DEPLOYMENTS, simulateTransaction, type Clients } from "@wrackline/sdk";
import { WalletWidget } from "../src/components/WalletWidget";
import { MAX_REACT_TOP_UP } from "../src/components/Funding";
import { AppProvider, defaultClients, useApp } from "../src/lib/context";
import { InputError, parseAmount, parseNativeAmount } from "../src/lib/format";
import { harnessPolicyReasons, MAX_HARNESS_MINT, prepareMintTestUsdc, WEB_RULES } from "../src/lib/harness";
import { checkRpcUrl, contentSecurityPolicy, DEFAULT_RPC, FALLBACK_RPC, looksKeyed, rpcUrls, WALLETCONNECT_CSP } from "../src/lib/rpc";
import { MAX_GATE_TOP_UP } from "../src/pages/release";
import { WALLET_CHAINS } from "../src/wallet/chains";
import { createWalletConfig, WalletRoot } from "../src/wallet/root";
import { walletGroups } from "../src/wallet/wallets";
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
  it("defaults are the SDK's public endpoints, except Base Sepolia (PublicNode first, the SDK's default as fallback)", () => {
    for (const k of ["sepolia", "lasna"] as const) expect(DEFAULT_RPC[k]).toBe(CHAINS[k].defaultRpc);
    expect(DEFAULT_RPC.baseSepolia).toBe("https://base-sepolia-rpc.publicnode.com");
    expect(FALLBACK_RPC.baseSepolia).toEqual([CHAINS.baseSepolia.defaultRpc]);
  });
  it("builds connect-src from exactly the endpoints in use, and locks everything else to self or none", () => {
    const csp = contentSecurityPolicy({});
    const dir = Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));
    expect(dir["connect-src"]).toEqual(["'self'", "https://ethereum-sepolia-rpc.publicnode.com", "https://base-sepolia-rpc.publicnode.com", "https://sepolia.base.org", "https://lasna-rpc.rnk.dev"]);
    expect(dir["default-src"]).toEqual(["'none'"]);
    expect(dir["script-src"]).toEqual(["'self'"]);
    expect(dir["style-src"]).toEqual(["'self'"]);
    for (const d of ["object-src", "base-uri", "form-action", "frame-src"]) expect(dir[d]).toEqual(["'none'"]);
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/);

    const over = contentSecurityPolicy({ VITE_WRACKLINE_RPC_BASE_SEPOLIA: "https://base-sepolia.example.org/", VITE_WRACKLINE_RPC_LASNA: "http://127.0.0.1:8545" });
    expect(over).toContain("connect-src 'self' https://ethereum-sepolia-rpc.publicnode.com https://base-sepolia.example.org http://127.0.0.1:8545;");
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
  it("without a WalletConnect id the policy is strict; with one it adds exactly WalletConnect's origins", () => {
    const strict = contentSecurityPolicy({});
    expect(strict).not.toMatch(/privy|walletconnect|walletlink|cloudflare|unsafe-inline|unsafe-eval|blob:|child-src|https:\/\/\*/);
    const dirs = (csp: string) => Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));
    const d0 = dirs(strict);
    // 'self': the Coinbase Smart Wallet SDK reads the page's own Cross-Origin-Opener-Policy with one HEAD request.
    expect(d0["connect-src"]).toEqual(["'self'", "https://ethereum-sepolia-rpc.publicnode.com", "https://base-sepolia-rpc.publicnode.com", "https://sepolia.base.org", "https://lasna-rpc.rnk.dev"]);
    expect(d0["frame-src"]).toEqual(["'none'"]);
    for (const k of ["script-src", "style-src", "font-src"]) expect(d0[k]).toEqual(["'self'"]);
    expect(d0["img-src"]).toEqual(["'self'", "data:"]);
    for (const k of ["default-src", "object-src", "base-uri", "form-action", "worker-src"]) expect(d0[k]).toEqual(["'none'"]);

    const d1 = dirs(contentSecurityPolicy({ VITE_WALLETCONNECT_PROJECT_ID: "00000000000000000000000000000000" }));
    expect(d1["connect-src"]).toEqual([...d0["connect-src"]!, ...WALLETCONNECT_CSP.connect]);
    expect(d1["frame-src"]).toEqual([...WALLETCONNECT_CSP.frame]);
    for (const k of ["script-src", "style-src", "img-src", "font-src", "default-src", "worker-src"]) expect(d1[k]).toEqual(d0[k]);
    expect(WALLETCONNECT_CSP.connect).toContain("wss://relay.walletconnect.org");
  });

  it("the wallet list: Coinbase Smart Wallet and installed wallets; WalletConnect wallets only with a project id", () => {
    const names = (id: string) => walletGroups(id).map((g) => `${g.groupName}: ${g.wallets.map((w) => w({ projectId: id, appName: "t" } as never).name).join(", ")}`);
    expect(names("")).toEqual(["Create a wallet: Coinbase Smart Wallet", "Installed: Browser Wallet"]);
    expect(names("0".repeat(32))).toEqual(["Create a wallet: Coinbase Smart Wallet", "Installed: Browser Wallet", "Other wallets: WalletConnect, MetaMask, Rainbow"]);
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

/** `authorised`: the wallet already trusts the site (eth_accounts answers before any prompt). */
function fakeProvider(account: string, authorised = true) {
  let trusted = authorised;
  const p: Eip1193 = {
    request: vi.fn(async ({ method }: { method: string }) => {
      if (method === "eth_requestAccounts") { trusted = true; return [account]; }
      if (method === "eth_accounts") return trusted ? [account] : [];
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

describe("W-12: wallet discovery through wagmi (EIP-6963), listed by RainbowKit", () => {
  it("lists every announced wallet by name under Installed, connects the one picked, and switching drops the previous account", async () => {
    const first = fakeProvider(ME);
    const second = fakeProvider(OTHER, false);
    const stop = announceOn(window, [{ uuid: "a", name: "First wallet", rdns: "dev.test.first", provider: first }, { uuid: "b", name: "Second wallet", rdns: "dev.test.second", provider: second }]);
    function Who() { const { account } = useApp(); return <span data-testid="who">{account ?? "none"}</span>; }
    try {
      const config = createWalletConfig({ discovery: true, transports: Object.fromEntries(WALLET_CHAINS.map((c) => [c.id, NO_NETWORK])), storage: memory() });
      render(<WalletRoot config={config}><AppProvider clients={{} as Clients} rules={[]}><WalletWidget /><Who /></AppProvider></WalletRoot>);
      // A wallet that already authorised the site (eth_accounts answers) is reconnected silently: no prompt.
      await waitFor(() => expect(screen.getByTestId("who").textContent).toBe(ME));
      expect(first.request).not.toHaveBeenCalledWith(expect.objectContaining({ method: "eth_requestAccounts" }));
      // Switch: disconnect, then pick the second wallet.
      fireEvent.click(screen.getByRole("button", { name: /account menu/i }));
      await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: /Disconnect/ })); });
      await waitFor(() => expect(screen.getByTestId("who").textContent).toBe("none"));
      fireEvent.click(await screen.findByRole("button", { name: "Connect wallet" }));
      const dialog = await screen.findByRole("dialog");
      await within(dialog).findByText("Second wallet");
      for (const t of ["Installed", "First wallet", "Create a wallet", "Coinbase Smart Wallet"]) expect(within(dialog).getByText(t)).toBeTruthy();
      await act(async () => { fireEvent.click(within(dialog).getByText("Second wallet")); });
      await waitFor(() => expect(screen.getByTestId("who").textContent).toBe(OTHER));
      expect(screen.queryByText(ME)).toBeNull();
    } finally {
      stop();
    }
  });

  it("with no announcement and no window.ethereum the list offers only Coinbase Smart Wallet, and reading still works", async () => {
    const config = createWalletConfig({ discovery: true, transports: Object.fromEntries(WALLET_CHAINS.map((c) => [c.id, NO_NETWORK])), storage: memory() });
    render(<WalletRoot config={config}><AppProvider clients={{} as Clients} rules={[]}><WalletWidget /></AppProvider></WalletRoot>);
    fireEvent.click(await screen.findByRole("button", { name: "Connect wallet" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Coinbase Smart Wallet")).toBeTruthy();
    expect(within(dialog).queryByText("Browser Wallet")).toBeNull();
    expect(within(dialog).queryByText("Installed")).toBeNull();
  });
});
