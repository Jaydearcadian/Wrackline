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
} = {};

/** The live-test message for a missing run. */
export const missingRun = (name: keyof typeof LIVE_RUNS) =>
  `no ${name} run recorded for the current deployments: fill LIVE_RUNS.${name} in packages/sdk/test/live-runs.ts after the redeploy`;
