import { getAddress, type Address } from "viem";
import { deepFreeze } from "./internal.js";

const a = (s: string): Address => getAddress(s.toLowerCase());

/**
 * Addresses of the live testnet deployments, all deployed 2026-12-05 on Wrackline's own origin contracts and TestUSD.
 * Every binding was read back from the chains (deployments/*.env, docs/EVIDENCE.md). All are TESTNET contracts. None
 * has had an independent audit. Earlier deployments are in {@link RETIRED_DEPLOYMENTS}; this SDK's ABIs do not fit them.
 */
export const DEPLOYMENTS = {
  network: "testnet" as const,
  recordedAt: "2026-12-05",
  /**
   * The release stack and its origins. The origins are Wrackline's own contracts (src/origins/): SettlementDesk on
   * Ethereum Sepolia and SagaDesk on Base Sepolia, both settling in TestUSD. One operator deployed and drives them, so
   * runs against them show the pieces working together, not an unrelated party's event releasing a payout.
   *
   * The gate is the AUTO gate (WracklineGateAuto): the callback records the proof and pays the matching commitments in
   * the same transaction, so nobody sends a release. The gate and watch before it are `RETIRED_DEPLOYMENTS.releaseV2`.
   *
   * Release stack v2 (2026-12-05, audit O-01): the SettlementDesk's obligation id binds the debtor, creditor, token and
   * label, so the desk, the watch (which subscribes to it) and the gate (bound to the watch) were redeployed. The
   * SagaDesk and both TestUSD copies are unchanged. v1 is `RETIRED_DEPLOYMENTS.nativeV1`.
   */
  live: {
    independent: false as const,
    sepolia: {
      testUsd: a("0x0b2B5c9879590a7c36bdeA95C51900B4F86840EE"), // TestUSD, 6 decimals: what settlements pay in
      settlementDesk: a("0x2e8Df9faa9Ba703fa63fCF055c53E36105718376"),
    },
    baseSepolia: {
      testUsd: a("0x0CDBe0EAAAfA57EB60Fb3F1a3A5eF82B080bCF38"), // TestUSD, 6 decimals: payouts, vaults, clearing
      sagaDesk: a("0xBBf2367212A3F9AD0E402343EF2394FcA5a468EF"),
      gate: a("0x4336d78a59D69e6C2E0A261c6442409A8422C78d"),
    },
    lasna: {
      watch: a("0xfD20D96F36D6c7E3b1D2cf0d39F446aaB1bFFc50"),
    },
    /** First Base Sepolia block with the gate's code. No gate log can be older. */
    gateDeployedAtBlock: 67901126n,
  },
  /**
   * Cross-chain circuit breaker, decision-triggered. A guardian trips a scope on Sepolia; the watch on Lasna freezes it
   * on Base Sepolia. The vault is a demo `Guardable` target holding TestUSD. Unfreeze delay 600 s.
   */
  breaker: {
    sepolia: { controller: a("0x82011457639FB52Ca248239F01EdAAe3DccF5693") },
    lasna: { watch: a("0xA5548e66c29Bc0A900fbb2EaAe6d18B5124cEdd6") },
    baseSepolia: { receiver: a("0x04584825dccA685a75878D50a8a6E456862d8d01"), vault: a("0xBB546d8626549c93977a046543596835fe311e31") },
    scope: "0x6206d45f95ee719ca25e78c05b4b767a25b3e8f069502e3fca2a1663248f9f40" as const,
  },
  /**
   * The public playground breaker: its own controller, watch, receiver and vault, so a visitor's trips cannot drain the
   * decision breaker. Anyone trips `scope` through the PlaygroundTripper (once per `cooldownSeconds`), and anyone
   * unfreezes it through the PlaygroundGuardian, which holds the receiver's guardian role; the receiver's 600 s timelock
   * still applies. Nothing else can be tripped through it: never GLOBAL, never another scope.
   */
  playground: {
    sepolia: { controller: a("0xdd4C7e050518fE1FBDeb9D70bE0c6eF34b17d8dd"), tripper: a("0x4c377C7fB8dfF1f9a0ADA54eD58C5FF251F6c09A") },
    lasna: { watch: a("0x51C6A7cF0D046834ADa682c0812f7218628f49CE") },
    baseSepolia: { receiver: a("0x5C123A03fa7dA82d642d28788332de85C87e3B2e"), vault: a("0x29Bc6a6943C3b40E24a67d63EC8754FcE6818c15"), guardian: a("0x71BCfe083D0A932B1536d6aeDb418a3533f802c7") },
    scope: "0xe9316dcd04f19078075009aada8af63c0ba77ec38af366039bfa18afe9778a1b" as const,
    cooldownSeconds: 300,
  },
  /**
   * Breaker with automatic detection. A `Withdrawal` over the per-event cap (1,000,000 units) on Sepolia trips the
   * detector on Lasna, which freezes the scope on Base Sepolia. The demo MetricEmitter is owner-only (audit C-09).
   */
  detection: {
    sepolia: { metricEmitter: a("0x4AF51cC98162507c5Af86Cd743027f62A07242Ad") },
    lasna: { watch: a("0xe5327f254394a0BDC40C3E29490387b3549A1Fc4") },
    baseSepolia: { receiver: a("0x8Df786e15ce39a30B82bF032aA028B9D10941D42"), vault: a("0x290f531E4094Df1E888d2dC996dAcabB69DaEb6d") },
    scope: "0xefd9ed71c42b3bbfb46fe72344016fde398a6347a845dbb1824bb9e0a6a41c50" as const,
  },
  /**
   * Reactive multilateral clearing. Ledger and settlement vault on Base Sepolia (bound once with `bindVault`), engine on
   * Lasna. Single token: TestUSD (6 decimals). Debtors deposit before registering; the amount is locked.
   */
  clearing: {
    baseSepolia: { ledger: a("0x1954AFBDAd9e39FE71B5d3E2A8C0fDDAFC8f4A0D"), vault: a("0xB431eA3223aeccd0DDbC8B526EFce2F5A4f2004E") },
    lasna: { engine: a("0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8") },
    /** First Base Sepolia block with the ledger's code. No obligation log can be older, so log reads stop here. */
    ledgerDeployedAtBlock: 67_681_831n,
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
 * Earlier deployments, kept so the evidence of earlier runs stays checkable on an explorer. **Do not use them with this
 * SDK**: their ABIs differ, and they carry the bugs listed in docs/AUDIT.md (`preAudit`) or used earlier origin
 * contracts and token (`postAudit`, 2026-12-04, before Wrackline's own SettlementDesk, SagaDesk and TestUSD), or used the
 * SettlementDesk whose ids did not bind the creditor and token (`nativeV1`, audit O-01).
 */
export const RETIRED_DEPLOYMENTS = deepFreeze({
  /** Release stack v2 (2026-12-05), before the auto gate: the callback only recorded the proof and a separate `release` paid. Its recorded runs (settle-n7, saga-s6, fake-settlement-f1) are in docs/EVIDENCE.md. */
  releaseV2: {
    recordedAt: "2026-12-05",
    live: {
      sepolia: { settlementDesk: a("0x2e8Df9faa9Ba703fa63fCF055c53E36105718376") },
      baseSepolia: { gate: a("0x019456E316cEb84FC733570fA567c34fb2E4d183") },
      lasna: { watch: a("0x1D784B10677e87E3E934a3aa688E86fB536c382d") },
      gateDeployedAtBlock: 67_730_074n,
    },
  },
  /** Release stack v1 on the native origins (2026-12-05), before audit O-01: its desk's ids bind only debtor and label. */
  nativeV1: {
    recordedAt: "2026-12-05",
    live: {
      sepolia: { settlementDesk: a("0x77564e496aA2a2fAD35851D6fb7c9F1160b3b637") },
      baseSepolia: { gate: a("0xFebD2ed534D6180fE77902C3A4DDd23B2AAc7BC5") },
      lasna: { watch: a("0x6E6497DAd942B340807803B5a051812c79116187") },
      gateDeployedAtBlock: 67_680_558n,
    },
  },
  postAudit: {
    recordedAt: "2026-12-04",
    live: { baseSepolia: { gate: a("0x116FaaCe9518EA4e42Fa6fEd50FC238A1a129B07") }, lasna: { watch: a("0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2") } },
    breaker: { sepolia: { controller: a("0xC8AAeb9Fb411F97B4002B3145340Ba1fD1A3c0Ee") }, lasna: { watch: a("0x8de9729922bfd84A594CEb6f711e5B8b22053D43") }, baseSepolia: { receiver: a("0xC1AbEF8861d0c7F1d2Beb14FB6d5faCC674a8799"), vault: a("0x5f5318f9957962A4B9e9bFaa9E1040CcE24CE757") } },
    detection: { sepolia: { metricEmitter: a("0xDf3A3Fe263Cd8Fa42c556C388a0AE8Bef390ee6D") }, lasna: { watch: a("0x616e693b880B3b6Ae171E5D14daAcF7bf91fB145") }, baseSepolia: { receiver: a("0xE54B7edcb36bB2FB0913986659d1ee899740DF2B"), vault: a("0x797D12D1B14050a064451Ff784B2c1cFa713608e") } },
    clearing: { baseSepolia: { ledger: a("0xF004A89c3a83C8d2Ced51f7e1A0e08BE8641A689"), vault: a("0x32FE7aCF97Ee5F1cA9E27eb680FfDfA57cBFFfdb") }, lasna: { engine: a("0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482") } },
  },
  preAudit: {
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
  },
} as const);
