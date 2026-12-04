import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPublicClient, getAddress, http, type Address, type PublicClient } from "viem";
import { CHAINS, type ChainKey, type Clients, type CompiledRule } from "@wrackline/sdk";
import { WEB_RULES } from "./harness";
import { rpcUrls } from "./rpc";
import {
  discoverWallets, getInjectedProvider, readAccount, readChainId, requestAccount, walletChoices, walletErrorText,
  type DiscoveredWallet, type Eip1193,
} from "./wallet";

export interface AppCtx {
  clients: Clients;
  rules: CompiledRule[];
  provider?: Eip1193;
  account?: Address;
  chainId?: number;
  walletError?: string;
  /** Every wallet found in the page (EIP-6963), or the legacy window.ethereum. Empty when there is none. */
  wallets: { id: string; name: string }[];
  /** The wallet in use. */
  walletId?: string;
  selectWallet: (id: string) => void;
  connect: () => Promise<void>;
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

const REMEMBER_KEY = "wrackline.wallet.rdns";
const remembered = (): string | undefined => {
  try {
    return window.localStorage.getItem(REMEMBER_KEY) ?? undefined;
  } catch {
    return undefined;
  }
};
const remember = (rdns?: string) => {
  try {
    if (rdns) window.localStorage.setItem(REMEMBER_KEY, rdns);
  } catch {
    // storage unavailable (private mode, blocked): the choice is just not remembered
  }
};

/** Discovered wallets (W-12): EIP-6963 announcements, falling back to window.ethereum when nothing announces. */
function useWallets(enabled: boolean): DiscoveredWallet[] {
  const [announced, setAnnounced] = useState<DiscoveredWallet[]>([]);
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    return discoverWallets(setAnnounced);
  }, [enabled]);
  return useMemo(() => (enabled ? walletChoices(announced, getInjectedProvider()) : []), [enabled, announced]);
}

/**
 * `provider`: pass one to use exactly that wallet (tests), or `null` for none. Omit it to discover the page's wallets.
 */
export function AppProvider(props: { children: ReactNode; clients?: Clients; provider?: Eip1193 | null; rules?: CompiledRule[] }) {
  const clients = useMemo(() => props.clients ?? defaultClients(), [props.clients]);
  const rules = useMemo(() => props.rules ?? WEB_RULES(), [props.rules]);
  const fixed = props.provider !== undefined;
  const found = useWallets(!fixed);
  const [chosen, setChosen] = useState<string>();
  const active = fixed
    ? undefined
    : (found.find((w) => w.id === chosen) ?? found.find((w) => w.rdns && w.rdns === remembered()) ?? found[0]);
  const provider = fixed ? (props.provider ?? undefined) : active?.provider;
  const [account, setAccount] = useState<Address>();
  const [chainId, setChainId] = useState<number>();
  const [walletError, setWalletError] = useState<string>();

  useEffect(() => {
    // A different wallet starts from nothing: never show or use the previous wallet's account or chain.
    setAccount(undefined);
    setChainId(undefined);
    if (!provider) return;
    let live = true;
    // Read silently: eth_accounts never opens a prompt. The user connects explicitly.
    readAccount(provider).then((a) => live && setAccount(a), () => undefined);
    readChainId(provider).then((c) => live && setChainId(c), () => undefined);
    const onAccounts = (a: string[]) => setAccount(a?.[0] ? getAddress(a[0]) : undefined);
    const onChain = (id: string) => setChainId(Number(BigInt(id)));
    provider.on?.("accountsChanged", onAccounts);
    provider.on?.("chainChanged", onChain);
    return () => {
      live = false;
      provider.removeListener?.("accountsChanged", onAccounts);
      provider.removeListener?.("chainChanged", onChain);
    };
  }, [provider]);

  const selectWallet = useCallback((id: string) => {
    setWalletError(undefined);
    setChosen(id);
    remember(found.find((w) => w.id === id)?.rdns);
  }, [found]);

  const connect = useCallback(async () => {
    if (!provider) {
      setWalletError("No browser wallet found. Reading works without one; writing needs an EIP-1193 wallet such as MetaMask.");
      return;
    }
    try {
      setWalletError(undefined);
      setAccount(await requestAccount(provider));
      setChainId(await readChainId(provider));
    } catch (e) {
      setWalletError(walletErrorText(e));
    }
  }, [provider]);

  const wallets = useMemo(() => found.map((w) => ({ id: w.id, name: w.name })), [found]);
  const walletId = active?.id;
  const value = useMemo<AppCtx>(
    () => ({ clients, rules, provider, account, chainId, walletError, wallets, walletId, selectWallet, connect }),
    [clients, rules, provider, account, chainId, walletError, wallets, walletId, selectWallet, connect],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
