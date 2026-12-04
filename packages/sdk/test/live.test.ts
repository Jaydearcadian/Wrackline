import { describe, expect, it, beforeAll } from "vitest";
import { getAddress, type Hex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import {
  createClients, DEPLOYMENTS, commitmentIdOf, clearaObligationKey, talosSagaKey, getCommitment, getGateState, getWatchState,
  diagnoseWatch, verifyRun, findWracklined, talos, cleara, TOPICS, eventIdOf,
} from "../src/index.js";

// Live tests read the public testnet RPCs. Enable with WRACKLINE_LIVE=1. They never send a transaction.
const LIVE = process.env.WRACKLINE_LIVE === "1";
const d = LIVE ? describe : describe.skip;

const L = DEPLOYMENTS.live;
const clients = createClients();

// Hashes of the live runs, recorded in docs/EVIDENCE.md.
const RUN1 = {
  originTx: "0x062988f8f391fef28c6cc570558d0acd328042d941575ec189edc9ab4b3fe846",
  reactiveTx: "0x16bfade2f68f097956593007c92285660daeb069675d0ad071dd70de7abc2b63",
  destTx: "0x023c5f8ab3dd4377b285b623115456dad7fd07875863f7ad60ee1862817a627d",
} as const;
const RUN2 = {
  originTx: "0xd2cb4b9c98ffd749fea8f86aa3f3a02e2fa277453826c960e271524c980671d2",
  reactiveTx: "0x9e0195572fb4a378f3b248401d3cdc11274bfa105bb31c21f8de0f98ccdd2845",
  destTx: "0x73f2a27bec38d1fdf4231c9831e5c6fbe131cc62c6e5aa5f8bbf4fec056223e5",
} as const;

d("commitments: SDK reads equal the chain's own values", () => {
  it("run 1's commitment is Released, to the right beneficiary, for 1.5 USDC", async () => {
    const c = await getCommitment(clients, { gate: L.baseSepolia.gate, originChainId: 11155111, originContract: L.sepolia.clearaSettlementAdapter, key: clearaObligationKey("live-1") });
    expect(c.commitmentId).toBe("0x5995e5bb3c6a2139da74bf11637deaa5720e6434d0c177b8f57c03812bd0133f");
    expect(c.status).toBe("Released");
    expect(c.amount).toBe(1_500_000n);
    expect(c.beneficiary).toBe("0x1d771Ec828755949f4D3701647667F1F17051239");
    expect(c.reclaimable).toBe(false);
  });
  it("the reclaim-demo commitment is Reclaimed, and an unknown one does not exist", async () => {
    const r = await getCommitment(clients, { gate: L.baseSepolia.gate, originChainId: 11155111, originContract: L.sepolia.clearaSettlementAdapter, key: clearaObligationKey("reclaim-demo") });
    expect(r.status).toBe("Reclaimed");
    const none = await getCommitment(clients, { gate: L.baseSepolia.gate, originChainId: 11155111, originContract: L.sepolia.clearaSettlementAdapter, key: clearaObligationKey("never-created") });
    expect(none.exists).toBe(false);
    expect(none.status).toBe("None");
  });
});

d("gate and watch state", () => {
  it("the live gate trusts exactly the live watch and the Base Sepolia proxy", async () => {
    const g = await getGateState(clients, L.baseSepolia.gate);
    expect(g.hasCode).toBe(true);
    expect(g.callbackSender).toBe(L.lasna.watch);
    expect(g.serviceProvider).toBe(DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia);
    expect(g.releasedCount).toBeGreaterThanOrEqual(2n);
    expect(g.proxyDebt).toBe(0n);
  });
  it("the live watch has three origins, the right gate, and counters consistent with the runs", async () => {
    const w = await getWatchState(clients, L.lasna.watch);
    expect(w.active).toBe(true);
    expect(w.gate).toBe(L.baseSepolia.gate);
    expect(w.origins).toHaveLength(3);
    expect(w.origins.map((o) => o.topic0)).toEqual([TOPICS.clearaSettlementExecuted, TOPICS.talosSagaRecovered, TOPICS.talosSagaRolledBack]);
    expect(w.origins[0]!.emitter).toBe(L.sepolia.clearaSettlementAdapter);
    expect(w.counters.seen).toBeGreaterThanOrEqual(5n);
    expect(w.counters.seen).toBe(w.counters.requested + w.counters.skippedUnrecognised + w.counters.skippedMalformed + w.counters.skippedDust + w.counters.skippedNoGate);
    expect(w.debt).toBe(0n);
  });
});

d("diagnoseWatch", () => {
  it("reports the healthy watch as healthy, with its gate cross-checked", async () => {
    const dx = await diagnoseWatch(clients, L.lasna.watch, L.baseSepolia.gate);
    expect(dx.healthy).toBe(true);
    expect(dx.findings.map((f) => f.code)).toContain("watch-funded");
    expect(dx.findings.filter((f) => f.severity === "critical")).toEqual([]);
    expect(dx.estimatedEventsRemaining).toBeGreaterThan(50n);
    expect(dx.limits.length).toBeGreaterThanOrEqual(8);
  });
  it("flags a wrong gate pairing as critical (watch 1 against gate 2)", async () => {
    const dx = await diagnoseWatch(clients, L.lasna.watch, DEPLOYMENTS.failureDemo.baseSepolia.gate);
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
  it("the failure-demo watch, now funded, is healthy. Its history shows it received only 2 of 3 events", async () => {
    const dx = await diagnoseWatch(clients, DEPLOYMENTS.failureDemo.lasna.watch, DEPLOYMENTS.failureDemo.baseSepolia.gate);
    expect(dx.watch.debt).toBe(0n);
    expect(dx.watch.counters.seen).toBe(2n); // saw events 1 and 3, lost event 2 while in debt
    expect(dx.healthy).toBe(true);
  });
});

d("talos and cleara reads match the chain", () => {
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

d("verifyRun reproduces evidence.sh's verdicts", () => {
  for (const [name, run, chain] of [["run 1 (real Cleara)", RUN1, "sepolia"], ["run 2 (real Talos)", RUN2, "baseSepolia"]] as const) {
    it(`${name} verifies end to end`, async () => {
      const v = await verifyRun(clients, { ...run, originChain: chain, gate: L.baseSepolia.gate, watch: L.lasna.watch });
      const bad = v.rows.filter((r) => r.status === "FAIL" || r.status === "UNVERIFIED");
      expect(bad).toEqual([]);
      expect(v.verified).toBe(true);
      expect(v.origin).toBe("REAL ORIGIN");
      expect(v.rows.some((r) => r.hop.includes("delivered through the callback proxy") && r.status === "OK")).toBe(true);
      expect(v.rows.some((r) => r.hop.includes("eventId recomputed") && r.status === "OK")).toBe(true);
      expect(v.rows.some((r) => r.hop.includes("state delta") && r.status === "OK")).toBe(true);
      expect(v.rows.find((r) => r.hop.startsWith("3 system contract"))!.status).toBe("NOTE");
    });
  }
  it("fails closed: citing a direct token mint as the destination tx is rejected", async () => {
    const v = await verifyRun(clients, { ...RUN1, originChain: "sepolia", destTx: "0x495a79cab7d30758f22537db24b79ddbbcf47d1e5f98f9773f1f2bd5b73af14c", gate: L.baseSepolia.gate, watch: L.lasna.watch });
    expect(v.verified).toBe(false);
    expect(v.rows.find((r) => r.hop.includes("delivered through the callback proxy"))!.status).toBe("FAIL");
  });
  it("fails closed: pairing run 1's receipt with run 2's origin tx is rejected", async () => {
    const v = await verifyRun(clients, { ...RUN1, originTx: RUN2.originTx, originChain: "baseSepolia", gate: L.baseSepolia.gate, watch: L.lasna.watch });
    expect(v.verified).toBe(false);
    expect(v.rows.find((r) => r.hop.includes("receipt names the origin tx"))!.status).toBe("FAIL");
  });
  it("fails closed: made-up hashes are UNVERIFIED, not OK", async () => {
    const bogus = ("0x" + "11".repeat(32)) as Hex;
    const v = await verifyRun(clients, { originTx: bogus, reactiveTx: bogus, destTx: bogus, originChain: "sepolia", gate: L.baseSepolia.gate, watch: L.lasna.watch });
    expect(v.verified).toBe(false);
    expect(v.rows.filter((r) => r.status === "UNVERIFIED").length).toBeGreaterThanOrEqual(3);
    expect(v.rows.some((r) => r.status === "OK" && /origin tx|reactive tx|destination tx/.test(r.hop) && !r.hop.startsWith("5") && !r.hop.startsWith(" "))).toBe(false);
  });
  // Changed with audit S-06: the label is derived from the origin log's emitter. The old test asserted that passing
  // mock:true on a REAL run relabelled it MOCK, i.e. that the caller's flag decided the label, which was the bug.
  // Mock-emitter runs (MOCK ORIGIN plus the notice) are covered offline in audit-fixes.test.ts.
  it("the label comes from the emitter: mock:true on a real Cleara run is a contradiction, not a relabel", async () => {
    const v = await verifyRun(clients, { ...RUN1, originChain: "sepolia", gate: L.baseSepolia.gate, watch: L.lasna.watch, mock: true });
    expect(v.origin).toBe("REAL ORIGIN");
    expect(v.originEmitter).toBe(L.sepolia.clearaSettlementAdapter);
    expect(v.rows.find((r) => r.hop.includes("mock flag"))!.status).toBe("FAIL");
    expect(v.verified).toBe(false);
  });
});

d("findWracklined walks windows instead of guessing", () => {
  it("finds the failure-demo gate's receipts, and the eventId recomputes", async () => {
    // Pinned to the blocks the receipts are in (docs/EVIDENCE.md Run E): 67048127 and 67051126. A "last N hours" window
    // stopped covering them as they aged, which is exactly the failure the explicit range avoids.
    const f = await findWracklined(clients, DEPLOYMENTS.failureDemo.baseSepolia.gate, { fromBlock: 67_048_000n, toBlock: 67_052_000n, limit: 10 });
    expect(f.receipts.length).toBe(2);
    expect(f.windows).toBeGreaterThan(1);
    const first = f.receipts.find((r) => r.amount === 1_200_000n)!;
    expect(first.delivered).toBe(true);
    expect(first.originTxHash).toBe("0x4292927c091295668571b9b3609f348b3aa6926de8a052b553c2ce3141727e9d");
    // The log index Reactive delivers is the log's position in its BLOCK, not in its transaction. Read the real one.
    const origin = await clients.sepolia.getTransactionReceipt({ hash: first.originTxHash });
    const log = origin.logs.find((l) => l.topics[0] === TOPICS.clearaSettlementExecuted)!;
    expect(log.logIndex).not.toBe(0); // proves the earlier "0" assumption would have been wrong
    expect(first.eventId).toBe(eventIdOf(11155111, L.sepolia.clearaSettlementAdapter, first.originTxHash, log.logIndex));
  }, 180_000);
});
