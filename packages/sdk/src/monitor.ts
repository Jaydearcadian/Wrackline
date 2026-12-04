import type { Address } from "viem";
import { diagnoseBreaker, getGuardedVault, getScopeState } from "./breaker.js";
import { diagnoseClearing, getLedgerState } from "./clearing.js";
import type { Clients } from "./clients.js";
import { DEPLOYMENTS } from "./deployments.js";
import { describeError, type ErrorCode } from "./errors.js";
import { LIMITS } from "./limits.js";
import type { Finding, Severity } from "./types.js";
import { diagnoseWatch } from "./wrackline.js";

/**
 * One health check across every deployed component, for a monitoring board, an alerting job or an agent.
 *
 * The board exists for one reason: every reactive contract here can go silent with no error (an indebted watch receives
 * nothing; docs/EVIDENCE.md Run E). Nothing on-chain announces it, so something has to look. Each component is checked
 * independently; if its RPC reads fail it is reported as `unknown`, never as healthy.
 */
export type ComponentStatus = Severity | "unknown";

export interface ComponentReport {
  id: string;
  slice: "wrackline" | "breaker" | "clearing";
  name: string;
  status: ComponentStatus;
  /** One plain sentence for a dashboard tile. */
  headline: string;
  /** Small, display-ready facts. Amounts are decimal strings. */
  metrics: Record<string, string | number | boolean>;
  findings: Finding[];
  addresses: Record<string, Address>;
  /** Why the component could not be read. Safe to display: never contains the RPC URL or on-chain text. */
  error?: string;
  /** Stable class of `error` (for example "upstream_http", "upstream_timeout", "contract_reverted"). */
  errorCode?: ErrorCode;
}

export interface MonitorReport {
  checkedAt: string;
  network: "testnet";
  /** The worst status across components. `unknown` counts as worse than `warning`, because silence is the failure. */
  overall: ComponentStatus;
  components: ComponentReport[];
  limits: typeof LIMITS;
}

const ORDER: Record<ComponentStatus, number> = { ok: 0, info: 1, warning: 2, unknown: 3, critical: 4 };
const s = (v: bigint | number) => v.toString();

function headlineOf(findings: Finding[], fallback: string): string {
  const top = [...findings].sort((a, b) => ORDER[b.severity] - ORDER[a.severity])[0];
  return top && top.severity !== "ok" ? top.message : fallback;
}

async function guard(base: Omit<ComponentReport, "status" | "headline" | "metrics" | "findings">, run: () => Promise<Omit<ComponentReport, "id" | "slice" | "name" | "addresses">>): Promise<ComponentReport> {
  try {
    return { ...base, ...(await run()) };
  } catch (e) {
    // Never forward the transport's message: viem puts the RPC URL (and any API key in it) there.
    const d = describeError(e);
    return { ...base, status: "unknown", headline: "Could not read this component. Treat it as unverified, not healthy.", metrics: {}, findings: [], error: d.message, errorCode: d.code };
  }
}

export async function monitorAll(clients: Clients): Promise<MonitorReport> {
  const D = DEPLOYMENTS;
  const components = await Promise.all([
    guard({ id: "wrackline-live", slice: "wrackline", name: "Wrackline (live)", addresses: { watch: D.live.lasna.watch, gate: D.live.baseSepolia.gate } }, async () => {
      const d = await diagnoseWatch(clients, D.live.lasna.watch, D.live.baseSepolia.gate);
      return {
        status: d.severity, findings: d.findings,
        headline: headlineOf(d.findings, `Watching ${d.watch.origins.length} origin events. ${d.gate?.releasedCount ?? 0n} payouts released.`),
        metrics: { seen: s(d.watch.counters.seen), requested: s(d.watch.counters.requested), released: s(d.gate?.releasedCount ?? 0n), debt: s(d.watch.debt), eventsRemaining: s(d.estimatedEventsRemaining) },
      };
    }),
    guard({ id: "wrackline-failure-demo", slice: "wrackline", name: "Wrackline (failure demo)", addresses: { watch: D.failureDemo.lasna.watch, gate: D.failureDemo.baseSepolia.gate } }, async () => {
      const d = await diagnoseWatch(clients, D.failureDemo.lasna.watch, D.failureDemo.baseSepolia.gate);
      return {
        status: d.severity, findings: d.findings,
        headline: headlineOf(d.findings, `Recovered from the Run E debt. ${d.gate?.releasedCount ?? 0n} payouts released.`),
        metrics: { seen: s(d.watch.counters.seen), released: s(d.gate?.releasedCount ?? 0n), debt: s(d.watch.debt), eventsRemaining: s(d.estimatedEventsRemaining) },
      };
    }),
    guard({ id: "breaker-decision", slice: "breaker", name: "Breaker (guardian decision)", addresses: { controller: D.breaker.sepolia.controller, watch: D.breaker.lasna.watch, receiver: D.breaker.baseSepolia.receiver, vault: D.breaker.baseSepolia.vault } }, async () => {
      const [d, scope, vault] = await Promise.all([
        diagnoseBreaker(clients, D.breaker.lasna.watch, "decision"),
        getScopeState(clients, D.breaker.baseSepolia.receiver, D.breaker.scope),
        getGuardedVault(clients, D.breaker.baseSepolia.vault),
      ]);
      const f = [...d.findings];
      if (scope.frozen) f.push({ severity: "warning", code: "scope-frozen", message: "The guarded vault is FROZEN. Withdrawals revert until a local guardian unfreezes it." });
      return {
        status: worst(f), findings: f,
        headline: headlineOf(f, `Armed. Vault ${vault.frozen ? "frozen" : "open"}. ${d.watch.seen} decisions seen.`),
        metrics: { decisionsSeen: s(d.watch.seen), freezesRequested: s(d.watch.fired), vaultFrozen: vault.frozen, unfreezePending: scope.unfreezeReadyAt !== 0n, debt: s(d.watch.health.debt), eventsRemaining: s(d.watch.health.estimatedEventsRemaining) },
      };
    }),
    guard({ id: "breaker-detection", slice: "breaker", name: "Breaker (automatic detection)", addresses: { metric: D.detection.sepolia.metricEmitter, watch: D.detection.lasna.watch, receiver: D.detection.baseSepolia.receiver, vault: D.detection.baseSepolia.vault } }, async () => {
      const [d, scope, vault] = await Promise.all([
        diagnoseBreaker(clients, D.detection.lasna.watch, "detection"),
        getScopeState(clients, D.detection.baseSepolia.receiver, D.detection.scope),
        getGuardedVault(clients, D.detection.baseSepolia.vault),
      ]);
      const f = [...d.findings];
      if (scope.frozen) f.push({ severity: "warning", code: "scope-frozen", message: "The guarded vault is FROZEN by the detector. Withdrawals revert until a local guardian unfreezes it." });
      return {
        status: worst(f), findings: f,
        headline: headlineOf(f, `Armed. Per-event cap ${d.watch.rule?.perEventCap ?? 0n}.`),
        metrics: { eventsSeen: s(d.watch.seen), trips: s(d.watch.fired), latched: d.watch.latched ?? false, perEventCap: s(d.watch.rule?.perEventCap ?? 0n), cumulativeCap: s(d.watch.rule?.cumulativeCap ?? 0n), vaultFrozen: vault.frozen, debt: s(d.watch.health.debt), eventsRemaining: s(d.watch.health.estimatedEventsRemaining) },
      };
    }),
    guard({ id: "clearing", slice: "clearing", name: "Clearing (multilateral netting)", addresses: { ledger: D.clearing.baseSepolia.ledger, engine: D.clearing.lasna.engine, vault: D.clearing.baseSepolia.vault } }, async () => {
      const [d, ledger] = await Promise.all([
        diagnoseClearing(clients, D.clearing.lasna.engine, { ledger: D.clearing.baseSepolia.ledger, vault: D.clearing.baseSepolia.vault }),
        getLedgerState(clients, D.clearing.baseSepolia.ledger),
      ]);
      return {
        status: d.severity, findings: d.findings,
        headline: headlineOf(d.findings, `${d.engine.epochsCleared} epoch(s) cleared. Epoch ${ledger.currentEpoch} open with ${ledger.currentEpochCount} obligation(s).`),
        metrics: { epochsCleared: s(d.engine.epochsCleared), openEpoch: s(ledger.currentEpoch), openObligations: s(ledger.currentEpochCount), debt: s(d.engine.health.debt), eventsRemaining: s(d.engine.health.estimatedEventsRemaining) },
      };
    }),
  ]);
  const overall = components.reduce<ComponentStatus>((w, c) => (ORDER[c.status] > ORDER[w] ? c.status : w), "ok");
  return { checkedAt: new Date().toISOString(), network: "testnet", overall, components, limits: LIMITS };
}

function worst(fs: Finding[]): Severity {
  const r: Record<Severity, number> = { ok: 0, info: 1, warning: 2, critical: 3 };
  return fs.reduce<Severity>((w, f) => (r[f.severity] > r[w] ? f.severity : w), "ok");
}
