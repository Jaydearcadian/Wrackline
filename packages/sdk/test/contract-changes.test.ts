/**
 * Offline tests for the SDK functions added for the 2026-12 contract audit fixes (docs/audit/CONTRACT_CHANGES.md):
 * release proofs, clearing collateral locks and unwind, the two-step handovers, paused watches. Every chain is a stub.
 */
import { describe, expect, it } from "vitest";
import { decodeFunctionData, encodeEventTopics, getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import {
  DEPLOYMENTS, PROVEN_EVENT, TOPICS, abis, breaker, clearing, commitmentIdOf, findProof, getCommitmentById, getProof, getReleasingProof, keyIdOf, type Clients,
} from "../src/index.js";

const D = DEPLOYMENTS;
const lc = (a: string) => a.toLowerCase();
const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`);
const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const GATE = D.live.baseSepolia.gate;
const LEDGER = D.clearing.baseSepolia.ledger, VAULT = D.clearing.baseSepolia.vault, ENGINE = D.clearing.lasna.engine;
const TOKEN = D.live.baseSepolia.talosTestUsdc;
const ME = addr(0xa11ce), BOB = addr(0xb0b);

// ---------------------------------------------------------------------------------------------------------------
// Release: getProof, findProof
// ---------------------------------------------------------------------------------------------------------------
describe("findProof picks a Proven event that can release the commitment", () => {
  const origin = D.live.baseSepolia.talosSagaVault;
  const key = keccak256(toHex("saga"));
  const keyId = keyIdOf(84532, origin, key);
  const id = commitmentIdOf(84532, origin, key, ME, TOPICS.talosSagaRecovered);
  const ev = (n: number) => keccak256(toHex(`event-${n}`));
  /** proofs: eventId -> [seq, topic0, originAmount, block]. The commitment was created at seq 10. */
  function chain(proofs: Record<string, [bigint, Hex, bigint, bigint]>, o: { head?: bigint; createdSeq?: bigint; status?: number; min?: bigint } = {}) {
    const getLogsCalls: { fromBlock: bigint; toBlock: bigint; args: Record<string, unknown> }[] = [];
    const base = {
      getBlock: async () => ({ timestamp: 1_000n }),
      getBlockNumber: async () => o.head ?? 10_000n,
      getLogs: async ({ fromBlock, toBlock, args }: { fromBlock: bigint; toBlock: bigint; args: Record<string, unknown> }) => {
        getLogsCalls.push({ fromBlock, toBlock, args });
        return Object.entries(proofs)
          .filter(([, [, t, , b]]) => b >= fromBlock && b <= toBlock && (args.topic0 === undefined || BigInt(t) === args.topic0) && args.keyId === keyId)
          .sort((x, y) => (x[1][3] < y[1][3] ? -1 : 1))
          .map(([eventId, [, , , b]]) => ({ args: { eventId }, transactionHash: keccak256(toHex(`tx-${eventId}`)), blockNumber: b }));
      },
      readContract: async ({ functionName, args }: { functionName: string; args: [Hex] }) => {
        if (functionName === "commitmentOf") {
          return { sponsor: ME, beneficiary: BOB, token: TOKEN, amount: 5n, minOriginAmount: o.min ?? 0n, reclaimAfter: 2_000n, status: o.status ?? 1, createdSeq: o.createdSeq ?? 10n, keyId, requiredTopic0: BigInt(TOPICS.talosSagaRecovered) };
        }
        if (functionName === "proofOf") {
          const p = proofs[args[0]];
          return p ? { keyId, topic0: BigInt(p[1]), originAmount: p[2], seq: p[0], originTxHash: keccak256(toHex("o")) } : { keyId: "0x" + "00".repeat(32), topic0: 0n, originAmount: 0n, seq: 0n, originTxHash: "0x" + "00".repeat(32) };
        }
        throw new Error(functionName);
      },
    };
    return { clients: { baseSepolia: base } as unknown as Clients, getLogsCalls };
  }

  it("R-01: uses the gate's releasingProofOf when it names a proof, with no log scan", async () => {
    const { clients, getLogsCalls } = chain({ [ev(3)]: [12n, TOPICS.talosSagaRecovered, 7n, 9_500n] });
    const base = (clients as unknown as { baseSepolia: { readContract: (a: { functionName: string; args: [Hex] }) => Promise<unknown> } }).baseSepolia;
    const read = base.readContract;
    base.readContract = async (a) => (a.functionName === "releasingProofOf" ? ev(3) : read(a));
    expect(await getReleasingProof(clients, GATE, id)).toBe(ev(3));
    const s = await findProof(clients, GATE, id);
    expect(s.match?.proof.eventId).toBe(ev(3));
    expect(s.complete).toBe(true);
    expect(s.windows).toBe(0);
    expect(getLogsCalls.length).toBe(0);
    base.readContract = async (a) => (a.functionName === "releasingProofOf" ? "0x" + "00".repeat(32) : read(a));
    expect(await getReleasingProof(clients, GATE, id)).toBeNull();
  });
  it("getCommitmentById decodes the new fields (createdSeq, keyId, requiredTopic0)", async () => {
    const c = await getCommitmentById(chain({}).clients, GATE, id);
    expect(c).toMatchObject({ status: "Funded", createdSeq: 10n, keyId, requiredTopic0: TOPICS.talosSagaRecovered, reclaimable: false });
  });
  it("getProof decodes proofOf; seq 0 is no proof", async () => {
    const { clients } = chain({ [ev(1)]: [11n, TOPICS.talosSagaRecovered, 7n, 9_000n] });
    expect(await getProof(clients, GATE, ev(1))).toMatchObject({ exists: true, seq: 11n, topic0: TOPICS.talosSagaRecovered, originAmount: 7n, keyId });
    expect((await getProof(clients, GATE, ev(2))).exists).toBe(false);
  });
  it("filters getLogs by keyId and the required outcome, and returns the proof recorded after the commit", async () => {
    const { clients, getLogsCalls } = chain({ [ev(1)]: [11n, TOPICS.talosSagaRecovered, 7n, 9_950n] });
    const r = await findProof(clients, GATE, id);
    expect(r.match?.proof.eventId).toBe(ev(1));
    expect(r.match?.blockers).toEqual([]);
    expect(r.complete).toBe(true);
    expect(getLogsCalls[0]!.args).toEqual({ keyId, topic0: BigInt(TOPICS.talosSagaRecovered) });
    expect(getLogsCalls[0]!.toBlock - getLogsCalls[0]!.fromBlock).toBe(199n);
  });
  it("a proof from before the commit never matches, and ends the scan (seq only grows)", async () => {
    const { clients, getLogsCalls } = chain({ [ev(1)]: [9n, TOPICS.talosSagaRecovered, 7n, 9_950n] });
    const r = await findProof(clients, GATE, id);
    expect(r.match).toBeUndefined();
    expect(r.candidates[0]!.blockers.map((b) => b.code)).toEqual(["ProvenBeforeCommit"]);
    expect(r.complete).toBe(true);
    expect(getLogsCalls).toHaveLength(1);
  });
  it("a proof below the minimum is skipped and an older, large-enough one after the commit is found", async () => {
    const { clients } = chain({ [ev(1)]: [12n, TOPICS.talosSagaRecovered, 1n, 9_990n], [ev(2)]: [11n, TOPICS.talosSagaRecovered, 50n, 9_700n] }, { min: 10n });
    const r = await findProof(clients, GATE, id);
    expect(r.candidates[0]!.blockers.map((b) => b.code)).toEqual(["BelowMinimum"]);
    expect(r.match?.proof.eventId).toBe(ev(2));
  });
  it("is honest when it stops early: window cap and an empty floor", async () => {
    const capped = await findProof(chain({}).clients, GATE, id, { maxWindows: 2 });
    expect(capped).toMatchObject({ complete: false, truncated: "window-cap", windows: 2 });
    const floored = await findProof(chain({}).clients, GATE, id, { fromBlock: 9_900n });
    expect(floored).toMatchObject({ complete: true, truncated: null, requestedFromBlock: 9_900n });
    await expect(findProof(chain({}, { status: 0 }).clients, GATE, id)).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(findProof(chain({}).clients, GATE, id, { lookbackSeconds: -1 })).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });
  it("PROVEN_EVENT topics encode as the contract indexes them (eventId, keyId, topic0)", () => {
    const t = encodeEventTopics({ abi: [PROVEN_EVENT], eventName: "Proven", args: { eventId: ev(1), keyId, topic0: 5n } });
    expect(t).toEqual([TOPICS.proven, ev(1), keyId, "0x" + "5".padStart(64, "0")]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Clearing: ledger, collateral, register plan, unwind, diagnose
// ---------------------------------------------------------------------------------------------------------------
interface Clr {
  vault?: Address; free?: Record<string, bigint>; locked?: Record<string, bigint>; participants?: bigint; isParticipant?: string[];
  count?: bigint; epoch?: bigint; closedAt?: Record<string, bigint>; settled?: string[]; unwound?: string[]; failed?: string[]; chainTime?: bigint;
  vaultLedger?: Address; ledgerMaxP?: bigint; engineMaxP?: bigint;
}
function clr(o: Clr = {}): Clients {
  const epoch = o.epoch ?? 2n;
  const vault = o.vault ?? VAULT;
  const closed = (e: bigint) => o.closedAt?.[String(e)] ?? 0n;
  const base = {
    getCode: async () => "0x6080",
    getBalance: async () => 10n ** 15n,
    getBlock: async () => ({ timestamp: o.chainTime ?? 10_000n }),
    readContract: async ({ address, functionName, args }: { address: Address; functionName: string; args?: unknown[] }) => {
      if (lc(address) === lc(D.infrastructure.callbackProxy.baseSepolia)) return functionName === "reserves" ? 10n ** 15n : 0n;
      if (lc(address) === lc(LEDGER)) {
        switch (functionName) {
          case "TOKEN": return TOKEN;
          case "CLEARER": return ME;
          case "MAX_OBLIGATIONS_PER_EPOCH": return 16n;
          case "MAX_PARTICIPANTS": return o.ledgerMaxP ?? 3n;
          case "MIN_AMOUNT": return 10n;
          case "epoch": return epoch;
          case "vault": return vault;
          case "openClosableAt": return 4_600n;
          case "obligationCount": return o.count ?? 1n;
          case "participantCount": return o.participants ?? 2n;
          case "isParticipant": return (o.isParticipant ?? [lc(ME), lc(BOB)]).includes(lc(args![1] as string));
        }
      }
      if (lc(address) === lc(VAULT)) {
        const e = String(args?.[0]);
        switch (functionName) {
          case "_CALLBACK_SENDER": return ENGINE;
          case "_SERVICE_PROVIDER": return D.infrastructure.callbackProxy.baseSepolia;
          case "TOKEN": return TOKEN;
          case "LEDGER": return o.vaultLedger ?? LEDGER;
          case "SETTLEMENT_TIMEOUT": return 3600n;
          case "balanceOf": return o.free?.[lc(args![0] as string)] ?? 0n;
          case "lockedOf": return o.locked?.[`${e}:${lc(args![1] as string)}`] ?? 0n;
          case "settled": return (o.settled ?? []).includes(e);
          case "unwound": return (o.unwound ?? []).includes(e);
          case "closedAt": return closed(BigInt(e));
          case "unwindableAt": return closed(BigInt(e)) === 0n ? 0n : closed(BigInt(e)) + 3600n;
          case "lockersOf": return [ME, BOB];
        }
      }
      throw new Error(`unexpected base read ${functionName} on ${address}`);
    },
  };
  const lasna = {
    getCode: async () => "0x6080",
    getBalance: async () => 0n,
    readContract: async ({ address, functionName, args }: { address: Address; functionName: string; args?: unknown[] }) => {
      if (lc(address) === lc(D.infrastructure.system)) return functionName === "reserves" ? 10n ** 18n : 0n;
      switch (functionName) {
        case "ORIGIN_CHAIN_ID": case "DESTINATION_CHAIN_ID": return 84532n;
        case "LEDGER": return LEDGER;
        case "VAULT": return VAULT;
        case "seen": return 9n;
        case "epochsCleared": return 1n;
        case "epochsFailed": return BigInt((o.failed ?? []).length);
        case "MAX_PARTICIPANTS": return o.engineMaxP ?? 8n;
        case "failed": return (o.failed ?? []).includes(String(args![0]));
        case "obligationsSeen": return 3n;
        case "closeSeen": return true;
        case "announcedCount": return 3n;
        case "cleared": return true;
      }
      throw new Error(`unexpected lasna read ${functionName}`);
    },
  };
  return { baseSepolia: base, lasna, sepolia: {} } as unknown as Clients;
}

describe("clearing: the ledger, collateral and the register plan (deposit before register)", () => {
  it("getLedgerState reads the bound vault, caps, minimum and the open epoch's participants", async () => {
    const l = await clearing.getLedgerState(clr(), LEDGER);
    expect(l).toMatchObject({ vault: VAULT, vaultBound: true, maxParticipants: 3n, minAmount: 10n, currentEpoch: 2n, currentEpochCount: 1n, currentEpochParticipants: 2n, openClosableAt: 4_600n });
    expect((await clearing.getLedgerState(clr({ vault: ZERO }), LEDGER)).vaultBound).toBe(false);
  });
  it("prepareRegister with enough FREE balance returns only the register", async () => {
    const p = await clearing.prepareRegister(clr({ free: { [lc(ME)]: 100n } }), { ledger: LEDGER, debtor: ME, creditor: BOB, amount: 40n });
    expect(p).toMatchObject({ ok: true, problems: [], freeBalance: 100n, depositNeeded: 0n });
    expect(p.transactions).toHaveLength(1);
    expect(decodeFunctionData({ abi: abis.obligationLedgerAbi, data: p.transactions[0]!.data }).args).toEqual([BOB, 40n]);
  });
  it("prepareRegister short of free balance deposits the difference FIRST: approve, deposit, register", async () => {
    const p = await clearing.prepareRegister(clr({ free: { [lc(ME)]: 15n } }), { ledger: LEDGER, debtor: ME, creditor: BOB, amount: 40n });
    expect(p).toMatchObject({ ok: true, depositNeeded: 25n });
    expect(p.transactions.map((t) => t.to)).toEqual([TOKEN, VAULT, LEDGER]);
    expect(decodeFunctionData({ abi: abis.settlementVaultAbi, data: p.transactions[1]!.data })).toMatchObject({ functionName: "deposit", args: [25n] });
    expect(p.transactions[1]!.description).toMatch(/DEPOSIT FIRST/);
  });
  it("prepareRegister refuses what the ledger would revert, and sends nothing", async () => {
    const cases: [Clr, Partial<{ creditor: Address; amount: bigint }>, RegExp][] = [
      [{}, { amount: 5n }, /AmountTooSmall/],
      [{}, { amount: 2n ** 128n }, /AmountTooLarge/],
      [{}, { creditor: ME }, /SelfDebt/],
      [{ vault: ZERO }, {}, /VaultNotBound/],
      [{ count: 16n }, {}, /EpochFull/],
      [{ participants: 3n, isParticipant: [lc(BOB)] }, {}, /TooManyParticipants/],
    ];
    for (const [w, args, re] of cases) {
      const p = await clearing.prepareRegister(clr({ free: { [lc(ME)]: 100n }, ...w }), { ledger: LEDGER, debtor: ME, creditor: BOB, amount: 40n, ...args });
      expect(p.ok, String(re)).toBe(false);
      expect(p.problems.join(" ")).toMatch(re);
      expect(p.transactions).toEqual([]);
    }
  });
  it("getSettlement reads free and locked per account, lockers, and unwindability by the chain's clock", async () => {
    const w = { closedAt: { "1": 5_000n }, locked: { [`1:${lc(ME)}`]: 40n }, free: { [lc(ME)]: 7n } };
    const open = await clearing.getSettlement(clr({ ...w, chainTime: 8_599n }), VAULT, 1n, [ME]);
    expect(open).toMatchObject({ settled: false, unwound: false, closedAt: 5_000n, unwindableAt: 8_600n, settlementTimeout: 3600n, unwindable: false, lockers: [ME, BOB] });
    expect(open.balances).toEqual([{ account: ME, balance: 7n, locked: 40n }]);
    expect((await clearing.getSettlement(clr({ ...w, chainTime: 8_600n }), VAULT, 1n)).unwindable).toBe(true);
    expect((await clearing.getSettlement(clr({ ...w, chainTime: 9_000n, settled: ["1"] }), VAULT, 1n)).unwindable).toBe(false);
  });
  it("getCollateral sums the locks in recent epochs and marks the unwindable ones", async () => {
    const c = await clearing.getCollateral(clr({ free: { [lc(ME)]: 7n }, locked: { [`2:${lc(ME)}`]: 10n, [`0:${lc(ME)}`]: 40n }, closedAt: { "0": 1_000n } }), VAULT, ME, 2n);
    expect(c).toMatchObject({ free: 7n, lockedTotal: 50n, total: 57n, fromEpoch: 0n, toEpoch: 2n });
    expect(c.locks.map((l) => [l.epoch, l.amount, l.unwindable])).toEqual([[2n, 10n, false], [0n, 40n, true]]);
    await expect(clearing.getCollateral(clr(), VAULT, ME, 2n, { epochs: 65 })).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });
  it("prepareUnwind encodes unwind(epoch) on the vault; anyone may send it after the deadline", () => {
    const t = clearing.prepareUnwind(VAULT, 4n);
    expect(decodeFunctionData({ abi: abis.settlementVaultAbi, data: t.data })).toMatchObject({ functionName: "unwind", args: [4n] });
    expect(t.requires.join(" ")).toMatch(/unwindableAt/);
    expect(() => clearing.prepareUnwind(VAULT, -1n)).toThrow(expect.objectContaining({ code: "INVALID_ARGUMENT" }));
  });
  it("getEngineEpoch and getEngineState read failed / epochsFailed", async () => {
    expect((await clearing.getEngineEpoch(clr({ failed: ["1"] }), ENGINE, 1n)).failed).toBe(true);
    expect((await clearing.getEngineState(clr({ failed: ["1", "0"] }), ENGINE)).epochsFailed).toBe(2n);
  });
});

describe("diagnoseClearing: bindings, failed epochs and missed settlements", () => {
  const codes = (d: { findings: { code: string; severity: string }[] }) => Object.fromEntries(d.findings.map((f) => [f.code, f.severity]));
  it("a bound, funded stack with settled epochs is healthy", async () => {
    const d = await clearing.diagnoseClearing(clr({ closedAt: { "0": 1n, "1": 2n }, settled: ["0", "1"] }), ENGINE, { ledger: LEDGER, vault: VAULT });
    expect(d.healthy).toBe(true);
    expect(d.recentEpochs.map((e) => e.epoch)).toEqual([1n, 0n]);
  });
  it("a failed epoch and an unwindable epoch are warnings; the unwind fix is named", async () => {
    const d = await clearing.diagnoseClearing(clr({ failed: ["0"], closedAt: { "0": 1n, "1": 2n }, settled: ["0"], chainTime: 10_000n }), ENGINE);
    const c = codes(d);
    expect(c["epoch-failed"]).toBe("warning");
    expect(c["epoch-unwindable"]).toBe("warning");
    expect(d.findings.find((f) => f.code === "epoch-unwindable")!.fix).toMatch(/unwind\(1\)/);
    expect(d.healthy).toBe(false);
  });
  it("an unbound ledger, a ledger bound elsewhere and a vault for another ledger are critical", async () => {
    expect(codes(await clearing.diagnoseClearing(clr({ vault: ZERO }), ENGINE))["ledger-vault-not-bound"]).toBe("critical");
    expect(codes(await clearing.diagnoseClearing(clr({ vault: addr(0x777) }), ENGINE))["ledger-wrong-vault"]).toBe("critical");
    expect(codes(await clearing.diagnoseClearing(clr({ vaultLedger: addr(0x888) }), ENGINE))["vault-wrong-ledger"]).toBe("critical");
    expect(codes(await clearing.diagnoseClearing(clr({ ledgerMaxP: 8n, engineMaxP: 4n }), ENGINE))["ledger-participants-above-engine"]).toBe("warning");
  });
});

describe("previewClearing respects the stack's limits", () => {
  const A = addr(0xa), B = addr(0xb), C = addr(0xc);
  const ring = [{ debtor: A, creditor: B, amount: 100n }, { debtor: B, creditor: C, amount: 80n }, { debtor: C, creditor: A, amount: 60n }];
  it("within limits it clears; a balanced epoch moves nothing but is ok", () => {
    expect(clearing.previewClearing(ring, { maxParticipants: 8, maxObligations: 16, minAmount: 1n })).toMatchObject({ ok: true, moved: 40n });
    expect(clearing.previewClearing([{ debtor: A, creditor: B, amount: 5n }, { debtor: B, creditor: A, amount: 5n }])).toMatchObject({ ok: true, payments: [] });
  });
  it("the ledger refuses too many obligations and amounts below MIN_AMOUNT", () => {
    expect(clearing.previewClearing(ring, { maxObligations: 2 })).toMatchObject({ ok: false, reason: "TooManyObligations", refusedBy: "ledger" });
    expect(clearing.previewClearing(ring, { minAmount: 70n })).toMatchObject({ ok: false, reason: "AmountTooSmall", refusedBy: "ledger" });
  });
  it("the engine fails an epoch: over 32 obligations, an amount outside 1..2^128-1, a self or zero party, too many participants", () => {
    const many = Array.from({ length: 33 }, () => ({ debtor: A, creditor: B, amount: 1n }));
    expect(clearing.previewClearing(many)).toMatchObject({ ok: false, reason: "TooManyObligations", refusedBy: "engine" });
    expect(clearing.previewClearing([{ debtor: A, creditor: B, amount: 2n ** 128n }])).toMatchObject({ ok: false, reason: "AmountOutOfRange" });
    expect(clearing.previewClearing([{ debtor: A, creditor: B, amount: 0n }])).toMatchObject({ ok: false, reason: "AmountOutOfRange" });
    expect(clearing.previewClearing([{ debtor: A, creditor: A.toLowerCase() as Address, amount: 1n }])).toMatchObject({ ok: false, reason: "InvalidParty" });
    expect(clearing.previewClearing([{ debtor: A, creditor: ZERO, amount: 1n }])).toMatchObject({ ok: false, reason: "InvalidParty" });
    expect(clearing.previewClearing(ring, { maxParticipants: 2 })).toMatchObject({ ok: false, reason: "TooManyParticipants", refusedBy: "engine" });
    expect(clearing.previewClearing([])).toMatchObject({ ok: false, reason: "NoObligations" });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Breaker: two-step handovers, pause/resume, emitter owner
// ---------------------------------------------------------------------------------------------------------------
describe("breaker: two-step handovers, pause/resume and the emitter owner", () => {
  const C = D.breaker.sepolia.controller, R = D.breaker.baseSepolia.receiver;
  it("ownership: propose with transferOwnership from the owner, accept from the new owner", () => {
    const p = breaker.prepareTransferOwnership(C, BOB);
    expect(p.chain).toBe("sepolia");
    expect(decodeFunctionData({ abi: abis.guardianControllerAbi, data: p.data })).toMatchObject({ functionName: "transferOwnership", args: [BOB] });
    expect(p.description).toMatch(/Nothing changes until/);
    const a = breaker.prepareAcceptOwnership(C);
    expect(decodeFunctionData({ abi: abis.guardianControllerAbi, data: a.data }).functionName).toBe("acceptOwnership");
    expect(a.description).toMatch(/loses its guardian role/);
  });
  it("receiver guardian: propose with setGuardian, accept with acceptGuardian, both on Base Sepolia", () => {
    const p = breaker.prepareProposeGuardian(R, BOB);
    expect(p.chain).toBe("baseSepolia");
    expect(decodeFunctionData({ abi: abis.breakerReceiverAbi, data: p.data })).toMatchObject({ functionName: "setGuardian", args: [BOB] });
    expect(decodeFunctionData({ abi: abis.breakerReceiverAbi, data: breaker.prepareAcceptGuardian(R).data }).functionName).toBe("acceptGuardian");
  });
  it("pause and resume encode for each watch kind, on Lasna", () => {
    for (const kind of ["decision", "detection"] as const) {
      const abi = kind === "decision" ? abis.breakerWatchAbi : abis.detectionWatchAbi;
      expect(decodeFunctionData({ abi, data: breaker.preparePauseWatch(addr(1), kind).data }).functionName).toBe("pause");
      expect(decodeFunctionData({ abi, data: breaker.prepareResumeWatch(addr(1), kind).data }).functionName).toBe("resume");
      expect(breaker.preparePauseWatch(addr(1), kind).chain).toBe("lasna");
      expect(breaker.preparePauseWatch(addr(1), kind).description).toMatch(/NOTHING/);
    }
  });
  it("getControllerState reads owner and pendingOwner; getEmitterOwner reads OWNER()", async () => {
    const sepolia = { readContract: async ({ functionName }: { functionName: string }) => ({ owner: ME, pendingOwner: BOB, OWNER: ME })[functionName] };
    const clients = { sepolia } as unknown as Clients;
    expect(await breaker.getControllerState(clients, C)).toEqual({ controller: C, owner: ME, pendingOwner: BOB });
    expect(await breaker.getEmitterOwner(clients, "sepolia", D.detection.sepolia.metricEmitter)).toBe(ME);
  });
  it("a paused breaker watch is a warning; a pending guardian handover is reported", async () => {
    const lasna = {
      getCode: async () => "0x6080", getBalance: async () => 0n,
      readContract: async ({ address, functionName }: { address: Address; functionName: string }) => {
        if (lc(address) === lc(D.infrastructure.system)) return functionName === "reserves" ? 10n ** 18n : 0n;
        return ({ active: false, destinationsSet: true, destinationCount: 1n, seen: 1n, requested: 1n, skipped: 2n, destinationAt: { chainId: 84532n, receiver: R } } as Record<string, unknown>)[functionName];
      },
    };
    const base = {
      getCode: async () => "0x6080", getBalance: async () => 10n ** 15n,
      readContract: async ({ address, functionName }: { address: Address; functionName: string }) => {
        if (lc(address) === lc(D.infrastructure.callbackProxy.baseSepolia)) return 0n;
        return ({ _CALLBACK_SENDER: D.breaker.lasna.watch, _SERVICE_PROVIDER: D.infrastructure.callbackProxy.baseSepolia, guardian: ME, pendingGuardian: BOB, UNFREEZE_DELAY: 3600n, tripsReceived: 0n, isFrozen: false } as Record<string, unknown>)[functionName];
      },
    };
    const d = await breaker.diagnoseBreaker({ lasna, baseSepolia: base, sepolia: {} } as unknown as Clients, D.breaker.lasna.watch, "decision");
    expect(d.watch.active).toBe(false);
    expect(d.findings.find((f) => f.code === "watch-paused")).toMatchObject({ severity: "warning" });
    expect(d.findings.find((f) => f.code === "guardian-handover-pending")).toMatchObject({ severity: "info" });
    expect(d.receivers[0]!.pendingGuardian).toBe(BOB);
    expect(d.healthy).toBe(false);
  });
});
