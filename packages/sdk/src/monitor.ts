import type { Address } from "viem";
import { diagnoseBreaker, getGuardedVault, getScopeState } from "./breaker.js";
import { diagnoseClearing, getLedgerState } from "./clearing.js";
import type { Clients } from "./clients.js";
import { resolveDeployment, type DeploymentOptions } from "./config.js";
import { describeError, type ErrorCode } from "./errors.js";
import { LIMITS } from "./limits.js";
import { worstSeverity as worst, type Finding, type Severity } from "./types.js";
import { diagnoseWatch } from "./wrackline.js";

/**
 * One health check across every deployed component, for a monitoring board, an alerting job or an agent.
 *
 * The board exists for one reason: every reactive contract here can go silent with no error (an indebted watch receives
 * nothing; docs/EVIDENCE.md Run E). Nothing on-chain announces it, so something has to look. Each component is checked
 * independently; if its RPC reads fail it is reported as `unknown`, never as healthy.
 */
/** A component's status on the board: a severity, or `unknown` when its reads failed. `unknown` is never healthy. */
export type ComponentStatus = Severity | "unknown";

/** One tile of the monitoring board. */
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

/** The result of {@link monitorAll}. */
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

/**
 * Check every component of a deployment at once (default: the recorded testnet stack). Each component is read
 * independently; one whose reads fail is `unknown`, never healthy. A section your deployment lacks is skipped.
 * About 100 RPC calls for the full recorded stack.
 */
export async function monitorAll(clients: Clients, opts: DeploymentOptions = {}): Promise<MonitorReport> {
  const D = resolveDeployment(opts);
  const jobs: Promise<ComponentReport>[] = [];
  const liveWatch = D.live?.lasna?.watch, liveGate = D.live?.baseSepolia?.gate;
  if (liveWatch && liveGate) jobs.push(
    guard({ id: "wrackline-live", slice: "wrackline", name: "Wrackline (live)", addresses: { watch: liveWatch, gate: liveGate } }, async () => {
      const d = await diagnoseWatch(clients, liveWatch, liveGate, opts);
      return {
        status: d.severity, findings: d.findings,
        headline: headlineOf(d.findings, `Watching ${d.watch.origins.length} origin events. ${d.gate?.releasedCount ?? 0n} payouts released.`),
        metrics: { active: d.watch.active, seen: s(d.watch.counters.seen), requested: s(d.watch.counters.requested), released: s(d.gate?.releasedCount ?? 0n), skippedPaused: s(d.watch.counters.skippedPaused), debt: s(d.watch.debt), eventsRemaining: s(d.estimatedEventsRemaining) },
      };
    }));
  const fd = D.failureDemo;
  if (fd) jobs.push(
    guard({ id: "wrackline-failure-demo", slice: "wrackline", name: "Wrackline (failure demo)", addresses: { watch: fd.lasna.watch, gate: fd.baseSepolia.gate } }, async () => {
      const d = await diagnoseWatch(clients, fd.lasna.watch, fd.baseSepolia.gate, opts);
      return {
        status: d.severity, findings: d.findings,
        headline: headlineOf(d.findings, `Watching ${d.watch.origins.length} origin events. ${d.gate?.releasedCount ?? 0n} payouts released.`),
        metrics: { active: d.watch.active, seen: s(d.watch.counters.seen), released: s(d.gate?.releasedCount ?? 0n), debt: s(d.watch.debt), eventsRemaining: s(d.estimatedEventsRemaining) },
      };
    }));
  const br = D.breaker;
  if (br) jobs.push(
    guard({ id: "breaker-decision", slice: "breaker", name: "Breaker (guardian decision)", addresses: { controller: br.sepolia.controller, watch: br.lasna.watch, receiver: br.baseSepolia.receiver, vault: br.baseSepolia.vault } }, async () => {
      const [d, scope, vault] = await Promise.all([
        diagnoseBreaker(clients, br.lasna.watch, "decision", opts),
        getScopeState(clients, br.baseSepolia.receiver, br.scope),
        getGuardedVault(clients, br.baseSepolia.vault),
      ]);
      const f = [...d.findings];
      if (scope.frozen) f.push({ severity: "warning", code: "scope-frozen", message: "The guarded vault is FROZEN. Withdrawals revert until a local guardian unfreezes it." });
      return {
        status: worst(f), findings: f,
        headline: headlineOf(f, `${d.watch.active ? "Armed" : "PAUSED"}. Vault ${vault.frozen ? "frozen" : "open"}. ${d.watch.seen} decisions seen.`),
        metrics: { active: d.watch.active, decisionsSeen: s(d.watch.seen), freezesRequested: s(d.watch.fired), vaultFrozen: vault.frozen, unfreezePending: scope.unfreezeReadyAt !== 0n, debt: s(d.watch.health.debt), eventsRemaining: s(d.watch.health.estimatedEventsRemaining) },
      };
    }));
  const de = D.detection;
  if (de) jobs.push(
    guard({ id: "breaker-detection", slice: "breaker", name: "Breaker (automatic detection)", addresses: { metric: de.sepolia.metricEmitter, watch: de.lasna.watch, receiver: de.baseSepolia.receiver, vault: de.baseSepolia.vault } }, async () => {
      const [d, scope, vault] = await Promise.all([
        diagnoseBreaker(clients, de.lasna.watch, "detection", opts),
        getScopeState(clients, de.baseSepolia.receiver, de.scope),
        getGuardedVault(clients, de.baseSepolia.vault),
      ]);
      const f = [...d.findings];
      if (scope.frozen) f.push({ severity: "warning", code: "scope-frozen", message: "The guarded vault is FROZEN by the detector. Withdrawals revert until a local guardian unfreezes it." });
      return {
        status: worst(f), findings: f,
        headline: headlineOf(f, `${d.watch.active ? "Armed" : "PAUSED"}. Per-event cap ${d.watch.rule?.perEventCap ?? 0n}.`),
        metrics: { active: d.watch.active, eventsSeen: s(d.watch.seen), trips: s(d.watch.fired), latched: d.watch.latched ?? false, perEventCap: s(d.watch.rule?.perEventCap ?? 0n), cumulativeCap: s(d.watch.rule?.cumulativeCap ?? 0n), vaultFrozen: vault.frozen, debt: s(d.watch.health.debt), eventsRemaining: s(d.watch.health.estimatedEventsRemaining) },
      };
    }));
  const cl = D.clearing;
  if (cl) jobs.push(
    guard({ id: "clearing", slice: "clearing", name: "Clearing (multilateral netting)", addresses: { ledger: cl.baseSepolia.ledger, engine: cl.lasna.engine, vault: cl.baseSepolia.vault } }, async () => {
      const d = await diagnoseClearing(clients, cl.lasna.engine, { ledger: cl.baseSepolia.ledger, vault: cl.baseSepolia.vault }, opts);
      // diagnoseClearing reads the engine's own ledger; read the recorded one only if that differs or failed.
      const ledger = d.ledger && d.ledger.ledger.toLowerCase() === cl.baseSepolia.ledger.toLowerCase() ? d.ledger : await getLedgerState(clients, cl.baseSepolia.ledger);
      return {
        status: d.severity, findings: d.findings,
        headline: headlineOf(d.findings, `${d.engine.epochsCleared} epoch(s) cleared, ${d.engine.epochsFailed} failed. Epoch ${ledger.currentEpoch} open with ${ledger.currentEpochCount} obligation(s) and ${ledger.currentEpochParticipants} participant(s).`),
        metrics: {
          epochsCleared: s(d.engine.epochsCleared), epochsFailed: s(d.engine.epochsFailed), openEpoch: s(ledger.currentEpoch), openObligations: s(ledger.currentEpochCount),
          openParticipants: s(ledger.currentEpochParticipants), unwindableEpochs: d.recentEpochs.filter((x) => x.unwindable).length, vaultBound: ledger.vaultBound,
          debt: s(d.engine.health.debt), eventsRemaining: s(d.engine.health.estimatedEventsRemaining),
        },
      };
    }));
  const components = await Promise.all(jobs);
  const overall = components.reduce<ComponentStatus>((w, c) => (ORDER[c.status] > ORDER[w] ? c.status : w), "ok");
  return { checkedAt: new Date().toISOString(), network: "testnet", overall, components, limits: LIMITS };
}

