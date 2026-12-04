import { createPublicClient, http, type PublicClient } from "viem";
import { CHAINS, type ChainKey } from "./chains.js";

export type Clients = Record<ChainKey, PublicClient>;

export interface ClientOptions {
  /** Override the RPC URL per chain. Falls back to the WRACKLINE_RPC_* environment variable, then the public default. */
  rpc?: Partial<Record<ChainKey, string>>;
  /** Per-request timeout in milliseconds. Default 20000. */
  timeoutMs?: number;
  /** Retries on transport errors. Default 2. */
  retryCount?: number;
  /**
   * Group concurrent reads into JSON-RPC batch requests. Default off. The web app turns it on: a monitor sweep issues
   * dozens of reads at once, and Base Sepolia's public RPC answers bursts with HTTP 429. All three default RPCs accept
   * batches (checked 2026-12-04).
   */
  batch?: boolean;
}

/**
 * Read clients for the three chains. The SDK never creates a wallet client and never reads a private key. The one write
 * path is `sendSignedTransaction` (relay.ts), which broadcasts bytes the caller already signed.
 * Anything that must be signed is returned as an unsigned `PreparedTx` for the caller's own wallet.
 */
export function createClients(opts: ClientOptions = {}): Clients {
  const make = (key: ChainKey): PublicClient => {
    const info = CHAINS[key];
    // `process` does not exist in a browser. The SDK runs in both, so read the environment only where there is one.
    const env = typeof process !== "undefined" && process.env ? process.env[info.envVar] : undefined;
    const url = opts.rpc?.[key] ?? env ?? info.defaultRpc;
    return createPublicClient({
      chain: info.chain,
      transport: http(url, { timeout: opts.timeoutMs ?? 20_000, retryCount: opts.retryCount ?? 2, batch: opts.batch ? { batchSize: 25, wait: 20 } : false }),
    }) as PublicClient;
  };
  return { sepolia: make("sepolia"), baseSepolia: make("baseSepolia"), lasna: make("lasna") };
}
