import type { ChainKey } from "@wrackline/sdk";

/**
 * The recorded runs on the current contracts (release stack v2, the breakers, clearing and the playground), copied from
 * docs/EVIDENCE.md. test/evidence.test.ts checks every hash here appears in that file, so this list cannot drift from
 * the record.
 */
export interface RecordedRun {
  id: string;
  title: string;
  use: "release" | "freeze" | "net";
  legs: { label: string; chain: ChainKey; tx: string }[];
}

export const RUNS: RecordedRun[] = [
  {
    id: "settle-n7", title: "A bill settled on Ethereum Sepolia released a payout on Base Sepolia", use: "release",
    legs: [
      { label: "SettlementExecuted", chain: "sepolia", tx: "0x1a3d168904aa212b72ea8a1399de280b73dd93a209a731266b3fd0c886328bcb" },
      { label: "reactive tx", chain: "lasna", tx: "0x767dda8f8865f231497f426e0c1f5f19be4dbfeba53411ba7bfdf851c336728e" },
      { label: "callback (Proven), 2 s after the origin block", chain: "baseSepolia", tx: "0x6cc19cacf37cd30d202b77571f3072078dfea7187c8cfda4a26dd40e2ddbadb5" },
      { label: "release (Wracklined)", chain: "baseSepolia", tx: "0xc5cd3d06624db381d4411a4023403f2486d9b12f12b9ee6940c679c2040bdc55" },
    ],
  },
  {
    id: "fake-settlement-f1", title: "A fake settlement (a junk token, paid to another account) was proven and still refused", use: "release",
    legs: [
      { label: "commit", chain: "baseSepolia", tx: "0x9f56ddf09fd8e47ace51809be85e6483a3085fe361773e557002bab6556d13c7" },
      { label: "fake settlement", chain: "sepolia", tx: "0x50f8e492118cb487b6f8b6f207106d921d0be005d531dbe54a33038c57badc90" },
      { label: "release with it: reverted WrongKey", chain: "baseSepolia", tx: "0xbf9dc1464b0f2736fde6bc779d4da47891a2ea806daf3925ac05be597cd4dddc" },
      { label: "the real settlement", chain: "sepolia", tx: "0x806bfb3eed350112d6c127d286dac4fdd5bdbf13282b9c757fb1afef222eebdd" },
      { label: "release", chain: "baseSepolia", tx: "0x3730fc7dadf3ba3a58d7474923c33578d492439844ae89aa0b5451e6cc3582f1" },
    ],
  },
  {
    id: "saga-s6-recovered", title: "A job recovered on Base Sepolia released only the recovery payout", use: "release",
    legs: [
      { label: "SagaRecovered", chain: "baseSepolia", tx: "0x9f659c56bc850cd008dd4ee2deccf15e30697835318d934b7b98d50d125e002b" },
      { label: "reactive tx", chain: "lasna", tx: "0x0bab2a34fa18e0dbccf64b65f3476f7c178452b76fabf74b33ae5103be4a9c9f" },
      { label: "callback (Proven), 1 s after the origin block", chain: "baseSepolia", tx: "0x76457d2148235d5aa90c1cccd92ff6bb76bb96581b173616a0a26acba52a3435" },
      { label: "release", chain: "baseSepolia", tx: "0xf9090f91ef4f6304b4157ad8791a637263ea873d24bdd5dbfab730c4604d29c5" },
      { label: "the rolled-back-only payout: reverted WrongOutcome", chain: "baseSepolia", tx: "0x8f027c48d5d3eb1712b47899392742152431b7877752f80848d58595f96022f6" },
    ],
  },
  {
    id: "breaker-b2", title: "A guardian's decision froze a vault on another chain, then a timelocked unfreeze", use: "freeze",
    legs: [
      { label: "trip on Sepolia", chain: "sepolia", tx: "0x14100430b1f99ae6e38e4452a381cd9f6acaa3d1a3729f58c4e02d6d34959d79" },
      { label: "freeze callback, 2 s later", chain: "baseSepolia", tx: "0xec214bc59c7a0b84aca84bf100cd18c3c0a1e689c50a95b207280db0c741e2bd" },
      { label: "withdraw while frozen: reverted Frozen", chain: "baseSepolia", tx: "0x328f1cecd5208b2fdac7748d33cb27ff04ac65d690be17edee5ad159a85406c0" },
      { label: "executeUnfreeze after the timelock", chain: "baseSepolia", tx: "0x0ba057d09f2a3d821fe4057454436a59c86e71aaf9203d655d9ad9815f47fc24" },
    ],
  },
  {
    id: "detection-d2", title: "A detector froze a vault with no human decision; a metric under its cap froze nothing", use: "freeze",
    legs: [
      { label: "metric under the cap (control)", chain: "sepolia", tx: "0x3eacfa0c6a1e7dd9d7641bc36f3d7b6649cfff20a5520319dbab5d89a2f24647" },
      { label: "metric over the cap", chain: "sepolia", tx: "0xb3b32fca61586e705134c0d0875c788f2236242184eb70eba610f50f8b0dcdb5" },
      { label: "DetectionWatch trips", chain: "lasna", tx: "0x7634b9ab729b4c0e7ab7302648876a10d1918ad3c701728d7c7f40e7ec5e069f" },
      { label: "freeze callback", chain: "baseSepolia", tx: "0xb65107ee6b0e27d38b144d6463d0afc984e3a7be0d5ee6c40f1b27e2802e25eb" },
    ],
  },
  {
    id: "playground-p1", title: "A visitor tripped the public playground breaker and lifted it again", use: "freeze",
    legs: [
      { label: "trip on Sepolia", chain: "sepolia", tx: "0x53c80dc432b23a6d191aad15301f901f70f1ff19d371a981db2282655debda00" },
      { label: "freeze callback, 1 s later", chain: "baseSepolia", tx: "0x9199414917930d959096f51a986dbc003ee60bd5fe4d3c14b94ca6fbe8e7ac9f" },
      { label: "executeUnfreeze by the visitor", chain: "baseSepolia", tx: "0xe1d22b0147598b2f46700a2742f5368478e70ddd50d0c9df472021c043f525f8" },
    ],
  },
  {
    id: "clearing-e0", title: "Clearing with collateral locked at registration: 240 owed, 40 moved", use: "net",
    legs: [
      { label: "requestClearing (closes epoch 0)", chain: "baseSepolia", tx: "0x9b9d99160ba91e4e071c98285b2df2d9ae16b7949f998e6bc9a515a6ce790773" },
      { label: "settlement callback", chain: "baseSepolia", tx: "0x6f0b0b525985546f0cfcb1147fcaeda7dcf560984bf800ad0cd82d139e76eab1" },
    ],
  },
];
