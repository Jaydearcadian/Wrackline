import { getAddress, type Address } from "viem";
import { deepFreeze } from "./internal.js";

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
  /**
   * Cross-chain circuit breaker, decision-triggered (docs/EVIDENCE.md Run G). A guardian trips a scope on Sepolia; the
   * watch on Lasna freezes it on Base Sepolia. The vault is a demo `Guardable` target.
   */
  breaker: {
    sepolia: { controller: a("0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482") },
    lasna: { watch: a("0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77") },
    baseSepolia: { receiver: a("0x39Cb6DAc813D5393B7e8Faeda07802Bd228f2b6D"), vault: a("0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8") },
    scope: "0xd6df59bafe95019fc9f1fc698877c99309263c072d0b00b8e11cdecaefcb65ae" as const,
  },
  /**
   * Breaker with automatic detection (docs/EVIDENCE.md Run H). A `Withdrawal` over the per-event cap on Sepolia trips the
   * detector on Lasna, which freezes the scope on Base Sepolia. Left frozen and latched after the live run.
   */
  detection: {
    sepolia: { metricEmitter: a("0xa321D59bFd7Df9664b1b196F6f39498130Fc888a") },
    lasna: { watch: a("0x0197f535f1B2d03243e01F081D0C796223ad62Ee") },
    baseSepolia: { receiver: a("0x938572Fac88015EE5C3752D464D5355D12a871cD"), vault: a("0x116e9c780f25e59e2548778201e3551450aBe5B8") },
    scope: "0xefd9ed71c42b3bbfb46fe72344016fde398a6347a845dbb1824bb9e0a6a41c50" as const,
  },
  /**
   * Reactive multilateral clearing (docs/EVIDENCE.md Run I). Ledger and settlement vault on Base Sepolia, engine on
   * Lasna. Single token: Talos' 6-decimal test USDC.
   */
  clearing: {
    baseSepolia: { ledger: a("0x3fE7a43Da7FD805f42fad4Ad47B38eF9DDC643D5"), vault: a("0x7AE9D6887681B9187bC41627187306d65D62b40d") },
    lasna: { engine: a("0xa2509cd51B69da47837DfeF553231A3033efcB3B") },
    /** First Base Sepolia block with the ledger's code. No obligation log can be older, so log reads stop here. */
    ledgerDeployedAtBlock: 67_177_238n,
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

// Frozen: the relay policy is built from these addresses, so nothing in the same process may change them at runtime.
deepFreeze(DEPLOYMENTS);

/** The exact type of the recorded deployment. For your own deployment use the wider `Deployment` type. */
export type Deployments = typeof DEPLOYMENTS;

/** Selector of the callback proxy's delivery entry point, `deliverCallback(uint8,bytes)`. Observed on live deliveries. */
export const DELIVER_CALLBACK_SELECTOR = "0x8d1f0fa1" as const;
