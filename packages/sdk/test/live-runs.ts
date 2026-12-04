/**
 * Runs on the CURRENT deployments (`DEPLOYMENTS`), for the live tests (WRACKLINE_LIVE=1) of the SDK, the MCP server, the
 * API and the web app. Every Wrackline contract was redeployed after the 2026-12 audit fixes, so the runs recorded in
 * docs/EVIDENCE.md (Runs 1 to I) are on retired contracts and are NOT listed here.
 *
 * After the redeploy, record one run of each kind here (the hashes come from docs/RUNBOOK.md and script/evidence.sh).
 * A live test that needs a run skips itself, saying which entry is missing, until it is filled in. Live tests that only
 * need the deployment (bindings, funding, diagnosis) run against `DEPLOYMENTS` as soon as its addresses are updated.
 */
import type { Address, Hex } from "viem";

/** One end-to-end release run: four transactions and the commitment it released. */
export interface LiveReleaseRun {
  /** Origin chain of the event. */
  originChain: "sepolia" | "baseSepolia";
  /** The origin key's label as origins/origins.sh derives it (clearaObligationKey / talosSagaKey). */
  label: string;
  originTx: Hex;
  /** The watch's react() on Lasna. */
  reactiveTx: Hex;
  /** The callback delivery on Base Sepolia: carries `Proven`. */
  callbackTx: Hex;
  /** The release on Base Sepolia: carries `Wracklined`. */
  releaseTx: Hex;
  /** The account that sent `commit`. */
  sponsor: Address;
  /** `requiredTopic0` the commitment was made with (0n = any outcome). */
  requiredTopic0: bigint;
  beneficiary: Address;
  /** Payout in token base units. */
  amount: bigint;
  /** Block range containing the release (for findWracklined), and containing the callback (for findProof). */
  fromBlock: bigint;
  toBlock: bigint;
}

/** A cleared clearing epoch on the current ledger: obligations amounts in seq order, and what netting moved. */
export interface LiveClearingEpoch {
  epoch: bigint;
  amounts: bigint[];
  moved: bigint;
  /** Block range of the registrations (from the ledger's deployment block). */
  fromBlock: bigint;
  toBlock: bigint;
}

/** Fill after the redeploy. See the file comment. */
export const LIVE_RUNS: {
  /** A run with the real Cleara origin (Sepolia). */
  cleara?: LiveReleaseRun;
  /** A run with the real Talos origin (Base Sepolia). */
  talos?: LiveReleaseRun;
  /** A reclaimed commitment on the live gate: label, sponsor and requiredTopic0. */
  reclaimed?: { label: string; sponsor: Address; requiredTopic0: bigint };
  /** A cleared epoch on the clearing ledger. */
  clearingEpoch?: LiveClearingEpoch;
  /** The detection demo's freeze: the metric tx that tripped it, if the detector has tripped since the redeploy. */
  detectionTripTx?: Hex;
} = {
  // Recorded 2026-12-04 on the post-audit deployments (docs/EVIDENCE.md, "Post-audit redeployment and runs").
  cleara: {
    originChain: "sepolia", label: "audit-1",
    originTx: "0x2cb25e1b6d6a847d860c42d4eae4e0995beb713aca94e755007f0849289f1998",
    reactiveTx: "0x0b30e69db0651fb1300209a3b486de157e688d07957cdb285f552b41e530cb0f",
    callbackTx: "0xd487359920b4f0602f68f921ba2f1090037cece15a99faa3cd13c61f645813fb",
    releaseTx: "0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9",
    sponsor: "0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e", requiredTopic0: 0n,
    beneficiary: "0x1d771Ec828755949f4D3701647667F1F17051239", amount: 1_500_000n,
    fromBlock: 67_418_000n, toBlock: 67_422_340n,
  },
  talos: {
    originChain: "baseSepolia", label: "audit-2",
    originTx: "0xb6fee351b80e0cf660eae1298f0316e881977a6e0097551d7460220a6fec2853",
    reactiveTx: "0xf890958f283e033a3de64e6bd932623510a3bf567a280e3988f94e2855ac3be3",
    callbackTx: "0xffda8ee055aaeb2496b61ad12c8c98e9cbdd3a2694c838f57d923d5b6eee36b8",
    releaseTx: "0xc9515bf02c046dd86e9c924b58c15664dc1ed6c7c4c03b47af2c6d7699d574be",
    sponsor: "0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e",
    // keccak256("SagaRecovered(bytes32,address,uint256,string)"): this commitment pays only on recovery.
    requiredTopic0: 0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0n,
    beneficiary: "0x1d771Ec828755949f4D3701647667F1F17051239", amount: 1_000_000n,
    fromBlock: 67_418_160n, toBlock: 67_418_520n,
  },
  reclaimed: { label: "audit-reclaim", sponsor: "0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e", requiredTopic0: 0n },
  clearingEpoch: { epoch: 0n, amounts: [100_000_000n, 80_000_000n, 60_000_000n], moved: 40_000_000n, fromBlock: 67_411_278n, toBlock: 67_418_760n },
  detectionTripTx: "0xbfcf17a824e73c5da21dfc41f6be122d2b280e90f983a3db21cf61cb7e252d4f",
};

/** The live-test message for a missing run. */
export const missingRun = (name: keyof typeof LIVE_RUNS) =>
  `no ${name} run recorded for the current deployments: fill LIVE_RUNS.${name} in packages/sdk/test/live-runs.ts after the redeploy`;
