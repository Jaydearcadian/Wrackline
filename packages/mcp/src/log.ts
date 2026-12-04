import { createHash, randomBytes } from "node:crypto";
import { scrubErrorText } from "@wrackline/sdk";

/**
 * Structured logs for the MCP server and the HTTP API.
 *
 * What is logged: the route or tool, status, latency, a salted hash of the client's address, the number of RPC calls the
 * request made, and the class of any failure. For a broadcast: hash, chain, sender, target, selector and outcome.
 *
 * What is never logged: RPC URLs (they can carry an API key), keys, request or response bodies, raw signed
 * transactions, query strings, or on-chain text. Every string field is passed through `scrubErrorText` as a backstop,
 * which removes anything URL-shaped and control characters, and caps the length.
 */
export interface LogEntry {
  /** ISO time. */
  ts: string;
  level: "info" | "warn" | "error";
  /** What happened: "request", "tool_call", "startup", "config", "shutdown". */
  event: string;
  [field: string]: unknown;
}

/** Where log entries go. */
export type Logger = (entry: LogEntry) => void;

function scrubValue(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return scrubErrorText(v, 300);
  if (typeof v === "bigint") return v.toString();
  if (depth < 4 && Array.isArray(v)) return v.slice(0, 20).map((x) => scrubValue(x, depth + 1));
  if (depth < 4 && v && typeof v === "object") return Object.fromEntries(Object.entries(v).slice(0, 40).map(([k, x]) => [k, scrubValue(x, depth + 1)]));
  return v;
}

/** Scrub every string in an entry (URLs, control characters, length). Exported for tests and custom loggers. */
export function scrubLogEntry(entry: LogEntry): LogEntry {
  return scrubValue(entry) as LogEntry;
}

/** One JSON object per line, scrubbed. Default sink: stderr (stdout is the MCP protocol channel). */
export function jsonLineLogger(write: (line: string) => void = (line) => process.stderr.write(line)): Logger {
  return (entry) => {
    try {
      write(`${JSON.stringify(scrubLogEntry(entry))}\n`);
    } catch {
      /* logging must never break a request */
    }
  };
}

/** A logger that drops everything. */
export const silentLogger: Logger = () => undefined;

/** Build a log entry with the current time. */
export function logEntry(level: LogEntry["level"], event: string, fields: Record<string, unknown> = {}): LogEntry {
  return { ts: new Date().toISOString(), level, event, ...fields };
}

/**
 * A short, salted hash of a client key (an IP or a /64), so abuse can be correlated across log lines without storing
 * addresses. The salt is random per process unless you pass one (pass a fixed salt to correlate across restarts).
 */
export function makeClientHasher(salt: string = randomBytes(16).toString("hex")): (key: string) => string {
  return (key) => createHash("sha256").update(salt).update("\0").update(key).digest("hex").slice(0, 16);
}

/** A logger from the environment: JSON lines to stderr, unless WRACKLINE_LOG=0. */
export function loggerFromEnv(env: NodeJS.ProcessEnv = process.env): Logger {
  return env.WRACKLINE_LOG === "0" ? silentLogger : jsonLineLogger();
}
