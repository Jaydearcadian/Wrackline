import { describe, expect, it } from "vitest";
import { decodeFunctionData, getAddress } from "viem";
import { DEPLOYMENTS, TEST_USD_MAX_MINT, abis, formatTestUsd, inspectSignedTransaction, prepareMintTestUsd, saga, isWracklineError } from "../src/index.js";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const ME = getAddress("0x1d771Ec828755949f4D3701647667F1F17051239");

describe("TestUSD faucet", () => {
  it("prepares mint(to, amount) on the chosen chain's TestUSD", () => {
    for (const chain of ["sepolia", "baseSepolia"] as const) {
      const token = DEPLOYMENTS.live[chain].testUsd;
      const tx = prepareMintTestUsd({ chain, token, to: ME, amount: 100_000_000n });
      expect(tx.chain).toBe(chain);
      expect(tx.chainId).toBe(chain === "sepolia" ? 11155111 : 84532);
      expect(tx.to).toBe(token);
      expect(tx.value).toBe(0n);
      const d = decodeFunctionData({ abi: abis.testUsdAbi, data: tx.data });
      expect(d.functionName).toBe("mint");
      expect(d.args).toEqual([ME, 100_000_000n]);
      expect(tx.description).toMatch(/100\.00 tUSD/);
    }
  });
  it("refuses zero, over the 10,000 tUSD cap, and Lasna", () => {
    const token = DEPLOYMENTS.live.baseSepolia.testUsd;
    for (const amount of [0n, TEST_USD_MAX_MINT + 1n]) {
      try { prepareMintTestUsd({ chain: "baseSepolia", token, to: ME, amount }); expect.unreachable(); } catch (e) { expect(isWracklineError(e) && e.code).toBe("INVALID_ARGUMENT"); }
    }
    expect(() => prepareMintTestUsd({ chain: "lasna" as never, token, to: ME, amount: 1n })).toThrow(/sepolia and baseSepolia/);
    expect(prepareMintTestUsd({ chain: "baseSepolia", token, to: ME, amount: TEST_USD_MAX_MINT }).to).toBe(token);
  });
  it("the relay accepts a signed faucet transaction", async () => {
    const acct = privateKeyToAccount(generatePrivateKey());
    const tx = prepareMintTestUsd({ chain: "baseSepolia", token: DEPLOYMENTS.live.baseSepolia.testUsd, to: acct.address, amount: 1_000_000n });
    const raw = await acct.signTransaction({ chainId: tx.chainId, to: tx.to, data: tx.data, value: 0n, nonce: 0, gas: 80_000n, maxFeePerGas: 10n ** 9n, maxPriorityFeePerGas: 1n, type: "eip1559" });
    expect((await inspectSignedTransaction(raw)).ok).toBe(true);
  });
  it("formats base units with 2 to 6 decimals", () => {
    expect(formatTestUsd(1_500_000n)).toBe("1.50");
    expect(formatTestUsd(1_000_000n)).toBe("1.00");
    expect(formatTestUsd(1_234_567n)).toBe("1.234567");
    expect(formatTestUsd(10n)).toBe("0.00001");
    expect(formatTestUsd(0n)).toBe("0.00");
    expect(formatTestUsd(-2_500_000n)).toBe("-2.50");
  });
});

describe("saga.prepareCompleteSaga", () => {
  it("encodes complete(sagaId, recipient) on Base Sepolia and says no payout is released", () => {
    const desk = DEPLOYMENTS.live.baseSepolia.sagaDesk;
    const id = `0x${"ab".repeat(32)}` as const;
    const tx = saga.prepareCompleteSaga(desk, id, ME);
    expect(tx.chain).toBe("baseSepolia");
    const d = decodeFunctionData({ abi: abis.sagaDeskAbi, data: tx.data });
    expect(d.functionName).toBe("complete");
    expect(d.args).toEqual([id, ME]);
    expect(tx.description).toMatch(/not watch/);
  });
});
