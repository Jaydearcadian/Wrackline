/**
 * Test harness: the real wagmi stack (plain mode, wagmi's own createConfig and the injected connector) over a FAKE
 * EIP-1193 wallet, with no network. wagmi's own transports refuse every request, so a test that reaches the network
 * fails loudly. Privy is never loaded here (its module is mocked where a test needs it).
 */
import { useEffect, type ReactNode } from "react";
import { custom, type Address } from "viem";
import { useConfig, useConnect } from "wagmi";
import { injected } from "wagmi/connectors/injected";
import { vi } from "vitest";
import type { Clients, CompiledRule } from "@wrackline/sdk";
import { AppProvider as RealAppProvider, useApp } from "../src/lib/context";
import { WALLET_CHAINS } from "../src/wallet/chains";
import { createPlainConfig, PlainWalletRoot } from "../src/wallet/plain";
import { AuthProvider, useAuth, type Auth } from "../src/wallet/auth";

/** Override parts of the sign-in state (for example a Privy GitHub session) over the plain wagmi root. */
function AuthOverride({ value, children }: { value?: Partial<Auth>; children: ReactNode }) {
  const auth = useAuth();
  return value ? <AuthProvider value={{ ...auth, ...value }}>{children}</AuthProvider> : <>{children}</>;
}

export interface Eip1193 {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (...args: any[]) => void) => void;
  removeListener?: (event: string, listener: (...args: any[]) => void) => void;
}

export const NO_NETWORK = custom({ request: async ({ method }: { method: string }) => { throw new Error(`no network in tests (${method})`); } });

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

/** A wagmi config whose only connector is `provider` (if any), with no EIP-6963 discovery and no network. */
export function testConfig(provider?: Eip1193 | null, opts: { discovery?: boolean } = {}) {
  const cfg = createPlainConfig({
    connectors: provider ? [injected({ target: () => ({ id: "test-wallet", name: "Test wallet", provider: provider as never }) })] : [],
    discovery: opts.discovery ?? false,
    transports: Object.fromEntries(WALLET_CHAINS.map((c) => [c.id, NO_NETWORK])),
    storage: memory(),
  });
  return cfg;
}

function AutoConnect({ on }: { on: boolean }) {
  const config = useConfig();
  const { connectAsync } = useConnect();
  useEffect(() => {
    const c = config.connectors[0];
    if (on && c) void connectAsync({ connector: c }).catch(() => undefined);
  }, [on, config, connectAsync]);
  return null;
}

function Probe() {
  const { account } = useApp();
  return account ? <span data-testid="connected" hidden>{account}</span> : null;
}

/**
 * Same props as the app's old AppProvider: `provider` is the fake wallet (connected on mount), or null for none.
 */
export function AppProvider(props: { children: ReactNode; clients?: Clients; provider?: Eip1193 | null; rules?: CompiledRule[]; connect?: boolean; config?: ReturnType<typeof testConfig>; auth?: Partial<Auth> }) {
  const config = props.config ?? testConfig(props.provider);
  return (
    <PlainWalletRoot config={config}>
      <AutoConnect on={!!props.provider && props.connect !== false} />
      <AuthOverride value={props.auth}>
        <RealAppProvider clients={props.clients} rules={props.rules}>
          <Probe />
          {props.children}
        </RealAppProvider>
      </AuthOverride>
    </PlainWalletRoot>
  );
}

export const CHAIN_HEX = { baseSepolia: "0x14a34", sepolia: "0xaa36a7", lasna: "0x512577" } as const;

/**
 * A fake wallet. It answers accounts and chain, switches chain on request (adding unknown ones), records every
 * eth_sendTransaction and returns `hash`. `switchAccount` emits accountsChanged; `switchChainSilently` changes the
 * chain without telling anyone, like a wallet switched behind the page's back.
 */
export function fakeWallet(account: Address, opts: { chain?: keyof typeof CHAIN_HEX; hash?: string; known?: string[]; refuseSend?: boolean } = {}) {
  const sent: Record<string, unknown>[] = [];
  const calls: { method: string; params?: unknown[] }[] = [];
  const listeners: Record<string, ((...a: unknown[]) => void)[]> = {};
  let current: string = account;
  let chainHex: string = CHAIN_HEX[opts.chain ?? "baseSepolia"];
  const known = new Set(opts.known ?? [CHAIN_HEX.baseSepolia, CHAIN_HEX.sepolia]);
  const emit = (e: string, ...a: unknown[]) => listeners[e]?.forEach((l) => l(...a));
  const p: Eip1193 = {
    request: vi.fn(async ({ method, params }: { method: string; params?: unknown[] }) => {
      calls.push({ method, params });
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [current];
      if (method === "eth_chainId") return chainHex;
      if (method === "wallet_requestPermissions") throw Object.assign(new Error("not supported"), { code: -32601 });
      if (method === "wallet_switchEthereumChain") {
        const id = (params![0] as { chainId: string }).chainId;
        if (!known.has(id)) throw Object.assign(new Error("Unrecognized chain"), { code: 4902 });
        chainHex = id;
        emit("chainChanged", id);
        return null;
      }
      if (method === "wallet_addEthereumChain") {
        const id = (params![0] as { chainId: string }).chainId;
        known.add(id);
        chainHex = id;
        emit("chainChanged", id);
        return null;
      }
      if (method === "eth_sendTransaction") {
        sent.push(params![0] as Record<string, unknown>);
        if (opts.refuseSend) throw Object.assign(new Error("rejected"), { code: 4001 });
        return opts.hash ?? `0x${"cd".repeat(32)}`;
      }
      throw new Error(`unexpected ${method}`);
    }),
    on: (e, l) => { (listeners[e] ??= []).push(l); },
    removeListener: (e, l) => { listeners[e] = (listeners[e] ?? []).filter((x) => x !== l); },
  };
  return {
    p, sent, calls,
    chain: () => Number(BigInt(chainHex)),
    switchAccount: (a: string) => { current = a; emit("accountsChanged", [a]); },
    switchChainSilently: (hex: string) => { chainHex = hex; },
  };
}

/** Wait until the fake wallet is connected through wagmi and the app context has its account. */
export async function connected(find: (id: string, o?: unknown, w?: { timeout: number }) => Promise<HTMLElement>): Promise<void> {
  await find("connected", undefined, { timeout: 5000 });
}
