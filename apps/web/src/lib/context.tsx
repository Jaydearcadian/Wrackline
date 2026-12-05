import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { createPublicClient, getAddress, http, type Address, type PublicClient } from "viem";
import { useConfig, useConnection, type Config, type Connector } from "wagmi";
import { CHAINS, type ChainKey, type Clients, type CompiledRule } from "@wrackline/sdk";
import { useAuth, type Auth } from "../wallet/auth";
import { WEB_RULES } from "./harness";
import { rpcUrls } from "./rpc";

export interface AppCtx {
  clients: Clients;
  rules: CompiledRule[];
  /** wagmi's config: the transaction runner switches chains and sends through it. */
  config: Config;
  /** The active wallet's connector, account and network (wagmi). */
  connector?: Connector;
  account?: Address;
  chainId?: number;
  auth: Auth;
  /** Ask the visitor to sign in or connect a wallet. Privy: opens Privy's modal. Plain: opens the wallet list. */
  connect: () => void;
  /** Increments each time `connect` asks the account area to open its wallet list. */
  connectRequests: number;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside <AppProvider>");
  return v;
}

/**
 * Public RPCs by default. Override per chain at build time with VITE_WRACKLINE_RPC_SEPOLIA / _BASE_SEPOLIA / _LASNA
 * (compiled into the public bundle, so never a keyed URL). Same transport settings as the SDK's `createClients`, plus
 * `ccipRead: false` (W-09): no read in this app needs EIP-3668 offchain lookups, so a revert carrying `OffchainLookup`
 * data can never make the browser fetch a URL the contract chose.
 */
export function defaultClients(): Clients {
  const urls = rpcUrls(import.meta.env as unknown as Record<string, string | undefined>);
  const make = (key: ChainKey): PublicClient =>
    createPublicClient({
      chain: CHAINS[key].chain,
      ccipRead: false,
      transport: http(urls[key], { timeout: 20_000, retryCount: 2, batch: { batchSize: 25, wait: 20 } }),
    }) as PublicClient;
  return { sepolia: make("sepolia"), baseSepolia: make("baseSepolia"), lasna: make("lasna") };
}

/**
 * The app's context: read clients and allowlist, plus the active wallet from wagmi. Must sit inside one of the wallet
 * roots (src/wallet/plain.tsx or privy.tsx), which provide wagmi and the sign-in state.
 */
export function AppProvider(props: { children: ReactNode; clients?: Clients; rules?: CompiledRule[] }) {
  const clients = useMemo(() => props.clients ?? defaultClients(), [props.clients]);
  const rules = useMemo(() => props.rules ?? WEB_RULES(), [props.rules]);
  const config = useConfig();
  const conn = useConnection();
  const auth = useAuth();
  const [connectRequests, setConnectRequests] = useState(0);

  // Only a connected wallet has an account here: "connecting" and "reconnecting" states show none.
  const connected = conn.status === "connected" && !!conn.address;
  const account = connected ? getAddress(conn.address!) : undefined;
  const chainId = connected ? conn.chainId : undefined;
  const connector = connected ? conn.connector : undefined;

  const connect = useCallback(() => {
    if (auth.signInWithGitHub) auth.signInWithGitHub();
    else setConnectRequests((n) => n + 1);
  }, [auth]);

  const value = useMemo<AppCtx>(
    () => ({ clients, rules, config, connector, account, chainId, auth, connect, connectRequests }),
    [clients, rules, config, connector, account, chainId, auth, connect, connectRequests],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
