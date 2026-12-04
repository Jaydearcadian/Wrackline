import { describe, expect, it } from "vitest";
import { decodeFunctionData, getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  DEPLOYMENTS, abis, breaker, clearing, inspectSignedTransaction, fundingFindings, monitorAll, prepareRelease, type Clients, type ReactiveHealth,
} from "../src/index.js";

const D = DEPLOYMENTS;
const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`);

describe("clearing.previewClearing matches the on-chain engine and its invariants", () => {
  const A = addr(0xa), B = addr(0xb), C = addr(0xc);
  it("the live ring: 240 gross nets to 40 moved, A pays B 20 and C 20", () => {
    const p = clearing.previewClearing([
      { debtor: A, creditor: B, amount: 100n }, { debtor: B, creditor: C, amount: 80n }, { debtor: C, creditor: A, amount: 60n },
    ]);
    expect(p.gross).toBe(240n);
    expect(p.moved).toBe(40n);
    expect(p.payments).toEqual([{ from: A, to: B, amount: 20n }, { from: A, to: C, amount: 20n }]);
  });
  it("a balanced ring moves nothing", () => {
    const p = clearing.previewClearing([
      { debtor: A, creditor: B, amount: 50n }, { debtor: B, creditor: C, amount: 50n }, { debtor: C, creditor: A, amount: 50n },
    ]);
    expect(p.payments).toEqual([]);
    expect(p.moved).toBe(0n);
  });
  it("random sets: conservation, full clearing, no inflation, at most n-1 payments", () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31);
    const who = [addr(1), addr(2), addr(3), addr(4), addr(5)];
    for (let t = 0; t < 400; t++) {
      const m = 1 + (rnd() % 10);
      const obs = Array.from({ length: m }, () => {
        const d = who[rnd() % 5]!;
        let c = who[rnd() % 5]!;
        if (c === d) c = who[(who.indexOf(d) + 1) % 5]!;
        return { debtor: d, creditor: c, amount: BigInt(1 + (rnd() % 1_000_000)) };
      });
      const p = clearing.previewClearing(obs);
      const net = clearing.netPositions(obs);
      expect([...net.values()].reduce((x, y) => x + y, 0n)).toBe(0n);
      for (const pay of p.payments) {
        net.set(pay.from, net.get(pay.from)! + pay.amount);
        net.set(pay.to, net.get(pay.to)! - pay.amount);
        expect(pay.amount > 0n).toBe(true);
      }
      for (const v of net.values()) expect(v).toBe(0n);
      expect(p.moved <= p.gross).toBe(true);
      expect(p.payments.length).toBeLessThanOrEqual(Math.max(0, clearing.netPositions(obs).size - 1));
    }
  });
});

describe("breaker and clearing prepared transactions are unsigned and encode the right calls", () => {
  it("trip encodes controller.trip and warns loudly for GLOBAL", () => {
    const t = breaker.prepareTrip(D.breaker.sepolia.controller, D.breaker.scope, "drill");
    expect(t.chain).toBe("sepolia");
    const d = decodeFunctionData({ abi: abis.guardianControllerAbi, data: t.data });
    expect(d.functionName).toBe("trip");
    expect(d.args).toEqual([D.breaker.scope, "drill"]);
    expect(breaker.prepareTrip(D.breaker.sepolia.controller, breaker.GLOBAL_SCOPE, "x").description).toMatch(/GLOBAL/);
    expect(t.description).toMatch(/no remote undo/);
  });
  it("unfreeze is two local steps on the destination chain", () => {
    const r = breaker.prepareRequestUnfreeze(D.breaker.baseSepolia.receiver, D.breaker.scope);
    const e = breaker.prepareExecuteUnfreeze(D.breaker.baseSepolia.receiver, D.breaker.scope);
    expect(r.chain).toBe("baseSepolia");
    expect(decodeFunctionData({ abi: abis.breakerReceiverAbi, data: r.data }).functionName).toBe("requestUnfreeze");
    expect(decodeFunctionData({ abi: abis.breakerReceiverAbi, data: e.data }).functionName).toBe("executeUnfreeze");
  });
  it("re-arm targets the detector on Lasna", () => {
    const t = breaker.prepareRearmDetector(D.detection.lasna.watch);
    expect(t.chain).toBe("lasna");
    expect(decodeFunctionData({ abi: abis.detectionWatchAbi, data: t.data }).functionName).toBe("rearm");
  });
  it("register, close, deposit and unwind encode the right calls (cover-shortfall is gone)", () => {
    const reg = clearing.prepareRegisterObligation(D.clearing.baseSepolia.ledger, addr(0xb), 100n);
    expect(decodeFunctionData({ abi: abis.obligationLedgerAbi, data: reg.data }).args).toEqual([addr(0xb), 100n]);
    expect(reg.description).toMatch(/SENDER owes/);
    expect(decodeFunctionData({ abi: abis.obligationLedgerAbi, data: clearing.prepareRequestClearing(D.clearing.baseSepolia.ledger).data }).functionName).toBe("requestClearing");
    const [approve, dep] = clearing.prepareSettlementDeposit(D.clearing.baseSepolia.vault, D.live.baseSepolia.talosTestUsdc, 5n);
    expect(approve!.to).toBe(D.live.baseSepolia.talosTestUsdc);
    expect(decodeFunctionData({ abi: abis.settlementVaultAbi, data: dep!.data }).functionName).toBe("deposit");
    const un = clearing.prepareUnwind(D.clearing.baseSepolia.vault, 3n);
    expect(decodeFunctionData({ abi: abis.settlementVaultAbi, data: un.data })).toMatchObject({ functionName: "unwind", args: [3n] });
    expect(reg.requires.join(" ")).toMatch(/deposit first/);
    expect("prepareCoverShortfall" in clearing).toBe(false);
  });
  it("scopeOf matches the label convention of the live deployments", () => {
    expect(breaker.scopeOf("breaker.vault.base")).toBe(D.breaker.scope); // deployments/breaker.env SCOPE_LABEL
    expect(breaker.scopeOf("detection.vault.base")).toBe(D.detection.scope);
  });
});

describe("the write allowlist covers the new contracts, and only safe functions", () => {
  const acct = privateKeyToAccount(generatePrivateKey());
  const fee = { maxFeePerGas: 1_000_000n, maxPriorityFeePerGas: 1_000n, gas: 300_000n, type: "eip1559" as const };
  const sign = (chainId: number, to: Address, data: Hex) => acct.signTransaction({ ...fee, nonce: 0, chainId, to, data, value: 0n } as never);

  it("accepts trip, unfreeze, re-arm, register, close, settlement deposit, unwind, release and the accept steps of both handovers", async () => {
    for (const t of [
      breaker.prepareTrip(D.breaker.sepolia.controller, D.breaker.scope, "x"),
      breaker.prepareRequestUnfreeze(D.detection.baseSepolia.receiver, D.detection.scope),
      breaker.prepareRearmDetector(D.detection.lasna.watch),
      clearing.prepareRegisterObligation(D.clearing.baseSepolia.ledger, addr(0xb), 1n),
      clearing.prepareRequestClearing(D.clearing.baseSepolia.ledger),
      clearing.prepareSettlementDeposit(D.clearing.baseSepolia.vault, D.live.baseSepolia.talosTestUsdc, 1n)[1]!,
      clearing.prepareUnwind(D.clearing.baseSepolia.vault, 0n),
      prepareRelease(D.live.baseSepolia.gate, keccak256(toHex("c")), keccak256(toHex("e"))),
      breaker.prepareAcceptOwnership(D.breaker.sepolia.controller),
      breaker.prepareAcceptGuardian(D.breaker.baseSepolia.receiver),
    ]) {
      const i = await inspectSignedTransaction(await sign(t.chainId, t.to, t.data));
      expect(i.ok, `${t.description} -> ${i.reasons.join()}`).toBe(true);
    }
  });
  it("refuses a direct receiver.trip: freezing is only ever a callback from the proxy", async () => {
    const data = toHex(new Uint8Array(0));
    const { encodeFunctionData } = await import("viem");
    const trip = encodeFunctionData({ abi: abis.breakerReceiverAbi, functionName: "trip", args: [acct.address, D.breaker.scope, 1n, acct.address, 1n] });
    const i = await inspectSignedTransaction(await sign(84532, D.breaker.baseSepolia.receiver, trip));
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/not allowed/);
    expect(data).toBe("0x");
  });
  it("refuses applyNetting on the settlement vault: settlement is only ever a callback", async () => {
    const { encodeFunctionData } = await import("viem");
    const call = encodeFunctionData({ abi: abis.settlementVaultAbi, functionName: "applyNetting", args: [acct.address, 0n, [], [], []] });
    expect((await inspectSignedTransaction(await sign(84532, D.clearing.baseSepolia.vault, call))).ok).toBe(false);
  });
  it("refuses guardian management and the PROPOSE steps of both handovers (setGuardian, transferOwnership, receiver.setGuardian)", async () => {
    const { encodeFunctionData } = await import("viem");
    const call = encodeFunctionData({ abi: abis.guardianControllerAbi, functionName: "setGuardian", args: [acct.address, true] });
    expect((await inspectSignedTransaction(await sign(11155111, D.breaker.sepolia.controller, call))).ok).toBe(false);
    for (const t of [breaker.prepareTransferOwnership(D.breaker.sepolia.controller, acct.address), breaker.prepareProposeGuardian(D.breaker.baseSepolia.receiver, acct.address)]) {
      const i = await inspectSignedTransaction(await sign(t.chainId, t.to, t.data));
      expect(i.ok, t.description).toBe(false);
      expect(i.reasons.join()).toMatch(/not allowed/);
    }
  });
});

describe("fundingFindings speaks for each role", () => {
  const h = (o: Partial<ReactiveHealth>): ReactiveHealth => ({ address: addr(1), hasCode: true, balance: 0n, reserves: 0n, debt: 0n, estimatedEventsRemaining: 0n, ...o });
  it("debt is critical and says what goes silent for THIS component", () => {
    const f = fundingFindings(h({ debt: 1n }), "breaker watch", "a guardian's trip would never freeze anything");
    expect(f[0]!.severity).toBe("critical");
    expect(f[0]!.message).toMatch(/trip would never freeze/);
    expect(f[0]!.message).toMatch(/not replayed/);
  });
  it("unfunded is critical, low is a warning, funded is ok", () => {
    expect(fundingFindings(h({}), "clearing engine", "x")[0]!.code).toBe("reactive-unfunded");
    expect(fundingFindings(h({ reserves: 1n, estimatedEventsRemaining: 2n }), "r", "x")[0]!.severity).toBe("warning");
    expect(fundingFindings(h({ reserves: 10n ** 18n, estimatedEventsRemaining: 50n }), "r", "x")[0]!.severity).toBe("ok");
  });
});

describe("monitorAll fails closed", () => {
  it("a component whose reads throw is 'unknown', never healthy, and the overall is not ok", async () => {
    const broken = new Proxy({}, { get: () => async () => { throw new Error("rpc down"); } });
    const clients = { sepolia: broken, baseSepolia: broken, lasna: broken } as unknown as Clients;
    const m = await monitorAll(clients);
    expect(m.components).toHaveLength(4);
    for (const c of m.components) {
      expect(c.status).toBe("unknown");
      expect(c.headline).toMatch(/unverified, not healthy/);
    }
    expect(m.overall).toBe("unknown");
    expect(m.limits.length).toBeGreaterThanOrEqual(8);
  });
  it("covers every deployed slice", async () => {
    const broken = new Proxy({}, { get: () => async () => { throw new Error("x"); } });
    const m = await monitorAll({ sepolia: broken, baseSepolia: broken, lasna: broken } as unknown as Clients);
    expect(m.components.map((c) => c.id)).toEqual(["wrackline-live", "breaker-decision", "breaker-detection", "clearing"]);
  });
  it("keccak label helper is stable", () => {
    expect(keccak256(toHex("detection.vault.base"))).toBe(D.detection.scope);
  });
});
