import { describe, expect, it } from "vitest";
import { encodeFunctionData } from "viem";
import { CHAINS, DEPLOYMENTS, abis, compileRules, simulateTransaction, type Clients, type PreparedTx } from "@wrackline/sdk";
import { amountSummary, chainOfRole, fmtAmount, InputError, parseAddress, parseAmount, parseBytes32 } from "../src/lib/format";
import { WEB_RULES, prepareEmitMetric, prepareMintTestUsdc } from "../src/lib/harness";
import { connect, getAccount } from "wagmi/actions";
import { ensureChain, sendPrepared, sentTxMismatches, walletErrorText } from "../src/wallet/ops";
import { CHAIN_HEX, fakeWallet, testConfig } from "./providers";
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
    expect(amountSummary("1.5", 6, "tUSDC")).toBe("1.50 tUSDC");
    expect(amountSummary("0.000001", 6, "tUSDC")).toBe("0.000001 tUSDC");
    expect(amountSummary("12", 6, "tUSDC")).toBe("12.00 tUSDC");
    expect(amountSummary("x", 6, "tUSDC")).toBeUndefined();
  });
  it("checks bytes32", () => {
    expect(() => parseBytes32("0x12")).toThrow(InputError);
    expect(parseBytes32(DEPLOYMENTS.breaker.scope)).toBe(DEPLOYMENTS.breaker.scope);
  });
});

describe("harness rules", () => {
  const rules = WEB_RULES();
  // Match on chain too: the same deployer nonce put the live watch (Lasna) and the tUSD (Base) at one address.
  const find = (chain: string, addr: string) => rules.find((r) => r.chain === chain && r.address.toLowerCase() === addr.toLowerCase())!;

  it("adds exactly the two demo writes and the two handover propose steps, and keeps approve on the test token", () => {
    const names = (r: { selectors: Map<unknown, { name: string }> }) => [...r.selectors.values()].map((f) => f.name).sort();
    expect(names(find("baseSepolia", DEPLOYMENTS.live.baseSepolia.testUsd))).toEqual(["approve", "mint"]);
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

  it("the SDK's relay policy allows the TestUSD faucet mint (and the web harness still narrows it)", () => {
    const mint = prepareMintTestUsdc(ME, 1n);
    const rule = compileRules().find((r) => r.chain === mint.chain && r.address.toLowerCase() === mint.to.toLowerCase())!;
    expect(rule.selectors.get(mint.data.slice(0, 10) as `0x${string}`)?.name).toBe("mint");
  });

  it("never allows a transfer on the test token, even in the web policy", async () => {
    const data = encodeFunctionData({ abi: abis.testUsdAbi, functionName: "transfer", args: [ME, 1n] });
    const sim = await simulateTransaction({} as Clients, { chain: "baseSepolia", from: ME, to: DEPLOYMENTS.live.baseSepolia.testUsd, data }, rules);
    expect(sim.allowed).toBe(false);
  });

  it("prepares the metric event on Sepolia", () => {
    const tx = prepareEmitMetric(ME, 5n);
    expect(tx.chainId).toBe(CHAINS.sepolia.chain.id);
    expect(tx.to).toBe(DEPLOYMENTS.detection.sepolia.metricEmitter);
  });
});

async function setup(account: string = ME, opts: Parameters<typeof fakeWallet>[1] = {}) {
  const w = fakeWallet(account as `0x${string}`, opts);
  const config = testConfig(w.p);
  await connect(config, { connector: config.connectors[0]! });
  const connector = getAccount(config).connector!;
  w.calls.length = 0;
  return { w, config, connector };
}

describe("wallet (wagmi)", () => {
  it("adds Reactive Lasna with its RPC and explorer when the wallet does not know it, then switches", async () => {
    const { w, config, connector } = await setup(ME, { chain: "sepolia" });
    await ensureChain(config, connector, "lasna");
    expect(w.chain()).toBe(5_318_007);
    const add = w.calls.find((c) => c.method === "wallet_addEthereumChain")!;
    expect(add.params![0]).toMatchObject({ chainId: "0x512577", chainName: "Reactive Lasna", nativeCurrency: { name: "REACT", symbol: "REACT", decimals: 18 }, rpcUrls: ["https://lasna-rpc.rnk.dev/"], blockExplorerUrls: ["https://lasna.reactscan.net"] });
  });

  it("does nothing when already on the right chain", async () => {
    const { w, config, connector } = await setup();
    await ensureChain(config, connector, "baseSepolia");
    expect(w.calls.map((c) => c.method)).toEqual(["eth_chainId"]);
  });

  it("sends the prepared transaction as-is, with value and chain id in hex", async () => {
    const { w, config, connector } = await setup(ME, { chain: "lasna", known: [CHAIN_HEX.lasna] });
    const tx: PreparedTx = { chain: "lasna", chainId: 5_318_007, to: DEPLOYMENTS.infrastructure.system, data: "0x1234", value: 10n ** 18n, description: "", requires: [] };
    await sendPrepared(config, connector, ME, tx);
    expect(w.sent).toEqual([{ from: ME, to: tx.to, data: "0x1234", value: "0xde0b6b3a7640000", chainId: "0x512577" }]);
  });

  it("re-reads the account and chain right before sending, and refuses a switch (W-03)", async () => {
    const tx: PreparedTx = { chain: "baseSepolia", chainId: 84532, to: DEPLOYMENTS.breaker.baseSepolia.vault, data: "0x1234", value: 0n, description: "", requires: [] };
    const a = await setup();
    a.w.switchAccount("0x2e882Fd939866A5Af5e4812758778F2F28162340");
    await expect(sendPrepared(a.config, a.connector, ME, tx)).rejects.toThrow(/account is now 0x2E882fD939866A5Af5e4812758778f2f28162340.*simulated as 0x1d77.*Nothing was sent/i);
    expect(a.w.sent).toHaveLength(0);

    const v = await setup();
    v.w.switchChainSilently(CHAIN_HEX.sepolia);
    await expect(sendPrepared(v.config, v.connector, ME, tx)).rejects.toThrow(/switched to Sepolia.*for Base Sepolia\. Nothing was sent/);
    expect(v.w.sent).toHaveLength(0);

    // The account check is case-insensitive: a wallet may report lowercase.
    const u = await setup(ME.toLowerCase());
    await sendPrepared(u.config, u.connector, ME, tx);
    expect(u.w.sent).toHaveLength(1);
  });

  it("refuses a step whose chain id does not match its chain", async () => {
    const { config, connector, w } = await setup();
    const tx: PreparedTx = { chain: "baseSepolia", chainId: 11155111, to: DEPLOYMENTS.breaker.baseSepolia.vault, data: "0x1234", value: 0n, description: "", requires: [] };
    await expect(sendPrepared(config, connector, ME, tx)).rejects.toThrow(/says chain 11155111/);
    expect(w.sent).toHaveLength(0);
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

  it("explains a rejection in plain words, also when viem or wagmi wrapped it", () => {
    expect(walletErrorText({ code: 4001, message: "User rejected" })).toMatch(/rejected.*Nothing was sent/);
    expect(walletErrorText({ name: "UserRejectedRequestError", shortMessage: "User rejected the request.", cause: { code: 4001 } })).toMatch(/rejected.*Nothing was sent/);
    expect(walletErrorText({ shortMessage: "Chain not configured.", message: "long text with details" })).toBe("Chain not configured.");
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
