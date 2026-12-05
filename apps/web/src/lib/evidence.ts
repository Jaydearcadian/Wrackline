import type { ChainKey } from "@wrackline/sdk";

/**
 * The recorded post-audit runs, copied from docs/EVIDENCE.md ("Post-audit redeployment and runs", 2026-12-04).
 * test/evidence.test.ts checks every hash here appears in that file, so this list cannot drift from the record.
 */
export interface RecordedRun {
  id: string;
  title: string;
  use: "release" | "freeze" | "net";
  legs: { label: string; chain: ChainKey; tx: string }[];
}

export const RUNS: RecordedRun[] = [
  {
    id: "1b", title: "A real Cleara settlement, its proof, then the release through the API", use: "release",
    legs: [
      { label: "commit", chain: "baseSepolia", tx: "0xdaefddcf0185fc6f08a9322ce97a0863ee50fe3b901bf4ebf63887e97209d173" },
      { label: "Cleara executeSettlement", chain: "sepolia", tx: "0x2cb25e1b6d6a847d860c42d4eae4e0995beb713aca94e755007f0849289f1998" },
      { label: "reactive tx", chain: "lasna", tx: "0x0b30e69db0651fb1300209a3b486de157e688d07957cdb285f552b41e530cb0f" },
      { label: "callback (Proven)", chain: "baseSepolia", tx: "0xd487359920b4f0602f68f921ba2f1090037cece15a99faa3cd13c61f645813fb" },
      { label: "release (Wracklined)", chain: "baseSepolia", tx: "0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9" },
    ],
  },
  {
    id: "2b", title: "A real Talos recovery, with outcome-specific commitments", use: "release",
    legs: [
      { label: "commit, recovered only", chain: "baseSepolia", tx: "0x4aefddcb5c6e0e6708853e536a1cf58c423aa82890c8dde320fae5562f4902a6" },
      { label: "Talos SagaRecovered", chain: "baseSepolia", tx: "0xb6fee351b80e0cf660eae1298f0316e881977a6e0097551d7460220a6fec2853" },
      { label: "reactive tx", chain: "lasna", tx: "0xf890958f283e033a3de64e6bd932623510a3bf567a280e3988f94e2855ac3be3" },
      { label: "callback (Proven)", chain: "baseSepolia", tx: "0xffda8ee055aaeb2496b61ad12c8c98e9cbdd3a2694c838f57d923d5b6eee36b8" },
      { label: "release", chain: "baseSepolia", tx: "0xc9515bf02c046dd86e9c924b58c15664dc1ed6c7c4c03b47af2c6d7699d574be" },
      { label: "rolled-back-only commitment reclaimed", chain: "baseSepolia", tx: "0xf5f5bb627e71a18c8147f5b239da2640d8e83ccdfef65123e81a2975c0fb41b4" },
    ],
  },
  {
    id: "Db", title: "Reclaim when no event comes", use: "release",
    legs: [
      { label: "commit", chain: "baseSepolia", tx: "0x14930dac8b3c83a0c50c1020396c385cb231c6f2bd58a804f65a27a223970bc3" },
      { label: "reclaim after 660 s", chain: "baseSepolia", tx: "0x2b34e26108eced1faba853066e2b11fc6855beb230f3aa15655e1f450f4afa96" },
    ],
  },
  {
    id: "Gb", title: "A guardian's decision freezes a vault on another chain, then a timelocked unfreeze", use: "freeze",
    legs: [
      { label: "trip on Sepolia", chain: "sepolia", tx: "0x9d235eb858d8649d70123d7787556cb64408958d9f1e5fe73cfd01ec7ac58d2f" },
      { label: "BreakerWatch reacts", chain: "lasna", tx: "0xc62ad5ef6b516c4271de6ae79b74d05dd431fde0923cd15bb726e2bcc15aca54" },
      { label: "freeze callback", chain: "baseSepolia", tx: "0xa8ae3643e45bbed3bea53a168d7c7046082709f57bfd96cdf7eddf5728ef9481" },
      { label: "executeUnfreeze", chain: "baseSepolia", tx: "0x54a92bb318a24b048f3e50b0189ae7e34193a3c396de7d6115d0e6504db312f3" },
    ],
  },
  {
    id: "Hb", title: "Automatic detection freezes a vault with no human decision", use: "freeze",
    legs: [
      { label: "emitWithdrawal over the cap", chain: "sepolia", tx: "0xbfcf17a824e73c5da21dfc41f6be122d2b280e90f983a3db21cf61cb7e252d4f" },
      { label: "DetectionWatch trips", chain: "lasna", tx: "0x25bbadffc70549d3329d4747e09e9993bd1dcfa71bbd57381217c2a516e73203" },
      { label: "freeze callback", chain: "baseSepolia", tx: "0xf4972cebb1ee0cc82d386ea99d043a5433829f0f189841f7a60b3f17cf19dd3d" },
    ],
  },
  {
    id: "Ib", title: "Clearing with collateral locked at registration: 240 owed, 40 moved", use: "net",
    legs: [
      { label: "requestClearing (closes epoch 0)", chain: "baseSepolia", tx: "0x5203aba8cc2f1a049e178c0971cbefda76e5b8812e12e0f1cf409cace51bde6f" },
      { label: "engine nets on Lasna", chain: "lasna", tx: "0xeb33da5bb1a178b437e1285c27c9daaa9d4f193decb32f6616df9463d3a12146" },
      { label: "settlement callback", chain: "baseSepolia", tx: "0x4336bf0215c3995f2e7acc56b9e567b01555ca26fc1b0e6289c1eb4fca451355" },
    ],
  },
];
