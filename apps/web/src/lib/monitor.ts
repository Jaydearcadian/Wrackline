import { DEPLOYMENTS, monitorAll, type Clients, type ComponentStatus, type Deployment, type MonitorReport } from "@wrackline/sdk";
import { RETRY } from "../config";

export { RETRY };

const ORDER: Record<ComponentStatus, number> = { ok: 0, info: 1, warning: 2, unknown: 3, critical: 4 };

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason); }, { once: true });
});

/**
 * `monitorAll`, with one retry for components that could not be read. The board's first read fires dozens of calls
 * at three public RPCs at once, and a rate-limited burst (HTTP 429) makes a component "unknown" although its contracts
 * are fine: "Epochs cleared" showed Unverified this way while the engine's `epochsCleared()` was 1 (checked with cast
 * against 0xcD2d…3482 on Lasna, and the same read in Node answered 1, 1, then 429). So when any component is unknown,
 * wait `delayMs` (with jitter) and read once more; a component that answers the second time replaces the unknown one.
 * A component unknown both times stays Unverified: a failed read never turns into a number.
 *
 * The retry reads only the sections that failed (`monitorAll` skips a section the deployment lacks), so it sends a
 * dozen calls instead of the full hundred into the same rate limit.
 */
export async function monitorWithRetry(clients: Clients, opts: { delayMs?: number; signal?: AbortSignal; read?: typeof monitorAll } = {}): Promise<MonitorReport> {
  const read = opts.read ?? monitorAll;
  const first = await read(clients);
  if (!first.components.some((c) => c.status === "unknown")) return first;
  const delay = opts.delayMs ?? RETRY.delayMs;
  await sleep(delay + Math.floor(Math.random() * Math.min(1000, delay)), opts.signal);
  let second: MonitorReport;
  try {
    second = await read(clients, { deployments: onlySections(first.components.filter((c) => c.status === "unknown").map((c) => c.id)) });
  } catch {
    return first;
  }
  const components = first.components.map((c) => {
    if (c.status !== "unknown") return c;
    const again = second.components.find((x) => x.id === c.id);
    return again && again.status !== "unknown" ? again : c;
  });
  const overall = components.reduce<ComponentStatus>((w, c) => (ORDER[c.status] > ORDER[w] ? c.status : w), "ok");
  return { ...first, checkedAt: second.checkedAt, overall, components };
}

/** Run `fn`; if it throws, wait (with jitter) and run it once more. For single reads such as `diagnoseWatch`. */
export async function retryOnce<T>(fn: () => Promise<T>, opts: { delayMs?: number; signal?: AbortSignal } = {}): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (opts.signal?.aborted) throw e;
    const delay = opts.delayMs ?? RETRY.delayMs;
    await sleep(delay + Math.floor(Math.random() * Math.min(1000, delay)), opts.signal);
    return fn();
  }
}

/** Which deployment section each monitor component reads (packages/sdk/src/monitor.ts). */
const SECTION: Record<string, keyof Deployment> = {
  "wrackline-live": "live", "wrackline-failure-demo": "failureDemo", "breaker-decision": "breaker", "breaker-detection": "detection", clearing: "clearing",
};

/** The recorded deployment with only the sections behind `ids` (plus the shared infrastructure). */
export function onlySections(ids: string[], base: Deployment = DEPLOYMENTS): Deployment {
  const keep = new Set(ids.map((id) => SECTION[id]).filter(Boolean));
  const out: Record<string, unknown> = { ...base };
  for (const k of Object.values(SECTION)) if (!keep.has(k)) delete out[k];
  return out as unknown as Deployment;
}
