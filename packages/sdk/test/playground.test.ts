import { describe, expect, it } from "vitest";
import { decodeFunctionData, encodeFunctionData } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { DEPLOYMENTS, abis, breaker, compileRules, inspectSignedTransaction } from "../src/index.js";

const P = DEPLOYMENTS.playground;
const acct = privateKeyToAccount(generatePrivateKey());
const sign = (tx: { chainId: number; to: `0x${string}`; data: `0x${string}` }) =>
  acct.signTransaction({ ...tx, value: 0n, nonce: 0, gas: 200_000n, maxFeePerGas: 10n ** 9n, maxPriorityFeePerGas: 1n, type: "eip1559" });

describe("playground breaker", () => {
  it("prepares the public trip on Sepolia and both unfreeze steps on Base Sepolia", () => {
    const trip = breaker.preparePlaygroundTrip(P.sepolia.tripper, "trying it");
    expect(trip.chain).toBe("sepolia");
    expect(decodeFunctionData({ abi: abis.playgroundTripperAbi, data: trip.data })).toMatchObject({ functionName: "trip", args: ["trying it"] });
    const req = breaker.preparePlaygroundUnfreeze(P.baseSepolia.guardian, "request");
    const exe = breaker.preparePlaygroundUnfreeze(P.baseSepolia.guardian, "execute");
    expect(req.chain).toBe("baseSepolia");
    expect(decodeFunctionData({ abi: abis.playgroundGuardianAbi, data: req.data }).functionName).toBe("requestUnfreeze");
    expect(decodeFunctionData({ abi: abis.playgroundGuardianAbi, data: exe.data }).functionName).toBe("executeUnfreeze");
    expect(() => breaker.preparePlaygroundTrip(P.sepolia.tripper, "x".repeat(121))).toThrow(/120 bytes/);
  });

  it("the relay accepts the playground steps from anyone and nothing else on the helpers", async () => {
    for (const tx of [breaker.preparePlaygroundTrip(P.sepolia.tripper, "r"), breaker.preparePlaygroundUnfreeze(P.baseSepolia.guardian, "request"), breaker.preparePlaygroundUnfreeze(P.baseSepolia.guardian, "execute")]) {
      const i = await inspectSignedTransaction(await sign(tx));
      expect(i.reasons).toEqual([]);
    }
    const rule = compileRules().find((r) => r.address === P.baseSepolia.guardian)!;
    expect([...rule.selectors.values()].map((f) => f.name).sort()).toEqual(["executeUnfreeze", "requestUnfreeze"]);
    const handOver = encodeFunctionData({ abi: abis.playgroundGuardianAbi, functionName: "handOver", args: [acct.address] });
    expect((await inspectSignedTransaction(await sign({ chainId: 84532, to: P.baseSepolia.guardian, data: handOver }))).ok).toBe(false);
  });

  it("is a separate stack from the decision breaker", () => {
    expect(P.scope).not.toBe(DEPLOYMENTS.breaker.scope);
    expect(P.lasna.watch).not.toBe(DEPLOYMENTS.breaker.lasna.watch);
    expect(P.sepolia.controller).not.toBe(DEPLOYMENTS.breaker.sepolia.controller);
  });
});
