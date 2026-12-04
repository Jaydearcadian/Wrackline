import { describe, expect, it, vi } from "vitest";
import { encodeFunctionData } from "viem";
import { CHAINS, DEPLOYMENTS, abis, compileRules, simulateTransaction, type Clients, type PreparedTx } from "@wrackline/sdk";
import { amountSummary, chainOfRole, fmtAmount, InputError, parseAddress, parseAmount, parseBytes32 } from "../src/lib/format";
import { WEB_RULES, prepareEmitMetric, prepareMintTestUsdc } from "../src/lib/harness";
import { addChainParams, ensureChain, sendPrepared, sentTxMismatches, walletErrorText, type Eip1193 } from "../src/lib/wallet";
import { parseScratch } from "../src/pages/Net";
import { clearing } from "@wrackline/sdk";

const ME = "0x1d771Ec828755949f4D3701647667F1F17051239" as const;

describe("format", () => {
  it("parses amounts in the token's own decimals and refuses bad input", () => {
    expect(parseAmount("1.5", 6)).toBe(1_500_000n);
    expect(() => parseAmount("1.1234567", 6)).toThrow(InputError);
    expect(() => parseAmount("0", 6)).toThrow(/more than zero/);
    expect(() => parseAmount("-1", 6)).toThrow(InputError);
    expect(() => parseAmount("1e6", 6)).toThrow(InputError);
  });
  it("formats amounts without trailing zeros", () => {
    expect(fmtAmount(1_500_000n, 6)).toBe("1.5");
    expect(fmtAmount(18_800_000_000_000_000n, 18)).toBe("0.0188");
    expect(fmtAmount(0n, 18)).toBe("0");
  });
  it("puts each monitor role on the chain it is deployed on", () => {
    expect(chainOfRole("watch")).toBe("lasna");
    expect(chainOfRole("engine")).toBe("lasna");
    expect(chainOfRole("controller")).toBe("sepolia");
    expect(chainOfRole("metric")).toBe("sepolia");
    for (const r of ["gate", "receiver", "vault", "ledger"]) expect(chainOfRole(r)).toBe("baseSepolia");
  });
  it("enforces the address checksum (W-06)", () => {
    const good = DEPLOYMENTS.breaker.baseSepolia.vault;
    expect(parseAddress(good)).toBe(good);
    // No checksum to check: all-lowercase and all-uppercase hex are accepted and returned checksummed.
    expect(parseAddress(good.toLowerCase())).toBe(good);
    expect(parseAddress(`0x${good.slice(2).toUpperCase()}`)).toBe(good);
    expect(parseAddress(`  ${good}  `)).toBe(good);
    // One case-flipped character: a typo the checksum exists to catch.
    const flipLastLetter = (x: string) => x.replace(/[a-fA-F](?=[^a-fA-F]*$)/, (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()));
    expect(() => parseAddress(flipLastLetter(good), "beneficiary")).toThrow("beneficiary: checksum does not match; re-copy the address");
    expect(() => parseAddress("0x1234", "creditor")).toThrow("creditor: not a valid address");
    expect(() => parseAddress(`${good}00`)).toThrow(/not a valid address/);
  });
  it("summarises amounts in token units for review", () => {
    expect(amountSummary("1.5", 6, "tUSDC")).toBe("1.5 tUSDC (1500000 base units)");
    expect(amountSummary("0.000001", 6, "tUSDC")).toBe("0.000001 tUSDC (1 base units)");
    expect(amountSummary("x", 6, "tUSDC")).toBeUndefined();
  });
  it("checks bytes32", () => {
    expect(() => parseBytes32("0x12")).toThrow(InputError);
    expect(parseBytes32(DEPLOYMENTS.breaker.scope)).toBe(DEPLOYMENTS.breaker.scope);
  });
});

describe("harness rules", () => {
  const rules = WEB_RULES();
  // Match on chain too: the same deployer nonce put the live watch (Lasna) and the test USDC (Base) at one address.
  const find = (chain: string, addr: string) => rules.find((r) => r.chain === chain && r.address.toLowerCase() === addr.toLowerCase())!;

  it("adds exactly the two demo writes and the two handover propose steps, and keeps approve on the test token", () => {
    const names = (r: { selectors: Map<unknown, { name: string }> }) => [...r.selectors.values()].map((f) => f.name).sort();
    expect(names(find("baseSepolia", DEPLOYMENTS.live.baseSepolia.talosTestUsdc))).toEqual(["approve", "mint"]);
    expect(names(find("sepolia", DEPLOYMENTS.detection.sepolia.metricEmitter))).toEqual(["emitWithdrawal"]);
    expect(names(find("sepolia", DEPLOYMENTS.breaker.sepolia.controller))).toEqual(["acceptOwnership", "transferOwnership", "trip"]);
    for (const r of [DEPLOYMENTS.breaker.baseSepolia.receiver, DEPLOYMENTS.detection.baseSepolia.receiver]) {
      expect(names(find("baseSepolia", r))).toEqual(["acceptGuardian", "cancelUnfreeze", "coverDebt", "executeUnfreeze", "requestUnfreeze", "setGuardian"]);
    }
    // The SDK relay has neither propose step; only one rule (the metric emitter) is new.
    const sdk = compileRules();
    const sdkFns = sdk.flatMap((r) => [...r.selectors.values()].map((f) => f.name));
    expect(sdkFns).not.toContain("transferOwnership");
    expect(sdkFns).not.toContain("setGuardian");
    expect(rules.length).toBe(sdk.length + 1);
  });

  it("leaves the SDK's relay policy without mint", async () => {
    const mint = prepareMintTestUsdc(ME, 1n);
    const sim = await simulateTransaction({} as Clients, { chain: mint.chain, from: ME, to: mint.to, data: mint.data }, compileRules());
    expect(sim.allowed).toBe(false);
  });

  it("never allows a transfer on the test token, even in the web policy", async () => {
    const data = encodeFunctionData({ abi: abis.talosTestUsdcAbi, functionName: "transfer", args: [ME, 1n] });
    const sim = await simulateTransaction({} as Clients, { chain: "baseSepolia", from: ME, to: DEPLOYMENTS.live.baseSepolia.talosTestUsdc, data }, rules);
    expect(sim.allowed).toBe(false);
  });

  it("prepares the metric event on Sepolia", () => {
    const tx = prepareEmitMetric(ME, 5n);
    expect(tx.chainId).toBe(CHAINS.sepolia.chain.id);
    expect(tx.to).toBe(DEPLOYMENTS.detection.sepolia.metricEmitter);
  });
});

function fakeWallet(opts: { chainId: number; knows?: number[]; account?: string }) {
  let chain = opts.chainId;
  let account = opts.account ?? ME;
  const known = new Set([chain, ...(opts.knows ?? [])]);
  const calls: { method: string; params?: unknown[] }[] = [];
  const p: Eip1193 = {
    request: vi.fn(async (a: { method: string; params?: unknown[] }) => {
      calls.push(a);
      if (a.method === "eth_chainId") return `0x${chain.toString(16)}`;
      if (a.method === "eth_accounts") return [account];
      if (a.method === "wallet_switchEthereumChain") {
        const id = Number((a.params![0] as { chainId: string }).chainId);
        if (!known.has(id)) throw Object.assign(new Error("Unrecognized chain"), { code: 4902 });
        chain = id;
        return null;
      }
      if (a.method === "wallet_addEthereumChain") {
        known.add(Number((a.params![0] as { chainId: string }).chainId));
        return null;
      }
      if (a.method === "eth_sendTransaction") return `0x${"ab".repeat(32)}`;
      throw new Error(`unexpected ${a.method}`);
    }),
  };
  return { p, calls, chain: () => chain, setChain: (id: number) => { chain = id; }, setAccount: (a: string) => { account = a; } };
}

describe("wallet", () => {
  it("adds Reactive Lasna when the wallet does not know it, then switches", async () => {
    const w = fakeWallet({ chainId: CHAINS.sepolia.chain.id });
    await ensureChain(w.p, "lasna");
    expect(w.chain()).toBe(5_318_007);
    const add = w.calls.find((c) => c.method === "wallet_addEthereumChain")!;
    expect(add.params![0]).toEqual(addChainParams("lasna"));
    expect((add.params![0] as { chainId: string }).chainId).toBe("0x512577");
  });

  it("does nothing when already on the right chain", async () => {
    const w = fakeWallet({ chainId: CHAINS.baseSepolia.chain.id });
    await ensureChain(w.p, "baseSepolia");
    expect(w.calls.map((c) => c.method)).toEqual(["eth_chainId"]);
  });

  it("sends the prepared transaction as-is, with value and chain id in hex", async () => {
    const w = fakeWallet({ chainId: CHAINS.lasna.chain.id });
    const tx: PreparedTx = { chain: "lasna", chainId: 5_318_007, to: DEPLOYMENTS.infrastructure.system, data: "0x1234", value: 10n ** 18n, description: "", requires: [] };
    await sendPrepared(w.p, ME, tx);
    expect(w.calls.at(-1)!.params![0]).toEqual({ from: ME, to: tx.to, data: "0x1234", value: "0xde0b6b3a7640000", chainId: "0x512577" });
  });

  it("re-reads the account and chain right before sending, and refuses a switch (W-03)", async () => {
    const tx: PreparedTx = { chain: "baseSepolia", chainId: 84532, to: DEPLOYMENTS.breaker.baseSepolia.vault, data: "0x1234", value: 0n, description: "", requires: [] };
    const w = fakeWallet({ chainId: CHAINS.baseSepolia.chain.id });
    w.setAccount("0x2e882Fd939866A5Af5e4812758778F2F28162340");
    await expect(sendPrepared(w.p, ME, tx)).rejects.toThrow(/account is now 0x2e882fd939866a5af5e4812758778f2f28162340.*simulated as 0x1d77.*Nothing was sent/i);
    expect(w.calls.map((c) => c.method)).not.toContain("eth_sendTransaction");

    const v = fakeWallet({ chainId: CHAINS.baseSepolia.chain.id });
    v.setChain(CHAINS.sepolia.chain.id);
    await expect(sendPrepared(v.p, ME, tx)).rejects.toThrow(/switched to Sepolia.*for Base Sepolia\. Nothing was sent/);
    expect(v.calls.map((c) => c.method)).not.toContain("eth_sendTransaction");

    // The account check is case-insensitive: a wallet may report lowercase.
    const u = fakeWallet({ chainId: CHAINS.baseSepolia.chain.id, account: ME.toLowerCase() });
    await sendPrepared(u.p, ME, tx);
    expect(u.calls.map((c) => c.method)).toEqual(["eth_accounts", "eth_chainId", "eth_sendTransaction"]);
  });

  it("refuses a step whose chain id does not match its chain", async () => {
    const w = fakeWallet({ chainId: CHAINS.baseSepolia.chain.id });
    const tx: PreparedTx = { chain: "baseSepolia", chainId: 11155111, to: DEPLOYMENTS.breaker.baseSepolia.vault, data: "0x1234", value: 0n, description: "", requires: [] };
    await expect(sendPrepared(w.p, ME, tx)).rejects.toThrow(/says chain 11155111/);
  });

  it("compares the transaction the chain holds with the reviewed step (W-04)", () => {
    const tx: PreparedTx = { chain: "baseSepolia", chainId: 84532, to: DEPLOYMENTS.breaker.baseSepolia.vault, data: "0x1234", value: 5n, description: "", requires: [] };
    const same = { from: ME, to: tx.to.toLowerCase() as `0x${string}`, input: "0x1234" as const, value: 5n, chainId: 84532 };
    expect(sentTxMismatches(same, tx, ME)).toEqual([]);
    expect(sentTxMismatches({ ...same, chainId: undefined }, tx, ME)).toEqual([]);
    const bad = sentTxMismatches({ ...same, to: DEPLOYMENTS.infrastructure.system, input: "0xabcd", value: 0n, chainId: 5318007, from: "0x2e882Fd939866A5Af5e4812758778F2F28162340" }, tx, ME);
    expect(bad).toHaveLength(5);
    expect(bad.join("; ")).toMatch(/sent from .* sent to .* calldata .* value 0 wei, reviewed 5 wei; chain id 5318007, reviewed 84532/);
  });

  it("explains a rejection in plain words", () => {
    expect(walletErrorText({ code: 4001, message: "User rejected" })).toMatch(/rejected.*Nothing was sent/);
  });
});

describe("netting scratchpad", () => {
  it("nets the live three-party ring the same way the engine does", () => {
    const r = clearing.previewClearing(parseScratch("A, B, 100\nB, C, 80\nC, A, 60", 6));
    expect(r.gross).toBe(240_000_000n);
    expect(r.moved).toBe(40_000_000n);
    expect(r.payments).toHaveLength(2);
  });
  it("rejects malformed lines with the line number", () => {
    expect(() => parseScratch("A, B", 6)).toThrow(/line 1/);
    expect(() => parseScratch("# c\nA, A, 1", 6)).toThrow(/line 2.*same/);
  });
});
