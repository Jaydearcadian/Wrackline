import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { Transport } from "viem";
import { createConfig, createStorage, useConnect, useConnections, useConnectors, useDisconnect, useSwitchConnection, WagmiProvider, type Config, type CreateConnectorFn } from "wagmi";
import { injected } from "wagmi/connectors/injected";
import { AuthProvider, NO_PRIVY_NOTE, type Auth } from "./auth";
import { WALLET_CHAINS, walletTransports } from "./chains";
import { walletErrorText } from "./ops";

/** localStorage that never throws (blocked storage, private mode): wagmi then simply forgets the last wallet. */
export const safeStorage = {
  getItem: (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  setItem: (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* not remembered */ } },
  removeItem: (k: string) => { try { window.localStorage.removeItem(k); } catch { /* nothing to remove */ } },
};

/**
 * The wagmi config without Privy: wagmi's own `createConfig` with the generic `injected()` connector, plus one
 * connector per wallet that announces itself through EIP-6963 (`multiInjectedProviderDiscovery`, on by default). That
 * covers what the old in-app picker did, so it is gone.
 */
export function createPlainConfig(opts: { connectors?: CreateConnectorFn[]; transports?: Record<number, Transport>; discovery?: boolean; storage?: typeof safeStorage } = {}): Config {
  return createConfig({
    chains: WALLET_CHAINS,
    connectors: opts.connectors ?? [injected()],
    multiInjectedProviderDiscovery: opts.discovery ?? true,
    transports: (opts.transports ?? walletTransports()) as never,
    storage: createStorage({ storage: opts.storage ?? safeStorage, key: "wrackline.wagmi" }),
  });
}

const GENERIC = "injected";

function PlainAuth({ children, note }: { children: ReactNode; note: string }) {
  const connectors = useConnectors();
  const { connectAsync } = useConnect();
  const { disconnectAsync } = useDisconnect();
  const connections = useConnections();
  const { switchConnectionAsync } = useSwitchConnection();
  const [error, setError] = useState<string>();

  // Every EIP-6963 wallet by name. The generic injected connector (window.ethereum) only when nothing announced and a
  // provider exists, as before.
  const choices = useMemo(() => {
    const announced = connectors.filter((c) => c.id !== GENERIC);
    if (announced.length) return announced;
    const hasLegacy = typeof window !== "undefined" && !!(window as unknown as { ethereum?: unknown }).ethereum;
    return hasLegacy ? connectors.filter((c) => c.id === GENERIC) : [];
  }, [connectors]);

  const connectBrowserWallet = useCallback(async (id?: string) => {
    setError(undefined);
    const c = choices.find((x) => x.uid === id || x.id === id) ?? (choices.length === 1 ? choices[0] : undefined);
    if (!c) {
      setError(choices.length ? "Pick a wallet." : "No browser wallet found. Reading works without one; writing needs a wallet such as MetaMask.");
      return;
    }
    try {
      // A wallet wagmi already reconnected (it had authorised the site) becomes the active one; otherwise connect it.
      if (connections.some((x) => x.connector.uid === c.uid)) await switchConnectionAsync({ connector: c });
      else await connectAsync({ connector: c });
    } catch (e) {
      setError(walletErrorText(e));
    }
  }, [choices, connectAsync, connections, switchConnectionAsync]);

  const signOut = useCallback(async () => {
    setError(undefined);
    await disconnectAsync().catch(() => undefined);
  }, [disconnectAsync]);

  const value = useMemo<Auth>(() => ({
    mode: "plain", ready: true, note, signedIn: false, embedded: false,
    browserWallets: choices.map((c) => ({ id: c.uid, name: c.id === GENERIC ? "Browser wallet" : c.name.slice(0, 64) })),
    connectBrowserWallet, signOut, error,
  }), [note, choices, connectBrowserWallet, signOut, error]);
  return <AuthProvider value={value}>{children}</AuthProvider>;
}

/** Providers without Privy: QueryClientProvider > WagmiProvider (wagmi's own) > auth. */
export function PlainWalletRoot({ children, config, note = NO_PRIVY_NOTE }: { children: ReactNode; config?: Config; note?: string }) {
  const [cfg] = useState(() => config ?? createPlainConfig());
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <WagmiProvider config={cfg}>
        <PlainAuth note={note}>{children}</PlainAuth>
      </WagmiProvider>
    </QueryClientProvider>
  );
}
