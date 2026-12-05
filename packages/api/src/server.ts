import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { logEntry, silentLogger, type Logger } from "@wrackline/mcp";
import { createApp, type AppOptions } from "./app.js";

/** Node HTTP server limits. Defaults are tighter than Node's (300 s request timeout, unlimited connections). */
export interface ServerLimits {
  /** Time to receive the complete request headers. Default 10000 ms (Node: 60000). */
  headersTimeoutMs?: number;
  /**
   * Time to RECEIVE the whole request (Node's `requestTimeout`; slow-body clients). Default 30000 ms (Node: 300000).
   * The work itself is bounded separately by the app's `requestTimeoutMs` deadline.
   */
  nodeRequestTimeoutMs?: number;
  /** Idle time before a keep-alive socket is closed. Default 5000 ms. */
  keepAliveTimeoutMs?: number;
  /** Largest request header block in bytes. Default 16384 (Node's default). */
  maxHeaderSize?: number;
  /** Most simultaneous connections. Default 512. Further connections are dropped by Node. */
  maxConnections?: number;
  /** Most requests served on one keep-alive socket. Default 1000. */
  maxRequestsPerSocket?: number;
}

/** Options for {@link startServer}. */
export interface StartOptions extends AppOptions, ServerLimits {
  /** Default 8787. 0 picks a free port. */
  port?: number;
  /** Default 127.0.0.1 (loopback). Exposing the server is a deliberate choice. */
  hostname?: string;
  /** Called once the server listens. */
  onListening?: (info: AddressInfo) => void;
}

/** A running server, with a graceful close. */
export interface RunningServer {
  server: Server;
  /** The effective limits (for logs and tests). */
  limits: Required<ServerLimits>;
  /** Stop accepting, let in-flight requests finish for up to `graceMs` (default 10000), then drop what is left. */
  close: (graceMs?: number) => Promise<void>;
}

/**
 * Start the API on Node's HTTP server with tight timeouts and limits (A-12). The request body is capped at 20 KiB by
 * the app itself, and every request has a deadline (`requestTimeoutMs` in {@link AppOptions}, default 15 s).
 */
export function startServer(opts: StartOptions = {}): RunningServer {
  const log: Logger = opts.logger ?? silentLogger;
  const limits: Required<ServerLimits> = {
    headersTimeoutMs: opts.headersTimeoutMs ?? 10_000,
    nodeRequestTimeoutMs: opts.nodeRequestTimeoutMs ?? 30_000,
    keepAliveTimeoutMs: opts.keepAliveTimeoutMs ?? 5_000,
    maxHeaderSize: opts.maxHeaderSize ?? 16_384,
    maxConnections: opts.maxConnections ?? 512,
    maxRequestsPerSocket: opts.maxRequestsPerSocket ?? 1_000,
  };
  // Node requires requestTimeout > headersTimeout.
  limits.nodeRequestTimeoutMs = Math.max(limits.nodeRequestTimeoutMs, limits.headersTimeoutMs + 1_000);
  const app = createApp(opts);
  const server = serve(
    {
      fetch: app.fetch,
      port: opts.port ?? 8787,
      hostname: opts.hostname ?? "127.0.0.1",
      serverOptions: {
        headersTimeout: limits.headersTimeoutMs,
        requestTimeout: limits.nodeRequestTimeoutMs,
        keepAliveTimeout: limits.keepAliveTimeoutMs,
        maxHeaderSize: limits.maxHeaderSize,
        // How often Node enforces headersTimeout and requestTimeout. Its default (30 s) would let a slow client hold a
        // socket for up to 30 s past either timeout.
        connectionsCheckingInterval: 1_000,
      },
    },
    (info) => opts.onListening?.(info),
  ) as Server;
  // Set them on the instance too: createServer options and instance fields are both honoured by Node.
  server.headersTimeout = limits.headersTimeoutMs;
  server.requestTimeout = limits.nodeRequestTimeoutMs;
  server.keepAliveTimeout = limits.keepAliveTimeoutMs;
  server.maxConnections = limits.maxConnections;
  server.maxRequestsPerSocket = limits.maxRequestsPerSocket;

  let closing: Promise<void> | undefined;
  const close = (graceMs = 10_000) =>
    (closing ??= new Promise<void>((resolve) => {
      log(logEntry("info", "shutdown", { graceMs }));
      const force = setTimeout(() => server.closeAllConnections?.(), graceMs);
      force.unref();
      server.close(() => { clearTimeout(force); resolve(); });
      server.closeIdleConnections?.();
    }));
  return { server, limits, close };
}
