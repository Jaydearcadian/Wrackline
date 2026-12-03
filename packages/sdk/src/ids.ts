import { encodeAbiParameters, keccak256, toHex, type Address, type Hex } from "viem";

/** `keccak256(abi.encode(originChainId, originContract, key))`, identical to `WracklineGate.commitmentIdOf`. */
export function commitmentIdOf(originChainId: bigint | number, originContract: Address, key: Hex): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "bytes32" }],
      [BigInt(originChainId), originContract, key],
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
