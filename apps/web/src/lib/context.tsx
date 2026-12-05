import { useConnectModal } from "@rainbow-me/rainbowkit";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { createPublicClient, getAddress, fallback, http, type Address, type PublicClient } from "viem";
import { useAccount, useConfig, useDisconnect, type Config, type Connector } from "wagmi";
import { CHAINS, type ChainKey, type Clients, type CompiledRule } from "@wrackline/sdk";
import { WEB_RULES } from "./harness";
import { rpcChain } from "./rpc";

export interface AppCtx {
  clients: Clients;
  rules: CompiledRule[];
  /** wagmi's config: the transaction runner switches chains and sends through it. */
  config: Config;
  /** The active wallet's connector, account and network (wagmi). */
  connector?: Connector;
  account?: Address;
  chainId?: number;
  /** Open RainbowKit's wallet list (Coinbase Smart Wallet, installed wallets, WalletConnect wallets if configured). */
  connect: () => void;
  /** Disconnect the active wallet. */
  disconnect: () => Promise<void>;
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
  const env = import.meta.env as unknown as Record<string, string | undefined>;
  const make = (key: ChainKey): PublicClient => {
    const list = rpcChain(env, key).map((u) => http(u, { timeout: 20_000, retryCount: 1, batch: { batchSize: 10, wait: 20 } }));
    return createPublicClient({
      chain: CHAINS[key].chain,
      ccipRead: false,
      transport: list.length > 1 ? fallback(list) : list[0]!,
    }) as PublicClient;
  };
  return { sepolia: make("sepolia"), baseSepolia: make("baseSepolia"), lasna: make("lasna") };
}

/**
 * The app's context: read clients and allowlist, plus the active wallet from wagmi. Must sit inside the wallet root
 * (src/wallet/root.tsx), which provides wagmi and RainbowKit.
 */
export function AppProvider(props: { children: ReactNode; clients?: Clients; rules?: CompiledRule[] }) {
  const clients = useMemo(() => props.clients ?? defaultClients(), [props.clients]);
  const rules = useMemo(() => props.rules ?? WEB_RULES(), [props.rules]);
  const config = useConfig();
  const conn = useAccount();
  const { openConnectModal } = useConnectModal();
  const { disconnectAsync } = useDisconnect();

  // Only a connected wallet has an account here: "connecting" and "reconnecting" states show none.
  const connected = conn.status === "connected" && !!conn.address;
  const account = connected ? getAddress(conn.address!) : undefined;
  const chainId = connected ? conn.chainId : undefined;
  const connector = connected ? conn.connector : undefined;

  const connect = useCallback(() => openConnectModal?.(), [openConnectModal]);
  const disconnect = useCallback(async () => { await disconnectAsync().catch(() => undefined); }, [disconnectAsync]);

  const value = useMemo<AppCtx>(
    () => ({ clients, rules, config, connector, account, chainId, connect, disconnect }),
    [clients, rules, config, connector, account, chainId, connect, disconnect],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
