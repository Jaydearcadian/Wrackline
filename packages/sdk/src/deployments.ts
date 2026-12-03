import { getAddress, type Address } from "viem";

const a = (s: string): Address => getAddress(s.toLowerCase());

/**
 * Addresses of the live testnet deployments, recorded 2026-12-03. Everything here was read back from the chains
 * (see docs/EVIDENCE.md). All are TESTNET contracts. None is audited.
 */
export const DEPLOYMENTS = {
  network: "testnet" as const,
  recordedAt: "2026-12-03",
  /**
   * The live run. Cleara and Talos are the owner's UNMODIFIED code (pinned in origins/vendor/MANIFEST.md), freshly
   * deployed for this buildathon by the same operator who controls Wrackline. They are not independent systems.
   */
  live: {
    independent: false as const,
    sepolia: {
      clearaMockToken: a("0x705c29c04322C65a3F3DB742abf85d3288136b94"), // 18 decimals
      clearaSettlementAdapter: a("0x52Ee91dF05783B31d5a12a8636C350499FAb4316"),
    },
    baseSepolia: {
      talosTestUsdc: a("0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271"), // 6 decimals, open mint, also the payout token
      talosSagaVault: a("0x3E371D82d91c9919A41d3e371eDF711acF207EFe"),
      gate: a("0xab242cDf96b5826A495fD648c03e66713F265D92"),
    },
    lasna: {
      watch: a("0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271"),
    },
  },
  /**
   * The failure demonstration stack: a watch deliberately deployed with no REACT, with its own gate and a 60-second
   * minimum reclaim delay. It has since been funded. See docs/EVIDENCE.md Run E.
   */
  failureDemo: {
    baseSepolia: { gate: a("0x0119A8A24870Ce3C671233dC347458B10325340C") },
    lasna: { watch: a("0xab242cDf96b5826A495fD648c03e66713F265D92") },
  },
  /** Earlier deployments found on-chain. Their operator keys are not held here, so they cannot be driven. */
  preExisting: {
    sepolia: { clearaSettlementAdapter: a("0xD9cCCdDdFAf34b6F16dB33b934a03554813A7f6e") },
    baseSepolia: { talosSagaVault: a("0xF161e01Ff698b0ACF5A0471E0b058dF047E46294"), talosTestUsdc: a("0x6a6097Ef738C67373310Cc3EEBd867B9423750a3") },
  },
  infrastructure: {
    /** Reactive system contract. Same address on Reactive Mainnet (1597) and Lasna (5318007). */
    system: a("0x8888888888888888888888888888888888888888"),
    callbackProxy: {
      baseSepolia: a("0x476F44b11F5C942c58f4c8E3d0300E5710743585"),
      sepolia: a("0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4"),
    },
    /** Send Sepolia ETH here to receive REACT on Lasna at the same address. Max 5 ETH per transaction. */
    reactFaucetSepolia: a("0x9b9BB25f1A81078C544C829c5EB7822d747Cf434"),
  },
  /** The callback gas limit the watch requests. At least 100,000 or the network ignores the request. */
  callbackGasLimit: 400_000,
} as const;

export type Deployments = typeof DEPLOYMENTS;

/** Selector of the callback proxy's delivery entry point, `deliverCallback(uint8,bytes)`. Observed on live deliveries. */
export const DELIVER_CALLBACK_SELECTOR = "0x8d1f0fa1" as const;
