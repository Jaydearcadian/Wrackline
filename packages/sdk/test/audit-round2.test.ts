/**
 * Tests for the second round of SDK audit fixes (docs/audit/sdk.md S-11 to S-32). Offline: every chain is a stub.
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import {
  custom, encodeAbiParameters, encodeErrorResult, encodeEventTopics, getAddress, keccak256, pad, parseAbi, parseTransaction, serializeTransaction, toHex,
  type Address, type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  CALLBACK_REQUEST_TOPIC, CHAINS, CHAIN_BY_ID, DELIVER_CALLBACK_SELECTOR, DEPLOYMENTS, RETIRED_DEPLOYMENTS, RelayRejected, TOPICS, WRACKLINED_EVENT, WracklineError,
  abis, breaker, chainKeyForId, settlement, saga, clearing, compileRules, createClients, decodeRevert, defaultRelayRules, defineDeployment, describeError,
  eventIdOf, findWracklined, getTransactionStatus, getWatchState, inspectSignedTransaction, isWracklineError, monitorAll, prepareCommit,
  prepareDepositToGate, prepareDepositToWatch, prepareReclaim, sendSignedTransaction, toJSONSafe, verifyRun, checkPreparedTarget,
  type Clients, type Deployment,
} from "../src/index.js";
import { runFixture } from "./helpers/run-fixture.js";

const D = DEPLOYMENTS;
const lc = (a: string) => a.toLowerCase();
const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`);
/** A real address with the case of its first letter flipped: same bytes, wrong EIP-55 checksum. */
const badChecksum = (a: Address) => a.replace(/[a-fA-F]/, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())) as Address;
const acct = privateKeyToAccount(generatePrivateKey());
const GATE = D.live.baseSepolia.gate;
const fee = { maxFeePerGas: 1_000_000n, maxPriorityFeePerGas: 1_000n, gas: 300_000n };
const reclaim = prepareReclaim(GATE, ("0x" + "11".repeat(32)) as Hex);
const named = (name: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(name), { name, ...extra });
const httpError = () => named("HttpRequestError", { status: 429, shortMessage: "HTTP request failed.", message: "HTTP request failed. URL: https://rpc.example/v2/SECRETKEY" });
const allChains = (c: object) => ({ sepolia: c, baseSepolia: c, lasna: c }) as unknown as Clients;

// ---------------------------------------------------------------------------------------------------------------
describe("S-11: a failed read is never reported as absence", () => {
  it("getTransactionStatus: a node that does not know the hash is not-found; a failed read throws READ_FAILED", async () => {
    const unknown = allChains({
      getTransactionReceipt: async () => { throw named("TransactionReceiptNotFoundError"); },
      getTransaction: async () => { throw named("TransactionNotFoundError"); },
    });
    expect((await getTransactionStatus(unknown, "baseSepolia", reclaim.data.slice(0, 66) as Hex)).status).toBe("not-found");

    const flaky = allChains({ getTransactionReceipt: async () => { throw httpError(); }, getTransaction: async () => { throw httpError(); } });
    const err = await getTransactionStatus(flaky, "baseSepolia", ("0x" + "22".repeat(32)) as Hex).catch((e) => e);
    expect(isWracklineError(err, "READ_FAILED")).toBe(true);
    // The safe description is the upstream class, never the URL.
    expect(describeError(err)).toMatchObject({ code: "upstream_http", status: 429 });
    expect(JSON.stringify(err)).not.toMatch(/SECRETKEY|rpc\.example/);

    const pendingButFlaky = allChains({ getTransactionReceipt: async () => { throw named("TransactionReceiptNotFoundError"); }, getTransaction: async () => { throw httpError(); } });
    await expect(getTransactionStatus(pendingButFlaky, "baseSepolia", ("0x" + "22".repeat(32)) as Hex)).rejects.toMatchObject({ code: "READ_FAILED" });
  });

  it("sendSignedTransaction: 'already known' plus a failed status read is READ_FAILED, not a nonce conflict", async () => {
    const raw = await acct.signTransaction({ type: "eip1559", chainId: 84532, nonce: 0, to: GATE, data: reclaim.data, ...fee });
    const c = allChains({
      request: async () => { throw new Error("already known"); },
      getTransactionReceipt: async () => { throw httpError(); },
      getTransaction: async () => { throw httpError(); },
    });
    const err = await sendSignedTransaction(c, raw).catch((e) => e);
    expect(err.code).toBe("READ_FAILED");
  });

  it("sendSignedTransaction: after a good broadcast, unreadable status is `unknown`, never not-found", async () => {
    const raw = await acct.signTransaction({ type: "eip1559", chainId: 84532, nonce: 0, to: GATE, data: reclaim.data, ...fee });
    const c = allChains({ request: async () => keccak256(raw), getTransactionReceipt: async () => { throw httpError(); }, getTransaction: async () => { throw httpError(); } });
    const r = await sendSignedTransaction(c, raw);
    expect(r.outcome).toBe("submitted");
    expect(r.status.status).toBe("unknown");
    expect(r.status).toMatchObject({ error: { code: "upstream_http" } });
  });

  it("settlement.getObligation and saga.getSaga: a failed read throws READ_FAILED, never 'not settled'", async () => {
    for (const e of [httpError(), named("ContractFunctionZeroDataError")]) {
      const c = allChains({ readContract: async () => { throw e; } });
      await expect(settlement.getObligation(c, D.live.sepolia.settlementDesk, ("0x" + "33".repeat(32)) as Hex)).rejects.toMatchObject({ code: "READ_FAILED" });
      await expect(saga.getSaga(c, D.live.baseSepolia.sagaDesk, ("0x" + "33".repeat(32)) as Hex)).rejects.toMatchObject({ code: "READ_FAILED" });
    }
    const zero = allChains({ readContract: async () => 0n });
    expect((await settlement.getObligation(zero, D.live.sepolia.settlementDesk, ("0x" + "33".repeat(32)) as Hex)).settled).toBe(false);
  });

});

// ---------------------------------------------------------------------------------------------------------------
describe("S-12: previewClearing normalises addresses and models the participant cap", () => {
  const A = "0x00000000000000000000000000000000000000aa", B = "0x00000000000000000000000000000000000000BB";
  it("differently cased spellings of one address are one party", () => {
    const p = clearing.previewClearing([
      { debtor: A as Address, creditor: B as Address, amount: 10n },
      { debtor: B.toLowerCase() as Address, creditor: A.toUpperCase().replace("0X", "0x") as Address, amount: 10n },
    ]);
    expect(p.participants).toBe(2);
    expect(p.payments).toEqual([]);
    expect(p.moved).toBe(0n);
    expect([...p.net.keys()]).toEqual([getAddress(A), getAddress(B)]);
  });
  it("more parties than maxParticipants is ok:false with TooManyParticipants (netting still shown)", () => {
    const obs = [1, 2, 3].map((i) => ({ debtor: addr(i), creditor: addr(i + 10), amount: 5n }));
    const p = clearing.previewClearing(obs, { maxParticipants: 4 });
    expect(p).toMatchObject({ ok: false, reason: "TooManyParticipants", participants: 6 });
    expect(clearing.previewClearing(obs, { maxParticipants: 6 }).ok).toBe(true);
  });
  it("labels that are not addresses (the web scratchpad) are kept as given; bad amounts are refused", () => {
    expect(clearing.previewClearing([{ debtor: "A" as Address, creditor: "B" as Address, amount: 1n }]).participants).toBe(2);
    expect(() => clearing.previewClearing([{ debtor: A as Address, creditor: B as Address, amount: -1n }])).toThrow(WracklineError);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("S-13: input validation returns typed errors, not TypeErrors or silent no-ops", () => {
  it("inspectSignedTransaction validates before hashing", async () => {
    for (const bad of ["0xzz", "0x123", "", "not hex"]) {
      const i = await inspectSignedTransaction(bad as Hex);
      expect(i).toMatchObject({ ok: false, reasons: ["not a hex string"], txHash: "0x" });
    }
  });
  it("look-backs, limits, values and chains are checked", async () => {
    const c = allChains({ getBlockNumber: async () => 1000n, getLogs: async () => [] });
    for (const lookbackSeconds of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      await expect(findWracklined(c, GATE, { lookbackSeconds })).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    }
    await expect(findWracklined(c, GATE, { limit: 0 })).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    expect(() => prepareDepositToWatch(D.live.lasna.watch, -1n)).toThrow(/valueWei/);
    expect(() => prepareDepositToGate(GATE, 1 as unknown as bigint)).toThrow(WracklineError);
    await expect(getTransactionStatus(c, "mainnet" as never, ("0x" + "22".repeat(32)) as Hex)).rejects.toMatchObject({ code: "UNSUPPORTED_CHAIN" });
    await expect(getTransactionStatus(c, "baseSepolia", "0x1234" as Hex)).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    const raw = await acct.signTransaction({ type: "eip1559", chainId: 84532, nonce: 0, to: GATE, data: reclaim.data, ...fee });
    await expect(sendSignedTransaction(c, raw, { waitSeconds: Number.NaN })).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    expect(() => chainKeyForId(1)).toThrow(expect.objectContaining({ code: "UNSUPPORTED_CHAIN" }));
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("S-14: decodeRevert covers every contract's errors and the OpenZeppelin ERC-20 ones", () => {
  it("decodes ERC20InsufficientAllowance, a ClearingEngine error and a BreakerWatch error", () => {
    const oz = parseAbi(["error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)"]);
    const r = decodeRevert(encodeErrorResult({ abi: oz, errorName: "ERC20InsufficientAllowance", args: [GATE, 1n, 2n] }));
    expect(r.name).toBe("ERC20InsufficientAllowance");
    expect(decodeRevert(encodeErrorResult({ abi: abis.clearingEngineAbi, errorName: "TooManyParticipants" } as never)).name).toBe("TooManyParticipants");
    expect(decodeRevert(encodeErrorResult({ abi: abis.breakerWatchAbi, errorName: "DestinationsNotSet" } as never)).name).toBe("DestinationsNotSet");
    expect(decodeRevert("0xdeadbeef").message).toMatch(/unrecognised/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("S-15: descriptions name every value-moving parameter", () => {
  const contains = (text: string, ...xs: (string | bigint)[]) => { for (const x of xs) expect(text.toLowerCase(), String(x)).toContain(String(x).toLowerCase()); };
  it("commit: approve names token and spender; commit names gate, token, beneficiary, amount, key and origin", () => {
    const p = { originChainId: 11155111, originContract: D.live.sepolia.settlementDesk, key: ("0x" + "44".repeat(32)) as Hex, sponsor: addr(0x5905), beneficiary: addr(0xbe), token: D.live.baseSepolia.testUsd, amount: 1_500_000n, reclaimAfter: 1_800_000_000n };
    const [approve, commit] = prepareCommit(GATE, p);
    contains(approve!.description, GATE, p.token, p.amount, p.sponsor);
    contains(commit!.description, GATE, p.token, p.beneficiary, p.amount, p.key, p.originContract, p.reclaimAfter, p.sponsor);
  });
  it("deposits state the value in wei and in whole units, and the recipient contract", () => {
    contains(prepareDepositToWatch(D.live.lasna.watch, 10n ** 18n).description, "1000000000000000000 wei", "1 REACT", D.live.lasna.watch, D.infrastructure.system);
    contains(prepareDepositToGate(GATE, 5n * 10n ** 15n).description, "5000000000000000 wei", "0.005 ETH", GATE, D.infrastructure.callbackProxy.baseSepolia);
  });
  it("origin writes name the token, amount and creditor; vault and settlement approvals name the spender", () => {
    const o = saga.prepareOpenSaga(D.live.baseSepolia.sagaDesk, { label: "job", token: D.live.baseSepolia.testUsd, amount: 7n, timeoutSeconds: 60n });
    contains(o.description, D.live.baseSepolia.testUsd, D.live.baseSepolia.sagaDesk, "7", "60");
    const st = settlement.prepareSettle(D.live.sepolia.settlementDesk, { label: "inv", creditor: addr(1), token: D.live.sepolia.testUsd, amount: 8n });
    contains(st.description, addr(1), D.live.sepolia.testUsd, "8");
    const [gApprove] = breaker.prepareGuardedDeposit(D.breaker.baseSepolia.vault, D.live.baseSepolia.testUsd, 9n);
    contains(gApprove!.description, D.breaker.baseSepolia.vault, D.live.baseSepolia.testUsd, "9");
    const [sApprove] = clearing.prepareSettlementDeposit(D.clearing.baseSepolia.vault, D.live.baseSepolia.testUsd, 11n);
    contains(sApprove!.description, D.clearing.baseSepolia.vault, D.live.baseSepolia.testUsd, "11");
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("S-16: high-s (malleable) signatures are refused with a reason", () => {
  it("flipping s to n - s is refused before any broadcast", async () => {
    const raw = await acct.signTransaction({ type: "eip1559", chainId: 84532, nonce: 0, to: GATE, data: reclaim.data, ...fee });
    const tx = parseTransaction(raw) as any;
    const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
    const s = N - BigInt(tx.s);
    const { r, yParity, ...rest } = tx;
    const malleated = serializeTransaction({ ...rest, type: "eip1559" }, { r, s: pad(toHex(s), { size: 32 }), yParity: yParity === 0 ? 1 : 0 });
    const i = await inspectSignedTransaction(malleated);
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/high s value/);
    expect((await inspectSignedTransaction(raw)).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("S-17: compileRules fails loudly instead of guessing", () => {
  const overloaded = parseAbi(["function f(uint256)", "function f(address)", "function g()"]);
  it("an overloaded bare name is CONFIG_ERROR; a full signature picks exactly that overload", () => {
    expect(() => compileRules([{ label: "x", chain: "baseSepolia", address: addr(9), abi: overloaded, functions: ["f"] }])).toThrow(expect.objectContaining({ code: "CONFIG_ERROR" }));
    const [r] = compileRules([{ label: "x", chain: "baseSepolia", address: addr(9), abi: overloaded, functions: ["f(address)", "g"] }]);
    expect([...r!.selectors.values()].map((f) => f.name).sort()).toEqual(["f", "g"]);
    expect(r!.selectors.size).toBe(2);
  });
  it("two rules for the same (chain, address) are CONFIG_ERROR; the same address on another chain is fine", () => {
    const base = { abi: overloaded, functions: ["g"] };
    expect(() => compileRules([{ ...base, label: "a", chain: "baseSepolia", address: addr(9) }, { ...base, label: "b", chain: "baseSepolia", address: lc(addr(9)) as Address }])).toThrow(/Merge them/);
    expect(compileRules([{ ...base, label: "a", chain: "baseSepolia", address: addr(9) }, { ...base, label: "b", chain: "lasna", address: addr(9) }])).toHaveLength(2);
    // The recorded deployment reuses three addresses across chains (S-20) and still compiles.
    expect(compileRules().length).toBe(defaultRelayRules().length);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("S-18: the config that feeds the relay policy is frozen", () => {
  it("DEPLOYMENTS, CHAINS and CHAIN_BY_ID cannot be changed at runtime", () => {
    expect(Object.isFrozen(D)).toBe(true);
    const gate = D.live.baseSepolia.gate;
    expect(() => { (D.live.baseSepolia as { gate: Address }).gate = addr(1); }).toThrow(TypeError);
    expect(() => { (D.infrastructure.callbackProxy as { baseSepolia: Address }).baseSepolia = addr(1); }).toThrow(TypeError);
    expect(() => { (CHAINS as Record<string, unknown>).mainnet = {}; }).toThrow(TypeError);
    expect(() => { (CHAINS.baseSepolia as { key: string }).key = "x"; }).toThrow(TypeError);
    expect(() => { (CHAIN_BY_ID as Record<number, unknown>)[1] = CHAINS.baseSepolia; }).toThrow(TypeError);
    expect(D.live.baseSepolia.gate).toBe(gate);
    expect(Object.isFrozen(RETIRED_DEPLOYMENTS.preAudit.live.baseSepolia)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A minimal run, for S-19.
function run(o: { originLogs: { address: Address; logIndex: number }[]; matchIndex: number; systemTopics?: Hex[] }) {
  return runFixture(o);
}

describe("S-19: verifyRun matches the origin log the receipt names, and checks the callback request's topics", () => {
  const C = D.live.sepolia.settlementDesk;
  it("with two origin events in one tx, the one whose eventId the proof carries is used", async () => {
    const { clients, args } = run({ originLogs: [{ address: C, logIndex: 1 }, { address: C, logIndex: 7 }], matchIndex: 1 });
    const v = await verifyRun(clients, args);
    expect(v.rows.find((r) => r.hop.includes("eventId recomputed"))?.status).toBe("OK");
    expect(v.verified).toBe(true);
  });
  it("a 4-topic system log that is not a callback request from this watch to this gate does not count", async () => {
    for (const systemTopics of [["0x01", "0x02", "0x03", "0x04"], [CALLBACK_REQUEST_TOPIC, pad(toHex(84532)), pad(lc(addr(5)) as Hex), pad(lc(GATE) as Hex)]] as Hex[][]) {
      const { clients, args } = run({ originLogs: [{ address: C, logIndex: 1 }], matchIndex: 0, systemTopics });
      const v = await verifyRun(clients, args);
      expect(v.rows.find((r) => r.hop.includes("CallbackRequest"))?.status).toBe("FAIL");
      expect(v.verified).toBe(false);
    }
  });
  it("a receipt that could not be READ is UNVERIFIED and says so, not 'no receipt'", async () => {
    const { clients, args } = run({ originLogs: [{ address: C, logIndex: 1 }], matchIndex: 0 });
    (clients.sepolia as unknown as { getTransactionReceipt: () => Promise<never> }).getTransactionReceipt = async () => { throw httpError(); };
    const v = await verifyRun(clients, args);
    const row = v.rows.find((r) => r.hop.startsWith("1 origin tx"))!;
    expect(row.status).toBe("UNVERIFIED");
    expect(row.detail).toMatch(/could not read the receipt \(upstream_http\)/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("S-26: bring your own deployment", () => {
  const mine = defineDeployment({
    infrastructure: { system: addr(0x5157), callbackProxy: { baseSepolia: addr(0x9a0) } },
    live: { baseSepolia: { gate: addr(0x6a7e) }, lasna: { watch: addr(0x7a7c) } },
  });
  it("defineDeployment validates and freezes", () => {
    expect(Object.isFrozen(mine.live)).toBe(true);
    expect(() => defineDeployment({} as Deployment)).toThrow(expect.objectContaining({ code: "CONFIG_ERROR" }));
    expect(() => defineDeployment({ infrastructure: { system: addr(1), callbackProxy: { baseSepolia: badChecksum(D.live.baseSepolia.gate) } } })).toThrow(/checksum/);
  });
  it("the relay allowlist, prepares and readers use the given deployment's addresses", async () => {
    const rules = defaultRelayRules(mine);
    expect(rules.map((r) => r.label).sort()).toEqual(["Callback proxy (Base Sepolia)", "Reactive system contract", "WracklineGate (live)", "WracklineWatch (live)"]);
    expect(prepareDepositToGate(addr(0x6a7e), 1n, { deployments: mine }).to).toBe(addr(0x9a0));
    expect(prepareDepositToWatch(addr(0x7a7c), 1n, { deployments: mine }).to).toBe(addr(0x5157));
    const read: string[] = [];
    const lasna = {
      getCode: async () => "0x60", getBalance: async () => 0n,
      readContract: async ({ address, functionName }: { address: Address; functionName: string }) => { read.push(`${lc(address)}.${functionName}`); return functionName === "active" ? true : functionName === "gate" ? addr(0x6a7e) : 0n; },
    };
    await getWatchState({ lasna } as unknown as Clients, addr(0x7a7c), { deployments: mine });
    expect(read).toContain(`${lc(addr(0x5157))}.debt`);
    expect(read.some((r) => r.startsWith(lc(D.infrastructure.system)))).toBe(false);
  });
  it("monitorAll checks only what the deployment has", async () => {
    const dead = allChains({ getCode: async () => { throw httpError(); } });
    const m = await monitorAll(dead, { deployments: mine });
    expect(m.components.map((c) => c.id)).toEqual(["wrackline-live"]);
    expect(m.overall).toBe("unknown");
  });
  it("checkPreparedTarget flags a target or an approval spender outside the deployment", () => {
    const [approve, commit] = prepareCommit(addr(0xbad), { originChainId: 1, originContract: addr(2), key: ("0x" + "00".repeat(32)) as Hex, sponsor: addr(4), beneficiary: addr(3), token: D.live.baseSepolia.testUsd, amount: 1n, reclaimAfter: 1n });
    const a = checkPreparedTarget(approve!);
    expect(a).toMatchObject({ known: true, label: expect.stringMatching(/TestUSD \(Base Sepolia/), spender: { address: addr(0xbad), known: false } });
    expect(a.warnings.join()).toMatch(/approves .* not a known Wrackline deployment/);
    const c = checkPreparedTarget(commit!);
    expect(c.known).toBe(false);
    expect(c.warnings[0]).toMatch(/^WARNING/);
    expect(checkPreparedTarget(commit!, { extraKnown: [{ chain: "baseSepolia", address: addr(0xbad), label: "my gate" }] })).toMatchObject({ known: true, label: "my gate", warnings: [] });
    expect(checkPreparedTarget(prepareReclaim(GATE, ("0x" + "11".repeat(32)) as Hex))).toMatchObject({ known: true, relayAllowed: true, functionName: "reclaim", warnings: [] });
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("S-29: a typed, JSON-serialisable error model", () => {
  it("WracklineError serialises without its cause; RelayRejected is one, with code RELAY_REJECTED", async () => {
    const e = new WracklineError("READ_FAILED", "Could not read.", { cause: httpError(), details: { amount: 5n } });
    expect(JSON.parse(JSON.stringify(e))).toEqual({ name: "WracklineError", code: "READ_FAILED", message: "Could not read.", details: { amount: "5" } });
    const raw = await acct.signTransaction({ type: "eip1559", chainId: 84532, nonce: 0, to: addr(0xbad), data: "0x", value: 3n, ...fee });
    const err = await sendSignedTransaction(allChains({}), raw).catch((x) => x);
    expect(err).toBeInstanceOf(RelayRejected);
    expect(isWracklineError(err, "RELAY_REJECTED")).toBe(true);
    const j = JSON.parse(JSON.stringify(err));
    expect(j.code).toBe("RELAY_REJECTED");
    expect(j.details.inspection.value).toBe("3");
  });
  it("toJSONSafe handles bigint and Map; isWracklineError recognises the brand, not just the class", () => {
    expect(toJSONSafe({ a: 1n, m: new Map([["x", 2n]]) })).toEqual({ a: "1", m: { x: "2" } });
    const foreign = Object.assign(new Error("x"), { code: "ABORTED" });
    Object.defineProperty(foreign, Symbol.for("@wrackline/sdk/WracklineError"), { value: true });
    expect(isWracklineError(foreign, "ABORTED")).toBe(true);
    expect(isWracklineError(new Error("x"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("createClients: cancellation, metering, custom transports, no `process`", () => {
  it("an aborted signal stops every later request before it reaches the transport, and abandons the one in flight", async () => {
    let calls = 0;
    const slow = custom({ request: async ({ method }) => { calls++; if (method === "eth_chainId") return "0x14a34"; await new Promise((r) => setTimeout(r, 5_000)); return "0x1"; } });
    const ctl = new AbortController();
    const seen: string[] = [];
    const c = createClients({ transports: { baseSepolia: slow }, signal: ctl.signal, onRequest: (i) => seen.push(`${i.chain}:${i.method}`) });
    const p = c.baseSepolia.getBlockNumber({ cacheTime: 0 });
    setTimeout(() => ctl.abort(), 20);
    const t0 = Date.now();
    const err = await p.catch((e) => e);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(describeError(err).code).toBe("aborted");
    const before = calls;
    await expect(c.baseSepolia.getBlockNumber({ cacheTime: 0 })).rejects.toBeDefined();
    expect(calls).toBe(before);
    expect(seen).toContain("baseSepolia:eth_blockNumber");
  });
  it("a deadline reason (a WracklineError) is what the caller gets", async () => {
    const ctl = new AbortController();
    ctl.abort(new WracklineError("DEADLINE_EXCEEDED", "too slow"));
    const c = createClients({ transports: { lasna: custom({ request: async () => "0x1" }) }, signal: () => ctl.signal });
    const err = await c.lasna.getBlockNumber().catch((e) => e);
    expect(describeError(err).code).toBe("deadline_exceeded");
  });
  it("works where `process` does not exist (browsers)", () => {
    const saved = globalThis.process;
    try {
      (globalThis as { process?: unknown }).process = undefined;
      const c = createClients();
      expect(Object.keys(c).sort()).toEqual(["baseSepolia", "lasna", "sepolia"]);
    } finally {
      globalThis.process = saved;
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe("S-28 / S-30: documented, locked public surface", () => {
  it("every public export has TSDoc (scripts/check-docs.mjs)", () => {
    const out = execFileSync("node", [resolve(__dirname, "../scripts/check-docs.mjs")], { encoding: "utf8" });
    expect(out).toMatch(/all \d+ public exports have TSDoc/);
  });
  it("the root export list is exactly this (additions are deliberate; removals are breaking)", async () => {
    const sdk = await import("../src/index.js");
    expect(Object.keys(sdk).sort()).toEqual([
      "ALLOWED_TX_TYPES", "ANY_OUTCOME", "CALLBACK_REQUEST_TOPIC", "CHAINS", "CHAIN_BY_ID", "COMMITMENT_STATUS", "COMMITTED_EVENT", "DELIVER_CALLBACK_SELECTOR",
      "DEPLOYMENTS", "EVENT_SIGNATURES", "LIMITS", "MAX_ENUMERATED", "OBSERVED_REACT_COST_PER_EVENT_WEI", "PROOF_SCAN_MAX_WINDOWS", "PROVEN_EVENT",
      "RECEIPT_SCAN_MAX_WINDOWS", "RETIRED_DEPLOYMENTS", "RelayRejected", "SEVERITY_RANK", "TEST_USD_DECIMALS", "TEST_USD_MAX_MINT", "TOPICS", "WATCHED_ORIGIN_TOPICS",
      "WRACKLINED_EVENT", "WracklineError", "abis", "assertChainKey", "breaker", "callbackProxyAbi", "chainKeyForId", "checkCall", "checkPreparedTarget", "checkRelease",
      "cleanUntrustedText", "clearing", "commitmentIdForParams", "commitmentIdOf", "compileRules", "createClients", "decodeRevert", "defaultRelayRules",
      "defineDeployment", "describeError", "diagnoseWatch", "eventIdOf", "findProof", "findWracklined", "formatTestUsd", "fundingFindings", "getCommitment",
      "getCommitmentById", "getGateState", "getProof", "getProxyFunding", "getReactiveHealth", "getReleasingProof", "getTestUsdBalance", "getTransactionStatus",
      "getWatchState", "inspectSignedTransaction", "isChainKey", "isHealthy", "isWracklineError", "jsonReplacer", "keyIdOf", "knownOriginLabel", "labelBytes", "lasna",
      "limitTexts", "monitorAll", "obligationIdOf", "outcomeLabel", "prepareClaim", "prepareCommit", "prepareCoverDebt", "prepareDepositToGate", "prepareDepositToWatch",
      "prepareMintTestUsd", "prepareReclaim", "prepareRelease", "proxyFundingFindings", "resolveDeployment", "rulesFor", "saga", "sagaIdOf", "scrubErrorText",
      "sendSignedTransaction", "settlement", "simulateTransaction", "systemContractAbi", "toJSONSafe", "toTransactionRequest", "verifyRun", "worstSeverity", "wrackline",
    ]);
    // Accidental re-exports removed before the first publish (S-30).
    expect("toFunctionSelector" in sdk).toBe(false);
  });
});
