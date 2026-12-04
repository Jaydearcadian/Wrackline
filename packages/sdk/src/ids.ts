import { encodeAbiParameters, isAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { WracklineError } from "./errors.js";
import { topic0AsUint } from "./internal.js";

/**
 * `keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key))`, identical to
 * `WracklineGate.keyIdOf`. Every commitment and every proof for the same origin key share this id: it is what `release`
 * matches, and what the gate's `Proven` event indexes as `keyId`.
 */
export function keyIdOf(originChainId: bigint | number, originContract: Address, key: Hex): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "bytes32" }],
      [BigInt(originChainId), originContract, key],
    ),
  );
}

/**
 * `keccak256(abi.encode(uint256 originChainId, address originContract, bytes32 key, address sponsor, uint256 requiredTopic0))`,
 * identical to `WracklineGate.commitmentIdOf`. `sponsor` is the account that sends `commit` (its `msg.sender`), so two
 * sponsors committing to the same key get different ids. `requiredTopic0` is 0 for "any watched event for the key", or
 * the one origin event signature that may release it (for example `TOPICS.talosSagaRecovered`).
 *
 * The gate before the 2026-12 audit fixes derived the id from (originChainId, originContract, key) only. Ids of
 * commitments on those older gates do not match this function.
 *
 * @throws {@link WracklineError} `INVALID_ARGUMENT` if `sponsor` is missing or not an address, or `requiredTopic0` is malformed.
 */
export function commitmentIdOf(originChainId: bigint | number, originContract: Address, key: Hex, sponsor: Address, requiredTopic0: bigint | Hex = 0n): Hex {
  if (typeof sponsor !== "string" || !isAddress(sponsor, { strict: false })) {
    throw new WracklineError("INVALID_ARGUMENT", "commitmentIdOf needs the sponsor: the address that sends commit. Commitment ids are bound to their sponsor.");
  }
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "bytes32" }, { type: "address" }, { type: "uint256" }],
      [BigInt(originChainId), originContract, key, sponsor, topic0AsUint(requiredTopic0)],
    ),
  );
}

/**
 * `keccak256(abi.encode(originChainId, originContract, txHash, logIndex))`, identical to `WracklineGate.eventIdOf`.
 * The tx hash is taken as a uint256, as Reactive delivers it.
 */
export function eventIdOf(originChainId: bigint | number, originContract: Address, txHash: Hex, logIndex: bigint | number): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }],
      [BigInt(originChainId), originContract, BigInt(txHash), BigInt(logIndex)],
    ),
  );
}

/** The key convention used by `origins/origins.sh`: a Cleara obligationId derived from a human label. */
export function clearaObligationKey(label: string): Hex {
  return keccak256(toHex(`wrackline-cleara-${label}`));
}

/** The key convention used by `origins/origins.sh`: a Talos sagaId derived from a human label. */
export function talosSagaKey(label: string): Hex {
  return keccak256(toHex(`wrackline-talos-${label}`));
}
