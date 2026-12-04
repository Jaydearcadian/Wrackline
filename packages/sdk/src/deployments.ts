import { getAddress, type Address } from "viem";
import { deepFreeze } from "./internal.js";

const a = (s: string): Address => getAddress(s.toLowerCase());

/**
 * Addresses of the live testnet deployments, redeployed 2026-12-04 after the internal audit (docs/AUDIT.md). Every
 * binding was read back from the chains (deployments/*.env, docs/EVIDENCE.md). All are TESTNET contracts. None has had
 * an independent audit. The pre-audit contracts are in {@link PRE_AUDIT_DEPLOYMENTS}; this SDK's ABIs do not fit them.
 */
export const DEPLOYMENTS = {
  network: "testnet" as const,
  recordedAt: "2026-12-04",
  /**
   * The release stack. Cleara and Talos are the owner's UNMODIFIED code (pinned in origins/vendor/MANIFEST.md), freshly
   * deployed for this buildathon by the same operator who controls Wrackline. They are not independent systems. The
   * origins were not redeployed: the audit fixes are all in Wrackline's own contracts.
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
      gate: a("0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07"),
    },
    lasna: {
      watch: a("0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2"),
    },
  },
  /**
   * Cross-chain circuit breaker, decision-triggered. A guardian trips a scope on Sepolia; the watch on Lasna freezes it
   * on Base Sepolia. The vault is a demo `Guardable` target. Unfreeze delay 600 s.
   */
  breaker: {
    sepolia: { controller: a("0xC8AAeb9Fb411F97B4002B3145340Ba1fD1A3c0Ee") },
    lasna: { watch: a("0x8de9729922bfd84A594CEb6f711e5B8b22053D43") },
    baseSepolia: { receiver: a("0xC1AbEF8861d0c7F1d2Beb14FB6d5faCC674a8799"), vault: a("0x5f5318f9957962A4B9e9bFaa9E1040CcE24CE757") },
    scope: "0x6206d45f95ee719ca25e78c05b4b767a25b3e8f069502e3fca2a1663248f9f40" as const,
  },
  /**
   * Breaker with automatic detection. A `Withdrawal` over the per-event cap (1,000,000 units) on Sepolia trips the
   * detector on Lasna, which freezes the scope on Base Sepolia. The demo MetricEmitter is owner-only (audit C-09).
   */
  detection: {
    sepolia: { metricEmitter: a("0xDf3A3Fe263Cd8Fa42c556C388a0AE8Bef390ee6D") },
    lasna: { watch: a("0x616e693b880B3b6Ae171E5D14daAcF7bf91fB145") },
    baseSepolia: { receiver: a("0xE54B7edcb36bB2FB0913986659d1ee899740DF2B"), vault: a("0x797D12D1B14050a064451Ff784B2c1cFa713608e") },
    scope: "0xefd9ed71c42b3bbfb46fe72344016fde398a6347a845dbb1824bb9e0a6a41c50" as const,
  },
  /**
   * Reactive multilateral clearing. Ledger and settlement vault on Base Sepolia (bound once with `bindVault`), engine on
   * Lasna. Single token: Talos' 6-decimal test USDC. Debtors deposit before registering; the amount is locked.
   */
  clearing: {
    baseSepolia: { ledger: a("0xF004A89c3a83C8d2Ced51f7e1A0e08BE8641A689"), vault: a("0x32FE7aCF97Ee5F1cA9E27eb680FfDfA57cBFFfdb") },
    lasna: { engine: a("0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482") },
    /** First Base Sepolia block with the ledger's code. No obligation log can be older, so log reads stop here. */
    ledgerDeployedAtBlock: 67_411_278n,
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

/**
 * The contracts used for the first live runs (2026-12-03, Runs 1, 2, D to I in docs/EVIDENCE.md), before the internal
 * audit. Kept so that evidence stays checkable on an explorer. **Do not use them with this SDK**: their ABIs differ
 * (for example the gate paid inside the callback, and the settlement vault had shortfalls), and they carry the bugs
 * listed in docs/AUDIT.md.
 */
export const PRE_AUDIT_DEPLOYMENTS = deepFreeze({
  recordedAt: "2026-12-03",
  live: { baseSepolia: { gate: a("0xab242cDf96b5826A495fD648c03e66713F265D92") }, lasna: { watch: a("0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271") } },
  failureDemo: { baseSepolia: { gate: a("0x0119A8A24870Ce3C671233dC347458B10325340C") }, lasna: { watch: a("0xab242cDf96b5826A495fD648c03e66713F265D92") } },
  breaker: {
    sepolia: { controller: a("0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482") },
    lasna: { watch: a("0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77") },
    baseSepolia: { receiver: a("0x39Cb6DAc813D5393B7e8Faeda07802Bd228f2b6D"), vault: a("0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8") },
  },
  detection: {
    sepolia: { metricEmitter: a("0xa321D59bFd7Df9664b1b196F6f39498130Fc888a") },
    lasna: { watch: a("0x0197f535f1B2d03243e01F081D0C796223ad62Ee") },
    baseSepolia: { receiver: a("0x938572Fac88015EE5C3752D464D5355D12a871cD"), vault: a("0x116e9c780f25e59e2548778201e3551450aBe5B8") },
  },
  clearing: {
    baseSepolia: { ledger: a("0x3fE7a43Da7FD805f42fad4Ad47B38eF9DDC643D5"), vault: a("0x7AE9D6887681B9187bC41627187306d65D62b40d") },
    lasna: { engine: a("0xa2509cd51B69da47837DfeF553231A3033efcB3B") },
  },
} as const);
