import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getAddress, type Address } from "viem";
import { createClients, type Clients, type CompiledRule } from "@wrackline/sdk";
import { WEB_RULES } from "./harness";
import { getInjectedProvider, readAccount, readChainId, requestAccount, walletErrorText, type Eip1193 } from "./wallet";

export interface AppCtx {
  clients: Clients;
  rules: CompiledRule[];
  provider?: Eip1193;
  account?: Address;
  chainId?: number;
  walletError?: string;
  connect: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside <AppProvider>");
  return v;
}

/** Public RPCs by default. Override per chain at build time with VITE_WRACKLINE_RPC_SEPOLIA / _BASE_SEPOLIA / _LASNA. */
export function defaultClients(): Clients {
  const env = import.meta.env;
  return createClients({
    batch: true,
    rpc: {
      ...(env.VITE_WRACKLINE_RPC_SEPOLIA ? { sepolia: env.VITE_WRACKLINE_RPC_SEPOLIA } : {}),
      ...(env.VITE_WRACKLINE_RPC_BASE_SEPOLIA ? { baseSepolia: env.VITE_WRACKLINE_RPC_BASE_SEPOLIA } : {}),
      ...(env.VITE_WRACKLINE_RPC_LASNA ? { lasna: env.VITE_WRACKLINE_RPC_LASNA } : {}),
    },
  });
}

export function AppProvider(props: { children: ReactNode; clients?: Clients; provider?: Eip1193 | null; rules?: CompiledRule[] }) {
  const clients = useMemo(() => props.clients ?? defaultClients(), [props.clients]);
  const rules = useMemo(() => props.rules ?? WEB_RULES(), [props.rules]);
  const provider = props.provider === null ? undefined : (props.provider ?? getInjectedProvider());
  const [account, setAccount] = useState<Address>();
  const [chainId, setChainId] = useState<number>();
  const [walletError, setWalletError] = useState<string>();

  useEffect(() => {
    if (!provider) return;
    // Read silently: eth_accounts never opens a prompt. The user connects explicitly.
    readAccount(provider).then(setAccount, () => undefined);
    readChainId(provider).then(setChainId, () => undefined);
    const onAccounts = (a: string[]) => setAccount(a?.[0] ? getAddress(a[0]) : undefined);
    const onChain = (id: string) => setChainId(Number(BigInt(id)));
    provider.on?.("accountsChanged", onAccounts);
    provider.on?.("chainChanged", onChain);
    return () => {
      provider.removeListener?.("accountsChanged", onAccounts);
      provider.removeListener?.("chainChanged", onChain);
    };
  }, [provider]);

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

  const value = useMemo<AppCtx>(() => ({ clients, rules, provider, account, chainId, walletError, connect }), [clients, rules, provider, account, chainId, walletError, connect]);
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
