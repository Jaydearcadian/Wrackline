import { describe, expect, it } from "vitest";
import { DEPLOYMENTS, breaker, clearing, createClients, monitorAll } from "../src/index.js";

// Read-only live checks of the breaker, detection and clearing slices against the deployments in docs/EVIDENCE.md
// Runs G, H and I. Enable with WRACKLINE_LIVE=1. Nothing is sent.
const d = process.env.WRACKLINE_LIVE === "1" ? describe : describe.skip;
const D = DEPLOYMENTS;
const c = createClients();

d("breaker slice (live)", () => {
  it("the decision breaker's receiver trusts its watch, and the watch fans out to it", async () => {
    const r = await breaker.getReceiverState(c, D.breaker.baseSepolia.receiver);
    expect(r.callbackSender).toBe(D.breaker.lasna.watch);
    expect(r.unfreezeDelaySeconds).toBe(60n);
    const w = await breaker.getBreakerWatchState(c, D.breaker.lasna.watch, "decision");
    expect(w.destinationsSet).toBe(true);
    expect(w.destinations).toEqual([{ chainId: 84532n, receiver: D.breaker.baseSepolia.receiver }]);
    expect(w.seen).toBeGreaterThanOrEqual(1n);
  });
  it("the Run G vault was unfrozen by the local timelock and is open", async () => {
    const s = await breaker.getScopeState(c, D.breaker.baseSepolia.receiver, D.breaker.scope);
    expect(s.frozen).toBe(false);
    expect((await breaker.getGuardedVault(c, D.breaker.baseSepolia.vault)).frozen).toBe(false);
  });
  it("the Run H detector is latched, its rule is the per-event cap, and its freeze names the real metric tx", async () => {
    const w = await breaker.getBreakerWatchState(c, D.detection.lasna.watch, "detection");
    expect(w.latched).toBe(true);
    expect(w.rule).toEqual({ perEventCap: 1_000_000n, cumulativeCap: 0n, windowSeconds: 0n });
    expect(w.scope).toBe(D.detection.scope);
    const s = await breaker.getScopeState(c, D.detection.baseSepolia.receiver, D.detection.scope);
    expect(s.frozen).toBe(true);
    expect(s.frozenDirectly).toBe(true);
    expect(s.originTxHash).toBe("0x7c70d6131467511a78ffdb659f3fe6dceb8beec606f7ff00803981dac2a9c5fb");
  });
  it("diagnoseBreaker flags the latched detector but finds both breakers correctly bound", async () => {
    const dec = await breaker.diagnoseBreaker(c, D.breaker.lasna.watch, "decision");
    expect(dec.findings.filter((f) => f.severity === "critical")).toEqual([]);
    const det = await breaker.diagnoseBreaker(c, D.detection.lasna.watch, "detection");
    expect(det.findings.map((f) => f.code)).toContain("detector-latched");
    expect(det.findings.filter((f) => f.severity === "critical")).toEqual([]);
  });
});

d("clearing slice (live)", () => {
  it("reads epoch 0's three obligations from logs, and the TS preview equals what the vault settled", async () => {
    // Pinned to the blocks of the live run (docs/EVIDENCE.md Run I), from the ledger's deployment block.
    const ob = await clearing.getEpochObligations(c, D.clearing.baseSepolia.ledger, 0n, { fromBlock: D.clearing.ledgerDeployedAtBlock, toBlock: D.clearing.ledgerDeployedAtBlock + 2_000n });
    expect(ob.complete).toBe(true);
    expect(ob.obligations.map((o) => o.amount)).toEqual([100_000_000n, 80_000_000n, 60_000_000n]);
    const p = clearing.previewClearing(ob.obligations);
    expect(p.moved).toBe(40_000_000n);
    const [A, B, C] = [ob.obligations[0]!.debtor, ob.obligations[1]!.debtor, ob.obligations[2]!.debtor];
    const s = await clearing.getSettlement(c, D.clearing.baseSepolia.vault, 0n, [A, B, C]);
    expect(s.settled).toBe(true);
    // Applying the preview to the 500 deposited by each gives exactly what the vault holds.
    const expected = new Map([[A, 500_000_000n], [B, 500_000_000n], [C, 500_000_000n]]);
    for (const pay of p.payments) { expected.set(pay.from, expected.get(pay.from)! - pay.amount); expected.set(pay.to, expected.get(pay.to)! + pay.amount); }
    for (const b of s.balances) expect(b.balance, b.account).toBe(expected.get(b.account));
  }, 240_000);
  it("the engine saw the close and every obligation for epoch 0, and is bound to the right ledger and vault", async () => {
    const e = await clearing.getEngineEpoch(c, D.clearing.lasna.engine, 0n);
    expect(e).toMatchObject({ obligationsSeen: 3n, closeSeen: true, announcedCount: 3n, cleared: true, waiting: false });
    const dx = await clearing.diagnoseClearing(c, D.clearing.lasna.engine, { ledger: D.clearing.baseSepolia.ledger, vault: D.clearing.baseSepolia.vault });
    expect(dx.findings.filter((f) => f.severity === "critical")).toEqual([]);
    const l = await clearing.getLedgerState(c, D.clearing.baseSepolia.ledger);
    expect(l.currentEpoch).toBeGreaterThanOrEqual(1n);
  });
});

d("monitorAll (live)", () => {
  it("reports all five components with real data and states the latched detector honestly", async () => {
    const m = await monitorAll(c);
    expect(m.components).toHaveLength(5);
    for (const x of m.components) expect(x.status, `${x.id}: ${x.error ?? ""}`).not.toBe("unknown");
    const det = m.components.find((x) => x.id === "breaker-detection")!;
    expect(det.metrics.latched).toBe(true);
    expect(det.status).toBe("warning");
    expect(m.components.find((x) => x.id === "wrackline-live")!.metrics.released).toBe("2");
  }, 120_000);
});
