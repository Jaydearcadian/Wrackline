import { createPublicClient, http, type PublicClient, type Transport } from "viem";
import { CHAINS, type ChainKey } from "./chains.js";
import { raceAbort, throwIfAborted } from "./internal.js";

/** One viem public client per supported chain. Every reader takes this. */
export type Clients = Record<ChainKey, PublicClient>;

/** What {@link ClientOptions.onRequest} is told about each JSON-RPC request. Never the URL, never the parameters. */
export interface RpcRequestInfo {
  chain: ChainKey;
  method: string;
}

/** Options for {@link createClients}. */
export interface ClientOptions {
  /** Override the RPC URL per chain. Falls back to the WRACKLINE_RPC_* environment variable, then the public default. */
  rpc?: Partial<Record<ChainKey, string>>;
  /**
   * Your own viem transport per chain: `custom(window.ethereum)` for an EIP-1193 provider, `fallback([...])`,
   * `webSocket(...)`. Takes precedence over `rpc` for that chain. `timeoutMs`, `retryCount` and `batch` apply only to the
   * http transports this function builds.
   */
  transports?: Partial<Record<ChainKey, Transport>>;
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
  /**
   * Cancel RPC work. Once the signal fires, every later request fails at once with a `WracklineError` (`ABORTED`, or
   * the signal's reason if that is a `WracklineError`, such as `DEADLINE_EXCEEDED`), and in-flight requests are
   * abandoned. So a loop over many reads stops at its next read.
   *
   * Pass a function to choose the signal per request: a server passes `() => currentRequest.signal`, so one set of
   * clients serves many requests, each with its own deadline.
   */
  signal?: AbortSignal | (() => AbortSignal | undefined);
  /** Called before every JSON-RPC request, after the abort check. For metering and logging. */
  onRequest?: (info: RpcRequestInfo) => void;
}

const signalOf = (s: ClientOptions["signal"]): AbortSignal | undefined => (typeof s === "function" ? s() : s);

function anySignal(a: AbortSignal | null | undefined, b: AbortSignal | undefined): AbortSignal | undefined {
  if (!a) return b ?? undefined;
  if (!b) return a;
  const any = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  return typeof any === "function" ? any([a, b]) : b;
}

function guarded(chain: ChainKey, transport: Transport, opts: ClientOptions): Transport {
  if (!opts.signal && !opts.onRequest) return transport;
  return ((config: Parameters<Transport>[0]) => {
    const inner = transport(config);
    const request = (async (args: { method: string }, o?: unknown) => {
      const signal = signalOf(opts.signal);
      throwIfAborted(signal);
      opts.onRequest?.({ chain, method: String(args?.method ?? "") });
      return raceAbort((inner.request as (a: unknown, o?: unknown) => Promise<unknown>)(args, o), signal);
    }) as typeof inner.request;
    return { ...inner, request };
  }) as Transport;
}

/**
 * Read clients for the three chains. The SDK never creates a wallet client and never reads a private key. The one write
 * path is `sendSignedTransaction` (relay.ts), which broadcasts bytes the caller already signed.
 * Anything that must be signed is returned as an unsigned `PreparedTx` for the caller's own wallet.
 *
 * Works in Node and in browsers (the environment is read only where `process` exists).
 *
 * @example
 * ```ts
 * const clients = createClients({ rpc: { baseSepolia: "https://my-node.example" } });
 * const ctl = new AbortController();
 * const scoped = createClients({ signal: ctl.signal }); // ctl.abort() stops every pending and later read
 * ```
 */
export function createClients(opts: ClientOptions = {}): Clients {
  const make = (key: ChainKey): PublicClient => {
    const info = CHAINS[key];
    let transport = opts.transports?.[key];
    if (!transport) {
      // `process` does not exist in a browser. The SDK runs in both, so read the environment only where there is one.
      const env = typeof process !== "undefined" && process.env ? process.env[info.envVar] : undefined;
      const url = opts.rpc?.[key] ?? env ?? info.defaultRpc;
      transport = http(url, {
        timeout: opts.timeoutMs ?? 20_000,
        retryCount: opts.retryCount ?? 2,
        batch: opts.batch ? { batchSize: 25, wait: 20 } : false,
        // Abort the socket too, not just the promise, when the caller's signal fires (viem >= 2.22 honours fetchFn).
        ...(opts.signal
          ? { fetchFn: (input: string | URL | Request, init?: RequestInit) => fetch(input, { ...init, signal: anySignal(init?.signal, signalOf(opts.signal)) }) }
          : {}),
      } as Parameters<typeof http>[1]);
    }
    return createPublicClient({ chain: info.chain, transport: guarded(key, transport, opts) }) as PublicClient;
  };
  return { sepolia: make("sepolia"), baseSepolia: make("baseSepolia"), lasna: make("lasna") };
}
