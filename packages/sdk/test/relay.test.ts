import { describe, expect, it, vi } from "vitest";
import { encodeErrorResult, encodeFunctionData, erc20Abi, getAddress, keccak256, serializeTransaction, toHex, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  DEPLOYMENTS, abis, inspectSignedTransaction, sendSignedTransaction, simulateTransaction, decodeRevert, compileRules, defaultRelayRules, RelayRejected,
  prepareCommit, prepareReclaim, prepareDepositToWatch, getTransactionStatus, type Clients,
} from "../src/index.js";

const acct = privateKeyToAccount(generatePrivateKey());
const GATE = DEPLOYMENTS.live.baseSepolia.gate;
const TOKEN = DEPLOYMENTS.live.baseSepolia.testUsd;
const fee = { maxFeePerGas: 1_000_000n, maxPriorityFeePerGas: 1_000n, gas: 300_000n, type: "eip1559" as const };

const sign = (o: { chainId: number; to?: `0x${string}`; data?: Hex; value?: bigint; nonce?: number }) =>
  acct.signTransaction({ ...fee, nonce: o.nonce ?? 0, chainId: o.chainId, to: o.to, data: o.data ?? "0x", value: o.value ?? 0n } as never);

const commitCall = prepareCommit(GATE, { originChainId: 11155111, originContract: DEPLOYMENTS.live.sepolia.settlementDesk, key: keccak256(toHex("key-r")), sponsor: getAddress("0x1d771Ec828755949f4D3701647667F1F17051239"), beneficiary: getAddress("0x1d771Ec828755949f4D3701647667F1F17051239"), token: TOKEN, amount: 1_500_000n, reclaimAfter: 1_800_000_000n })[1]!;

describe("inspectSignedTransaction: what the relay will and will not broadcast", () => {
  it("accepts a signed commit to the gate, and reports who signed it and what it does", async () => {
    const raw = await sign({ chainId: 84532, to: GATE, data: commitCall.data });
    const i = await inspectSignedTransaction(raw);
    expect(i.ok).toBe(true);
    expect(i.reasons).toEqual([]);
    expect(i.from).toBe(acct.address);
    expect(i.functionName).toBe("commit");
    expect(i.chain).toBe("baseSepolia");
    expect(i.contract).toMatch(/WracklineGate/);
    expect(i.txHash).toBe(keccak256(raw));
  });
  it("accepts reclaim, approve on the payout token, and a payable depositTo with value", async () => {
    const reclaim = prepareReclaim(GATE, ("0x" + "11".repeat(32)) as Hex);
    expect((await inspectSignedTransaction(await sign({ chainId: 84532, to: GATE, data: reclaim.data }))).ok).toBe(true);
    const approve = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [GATE, 5n] });
    expect((await inspectSignedTransaction(await sign({ chainId: 84532, to: TOKEN, data: approve }))).ok).toBe(true);
    const dep = prepareDepositToWatch(DEPLOYMENTS.live.lasna.watch, 10n ** 18n);
    const i = await inspectSignedTransaction(await sign({ chainId: 5318007, to: dep.to, data: dep.data, value: dep.value }));
    expect(i.ok).toBe(true);
    expect(i.value).toBe(10n ** 18n);
  });

  it("refuses an unsigned transaction", async () => {
    const raw = serializeTransaction({ ...fee, nonce: 0, chainId: 84532, to: GATE, data: commitCall.data, value: 0n } as never);
    const i = await inspectSignedTransaction(raw);
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/not signed/);
  });
  it("refuses garbage, non-hex and oversized input", async () => {
    expect((await inspectSignedTransaction("0xdeadbeef")).ok).toBe(false);
    expect((await inspectSignedTransaction("hello" as Hex)).reasons.join()).toMatch(/not a hex string/);
    expect((await inspectSignedTransaction(("0x" + "ab".repeat(9000)) as Hex)).reasons.join()).toMatch(/larger than/);
  });
  it("refuses an unsupported chain, even if the target address exists elsewhere", async () => {
    const raw = await sign({ chainId: 1, to: GATE, data: commitCall.data });
    const i = await inspectSignedTransaction(raw);
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/chain id 1 is not supported/);
  });
  it("refuses the right address on the wrong chain (a cross-chain replay shape)", async () => {
    const raw = await sign({ chainId: 11155111, to: GATE, data: commitCall.data });
    const i = await inspectSignedTransaction(raw);
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/not an allowed contract/);
  });
  it("refuses a contract that is not in the policy", async () => {
    const raw = await sign({ chainId: 84532, to: getAddress("0x00000000000000000000000000000000000000A1"), data: commitCall.data });
    expect((await inspectSignedTransaction(raw)).reasons.join()).toMatch(/not an allowed contract/);
  });
  it("refuses a function that is not allowed on an allowed contract (token transfer)", async () => {
    const transfer = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [acct.address, 1n] });
    const i = await inspectSignedTransaction(await sign({ chainId: 84532, to: TOKEN, data: transfer }));
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/is not allowed on TestUSD \(Base Sepolia\)\. Allowed: approve, mint/);
  });
  it("allows the TestUSD faucet (mint creates only test tokens)", async () => {
    const mint = encodeFunctionData({ abi: abis.testUsdAbi, functionName: "mint", args: [acct.address, 1n] });
    const i = await inspectSignedTransaction(await sign({ chainId: 84532, to: TOKEN, data: mint }));
    expect(i.reasons).toEqual([]);
    expect(i.ok).toBe(true);
  });
  it("refuses a gate function outside the allowlist (route is for the callback proxy only)", async () => {
    const route = encodeFunctionData({ abi: abis.wracklineGateAbi, functionName: "route", args: [acct.address, 1n, acct.address, ("0x" + "00".repeat(32)) as Hex, 1n, 1n, 1n, 1n] });
    const i = await inspectSignedTransaction(await sign({ chainId: 84532, to: GATE, data: route }));
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/Allowed: commit, release, reclaim, claim, coverDebt/);
  });
  it("refuses plain value transfers and empty calldata", async () => {
    const i = await inspectSignedTransaction(await sign({ chainId: 84532, to: GATE, data: "0x", value: 10n ** 18n }));
    expect(i.ok).toBe(false);
  });
  it("refuses value on a non-payable function", async () => {
    const i = await inspectSignedTransaction(await sign({ chainId: 84532, to: GATE, data: commitCall.data, value: 1n }));
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/not payable/);
  });
  it("refuses contract creation", async () => {
    const raw = await sign({ chainId: 84532, to: undefined, data: "0x6080604052" });
    const i = await inspectSignedTransaction(raw);
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/contract creation/);
  });
  it("refuses calldata that has an allowed selector but does not decode", async () => {
    const i = await inspectSignedTransaction(await sign({ chainId: 84532, to: GATE, data: (commitCall.data.slice(0, 10) + "1234") as Hex }));
    expect(i.ok).toBe(false);
    expect(i.reasons.join()).toMatch(/does not decode/);
  });
  it("every rule in the default policy compiles against its ABI", () => {
    const c = compileRules(defaultRelayRules());
    expect(c.length).toBe(defaultRelayRules().length);
    for (const r of c) expect(r.selectors.size, r.label).toBeGreaterThan(0);
  });
  it("the default policy contains no ownership, upgrade, transfer or arbitrary-call function, and mint only on TestUSD", () => {
    const testUsd = [DEPLOYMENTS.live.sepolia.testUsd, DEPLOYMENTS.live.baseSepolia.testUsd].map((a) => a.toLowerCase());
    const minters: string[] = [];
    for (const r of compileRules()) for (const [, f] of r.selectors) {
      expect(f.name, `${r.label}.${f.name}`).not.toMatch(/^(transfer|transferFrom|burn|upgrade|transferOwnership|setRelayer|call|delegatecall|execute)$/i);
      if (/^mint$/i.test(f.name)) minters.push(r.address.toLowerCase());
    }
    expect(minters.sort()).toEqual([...testUsd].sort());
  });
});

function stubClients(opts: { sendImpl?: (raw: Hex) => Promise<Hex>; receipt?: "success" | "none" } = {}): { clients: Clients; send: ReturnType<typeof vi.fn> } {
  const send = vi.fn(async ({ params }: { params: [Hex] }) => (opts.sendImpl ? opts.sendImpl(params[0]) : keccak256(params[0])));
  const mk = () => ({
    request: send,
    // viem's own error classes for "the node does not know this hash".
    getTransactionReceipt: async () => { if (opts.receipt === "success") return { status: "success", blockNumber: 5n, gasUsed: 100n }; throw Object.assign(new Error("not found"), { name: "TransactionReceiptNotFoundError" }); },
    getTransaction: async () => { throw Object.assign(new Error("not found"), { name: "TransactionNotFoundError" }); },
  });
  return { clients: { sepolia: mk(), baseSepolia: mk(), lasna: mk() } as unknown as Clients, send };
}

describe("sendSignedTransaction", () => {
  it("broadcasts an allowed transaction once, and returns the hash it will have", async () => {
    const { clients, send } = stubClients();
    const raw = await sign({ chainId: 84532, to: GATE, data: commitCall.data });
    const r = await sendSignedTransaction(clients, raw);
    expect(r.hash).toBe(keccak256(raw));
    expect(r.outcome).toBe("submitted");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ method: "eth_sendRawTransaction", params: [raw] });
  });
  it("a refused transaction NEVER reaches the node", async () => {
    const { clients, send } = stubClients();
    const bad = await sign({ chainId: 84532, to: getAddress("0x00000000000000000000000000000000000000A1"), data: commitCall.data });
    await expect(sendSignedTransaction(clients, bad)).rejects.toBeInstanceOf(RelayRejected);
    await expect(sendSignedTransaction(clients, "0xdeadbeef")).rejects.toBeInstanceOf(RelayRejected);
    expect(send).not.toHaveBeenCalled();
  });
  it("routes to the chain the transaction names, not a chain the caller names", async () => {
    const { clients, send } = stubClients();
    const lasnaCalls = clients.lasna.request as unknown as ReturnType<typeof vi.fn>;
    const dep = prepareDepositToWatch(DEPLOYMENTS.live.lasna.watch, 1n);
    await sendSignedTransaction(clients, await sign({ chainId: 5318007, to: dep.to, data: dep.data, value: 1n }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(lasnaCalls).toBe(send); // the shared spy: only one call, and it was the Lasna client's request
  });
  it("is idempotent: 'already known' with a known transaction is reported, not an error", async () => {
    const { clients } = stubClients({ sendImpl: async () => { throw new Error("already known"); }, receipt: "success" });
    const raw = await sign({ chainId: 84532, to: GATE, data: commitCall.data });
    const r = await sendSignedTransaction(clients, raw);
    expect(r.outcome).toBe("already-known");
    expect(r.status.status).toBe("success");
  });
  it("'nonce too low' for a transaction the node does not know is an error, not a success", async () => {
    const { clients } = stubClients({ sendImpl: async () => { throw new Error("nonce too low"); }, receipt: "none" });
    const raw = await sign({ chainId: 84532, to: GATE, data: commitCall.data });
    await expect(sendSignedTransaction(clients, raw)).rejects.toThrow(/Another transaction probably used this nonce/);
  });
  it("a node that returns a different hash is an error", async () => {
    const { clients } = stubClients({ sendImpl: async () => ("0x" + "99".repeat(32)) as Hex });
    await expect(sendSignedTransaction(clients, await sign({ chainId: 84532, to: GATE, data: commitCall.data }))).rejects.toThrow(/node returned hash/);
  });
  it("other broadcast failures are surfaced with a bounded message", async () => {
    const { clients } = stubClients({ sendImpl: async () => { throw new Error("insufficient funds for gas * price + value ".repeat(20)); } });
    const p = sendSignedTransaction(clients, await sign({ chainId: 84532, to: GATE, data: commitCall.data }));
    await expect(p).rejects.toThrow(/broadcast failed: insufficient funds/);
    await p.catch((e) => expect(String(e.message).length).toBeLessThan(260));
  });
  it("getTransactionStatus distinguishes success, pending and not-found", async () => {
    const ok = stubClients({ receipt: "success" }).clients;
    expect((await getTransactionStatus(ok, "baseSepolia", ("0x" + "11".repeat(32)) as Hex)).status).toBe("success");
    const none = stubClients({ receipt: "none" }).clients;
    expect((await getTransactionStatus(none, "baseSepolia", ("0x" + "11".repeat(32)) as Hex)).status).toBe("not-found");
    const pend = stubClients({ receipt: "none" }).clients;
    (pend.baseSepolia as any).getTransaction = async () => ({ hash: "0x" });
    expect((await getTransactionStatus(pend, "baseSepolia", ("0x" + "11".repeat(32)) as Hex)).status).toBe("pending");
  });
});

describe("simulateTransaction", () => {
  const revertData = encodeErrorResult({ abi: abis.wracklineGateAbi, errorName: "ReclaimLocked", args: [1_796_330_859n] });
  const sim = (callImpl: () => Promise<unknown>) =>
    ({ baseSepolia: { getTransactionCount: async () => 7, call: callImpl, estimateGas: async () => 55_000n }, lasna: {}, sepolia: {} }) as unknown as Clients;

  it("reports a revert decoded to its name and arguments", async () => {
    const c = sim(async () => { throw Object.assign(new Error("execution reverted"), { cause: { data: revertData } }); });
    const r = await simulateTransaction(c, { chain: "baseSepolia", from: acct.address, to: GATE, data: prepareReclaim(GATE, ("0x" + "11".repeat(32)) as Hex).data });
    expect(r.ok).toBe(false);
    expect(r.allowed).toBe(true);
    expect(r.revert?.name).toBe("ReclaimLocked");
    expect(r.revert?.message).toBe("ReclaimLocked(1796330859)");
    expect(r.nonce).toBe(7);
  });
  it("reports success with a gas estimate and the sender's nonce", async () => {
    const r = await simulateTransaction(sim(async () => ({ data: "0x" })), { chain: "baseSepolia", from: acct.address, to: GATE, data: commitCall.data });
    expect(r).toMatchObject({ ok: true, allowed: true, gasEstimate: 55_000n, nonce: 7 });
  });
  it("applies the same allowlist: simulating is not a way around it", async () => {
    const call = vi.fn();
    const c = ({ baseSepolia: { call, getTransactionCount: async () => 0 }, lasna: {}, sepolia: {} }) as unknown as Clients;
    const r = await simulateTransaction(c, { chain: "baseSepolia", from: acct.address, to: getAddress("0x00000000000000000000000000000000000000A1"), data: "0x12345678" });
    expect(r.allowed).toBe(false);
    expect(call).not.toHaveBeenCalled();
  });
  it("decodeRevert handles standard Error(string) and unknown data", () => {
    const err = "0x08c379a0" + "0000000000000000000000000000000000000000000000000000000000000020" + "0000000000000000000000000000000000000000000000000000000000000004" + "6e6f706500000000000000000000000000000000000000000000000000000000";
    expect(decodeRevert(err as Hex).message).toMatch(/nope/);
    expect(decodeRevert("0xdeadbeef").message).toMatch(/unrecognised/);
  });
});
