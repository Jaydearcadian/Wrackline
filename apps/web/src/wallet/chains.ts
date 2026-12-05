import { defineChain, fallback, http, type Chain, type Transport } from "viem";
import { baseSepolia, sepolia } from "viem/chains";
import { CHAINS, type ChainKey } from "@wrackline/sdk";
import baseLogo from "../assets/logos/base.svg";
import ethereumLogo from "../assets/logos/ethereum.svg";
import reactiveLogo from "../assets/logos/reactive.svg";
import { EXPLORERS } from "../lib/format";
import { rpcChain, rpcUrls } from "../lib/rpc";

/**
 * The official chain marks, vendored unmodified from the moodboard (src/assets/logos/, sources in the moodboard's
 * assets/logos/SOURCES.md), with the moodboard's scales that balance them optically on a round white disc.
 */
export const CHAIN_LOGO: Record<ChainKey, { src: string; scale: number }> = {
  sepolia: { src: ethereumLogo, scale: 0.64 },
  baseSepolia: { src: baseLogo, scale: 0.44 },
  lasna: { src: reactiveLogo, scale: 0.7 },
};

/**
 * Reactive Lasna for the wallet layer. The SDK's chain object has no explorer; wallets use this one when they add the
 * chain (EIP-3085), so it carries the public RPC (https://lasna-rpc.rnk.dev/), REACT and Reactscan. `iconUrl` is
 * RainbowKit's chain icon field (its own list has no Lasna); the file is bundled, so it is 'self' or a data: URI.
 */
export const lasna = {
  ...defineChain({
    id: CHAINS.lasna.chain.id,
    name: "Reactive Lasna",
    nativeCurrency: { name: "REACT", symbol: "REACT", decimals: 18 },
    rpcUrls: { default: { http: [CHAINS.lasna.defaultRpc] } },
    blockExplorers: { default: { name: "Reactscan", url: EXPLORERS.lasna } },
    testnet: true,
  }),
  iconUrl: reactiveLogo,
  iconBackground: "#FFFFFF", // tokens-allow: RainbowKit needs a literal; the canonical --white
} as const satisfies Chain & { iconUrl: string; iconBackground: string };

/** Base Sepolia first: it is the default chain (gates, tokens and vaults live there), and RainbowKit's initialChain. */
export const WALLET_CHAINS = [baseSepolia, sepolia, lasna] as const;

/** The app's key for a wallet chain id, or undefined for a chain the app does not use. */
export function chainKeyOf(id?: number): ChainKey | undefined {
  return id === baseSepolia.id ? "baseSepolia" : id === sepolia.id ? "sepolia" : id === lasna.id ? "lasna" : undefined;
}

/**
 * Transports for wagmi's own reads (RainbowKit's balance, the connector client's chain checks), over the same RPC
 * endpoints the app's read clients use, so the CSP's connect-src (built from rpc.ts) covers them.
 */
export function walletTransports(env: Record<string, string | undefined> = import.meta.env as unknown as Record<string, string | undefined>): Record<(typeof WALLET_CHAINS)[number]["id"], Transport> {
  const u = rpcUrls(env);
  return {
    [baseSepolia.id]: fallback(rpcChain(env, "baseSepolia").map((x) => http(x, { timeout: 20_000, retryCount: 1 }))),
    [sepolia.id]: http(u.sepolia, { timeout: 20_000, retryCount: 1 }),
    [lasna.id]: http(u.lasna, { timeout: 20_000, retryCount: 1 }),
  } as Record<(typeof WALLET_CHAINS)[number]["id"], Transport>;
}
