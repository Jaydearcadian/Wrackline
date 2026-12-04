#!/usr/bin/env node
import { logEntry, loggerFromEnv, toolContextFromEnv } from "@wrackline/mcp";
import { DEFAULT_ALLOWED_HOSTS, isHostAllowed } from "./app.js";
import { startServer } from "./server.js";

/**
 * Configuration, all from the environment (see docs/DEVELOPERS.md, "HTTP API"):
 * PORT, HOST, WRACKLINE_ENABLE_WRITE, WRACKLINE_CORS_ORIGINS, WRACKLINE_ALLOW_WILDCARD_CORS_WITH_WRITES,
 * WRACKLINE_ALLOWED_HOSTS, WRACKLINE_TRUST_PROXY, WRACKLINE_TRUSTED_HOPS, WRACKLINE_READ_BUDGET,
 * WRACKLINE_READ_REFILL_PER_SECOND, WRACKLINE_READ_COSTS, WRACKLINE_REQUEST_TIMEOUT_MS, WRACKLINE_MAX_WAIT_SECONDS,
 * WRACKLINE_MAX_CONNECTIONS, WRACKLINE_LOG, WRACKLINE_DEPLOYMENTS_FILE, WRACKLINE_TARGET_POLICY, WRACKLINE_EXTRA_TARGETS,
 * WRACKLINE_RPC_SEPOLIA, WRACKLINE_RPC_BASE_SEPOLIA, WRACKLINE_RPC_LASNA.
 */
const env = process.env;
const int = (name: string, dflt: number, min: number): number => {
  const v = env[name];
  if (v === undefined || v === "") return dflt;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min) throw new Error(`${name} must be an integer of at least ${min}`);
  return n;
};
const list = (name: string) => env[name]?.split(",").map((s) => s.trim()).filter(Boolean);

const port = int("PORT", 8787, 0);
// Bind to loopback by default. Exposing it is a deliberate choice: set HOST=0.0.0.0 and put it behind your own proxy.
const hostname = env.HOST ?? "127.0.0.1";
const logger = loggerFromEnv();
const allowedHostsEnv = env.WRACKLINE_ALLOWED_HOSTS?.trim();
const allowedHosts = allowedHostsEnv === "*" ? "*" : list("WRACKLINE_ALLOWED_HOSTS") ?? DEFAULT_ALLOWED_HOSTS;
const readBudget = env.WRACKLINE_READ_BUDGET === "off" || env.WRACKLINE_READ_BUDGET === "0"
  ? false as const
  : {
      capacity: int("WRACKLINE_READ_BUDGET", 120, 1),
      refillPerSecond: env.WRACKLINE_READ_REFILL_PER_SECOND ? Number(env.WRACKLINE_READ_REFILL_PER_SECOND) : 2,
      costs: Object.fromEntries((list("WRACKLINE_READ_COSTS") ?? []).map((kv) => {
        const [k, v] = kv.split("=");
        const n = Number(v);
        if (!k || !Number.isFinite(n) || n < 0) throw new Error(`WRACKLINE_READ_COSTS: "${kv}" is not tool=cost`);
        return [k, n];
      })),
    };
// With a trusted proxy: how many proxies append to X-Forwarded-For in front of this server. The key is that many entries from the right.
const trustedProxyHops = int("WRACKLINE_TRUSTED_HOPS", 1, 1);
const writes = env.WRACKLINE_ENABLE_WRITE === "1";

const running = startServer({
  port, hostname, logger, allowedHosts, readBudget, trustedProxyHops,
  corsOrigins: list("WRACKLINE_CORS_ORIGINS"),
  allowWildcardCorsWithWrites: env.WRACKLINE_ALLOW_WILDCARD_CORS_WITH_WRITES === "1",
  trustProxy: env.WRACKLINE_TRUST_PROXY === "1",
  // Unset: 15 s, with longer defaults for the log-walking routes (DEFAULT_TOOL_TIMEOUTS_MS). Set: that value for every route.
  requestTimeoutMs: env.WRACKLINE_REQUEST_TIMEOUT_MS ? int("WRACKLINE_REQUEST_TIMEOUT_MS", 15_000, 1_000) : undefined,
  maxWaitSeconds: int("WRACKLINE_MAX_WAIT_SECONDS", 10, 0),
  maxConnections: int("WRACKLINE_MAX_CONNECTIONS", 512, 1),
  ...toolContextFromEnv(env),
  onListening: (info) => {
    const loopback = ["127.0.0.1", "::1", "localhost"].includes(hostname);
    if (!loopback && allowedHosts !== "*" && !isHostAllowed(hostname, allowedHosts)) {
      logger(logEntry("warn", "config", { message: `Bound to ${hostname}, but only loopback Host headers are allowed. Requests for your public hostname get 403 until you set WRACKLINE_ALLOWED_HOSTS.` }));
    }
    logger(logEntry("info", "startup", { service: "wrackline-api", address: info.address, port: info.port, writes, readBudget: readBudget !== false, targetPolicy: env.WRACKLINE_TARGET_POLICY ?? "warn" }));
    console.error(`wrackline-api listening on http://${info.address}:${info.port} (no keys, testnet, writes ${writes ? "ENABLED: caller-signed allowlisted transactions only" : "disabled"})`);
  },
});

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, () => { void running.close().then(() => process.exit(0)); });
}
