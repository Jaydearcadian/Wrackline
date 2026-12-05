import { defineChain, type Chain } from "viem";
import { sepolia, baseSepolia } from "viem/chains";
import { WracklineError } from "./errors.js";

/** Reactive Lasna testnet (chain id 5318007). Not in viem's chain list. */
export const lasna: Chain = /* @__PURE__ */ Object.freeze(
  defineChain({
    id: 5_318_007,
    name: "Reactive Lasna",
    nativeCurrency: { name: "REACT", symbol: "REACT", decimals: 18 },
    rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev/"] } },
    testnet: true,
  }),
);

/**
 * The chains the SDK reads and writes: Ethereum Sepolia, Base Sepolia and Reactive Lasna. A closed set in 0.x: gates,
 * receivers, ledgers and vaults are read on Base Sepolia, reactive contracts on Lasna.
 */
export type ChainKey = "sepolia" | "baseSepolia" | "lasna";

/** Static facts about one supported chain. */
export interface ChainInfo {
  key: ChainKey;
  /** The viem chain object. */
  chain: Chain;
  /** Default public RPC. Override with an environment variable or `createClients({ rpc })`. */
  defaultRpc: string;
  /** Environment variable read (in Node) for this chain's RPC URL. */
  envVar: string;
  /** Widest `eth_getLogs` range the default public RPC accepts. */
  maxLogRange: bigint;
  /** Approximate blocks per second, measured. Used to turn a time window into a block window. */
  blocksPerSecond: number;
}

/**
 * Every supported chain by key. Frozen: the relay policy reads it, so code in the same process cannot change it at
 * runtime. (The viem `Chain` objects inside are viem's own and are not frozen.)
 */
export const CHAINS: Readonly<Record<ChainKey, Readonly<ChainInfo>>> = /* @__PURE__ */ Object.freeze({
  sepolia: Object.freeze({
    key: "sepolia",
    chain: sepolia,
    defaultRpc: "https://ethereum-sepolia-rpc.publicnode.com",
    envVar: "WRACKLINE_RPC_SEPOLIA",
    maxLogRange: 5_000n,
    blocksPerSecond: 1 / 12,
  }),
  baseSepolia: Object.freeze({
    key: "baseSepolia",
    chain: baseSepolia,
    defaultRpc: "https://sepolia.base.org",
    envVar: "WRACKLINE_RPC_BASE_SEPOLIA",
    // Measured: the public RPC rejects ranges over 200 blocks, and blocks arrive at 5 per second, so one
    // query covers about 40 seconds.
    maxLogRange: 200n,
    blocksPerSecond: 5,
  }),
  lasna: Object.freeze({
    key: "lasna",
    chain: lasna,
    defaultRpc: "https://lasna-rpc.rnk.dev/",
    envVar: "WRACKLINE_RPC_LASNA",
    maxLogRange: 10_000n,
    blocksPerSecond: 1,
  }),
} as const satisfies Record<ChainKey, ChainInfo>);

/** Every supported chain by numeric chain id. Frozen, like {@link CHAINS}. */
export const CHAIN_BY_ID: Readonly<Record<number, Readonly<ChainInfo>>> = /* @__PURE__ */ Object.freeze(
  Object.fromEntries(Object.values(CHAINS).map((c) => [c.chain.id, c])),
);

/** True if `key` is one of the supported chain keys. */
export function isChainKey(key: unknown): key is ChainKey {
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(CHAINS, key);
}

/**
 * The chain key for a numeric chain id.
 *
 * @throws {@link WracklineError} `UNSUPPORTED_CHAIN` for any other id.
 */
export function chainKeyForId(id: number | bigint): ChainKey {
  const info = CHAIN_BY_ID[Number(id)];
  if (!info) throw new WracklineError("UNSUPPORTED_CHAIN", `Unsupported chain id ${id}. Supported: ${Object.values(CHAINS).map((c) => c.chain.id).join(", ")}`, { details: { chainId: String(id) } });
  return info.key;
}

/**
 * Throw unless `key` is a supported chain key.
 *
 * @throws {@link WracklineError} `UNSUPPORTED_CHAIN`.
 */
export function assertChainKey(key: unknown): asserts key is ChainKey {
  if (!isChainKey(key)) throw new WracklineError("UNSUPPORTED_CHAIN", `Unsupported chain ${JSON.stringify(String(key)).slice(0, 40)}. Supported: ${Object.keys(CHAINS).join(", ")}`);
}
