/**
 * The Privy wiring, with Privy mocked (no network, no app id needed): the provider order from Privy's wagmi guide
 * (PrivyProvider > QueryClientProvider > WagmiProvider from @privy-io/wagmi), the config the owner asked for, the
 * account area's buttons, and the fallback to browser wallets when Privy throws.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactNode } from "react";
import type { Clients } from "@wrackline/sdk";

const login = vi.fn();
const logout = vi.fn();
const connectWallet = vi.fn();
let privy = { ready: true, authenticated: false, user: null as null | { github?: { username: string } } };
let captured: { appId?: string; clientId?: string; config?: Record<string, any> } = {};
let throwOnRender = false;

vi.mock("@privy-io/react-auth", () => ({
  PrivyProvider: ({ children, appId, clientId, config }: { children: ReactNode; appId: string; clientId?: string; config: Record<string, unknown> }) => {
    if (throwOnRender) throw new Error("Privy could not start");
    captured = { appId, clientId, config };
    return <div data-testid="privy-provider">{children}</div>;
  },
  usePrivy: () => ({ ...privy, login, logout, connectWallet }),
  useWallets: () => ({ wallets: [] }),
}));
vi.mock("@privy-io/wagmi", async () => {
  const wagmi = await import("wagmi");
  const { custom } = await import("viem");
  const none = custom({ request: async () => { throw new Error("no network in tests"); } });
  return {
    // Privy's createConfig drives the connectors itself; here it is wagmi's, with no connector and no network.
    createConfig: (args: { chains: readonly [{ id: number }, ...{ id: number }[]] }) =>
      wagmi.createConfig({ ...(args as object), connectors: [], multiInjectedProviderDiscovery: false, transports: Object.fromEntries(args.chains.map((c) => [c.id, none])) } as never),
    WagmiProvider: ({ children, ...p }: { children: ReactNode; config: never }) => <div data-testid="privy-wagmi-provider"><wagmi.WagmiProvider {...p}>{children}</wagmi.WagmiProvider></div>,
    useSetActiveWallet: () => ({ setActiveWallet: vi.fn() }),
  };
});

const { PrivyWalletRoot, privyConfig } = await import("../src/wallet/privy");
const { AppProvider } = await import("../src/lib/context");
const { AccountCard } = await import("../src/components/Account");

function mount() {
  return render(
    <PrivyWalletRoot appId="clxxxxxxxxxxxxxxxxxxxxxxx" clientId="client-abc">
      <AppProvider clients={{} as Clients} rules={[]}><AccountCard collapsed={false} /></AppProvider>
    </PrivyWalletRoot>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  privy = { ready: true, authenticated: false, user: null };
  captured = {};
  throwOnRender = false;
});

describe("Privy (option A): sign in with GitHub, embedded wallet, wagmi", () => {
  it("nests PrivyProvider > QueryClientProvider > WagmiProvider from @privy-io/wagmi, with the app and client ids", () => {
    mount();
    const outer = screen.getByTestId("privy-provider");
    expect(within(outer).getByTestId("privy-wagmi-provider")).toBeTruthy();
    expect(captured.appId).toBe("clxxxxxxxxxxxxxxxxxxxxxxx");
    expect(captured.clientId).toBe("client-abc");
  });

  it("configures GitHub first, embedded wallets for users without one, Privy's own confirmation screen, and the three chains", () => {
    const c = privyConfig();
    expect(c.loginMethods).toEqual(["github", "wallet"]);
    expect(c.embeddedWallets).toEqual({ ethereum: { createOnLogin: "users-without-wallets" }, showWalletUIs: true });
    expect(c.supportedChains!.map((x) => x.id)).toEqual([84532, 11155111, 5318007]);
    expect(c.defaultChain!.id).toBe(84532);
    const lasna = c.supportedChains!.find((x) => x.id === 5318007)!;
    expect(lasna.nativeCurrency.symbol).toBe("REACT");
    expect(lasna.rpcUrls.default.http).toEqual(["https://lasna-rpc.rnk.dev/"]);
    expect(lasna.blockExplorers?.default.url).toBe("https://lasna.reactscan.net");
    expect(c.appearance?.theme).toBe("dark");
    expect(c.appearance?.accentColor).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(isValidElement(c.appearance?.logo)).toBe(true);
    expect(c.appearance?.showWalletLoginFirst).toBe(false);
  });

  it("signed out: Sign in with GitHub opens Privy's login, and Use a browser wallet opens Privy's wallet picker", () => {
    mount();
    expect(screen.queryByText(/GitHub sign-in is off/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign in with GitHub" }));
    expect(login).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Use a browser wallet" }));
    expect(connectWallet).toHaveBeenCalledOnce();
  });

  it("while Privy starts, the buttons wait", () => {
    privy = { ...privy, ready: false };
    mount();
    expect(screen.getByText("Starting sign-in…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Sign in with GitHub" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("if Privy throws, the app falls back to browser wallets and says so", () => {
    throwOnRender = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      mount();
      expect(screen.getByText(/GitHub sign-in could not start \(Privy failed to load\)\. Browser wallets still work\./)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Use a browser wallet" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Sign in with GitHub" })).toBeNull();
    } finally {
      err.mockRestore();
    }
  });
});
