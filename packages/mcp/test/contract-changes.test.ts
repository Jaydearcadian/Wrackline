/**
 * Offline tests for the tools changed by the 2026-12 contract audit fixes: sponsor-bound commit with a required outcome,
 * release with proof auto-find, unwind instead of cover-shortfall, the register plan, the two-step handovers. Every
 * chain is a stub; tools are called directly.
 */
import { describe, expect, it } from "vitest";
import { decodeFunctionData, getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { DEPLOYMENTS, TOPICS, abis, commitmentIdOf, keyIdOf, type Clients } from "@wrackline/sdk";
import { TOOLS, TOOL_NAMES } from "../src/index.js";

const D = DEPLOYMENTS;
const lc = (a: string) => a.toLowerCase();
const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`);
const tool = (name: string) => TOOLS.find((t) => t.name === name)!;
const run = async (name: string, clients: Clients, args: Record<string, unknown>) => (await tool(name).run(clients, args)) as { result: any; limits: string[] };
const ME = addr(0xa11ce), BOB = addr(0xb0b);
const GATE = D.live.baseSepolia.gate;
const none = {} as Clients;

describe("the tool set follows the contracts", () => {
  it("cover-shortfall is gone; release, unwind and handover exist", () => {
    expect(TOOL_NAMES).not.toContain("clearing_prepare_cover_shortfall");
    for (const n of ["wrackline_prepare_release", "clearing_prepare_unwind", "breaker_prepare_handover"]) expect(TOOL_NAMES).toContain(n);
  });
});

describe("wrackline_prepare_commit", () => {
  const base = { originChainId: 84532, originContract: D.live.baseSepolia.talosSagaVault, key: keccak256(toHex("saga")), sponsor: ME, beneficiary: BOB, amount: "5", reclaimAfter: "1800000000" };
  it("returns the sponsor-bound id for the named outcome, and the outcome is in the calldata", async () => {
    const out = await run("wrackline_prepare_commit", none, { ...base, requiredTopic0: "talosSagaRecovered" });
    expect(out.result.commitmentId).toBe(commitmentIdOf(84532, base.originContract, base.key, ME, TOPICS.talosSagaRecovered));
    expect(out.result.keyId).toBe(keyIdOf(84532, base.originContract, base.key));
    expect(out.result.outcome).toMatch(/SagaRecovered only/);
    const arg = (decodeFunctionData({ abi: abis.wracklineGateAbi, data: out.result.transactions[1].data }).args as readonly [Record<string, unknown>])[0];
    expect(arg.requiredTopic0).toBe(BigInt(TOPICS.talosSagaRecovered));
    expect(out.result.transactions[1].target.known).toBe(true);
  });
  it("'any' (the default) and a raw topic0 both work", async () => {
    expect((await run("wrackline_prepare_commit", none, base)).result.requiredTopic0).toBe("0x" + "00".repeat(32));
    expect((await run("wrackline_prepare_commit", none, { ...base, requiredTopic0: TOPICS.talosSagaRolledBack })).result.requiredTopic0).toBe(TOPICS.talosSagaRolledBack);
  });
});

describe("wrackline_prepare_release finds the proof, checks it, and only then returns a transaction", () => {
  const origin = D.live.sepolia.clearaSettlementAdapter;
  const key = keccak256(toHex("k"));
  const keyId = keyIdOf(11155111, origin, key);
  const id = commitmentIdOf(11155111, origin, key, ME);
  const eventId = keccak256(toHex("ev"));
  function chain(o: { status?: number; proofSeq?: bigint; proofs?: boolean } = {}): Clients {
    return {
      baseSepolia: {
        getBlock: async () => ({ timestamp: 1n }),
        getBlockNumber: async () => 1_000n,
        getLogs: async ({ args }: { args: { keyId: Hex } }) => (o.proofs === false || args.keyId !== keyId ? [] : [{ args: { eventId }, transactionHash: keccak256(toHex("cb")), blockNumber: 990n }]),
        readContract: async ({ functionName }: { functionName: string }) => {
          if (functionName === "commitmentOf") return { sponsor: ME, beneficiary: BOB, token: D.live.baseSepolia.talosTestUsdc, amount: 5n, minOriginAmount: 0n, reclaimAfter: 9n, status: o.status ?? 1, createdSeq: 4n, keyId, requiredTopic0: 0n };
          if (functionName === "proofOf") return { keyId, topic0: BigInt(TOPICS.clearaSettlementExecuted), originAmount: 3n, seq: o.proofSeq ?? 5n, originTxHash: keccak256(toHex("o")) };
          throw new Error(functionName);
        },
      },
    } as unknown as Clients;
  }
  it("auto-find: one release(id, eventId) for the gate, with the proof, the check and the scan", async () => {
    const out = await run("wrackline_prepare_release", chain(), { commitmentId: id });
    expect(out.result.check.ok).toBe(true);
    expect(out.result.proof.eventId).toBe(eventId);
    expect(out.result.search.found).toBe(true);
    expect(out.result.transactions).toHaveLength(1);
    const tx = out.result.transactions[0];
    expect(tx.to).toBe(GATE);
    expect(decodeFunctionData({ abi: abis.wracklineGateAbi, data: tx.data })).toMatchObject({ functionName: "release", args: [id, eventId] });
    expect(tx.target.relayAllowed).toBe(true);
  });
  it("an explicit eventId that the gate cannot use: no transaction, and the gate's own error name", async () => {
    const out = await run("wrackline_prepare_release", chain({ proofSeq: 3n }), { commitmentId: id, eventId });
    expect(out.result.transactions).toEqual([]);
    expect(out.result.check.blockers.map((b: { code: string }) => b.code)).toEqual(["ProvenBeforeCommit"]);
  });
  it("no proof in range: NotProven, and it says whether the scan was complete", async () => {
    const out = await run("wrackline_prepare_release", chain({ proofs: false }), { commitmentId: id, fromBlock: "900" });
    expect(out.result.transactions).toEqual([]);
    expect(out.result.check.blockers[0].code).toBe("NotProven");
    expect(out.result.search.complete).toBe(true);
  });
  it("a commitment that does not exist is the caller's error", async () => {
    await expect(run("wrackline_prepare_release", chain({ status: 0 }), { commitmentId: id })).rejects.toThrow(/No commitment/);
  });
});

describe("clearing tools: register plan, unwind, epoch status", () => {
  const LEDGER = D.clearing.baseSepolia.ledger, VAULT = D.clearing.baseSepolia.vault;
  function chain(o: { free?: bigint; closedAt?: bigint; now?: bigint; settled?: boolean } = {}): Clients {
    return {
      baseSepolia: {
        getBlock: async () => ({ timestamp: o.now ?? 10_000n }),
        readContract: async ({ address, functionName, args }: { address: Address; functionName: string; args?: unknown[] }) => {
          if (lc(address) === lc(LEDGER)) {
            return ({ TOKEN: D.live.baseSepolia.talosTestUsdc, CLEARER: ME, MAX_OBLIGATIONS_PER_EPOCH: 16n, MAX_PARTICIPANTS: 8n, MIN_AMOUNT: 1n, epoch: 1n, vault: VAULT, openClosableAt: 0n, obligationCount: 0n, participantCount: 0n, isParticipant: false } as Record<string, unknown>)[functionName];
          }
          const closed = o.closedAt ?? 0n;
          return ({ balanceOf: o.free ?? 0n, _CALLBACK_SENDER: D.clearing.lasna.engine, TOKEN: D.live.baseSepolia.talosTestUsdc, SETTLEMENT_TIMEOUT: 3600n, settled: o.settled ?? false, unwound: false, closedAt: closed, unwindableAt: closed ? closed + 3600n : 0n, lockersOf: [ME], lockedOf: 0n } as Record<string, unknown>)[functionName] ?? (() => { throw new Error(`${functionName} ${String(args)}`); })();
        },
      },
    } as unknown as Clients;
  }
  it("register with a debtor short of FREE balance: approve, deposit the difference, then register", async () => {
    const out = await run("clearing_prepare_register", chain({ free: 2n }), { creditor: BOB, amount: "10", debtor: ME });
    expect(out.result).toMatchObject({ checked: true, ok: true, depositNeeded: "8", freeBalance: "2" });
    expect(out.result.note).toMatch(/DEPOSIT FIRST/);
    expect(out.result.transactions.map((t: { to: string }) => t.to)).toEqual([D.live.baseSepolia.talosTestUsdc, VAULT, LEDGER]);
  });
  it("register that the ledger would refuse returns problems and nothing to sign", async () => {
    const out = await run("clearing_prepare_register", chain({ free: 100n }), { creditor: ME, amount: "10", debtor: ME });
    expect(out.result.ok).toBe(false);
    expect(out.result.problems.join(" ")).toMatch(/SelfDebt/);
    expect(out.result.transactions).toEqual([]);
  });
  it("unwind reads the epoch and says whether it would revert now", async () => {
    const early = await run("clearing_prepare_unwind", chain({ closedAt: 9_000n, now: 9_100n }), { epoch: "0" });
    expect(early.result.status.unwindable).toBe(false);
    expect(early.result.status.wouldRevert).toMatch(/TooEarly/);
    expect(decodeFunctionData({ abi: abis.settlementVaultAbi, data: early.result.transactions[0].data })).toMatchObject({ functionName: "unwind", args: [0n] });
    const due = await run("clearing_prepare_unwind", chain({ closedAt: 1_000n, now: 9_100n }), { epoch: "0" });
    expect(due.result.status).toMatchObject({ unwindable: true, wouldRevert: null });
    expect((await run("clearing_prepare_unwind", chain({ closedAt: 1_000n, settled: true }), { epoch: "0" })).result.status.wouldRevert).toMatch(/AlreadyFinal/);
    expect((await run("clearing_prepare_unwind", chain(), { epoch: "0" })).result.status.wouldRevert).toMatch(/NotClosed/);
  });
  it("clearing_preview reports the ledger's and the engine's refusals", async () => {
    const obligations = [{ debtor: ME, creditor: BOB, amount: "5" }];
    expect((await run("clearing_preview", none, { obligations })).result.ok).toBe(true);
    expect((await run("clearing_preview", none, { obligations, minAmount: "6" })).result).toMatchObject({ ok: false, reason: "AmountTooSmall", refusedBy: "ledger" });
  });
});

describe("breaker_prepare_handover", () => {
  it("owner: propose needs next, accept takes none; guardian targets the chosen breaker's receiver", async () => {
    const p = await run("breaker_prepare_handover", none, { role: "owner", step: "propose", next: BOB });
    expect(p.result.to).toBe(D.breaker.sepolia.controller);
    expect(decodeFunctionData({ abi: abis.guardianControllerAbi, data: p.result.data })).toMatchObject({ functionName: "transferOwnership", args: [BOB] });
    expect(p.result.target.relayAllowed).toBe(false);
    const a = await run("breaker_prepare_handover", none, { role: "owner", step: "accept" });
    expect(a.result.target.relayAllowed).toBe(true);
    const g = await run("breaker_prepare_handover", none, { role: "guardian", step: "propose", next: BOB, breaker: "detection" });
    expect(g.result.to).toBe(D.detection.baseSepolia.receiver);
    await expect(run("breaker_prepare_handover", none, { role: "owner", step: "propose" })).rejects.toThrow(/Provide next/);
    await expect(run("breaker_prepare_handover", none, { role: "guardian", step: "accept", next: BOB })).rejects.toThrow(/takes no next/);
  });
});
