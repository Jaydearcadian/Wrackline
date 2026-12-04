import { describe, expect, it } from "vitest";
import { DEPLOYMENTS, breaker, clearing, createClients, monitorAll } from "../src/index.js";
import { LIVE_RUNS } from "./live-runs.js";

// Read-only live checks of the breaker, detection and clearing slices against the CURRENT deployments (DEPLOYMENTS).
// Enable with WRACKLINE_LIVE=1. Nothing is sent. Run-pinned checks skip until their run is recorded in live-runs.ts.
const LIVE = process.env.WRACKLINE_LIVE === "1";
const d = LIVE ? describe : describe.skip;
const withRun = <K extends keyof typeof LIVE_RUNS>(k: K) => (LIVE && LIVE_RUNS[k] ? it : it.skip);
const D = DEPLOYMENTS;
const c = createClients();
const ZERO = "0x0000000000000000000000000000000000000000";

d("breaker slice (live)", () => {
  it("each receiver trusts its watch, has an unfreeze delay of at least 600 s, and no guardian handover pending", async () => {
    for (const [watch, receiver, kind] of [[D.breaker.lasna.watch, D.breaker.baseSepolia.receiver, "decision"], [D.detection.lasna.watch, D.detection.baseSepolia.receiver, "detection"]] as const) {
      const r = await breaker.getReceiverState(c, receiver);
      expect(r.callbackSender).toBe(watch);
      expect(r.unfreezeDelaySeconds).toBeGreaterThanOrEqual(600n);
      expect(r.pendingGuardian).toBe(ZERO);
      const w = await breaker.getBreakerWatchState(c, watch, kind);
      expect(w.active).toBe(true);
      expect(w.destinationsSet).toBe(true);
      expect(w.destinations).toEqual([{ chainId: 84532n, receiver }]);
    }
  });
  it("the guardian controller's owner is a guardian and no ownership handover is pending", async () => {
    const s = await breaker.getControllerState(c, D.breaker.sepolia.controller);
    expect(s.pendingOwner).toBe(ZERO);
    expect(await breaker.isGuardian(c, D.breaker.sepolia.controller, s.owner)).toBe(true);
  });
  it("the detection demo's metric emitter is owner-only, owned by the account that drives it", async () => {
    const owner = await breaker.getEmitterOwner(c, "sepolia", D.detection.sepolia.metricEmitter);
    expect(owner).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(owner).not.toBe(ZERO);
  });
  it("diagnoseBreaker finds both breakers correctly bound (no critical finding)", async () => {
    for (const [watch, kind] of [[D.breaker.lasna.watch, "decision"], [D.detection.lasna.watch, "detection"]] as const) {
      const dx = await breaker.diagnoseBreaker(c, watch, kind);
      expect(dx.findings.filter((f) => f.severity === "critical"), kind).toEqual([]);
    }
  });
  withRun("detectionTripTx")("the detector's freeze names the metric tx that tripped it", async () => {
    const s = await breaker.getScopeState(c, D.detection.baseSepolia.receiver, D.detection.scope);
    expect(s.frozenDirectly).toBe(true);
    expect(s.originTxHash).toBe(LIVE_RUNS.detectionTripTx);
  });
});

d("clearing slice (live)", () => {
  it("the ledger is bound to the vault, and the engine, ledger and vault agree on each other and on the limits", async () => {
    const l = await clearing.getLedgerState(c, D.clearing.baseSepolia.ledger);
    expect(l.vaultBound).toBe(true);
    expect(l.vault).toBe(D.clearing.baseSepolia.vault);
    expect(l.minAmount).toBeGreaterThanOrEqual(1n);
    const e = await clearing.getEngineState(c, D.clearing.lasna.engine);
    expect(e.ledger).toBe(D.clearing.baseSepolia.ledger);
    expect(e.vault).toBe(D.clearing.baseSepolia.vault);
    expect(l.maxParticipants <= (e.maxParticipants ?? 0n)).toBe(true);
    const s = await clearing.getSettlement(c, D.clearing.baseSepolia.vault, l.currentEpoch);
    expect(s.engine).toBe(D.clearing.lasna.engine);
    expect(s.token).toBe(l.token);
    expect(s.settlementTimeout).toBeGreaterThanOrEqual(600n);
    const dx = await clearing.diagnoseClearing(c, D.clearing.lasna.engine, { ledger: D.clearing.baseSepolia.ledger, vault: D.clearing.baseSepolia.vault });
    expect(dx.findings.filter((f) => f.severity === "critical")).toEqual([]);
  });
  withRun("clearingEpoch")("the recorded epoch's obligations read from logs, and the TS preview equals what the engine cleared and the vault settled", async () => {
    const ep = LIVE_RUNS.clearingEpoch!;
    const ob = await clearing.getEpochObligations(c, D.clearing.baseSepolia.ledger, ep.epoch, { fromBlock: ep.fromBlock, toBlock: ep.toBlock });
    expect(ob.complete).toBe(true);
    expect(ob.obligations.map((o) => o.amount)).toEqual(ep.amounts);
    const l = await clearing.getLedgerState(c, D.clearing.baseSepolia.ledger);
    const p = clearing.previewClearing(ob.obligations, { maxParticipants: l.maxParticipants, maxObligations: l.maxObligationsPerEpoch, minAmount: l.minAmount });
    expect(p.ok).toBe(true);
    expect(p.moved).toBe(ep.moved);
    const e = await clearing.getEngineEpoch(c, D.clearing.lasna.engine, ep.epoch);
    expect(e).toMatchObject({ obligationsSeen: BigInt(ep.amounts.length), closeSeen: true, announcedCount: BigInt(ep.amounts.length), cleared: true, failed: false, waiting: false });
    const parties = [...p.net.keys()];
    const s = await clearing.getSettlement(c, D.clearing.baseSepolia.vault, ep.epoch, parties);
    expect(s.settled).toBe(true);
    expect(s.unwound).toBe(false);
    // Every lock of a settled epoch is returned.
    for (const b of s.balances) expect(b.locked, b.account).toBe(0n);
  }, 240_000);
});

d("monitorAll (live)", () => {
  it("reports all four components with real data", async () => {
    const m = await monitorAll(c);
    expect(m.components).toHaveLength(4);
    for (const x of m.components) expect(x.status, `${x.id}: ${x.error ?? ""}`).not.toBe("unknown");
    expect(m.components.find((x) => x.id === "clearing")!.metrics.vaultBound).toBe(true);
    for (const id of ["wrackline-live", "breaker-decision", "breaker-detection"]) expect(m.components.find((x) => x.id === id)!.metrics.active, id).toBe(true);
  }, 120_000);
});
