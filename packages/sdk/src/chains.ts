import { defineChain, type Chain } from "viem";
import { sepolia, baseSepolia } from "viem/chains";

/** Reactive Lasna testnet. Not in viem's chain list. */
export const lasna: Chain = defineChain({
  id: 5_318_007,
  name: "Reactive Lasna",
  nativeCurrency: { name: "REACT", symbol: "REACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev/"] } },
  testnet: true,
});

export type ChainKey = "sepolia" | "baseSepolia" | "lasna";

export interface ChainInfo {
  key: ChainKey;
  chain: Chain;
  /** Default public RPC. Override with an environment variable or `createClients({ rpc })`. */
  defaultRpc: string;
  envVar: string;
  /** Widest `eth_getLogs` range the default public RPC accepts. */
  maxLogRange: bigint;
  /** Approximate blocks per second, measured. Used to turn a time window into a block window. */
  blocksPerSecond: number;
}

export const CHAINS: Record<ChainKey, ChainInfo> = {
  sepolia: {
    key: "sepolia",
    chain: sepolia,
    defaultRpc: "https://ethereum-sepolia-rpc.publicnode.com",
    envVar: "WRACKLINE_RPC_SEPOLIA",
    maxLogRange: 5_000n,
    blocksPerSecond: 1 / 12,
  },
  baseSepolia: {
    key: "baseSepolia",
    chain: baseSepolia,
    defaultRpc: "https://sepolia.base.org",
    envVar: "WRACKLINE_RPC_BASE_SEPOLIA",
    // Measured: the public RPC rejects ranges over 200 blocks, and blocks arrive at 5 per second, so one
    // query covers about 40 seconds.
    maxLogRange: 200n,
    blocksPerSecond: 5,
  },
  lasna: {
    key: "lasna",
    chain: lasna,
    defaultRpc: "https://lasna-rpc.rnk.dev/",
    envVar: "WRACKLINE_RPC_LASNA",
    maxLogRange: 10_000n,
    blocksPerSecond: 1,
  },
};

export const CHAIN_BY_ID: Record<number, ChainInfo> = Object.fromEntries(
  Object.values(CHAINS).map((c) => [c.chain.id, c]),
);

export function chainKeyForId(id: number | bigint): ChainKey {
  const info = CHAIN_BY_ID[Number(id)];
  if (!info) throw new Error(`Unsupported chain id ${id}. Supported: ${Object.values(CHAINS).map((c) => c.chain.id).join(", ")}`);
  return info.key;
}
