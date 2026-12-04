import { describe, expect, it } from "vitest";
import { getAddress, type Hex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import {
  createClients, DEPLOYMENTS, PRE_AUDIT_DEPLOYMENTS, clearaObligationKey, talosSagaKey, getCommitment, getGateState, getWatchState, getProof,
  diagnoseWatch, verifyRun, findWracklined, findProof, talos, cleara, TOPICS, eventIdOf, keyIdOf, checkRelease,
} from "../src/index.js";
import { LIVE_RUNS, type LiveReleaseRun } from "./live-runs.js";

// Live tests read the public testnet RPCs. Enable with WRACKLINE_LIVE=1. They never send a transaction.
// They target the CURRENT deployments (DEPLOYMENTS) and the runs recorded for them in live-runs.ts. A run-pinned test
// skips itself until its run is recorded (after the post-audit redeploy).
const LIVE = process.env.WRACKLINE_LIVE === "1";
const d = LIVE ? describe : describe.skip;
const withRun = <K extends keyof typeof LIVE_RUNS>(k: K) => (LIVE && LIVE_RUNS[k] ? it : it.skip);

const L = DEPLOYMENTS.live;
const clients = createClients();
const ORIGIN = { sepolia: { chainId: 11155111, contract: L.sepolia.clearaSettlementAdapter, key: clearaObligationKey }, baseSepolia: { chainId: 84532, contract: L.baseSepolia.talosSagaVault, key: talosSagaKey } } as const;
const runs: [string, "cleara" | "talos"][] = [["Cleara (Sepolia)", "cleara"], ["Talos (Base Sepolia)", "talos"]];

d("gate and watch state (any healthy deployment)", () => {
  it("the live gate trusts exactly the live watch and the Base Sepolia proxy, with a reclaim delay of at least 600 s", async () => {
    const g = await getGateState(clients, L.baseSepolia.gate);
    expect(g.hasCode).toBe(true);
    expect(g.callbackSender).toBe(L.lasna.watch);
    expect(g.serviceProvider).toBe(DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia);
    expect(g.minReclaimDelaySeconds).toBeGreaterThanOrEqual(600n);
    expect(g.proxyDebt).toBe(0n);
  });
  it("the live watch has the three real origins, the right gate, and consistent counters (skippedPaused included)", async () => {
    const w = await getWatchState(clients, L.lasna.watch);
    expect(w.active).toBe(true);
    expect(w.gate).toBe(L.baseSepolia.gate);
    expect(w.origins.map((o) => o.topic0)).toEqual([TOPICS.clearaSettlementExecuted, TOPICS.talosSagaRecovered, TOPICS.talosSagaRolledBack]);
    expect(w.origins[0]!.emitter).toBe(L.sepolia.clearaSettlementAdapter);
    const c = w.counters;
    expect(c.seen).toBe(c.requested + c.skippedUnrecognised + c.skippedMalformed + c.skippedDust + c.skippedNoGate + c.skippedPaused);
    expect(w.debt).toBe(0n);
  });
});

d("diagnoseWatch (any healthy deployment)", () => {
  it("reports the live watch healthy, with its gate cross-checked", async () => {
    const dx = await diagnoseWatch(clients, L.lasna.watch, L.baseSepolia.gate);
    expect(dx.findings.filter((f) => f.severity === "critical")).toEqual([]);
    expect(dx.healthy).toBe(true);
    expect(dx.limits.length).toBeGreaterThanOrEqual(9);
  });
  it("flags a wrong gate pairing as critical (live watch against the pre-audit gate)", async () => {
    // The pre-audit gate is a real gate whose callback sender is the pre-audit watch, so both cross-checks must fail.
    const dx = await diagnoseWatch(clients, L.lasna.watch, PRE_AUDIT_DEPLOYMENTS.live.baseSepolia.gate);
    expect(dx.healthy).toBe(false);
    const codes = dx.findings.map((f) => f.code);
    expect(codes).toContain("gate-wrong-sender");
    expect(codes).toContain("watch-wrong-gate");
  });
  it("flags a nonexistent contract as critical rather than throwing", async () => {
    const dx = await diagnoseWatch(clients, getAddress("0x000000000000000000000000000000000000dEaD"));
    expect(dx.severity).toBe("critical");
    expect(dx.findings[0]!.code).toBe("no-code");
  });
});

d("commitments and proofs of the recorded runs", () => {
  for (const [name, k] of runs) {
    withRun(k)(`${name}: the commitment is Released, sponsor-bound, and its proof was recorded after the commit`, async () => {
      const r = LIVE_RUNS[k] as LiveReleaseRun;
      const o = ORIGIN[r.originChain];
      const c = await getCommitment(clients, { gate: L.baseSepolia.gate, originChainId: o.chainId, originContract: o.contract, key: o.key(r.label), sponsor: r.sponsor, requiredTopic0: r.requiredTopic0 });
      expect(c.status).toBe("Released");
      expect(c.sponsor).toBe(r.sponsor);
      expect(c.beneficiary).toBe(r.beneficiary);
      expect(c.amount).toBe(r.amount);
      expect(c.keyId).toBe(keyIdOf(o.chainId, o.contract, o.key(r.label)));
      // The proof the release used: from the release receipt, then read back and checked as release would.
      const f = await findWracklined(clients, L.baseSepolia.gate, { fromBlock: r.fromBlock, toBlock: r.toBlock, commitmentId: c.commitmentId });
      expect(f.receipts).toHaveLength(1);
      expect(f.receipts[0]!.txHash).toBe(r.releaseTx);
      const p = await getProof(clients, L.baseSepolia.gate, f.receipts[0]!.eventId);
      expect(p.exists).toBe(true);
      expect(p.seq).toBeGreaterThan(c.createdSeq);
      expect(checkRelease({ ...c, status: "Funded" }, p).ok).toBe(true);
    }, 180_000);
  }
  withRun("reclaimed")("the reclaimed commitment reads Reclaimed, and an unknown one does not exist", async () => {
    const r = LIVE_RUNS.reclaimed!;
    const base = { gate: L.baseSepolia.gate, originChainId: 11155111, originContract: L.sepolia.clearaSettlementAdapter };
    expect((await getCommitment(clients, { ...base, key: clearaObligationKey(r.label), sponsor: r.sponsor, requiredTopic0: r.requiredTopic0 })).status).toBe("Reclaimed");
    const none = await getCommitment(clients, { ...base, key: clearaObligationKey("never-created"), sponsor: r.sponsor });
    expect(none.exists).toBe(false);
    expect(none.status).toBe("None");
  });
});

d("verifyRun: Proven in the callback tx, Wracklined in the release tx", () => {
  for (const [name, k] of runs) {
    withRun(k)(`${name} verifies end to end across all five hops`, async () => {
      const r = LIVE_RUNS[k] as LiveReleaseRun;
      const v = await verifyRun(clients, { originTx: r.originTx, originChain: r.originChain, reactiveTx: r.reactiveTx, destTx: r.callbackTx, releaseTx: r.releaseTx, gate: L.baseSepolia.gate, watch: L.lasna.watch });
      expect(v.rows.filter((x) => x.status === "FAIL" || x.status === "UNVERIFIED")).toEqual([]);
      expect(v.verified).toBe(true);
      expect(v.origin).toBe("REAL ORIGIN");
      for (const hop of ["delivered through the callback proxy", "Proven event from the gate", "eventId recomputed", "keyId recomputed", "Wracklined receipt", "release used the proof", "commitment id is this origin's key", "state delta"]) {
        expect(v.rows.find((x) => x.hop.includes(hop))?.status, hop).toBe("OK");
      }
      expect(v.rows.find((x) => x.hop.startsWith("3 system contract"))!.status).toBe("NOTE");
    }, 120_000);
    withRun(k)(`${name}: without the release tx the payout is UNVERIFIED; the release tx as the callback is a FAIL`, async () => {
      const r = LIVE_RUNS[k] as LiveReleaseRun;
      const base = { originTx: r.originTx, originChain: r.originChain, reactiveTx: r.reactiveTx, gate: L.baseSepolia.gate, watch: L.lasna.watch };
      const noRelease = await verifyRun(clients, { ...base, destTx: r.callbackTx });
      expect(noRelease.verified).toBe(false);
      expect(noRelease.rows.find((x) => x.hop.startsWith("5 release tx"))!.status).toBe("UNVERIFIED");
      const swapped = await verifyRun(clients, { ...base, destTx: r.releaseTx, releaseTx: r.releaseTx });
      expect(swapped.rows.find((x) => x.hop.includes("delivered through the callback proxy"))!.status).toBe("FAIL");
      expect(swapped.rows.find((x) => x.hop.includes("Proven event"))!.status).toBe("FAIL");
    }, 120_000);
    withRun(k)(`${name}: findProof finds the proof the release used`, async () => {
      const r = LIVE_RUNS[k] as LiveReleaseRun;
      const o = ORIGIN[r.originChain];
      const c = await getCommitment(clients, { gate: L.baseSepolia.gate, originChainId: o.chainId, originContract: o.contract, key: o.key(r.label), sponsor: r.sponsor, requiredTopic0: r.requiredTopic0 });
      // findProof refuses only non-existent commitments; for a released one every candidate is blocked by NotFunded.
      const s = await findProof(clients, L.baseSepolia.gate, { ...c, status: "Funded" }, { fromBlock: r.fromBlock, toBlock: r.toBlock });
      expect(s.match).toBeDefined();
      const origin = await clients[r.originChain].getTransactionReceipt({ hash: r.originTx });
      const log = origin.logs.find((l) => l.topics[1]?.toLowerCase() === o.key(r.label).toLowerCase())!;
      expect(s.match!.proof.eventId).toBe(eventIdOf(o.chainId, o.contract, r.originTx, log.logIndex));
    }, 180_000);
  }
  it("fails closed: made-up hashes are UNVERIFIED, not OK", async () => {
    const bogus = ("0x" + "11".repeat(32)) as Hex;
    const v = await verifyRun(clients, { originTx: bogus, reactiveTx: bogus, destTx: bogus, releaseTx: bogus, originChain: "sepolia", gate: L.baseSepolia.gate, watch: L.lasna.watch });
    expect(v.verified).toBe(false);
    expect(v.rows.filter((r) => r.status === "UNVERIFIED").length).toBeGreaterThanOrEqual(4);
    expect(v.rows.some((r) => r.status === "OK" && /origin tx|reactive tx|callback tx|release tx/.test(r.hop) && !r.hop.startsWith(" "))).toBe(false);
  });
});

// The origins are the owner's Cleara and Talos code; the audit did not change them and they were not redeployed.
d("talos and cleara reads match the chain (origins unchanged by the audit)", () => {
  it("the live Talos saga from run 2 is RECOVERED with the documented accounting", async () => {
    const s = await talos.getSaga(clients, L.baseSepolia.talosSagaVault, talosSagaKey("live-2"));
    expect(s.state).toBe("RECOVERED");
    expect(s.emits).toBe("SagaRecovered");
    expect(s.reservedAmount).toBe(300_000_000n);
    expect(s.forwardEffect).toBe(180_000_000n);
    expect(s.validFees).toBe(6_000_000n);
    expect(s.remainingAmount).toBe(0n);
  });
  it("an unknown saga does not exist", async () => {
    expect((await talos.getSaga(clients, L.baseSepolia.talosSagaVault, talosSagaKey("nope"))).exists).toBe(false);
  });
  it("the Cleara authorization from run 1 is CONSUMED, and an unknown one is NONE", async () => {
    const a = await cleara.getAuthorization(clients, L.sepolia.clearaSettlementAdapter, clearaObligationKey("live-1"));
    expect(a.status).toBe("CONSUMED");
    expect(a.amount).toBe(340_000n * 10n ** 18n);
    expect(a.canExecute).toBe(false);
    expect((await cleara.getAuthorization(clients, L.sepolia.clearaSettlementAdapter, clearaObligationKey("nope"))).status).toBe("NONE");
  });
  it("the locally computed EIP-712 digest equals the digest the real adapter computes", async () => {
    const a = await cleara.getAuthorization(clients, L.sepolia.clearaSettlementAdapter, clearaObligationKey("live-1"));
    const onChain = await clients.sepolia.readContract({
      address: L.sepolia.clearaSettlementAdapter, abi: (await import("../src/abis.js")).clearaSettlementAdapterAbi, functionName: "authorizationDigest",
      args: [a.obligationId, a.settlementId, a.residualId, a.debtor, a.creditor, a.assetClassId, a.token, a.amount, a.expiresAt],
    });
    expect(cleara.authorizationDigest(L.sepolia.clearaSettlementAdapter, a)).toBe(onChain);
  });
  it("a signature made locally is accepted by the real adapter's digest (recovers to the chosen signer)", async () => {
    const signer = privateKeyToAccount(generatePrivateKey());
    const a = await cleara.getAuthorization(clients, L.sepolia.clearaSettlementAdapter, clearaObligationKey("live-1"));
    const sig = await cleara.signAuthorization(signer, L.sepolia.clearaSettlementAdapter, a);
    expect(await cleara.recoverAuthorizationSigner(L.sepolia.clearaSettlementAdapter, a, sig)).toBe(signer.address);
  });
});
