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
  // Recorded 2026-12-05 on the native deployments (docs/EVIDENCE.md; deployments/campaign.jsonl has every run).
  settlement: {
    originChain: "sepolia", label: "n1",
    originTx: "0xd3fa5341edc6487b556b748073c578f3fffa425003ed176c3c234f42deb5622d",
    reactiveTx: "0xcf67a3b43a51fc1a4727b5043d8a28cc196fe58f02100f54820e974ac61a0ffc",
    callbackTx: "0x7d1e09da0b69332fbd826a1753ebc90dbfd13ae84c9b61bd051185e8fdf209c6",
    releaseTx: "0x99fa93176eba204254cc86449c95738c7f433614ab47cb873d28a93f920ccfa0",
    sponsor: "0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e", requiredTopic0: 0n,
    beneficiary: "0x1d771Ec828755949f4D3701647667F1F17051239", amount: 1_000_000n,
    fromBlock: 67682997n, toBlock: 67683189n,
  },
  saga: {
    originChain: "baseSepolia", label: "s1",
    originTx: "0xe1e1e36ab85ee2b0618339c9892e24925507880e09409a1f80ab49c9ee9d6614",
    reactiveTx: "0x1a5743d3aa17fab02c3a2608e6773b25948b169ee23c9161cb23ddfc487fb135",
    callbackTx: "0x16d797e173fac772491ffabf335b16c571ff48d0fcf66cd0d4cf4e52f4647fcc",
    releaseTx: "0x2ad2a301fbe1b186f7ddd7b3c85e86cbd659ffc513bd8281d9f74b87cec8d8de",
    sponsor: "0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e", requiredTopic0: 0x0f94649b9b4367096beb79b587e2a042b7a0497d63d0a4d0abf04b483b9e04a0n,
    beneficiary: "0x1d771Ec828755949f4D3701647667F1F17051239", amount: 1_000_000n,
    fromBlock: 67683720n, toBlock: 67683843n,
  },
};

/** The live-test message for a missing run. */
export const missingRun = (name: keyof typeof LIVE_RUNS) =>
  `no ${name} run recorded for the current deployments: fill LIVE_RUNS.${name} in packages/sdk/test/live-runs.ts after the redeploy`;
