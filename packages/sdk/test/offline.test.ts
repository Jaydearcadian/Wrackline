import { describe, expect, it } from "vitest";
import { encodeFunctionData, keccak256, toHex, getAddress, decodeFunctionData } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import {
  DEPLOYMENTS, LIMITS, TOPICS, WATCHED_ORIGIN_TOPICS, EVENT_SIGNATURES, commitmentIdOf, eventIdOf, clearaObligationKey, talosSagaKey,
  prepareCommit, prepareReclaim, prepareClaim, prepareDepositToWatch, prepareDepositToGate, abis, talos, cleara, CHAINS, chainKeyForId,
} from "../src/index.js";

const ADAPTER = DEPLOYMENTS.live.sepolia.clearaSettlementAdapter;
const wracklineGateAbi = abis.wracklineGateAbi;

describe("ids: must equal the contracts' own functions", () => {
  // Values read from the live gate with `cast call commitmentIdOf(...)` on 2026-12-03.
  it("commitmentIdOf matches the id the live gate computed for run 1", () => {
    const key = clearaObligationKey("live-1");
    expect(key).toBe("0xf59c678c3646e107fecd38c235fb812f0af7a2c649240886a0ead498def47248");
    expect(commitmentIdOf(11155111, ADAPTER, key)).toBe("0x5995e5bb3c6a2139da74bf11637deaa5720e6434d0c177b8f57c03812bd0133f");
  });
  it("commitmentIdOf matches the id for run 2 (Talos)", () => {
    const key = talosSagaKey("live-2");
    expect(key).toBe("0xf8e33a0873b80bde955b25966ee24d19e8ab1fc08b19077fc114e80003773e59");
    expect(commitmentIdOf(84532, DEPLOYMENTS.live.baseSepolia.talosSagaVault, key)).toBe("0xc13a707c276d0159dd3e8687efe7aac68b32e2da8465872a89ab1d76902cfe11");
  });
  it("commitmentIdOf matches the failure-demo ids", () => {
    expect(commitmentIdOf(11155111, ADAPTER, clearaObligationKey("fail-1"))).toBe("0xd15ac1bcb72de42bfcc9da97bb8510ea2a55620199ab4964ea8e2f9862de0adc");
    expect(commitmentIdOf(11155111, ADAPTER, clearaObligationKey("fail-2"))).toBe("0x98b2d1c5a5c7ce551c1df83546379e5d103fa00010058353987a3ba0dd81e713");
  });
  it("different chain, contract or key gives a different id", () => {
    const k = clearaObligationKey("x");
    const base = commitmentIdOf(11155111, ADAPTER, k);
    expect(commitmentIdOf(84532, ADAPTER, k)).not.toBe(base);
    expect(commitmentIdOf(11155111, DEPLOYMENTS.live.baseSepolia.gate, k)).not.toBe(base);
    expect(commitmentIdOf(11155111, ADAPTER, clearaObligationKey("y"))).not.toBe(base);
  });
  it("eventIdOf is deterministic and sensitive to every field", () => {
    const tx = "0x062988f8f391fef28c6cc570558d0acd328042d941575ec189edc9ab4b3fe846" as const;
    const e = eventIdOf(11155111, ADAPTER, tx, 0);
    expect(e).toBe(eventIdOf(11155111, ADAPTER, tx, 0));
    expect(eventIdOf(11155111, ADAPTER, tx, 1)).not.toBe(e);
    expect(eventIdOf(84532, ADAPTER, tx, 0)).not.toBe(e);
  });
});

describe("event topics: derived from signatures, and equal to the values read from deployed bytecode", () => {
  it("matches the constants proven on-chain", () => {
    expect(TOPICS.clearaSettlementExecuted).toBe("0xd06c6eeb166f822ee6f48c5e36bd18923d0b6ce76b09affc5c5c21cf5b132752");
    expect(TOPICS.talosSagaRecovered).toBe("0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0");
    expect(TOPICS.talosSagaRolledBack).toBe("0x625b63217b89beb8b9ddf01a63ef73f3febaa093453b1ac64399e340ba6d8796");
    expect(TOPICS.wracklined).toBe("0x2e4d0c4c73daecb6bf1dbbfadac859d8a3d5db01ebe58c617c7804c5cda1a070");
  });
  it("SagaContained is deliberately not watched", () => {
    expect(WATCHED_ORIGIN_TOPICS).toHaveLength(3);
    expect(WATCHED_ORIGIN_TOPICS).not.toContain(TOPICS.talosSagaContained);
  });
  it("signature strings match what the contracts declare", () => {
    expect(keccak256(toHex(EVENT_SIGNATURES.clearaSettlementExecuted))).toBe(TOPICS.clearaSettlementExecuted);
  });
});

describe("generated ABIs", () => {
  it("expose exactly the reviewed 16-function surface of the gate", () => {
    const fns = abis.wracklineGateAbi.filter((x) => x.type === "function").map((x) => x.name).sort();
    expect(fns).toEqual(["MIN_RECLAIM_DELAY", "TRANSFER_GAS_CAP", "_CALLBACK_SENDER", "_SERVICE_PROVIDER", "claim", "commit", "commitmentIdOf", "commitmentOf", "coverDebt", "escrowed", "eventIdOf", "pay", "reclaim", "releasedCount", "route", "routed"]);
  });
});

describe("prepared transactions are unsigned, well-formed and honest", () => {
  const gate = DEPLOYMENTS.live.baseSepolia.gate;
  const params = {
    originChainId: 11155111, originContract: ADAPTER, key: clearaObligationKey("t"), beneficiary: getAddress("0x1d771Ec828755949f4D3701647667F1F17051239"),
    token: DEPLOYMENTS.live.baseSepolia.talosTestUsdc, amount: 1_500_000n, reclaimAfter: 1_800_000_000n,
  };
  it("prepareCommit returns approve then commit, targeting the right contracts, with value 0", () => {
    const [approve, commit] = prepareCommit(gate, params);
    expect(approve!.to).toBe(params.token);
    expect(commit!.to).toBe(gate);
    expect(approve!.value).toBe(0n);
    expect(commit!.chainId).toBe(84532);
    const d = decodeFunctionData({ abi: wracklineGateAbi, data: commit!.data });
    expect(d.functionName).toBe("commit");
    const arg = (d.args as readonly [Record<string, unknown>])[0];
    expect(arg.amount).toBe(1_500_000n);
    expect(arg.originChainId).toBe(11155111n);
    expect(arg.minOriginAmount).toBe(0n);
  });
  it("the commit description warns about ordering", () => {
    expect(prepareCommit(gate, params)[1]!.description).toMatch(/BEFORE THE EVENT/);
  });
  it("reclaim and claim encode the right functions", () => {
    const id = commitmentIdOf(11155111, ADAPTER, params.key);
    expect(decodeFunctionData({ abi: wracklineGateAbi, data: prepareReclaim(gate, id).data }).functionName).toBe("reclaim");
    expect(decodeFunctionData({ abi: wracklineGateAbi, data: prepareClaim(gate, params.token).data }).functionName).toBe("claim");
  });
  it("funding transactions go to the system contract and the callback proxy, with the value", () => {
    const w = prepareDepositToWatch(DEPLOYMENTS.live.lasna.watch, 10n ** 18n);
    expect(w.to).toBe(DEPLOYMENTS.infrastructure.system);
    expect(w.chain).toBe("lasna");
    expect(w.value).toBe(10n ** 18n);
    const g = prepareDepositToGate(gate, 5n * 10n ** 15n);
    expect(g.to).toBe(DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia);
    expect(g.chain).toBe("baseSepolia");
  });
  it("no prepared transaction carries any key material", () => {
    const all = JSON.stringify([...prepareCommit(gate, params), prepareReclaim(gate, "0x" + "11".repeat(32) as `0x${string}`), prepareDepositToWatch(DEPLOYMENTS.live.lasna.watch, 1n)], (_, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(all).not.toMatch(/private|secret|mnemonic|seed/i);
  });
});

describe("Cleara EIP-712 authorization", () => {
  const signer = privateKeyToAccount(generatePrivateKey());
  const auth = {
    obligationId: clearaObligationKey("sig-test"), settlementId: keccak256(toHex("s")), residualId: keccak256(toHex("r")),
    debtor: getAddress("0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e"), creditor: getAddress("0x2f3c23A2360d136Fb8C06C8133774e54172cd853"),
    assetClassId: keccak256(toHex("USD")), token: DEPLOYMENTS.live.sepolia.clearaMockToken, amount: 340_000n * 10n ** 18n, expiresAt: 1_800_000_000n,
  };
  it("a signature recovers to the signer, and not to anyone else", async () => {
    const sig = await cleara.signAuthorization(signer, ADAPTER, auth);
    expect(await cleara.recoverAuthorizationSigner(ADAPTER, auth, sig)).toBe(signer.address);
    const tampered = { ...auth, amount: auth.amount + 1n };
    expect(await cleara.recoverAuthorizationSigner(ADAPTER, tampered, sig)).not.toBe(signer.address);
  });
  it("the domain is bound to the adapter address and the chain", () => {
    expect(cleara.authorizationDigest(ADAPTER, auth)).not.toBe(cleara.authorizationDigest(DEPLOYMENTS.preExisting.sepolia.clearaSettlementAdapter, auth));
    expect(cleara.authorizationDigest(ADAPTER, auth, 1)).not.toBe(cleara.authorizationDigest(ADAPTER, auth, 11155111));
  });
});

describe("chains and limits", () => {
  it("resolves supported chain ids and rejects others", () => {
    expect(chainKeyForId(84532)).toBe("baseSepolia");
    expect(chainKeyForId(5318007n)).toBe("lasna");
    expect(() => chainKeyForId(1)).toThrow(/Unsupported chain id/);
  });
  it("records the measured Base Sepolia log range and block rate", () => {
    expect(CHAINS.baseSepolia.maxLogRange).toBe(200n);
    expect(CHAINS.baseSepolia.blocksPerSecond).toBe(5);
  });
  it("carries every limit, including the two observed live and the independence caveat", () => {
    const ids = LIMITS.map((l) => l.id);
    for (const id of ["routed-not-settled", "no-absence-detection", "no-delivery-ack", "commit-before-event", "debt-is-silent", "payout-not-origin-amount", "testnet-unaudited", "not-independent"]) {
      expect(ids).toContain(id);
    }
  });
  it("does not claim the Cleara slice is clearing", () => {
    expect(JSON.stringify(Object.keys(cleara))).not.toMatch(/clearing/i);
  });
  it("Talos saga state names line up with the contract enum", () => {
    expect(talos.SAGA_STATE).toEqual(["NON_EXISTENT", "ESCROWED", "DISPATCHED", "CONFIRMED", "UNWINDING", "ROLLED_BACK", "CONTAINED", "RECOVERED"]);
  });
});
