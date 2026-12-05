/**
 * Privy: sign in with GitHub and get an embedded wallet, wired into wagmi exactly as Privy's wagmi guide says
 * (https://docs.privy.io/guide/react/wallets/usage/evm/wagmi): PrivyProvider > QueryClientProvider > WagmiProvider, with
 * `createConfig` and `WagmiProvider` from `@privy-io/wagmi`, not from `wagmi`.
 *
 * This module is loaded only when the build has a Privy app id (src/main.tsx), as its own chunk.
 *
 * Custody: with an embedded wallet the user's key is managed by Privy (Privy describes its wallets as self-custodial);
 * Wrackline still holds no key and signs nothing. Privy's own confirmation screen (showWalletUIs) comes after the
 * app's review and simulation.
 */
import { PrivyProvider, usePrivy, useWallets, type PrivyClientConfig } from "@privy-io/react-auth";
import { createConfig, useSetActiveWallet, WagmiProvider } from "@privy-io/wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { baseSepolia } from "viem/chains";
import { useConnection } from "wagmi";
import { MarkSvg } from "../components/art";
import { AuthProvider, type Auth } from "./auth";
import { WALLET_CHAINS, walletTransports } from "./chains";
import { walletErrorText } from "./ops";
import { PlainWalletRoot } from "./plain";

export const privyWagmiConfig = createConfig({ chains: WALLET_CHAINS, transports: walletTransports() as never });

/** A token's value from the stylesheet, so Privy's accent follows tokens.css instead of a second copy of the colour. */
function token(name: string, fallback: `#${string}`): `#${string}` {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return /^#[0-9a-fA-F]{6}$/.test(v) ? (v as `#${string}`) : fallback;
  } catch {
    return fallback;
  }
}

export function privyConfig(): PrivyClientConfig {
  return {
    // GitHub first: the owner wants people to sign in with GitHub and get their own wallet. "wallet" keeps browser
    // wallets available from the same modal.
    loginMethods: ["github", "wallet"],
    appearance: {
      theme: "dark",
      accentColor: token("--blue", "#0052FF"), // tokens-allow: fallback only, the value is read from tokens.css
      logo: <MarkSvg size={44} className="privy-logo" />,
      landingHeader: "Sign in to Wrackline",
      loginMessage: "GitHub gives you your own test wallet. Testnet only, no real funds.",
      showWalletLoginFirst: false,
    },
    embeddedWallets: {
      ethereum: { createOnLogin: "users-without-wallets" },
      // Privy's own confirmation screen stays on: our review and simulation come first, then Privy's prompt.
      showWalletUIs: true,
    },
    supportedChains: [...WALLET_CHAINS],
    defaultChain: baseSepolia,
  };
}

/** GitHub's avatar for a numeric account id (the `sub` of GitHub's token), 64 px. Anything else gives no URL. */
export function githubAvatarUrl(subject?: string | null): string | undefined {
  return subject && /^\d{1,20}$/.test(subject) ? `https://avatars.githubusercontent.com/u/${subject}?s=64&v=4` : undefined;
}

function PrivyAuth({ children }: { children: ReactNode }) {
  const { ready, authenticated, user, login, logout, connectWallet } = usePrivy();
  const { wallets } = useWallets();
  const { address } = useConnection();
  const { setActiveWallet } = useSetActiveWallet();
  const [error, setError] = useState<string>();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => setSlow(true), 20_000);
    return () => clearTimeout(t);
  }, [ready]);

  // Signed in with GitHub but wagmi has no active wallet yet: use the user's embedded wallet.
  const embeddedWallet = wallets.find((w) => w.walletClientType === "privy");
  useEffect(() => {
    if (authenticated && !address && embeddedWallet) void setActiveWallet(embeddedWallet).catch(() => undefined);
  }, [authenticated, address, embeddedWallet, setActiveWallet]);

  const embedded = !!address && !!embeddedWallet && embeddedWallet.address.toLowerCase() === address.toLowerCase();

  const signInWithGitHub = useCallback(() => {
    setError(undefined);
    try {
      login();
    } catch (e) {
      setError(`GitHub sign-in could not start: ${walletErrorText(e)}`);
    }
  }, [login]);

  const connectBrowserWallet = useCallback(async () => {
    setError(undefined);
    try {
      connectWallet();
    } catch (e) {
      setError(walletErrorText(e));
    }
  }, [connectWallet]);

  const signOut = useCallback(async () => {
    setError(undefined);
    try {
      if (authenticated) await logout();
      else await wallets.find((w) => address && w.address.toLowerCase() === address.toLowerCase())?.disconnect();
    } catch (e) {
      setError(walletErrorText(e));
    }
  }, [authenticated, logout, wallets, address]);

  const value = useMemo<Auth>(() => ({
    mode: "privy", ready,
    note: !ready && slow ? "Privy has not answered yet, so GitHub sign-in may be unavailable. Reading still works." : undefined,
    signedIn: authenticated, github: user?.github?.username ?? undefined, githubAvatar: githubAvatarUrl(user?.github?.subject), embedded,
    signInWithGitHub, connectBrowserWallet, signOut, error,
  }), [ready, slow, authenticated, user, embedded, signInWithGitHub, connectBrowserWallet, signOut, error]);
  return <AuthProvider value={value}>{children}</AuthProvider>;
}

/** If Privy throws while rendering, fall back to browser wallets instead of a blank page. */
class PrivyBoundary extends Component<{ children: ReactNode; fallback: (e: unknown) => ReactNode }, { error?: unknown }> {
  state: { error?: unknown } = {};
  static getDerivedStateFromError(error: unknown) { return { error }; }
  render() { return this.state.error !== undefined ? this.props.fallback(this.state.error) : this.props.children; }
}

export function PrivyWalletRoot({ appId, clientId, children }: { appId: string; clientId?: string; children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const [config] = useState(privyConfig);
  return (
    <PrivyBoundary fallback={() => <PlainWalletRoot note="GitHub sign-in could not start (Privy failed to load). Browser wallets still work.">{children}</PlainWalletRoot>}>
      <PrivyProvider appId={appId} {...(clientId ? { clientId } : {})} config={config}>
        <QueryClientProvider client={queryClient}>
          <WagmiProvider config={privyWagmiConfig}>
            <PrivyAuth>{children}</PrivyAuth>
          </WagmiProvider>
        </QueryClientProvider>
      </PrivyProvider>
    </PrivyBoundary>
  );
}
