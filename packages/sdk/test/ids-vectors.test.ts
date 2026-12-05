/**
 * The SDK's keyIdOf and commitmentIdOf must equal WracklineGate's. The constants below are pinned in BOTH this file and
 * test/IdVectors.t.sol (which checks them against the compiled gate), so a drift on either side fails a build. They
 * were computed with `cast abi-encode` + `cast keccak`; when `cast` is on PATH the last test recomputes them that way.
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { TOPICS, commitmentIdOf, keyIdOf } from "../src/index.js";

const SETTLEMENT_ORIGIN = getAddress("0x52Ee91dF05783B31d5a12a8636C350499FAb4316");
const SAGA_ORIGIN = getAddress("0x3E371D82d91c9919A41d3e371eDF711acF207EFe");
const SPONSOR = getAddress("0x1d771Ec828755949f4D3701647667F1F17051239");
const SPONSOR_2 = getAddress("0x2E882fD939866A5Af5e4812758778f2f28162340");
const KEY_LIVE_1 = "0xf59c678c3646e107fecd38c235fb812f0af7a2c649240886a0ead498def47248" as const;
const KEY_LIVE_2 = "0xf8e33a0873b80bde955b25966ee24d19e8ab1fc08b19077fc114e80003773e59" as const;

const KEY_VECTORS: [bigint, Address, Hex, Hex][] = [
  [11155111n, SETTLEMENT_ORIGIN, KEY_LIVE_1, "0x5995e5bb3c6a2139da74bf11637deaa5720e6434d0c177b8f57c03812bd0133f"],
  [84532n, SAGA_ORIGIN, KEY_LIVE_2, "0xc13a707c276d0159dd3e8687efe7aac68b32e2da8465872a89ab1d76902cfe11"],
];
const COMMITMENT_VECTORS: [bigint, Address, Hex, Address, bigint, Hex][] = [
  [11155111n, SETTLEMENT_ORIGIN, KEY_LIVE_1, SPONSOR, 0n, "0xa1249ba36648648cc3ea99b2e359d3ddefbe0fcb5e126abad3a3c17977437bde"],
  [11155111n, SETTLEMENT_ORIGIN, KEY_LIVE_1, SPONSOR_2, 0n, "0x4ac36b0338026a74dd371ee6b834fe18b941292e810cf1fb369acf6ddecd7cca"],
  [84532n, SAGA_ORIGIN, KEY_LIVE_2, SPONSOR, BigInt(TOPICS.sagaRecovered), "0x5aee7245a2ba4864aa777eb6fd4f8ea2a1e3954e62c5c695be2ba5995b5b933e"],
  [84532n, SAGA_ORIGIN, KEY_LIVE_2, SPONSOR, BigInt(TOPICS.sagaRolledBack), "0x36e994d0d4f11fce49607d5e01e06865bc9de721f79f7547d2acefc9e0155b92"],
  [84532n, SAGA_ORIGIN, KEY_LIVE_2, SPONSOR, 0n, "0x6b4078e47f789cbf54fd8f4875c8119029f40a9fbe292e66d3bd87b9304dc526"],
];

function castAvailable(): boolean {
  try {
    execFileSync("cast", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
const cast = (...args: string[]) => execFileSync("cast", args, { encoding: "utf8" }).trim();

describe("keyIdOf and commitmentIdOf equal WracklineGate's (fixed vectors, also pinned in test/IdVectors.t.sol)", () => {
  it("keyIdOf", () => {
    for (const [chain, origin, key, want] of KEY_VECTORS) expect(keyIdOf(chain, origin, key)).toBe(want);
  });
  it("commitmentIdOf: sponsor-bound and outcome-bound", () => {
    for (const [chain, origin, key, sponsor, topic, want] of COMMITMENT_VECTORS) expect(commitmentIdOf(chain, origin, key, sponsor, topic)).toBe(want);
    // The topic may be given as the 32-byte hex the TOPICS table holds.
    expect(commitmentIdOf(84532n, SAGA_ORIGIN, KEY_LIVE_2, SPONSOR, TOPICS.sagaRecovered)).toBe(COMMITMENT_VECTORS[2]![5]);
    // Lower-case sponsor spelling is the same address.
    expect(commitmentIdOf(11155111n, SETTLEMENT_ORIGIN, KEY_LIVE_1, SPONSOR.toLowerCase() as Address)).toBe(COMMITMENT_VECTORS[0]![5]);
  });
  it.runIf(castAvailable())("recomputed with cast abi-encode + cast keccak", () => {
    for (const [chain, origin, key, want] of KEY_VECTORS) {
      expect(cast("keccak", cast("abi-encode", "f(uint256,address,bytes32)", String(chain), origin, key))).toBe(want);
    }
    for (const [chain, origin, key, sponsor, topic, want] of COMMITMENT_VECTORS) {
      expect(cast("keccak", cast("abi-encode", "f(uint256,address,bytes32,address,uint256)", String(chain), origin, key, sponsor, String(topic)))).toBe(want);
      expect(commitmentIdOf(chain, origin, key, sponsor, topic)).toBe(want);
    }
  });
});
