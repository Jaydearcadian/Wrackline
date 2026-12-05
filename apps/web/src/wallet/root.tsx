/**
 * The wallet layer: wagmi 2 + RainbowKit, no app id needed. Providers in the order RainbowKit documents:
 * WagmiProvider > QueryClientProvider > RainbowKitProvider.
 *
 * Wrackline holds no key and signs nothing. A connected wallet (Coinbase Smart Wallet, a browser extension, or a
 * WalletConnect wallet when the build has a project id) shows every transaction itself, after the app's own review and
 * simulation (src/components/TxRunner.tsx).
 */
import { cssObjectFromTheme, darkTheme, lightTheme, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import type { Transport } from "viem";
import { baseSepolia } from "viem/chains";
import { createConfig, createStorage, WagmiProvider, type Config, type CreateConnectorFn } from "wagmi";
import { WALLETCONNECT_PROJECT_ID } from "../config";
import { guardStorage } from "../lib/storage";
import { useTheme, type Theme } from "../lib/theme";
import { WALLET_CHAINS, walletTransports } from "./chains";
import { walletConnectors } from "./wallets";

/** localStorage that never throws (blocked storage, private mode): wagmi then simply forgets the last wallet. */
export const safeStorage = {
  getItem: (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  setItem: (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* not remembered */ } },
  removeItem: (k: string) => { try { window.localStorage.removeItem(k); } catch { /* nothing to remove */ } },
};

/**
 * wagmi's `createConfig` with RainbowKit's wallet list (src/wallet/wallets.ts). `multiInjectedProviderDiscovery` (on)
 * adds one connector per EIP-6963 wallet; RainbowKit shows them under "Installed".
 */
export function createWalletConfig(opts: { connectors?: CreateConnectorFn[]; transports?: Record<number, Transport>; discovery?: boolean; storage?: typeof safeStorage } = {}): Config {
  return createConfig({
    chains: WALLET_CHAINS,
    connectors: opts.connectors ?? walletConnectors(WALLETCONNECT_PROJECT_ID),
    multiInjectedProviderDiscovery: opts.discovery ?? true,
    transports: (opts.transports ?? walletTransports()) as never,
    storage: createStorage({ storage: opts.storage ?? safeStorage, key: "wrackline.wagmi" }),
  });
}

/**
 * RainbowKit's dark or light theme with the brand accent (--blue) and the app's font. Colours that are tokens stay
 * `var(--token)`, so they follow tokens.css; the rest are RainbowKit's own theme values.
 */
export function rainbowTheme(theme: Theme): ReturnType<typeof darkTheme> {
  // Neutral accent, as the design system asks (colour only as pops): ink on light, near-white on dark. Coinbase blue
  // (#0052ff) on the dark modal is 3.0:1 and RainbowKit's grey secondary text on white is 3.3:1; both fail WCAG AA.
  const dark = theme !== "light";
  const opts = { accentColor: dark ? "var(--on-dark)" : "var(--ink)", accentColorForeground: dark ? "var(--dark)" : "var(--white)", borderRadius: "large", fontStack: "system", overlayBlur: "small" } as const;
  const base = dark ? darkTheme(opts) : lightTheme(opts);
  const muted = dark ? "var(--on-dark2)" : "var(--ink2)";
  return { ...base, colors: { ...base.colors, modalTextSecondary: muted, modalTextDim: muted }, fonts: { body: "var(--sans)" } };
}

/**
 * RainbowKitProvider gets `theme={null}`: with a theme it renders an inline <style> element, which the CSP
 * (style-src 'self') refuses. The same variables go on <html> through the CSSOM instead (allowed by the CSP), from
 * `cssObjectFromTheme`, and RainbowKit's elements inherit them. They change with the site theme.
 */
function useRainbowThemeVars(theme: Theme) {
  useEffect(() => {
    const vars = cssObjectFromTheme(rainbowTheme(theme));
    const style = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) style.setProperty(k, v);
  }, [theme]);
}

/**
 * RainbowKit draws some wallet icons as <div role="img"> with no name (axe: role-img-alt). They are decorative (the
 * wallet's name is printed beside them), so mark them aria-hidden as they appear.
 */
function useDecorativeRainbowImages() {
  useEffect(() => {
    const fix = () => document.querySelectorAll('[data-rk] [role="img"]:not([aria-label]):not([aria-hidden])').forEach((el) => el.setAttribute("aria-hidden", "true"));
    const mo = new MutationObserver(fix);
    mo.observe(document.body, { childList: true, subtree: true });
    fix();
    return () => mo.disconnect();
  }, []);
}

function Themed({ children }: { children: ReactNode }) {
  const [theme] = useTheme();
  useRainbowThemeVars(theme);
  useDecorativeRainbowImages();
  return (
    <RainbowKitProvider theme={null} initialChain={baseSepolia} appInfo={{ appName: "Wrackline (testnet)" }} modalSize="compact">
      {children}
    </RainbowKitProvider>
  );
}

export function WalletRoot({ children, config }: { children: ReactNode; config?: Config }) {
  // Before RainbowKit renders: it reads localStorage without a try (src/lib/storage.ts).
  const [cfg] = useState(() => { guardStorage(); return config ?? createWalletConfig(); });
  const [queryClient] = useState(() => new QueryClient());
  return (
    <WagmiProvider config={cfg}>
      <QueryClientProvider client={queryClient}>
        <Themed>{children}</Themed>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
