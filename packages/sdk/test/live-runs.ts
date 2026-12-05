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
  /** The label the origin key was derived from, with the sponsor as debtor or agent (obligationIdOf / sagaIdOf). */
  label: string;
  /** For a settlement: the creditor the debtor paid (the obligation id binds it, with the Sepolia TestUSD). */
  creditor?: Address;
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
  /** A run with the SettlementDesk origin (Sepolia). */
  settlement?: LiveReleaseRun;
  /** A run with the SagaDesk origin (Base Sepolia). */
  saga?: LiveReleaseRun;
  /** A reclaimed commitment on the live gate: label, sponsor and requiredTopic0. */
  reclaimed?: { label: string; sponsor: Address; requiredTopic0: bigint };
  /** A cleared epoch on the clearing ledger. */
  clearingEpoch?: LiveClearingEpoch;
  /** The detection demo's freeze: the metric tx that tripped it, if the detector has tripped since the redeploy. */
  detectionTripTx?: Hex;
} = {
  // Recorded 2026-12-05 on release stack v2 (after audit O-01; docs/EVIDENCE.md; deployments/campaign.jsonl).
  settlement: {
    originChain: "sepolia", label: "n7", creditor: "0x2f3c23A2360d136Fb8C06C8133774e54172cd853",
    originTx: "0x1a3d168904aa212b72ea8a1399de280b73dd93a209a731266b3fd0c886328bcb",
    reactiveTx: "0x767dda8f8865f231497f426e0c1f5f19be4dbfeba53411ba7bfdf851c336728e",
    callbackTx: "0x6cc19cacf37cd30d202b77571f3072078dfea7187c8cfda4a26dd40e2ddbadb5",
    releaseTx: "0xc5cd3d06624db381d4411a4023403f2486d9b12f12b9ee6940c679c2040bdc55",
    sponsor: "0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e", requiredTopic0: 0n,
    beneficiary: "0x1d771Ec828755949f4D3701647667F1F17051239", amount: 1_000_000n,
    fromBlock: 67731141n, toBlock: 67731354n,
  },
  saga: {
    originChain: "baseSepolia", label: "s6",
    originTx: "0x9f659c56bc850cd008dd4ee2deccf15e30697835318d934b7b98d50d125e002b",
    reactiveTx: "0x0bab2a34fa18e0dbccf64b65f3476f7c178452b76fabf74b33ae5103be4a9c9f",
    callbackTx: "0x76457d2148235d5aa90c1cccd92ff6bb76bb96581b173616a0a26acba52a3435",
    releaseTx: "0xf9090f91ef4f6304b4157ad8791a637263ea873d24bdd5dbfab730c4604d29c5",
    sponsor: "0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e", requiredTopic0: 0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0n,
    beneficiary: "0x1d771Ec828755949f4D3701647667F1F17051239", amount: 1_000_000n,
    fromBlock: 67731415n, toBlock: 67731456n,
  },
};

/** The live-test message for a missing run. */
export const missingRun = (name: keyof typeof LIVE_RUNS) =>
  `no ${name} run recorded for the current deployments: fill LIVE_RUNS.${name} in packages/sdk/test/live-runs.ts after the redeploy`;
