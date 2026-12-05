import { defineChain, http, type Transport } from "viem";
import { baseSepolia, sepolia } from "viem/chains";
import { CHAINS } from "@wrackline/sdk";
import { EXPLORERS } from "../lib/format";
import { rpcUrls } from "../lib/rpc";

/**
 * Reactive Lasna for the wallet layer. The SDK's chain object has no explorer; wallets use this one when they add the
 * chain (EIP-3085), so it carries the public RPC and Reactscan.
 */
export const lasna = defineChain({
  id: CHAINS.lasna.chain.id,
  name: "Reactive Lasna",
  nativeCurrency: { name: "REACT", symbol: "REACT", decimals: 18 },
  rpcUrls: { default: { http: [CHAINS.lasna.defaultRpc] } },
  blockExplorers: { default: { name: "Reactscan", url: EXPLORERS.lasna } },
  testnet: true,
});

/** Base Sepolia first: it is the default chain (gates, tokens and vaults live there). */
export const WALLET_CHAINS = [baseSepolia, sepolia, lasna] as const;

/**
 * Transports for wagmi's own reads, over the same RPC endpoints the app's read clients use, so the CSP's connect-src
 * (built from rpc.ts) covers them.
 */
export function walletTransports(env: Record<string, string | undefined> = import.meta.env as unknown as Record<string, string | undefined>): Record<(typeof WALLET_CHAINS)[number]["id"], Transport> {
  const u = rpcUrls(env);
  return {
    [baseSepolia.id]: http(u.baseSepolia, { timeout: 20_000, retryCount: 1 }),
    [sepolia.id]: http(u.sepolia, { timeout: 20_000, retryCount: 1 }),
    [lasna.id]: http(u.lasna, { timeout: 20_000, retryCount: 1 }),
  } as Record<(typeof WALLET_CHAINS)[number]["id"], Transport>;
}
