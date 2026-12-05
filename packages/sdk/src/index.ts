/**
 * @wrackline/sdk
 *
 * Slices over testnet contracts, plus the shared pieces:
 *   - wrackline  : release. Commit, watch, release, reclaim, diagnose, verify. (Exported flat at the root and as `wrackline`.)
 *   - breaker    : freeze. A decision or a detection on one chain freezes guarded contracts on another.
 *   - clearing   : net. Reactive multilateral clearing: register, close, net, settle only the net.
 *   - settlement : the settlement origin (SettlementDesk, Ethereum Sepolia): settle an obligation, emit SettlementExecuted.
 *   - saga       : the saga origin (SagaDesk, Base Sepolia): open a saga, end it as recovered or rolled back.
 *
 * The SDK never creates a wallet and never reads a private key. Anything that must be signed is returned as an unsigned
 * PreparedTx. To write, sign it yourself and pass the signed bytes to sendSignedTransaction, which broadcasts only
 * transactions that match an allowlist of this stack's contracts and functions. Testnet only. Not audited. See LIMITS.
 *
 * @packageDocumentation
 */
export type { Address, Hex } from "viem";
export * from "./chains.js";
export * from "./clients.js";
export * from "./deployments.js";
export * from "./config.js";
export * from "./events.js";
export * from "./ids.js";
export * from "./limits.js";
export * from "./types.js";
export * from "./prepared.js";
export * from "./errors.js";
export * from "./wrackline.js";
export * from "./evidence.js";
export * from "./relay.js";
export * from "./targets.js";
export * from "./reactive.js";
export * from "./monitor.js";
export * from "./testusd.js";
/** The release slice as a namespace, for symmetry with the others. The same functions are exported at the root. */
export * as wrackline from "./wrackline.js";
/** The saga origin slice (SagaDesk on Base Sepolia). */
export * as saga from "./saga.js";
/** The settlement origin slice (SettlementDesk on Ethereum Sepolia). */
export * as settlement from "./settlement.js";
/** The cross-chain circuit-breaker slice. */
export * as breaker from "./breaker.js";
/** The reactive multilateral clearing slice. */
export * as clearing from "./clearing.js";
/**
 * The generated contract ABIs. They follow the contracts: a contract change can change these types in any 0.x release.
 * Also available as the `@wrackline/sdk/abis` subpath.
 */
export * as abis from "./abis.js";
