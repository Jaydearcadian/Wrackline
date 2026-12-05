import { isAddress, type Address, type Hex } from "viem";
import { DEPLOYMENTS } from "./deployments.js";
import { WracklineError } from "./errors.js";
import { deepFreeze } from "./internal.js";

/**
 * "Bring your own deployment."
 *
 * Every SDK function that needs an address it does not take as an argument (the Reactive system contract, the callback
 * proxy, the recorded origins, the components `monitorAll` checks, the relay's default allowlist) reads it from a
 * {@link Deployment}. The default is {@link DEPLOYMENTS}, the recorded testnet stack. Pass your own with
 * `{ deployments }` to point the SDK at your contracts.
 *
 * Every section except `infrastructure` is optional. A function that needs a missing section says so
 * (`CONFIG_ERROR`); `monitorAll` and `defaultRelayRules` simply skip it.
 *
 * Chains are still the three testnets in {@link ChainKey}: your gates, receivers, ledgers and vaults are read on Base
 * Sepolia and your reactive contracts on Lasna.
 */
export interface Deployment {
  /** Reactive and destination-chain infrastructure. Required. */
  infrastructure: {
    /** Reactive system contract on Lasna (pays for and records `react()`; holds debt and reserves). */
    system: Address;
    /** Callback proxies on the destination chains. Every callback contract owes and is funded here. */
    callbackProxy: { baseSepolia: Address; sepolia?: Address };
    /** Sepolia faucet that credits REACT on Lasna. */
    reactFaucetSepolia?: Address;
  };
  /** A Wrackline release stack and the origin contracts it watches. */
  live?: {
    independent?: boolean;
    sepolia?: { testUsd?: Address; settlementDesk?: Address };
    baseSepolia?: { testUsd?: Address; sagaDesk?: Address; gate?: Address };
    lasna?: { watch?: Address };
  };
  /**
   * A second Wrackline release stack, checked by `monitorAll` and allowlisted by the relay when present. The recorded
   * deployment has none since the post-audit redeploy (the pre-audit failure-demonstration stack is in
   * `RETIRED_DEPLOYMENTS`).
   */
  failureDemo?: { baseSepolia: { gate: Address }; lasna: { watch: Address } };
  /** A decision-triggered circuit breaker. */
  breaker?: { sepolia: { controller: Address }; lasna: { watch: Address }; baseSepolia: { receiver: Address; vault: Address }; scope: Hex };
  /** The public playground breaker (anyone trips its one scope, with a cooldown, and anyone unfreezes it). */
  playground?: { sepolia: { controller: Address; tripper: Address }; lasna: { watch: Address }; baseSepolia: { receiver: Address; vault: Address; guardian: Address }; scope: Hex; cooldownSeconds: number };
  /** A detection-triggered circuit breaker. */
  detection?: { sepolia: { metricEmitter: Address }; lasna: { watch: Address }; baseSepolia: { receiver: Address; vault: Address }; scope: Hex };
  /** A clearing stack. `ledgerDeployedAtBlock` bounds log walks. */
  clearing?: { baseSepolia: { ledger: Address; vault: Address }; lasna: { engine: Address }; ledgerDeployedAtBlock?: bigint };
  /** Older origin contracts that still count as recorded origins for `verifyRun`. */
  /** The callback gas limit the watch requests. */
  callbackGasLimit?: number;
}

/** The option every deployment-aware SDK function accepts. Omit it to use {@link DEPLOYMENTS}. */
export interface DeploymentOptions {
  /** Your own deployment. Default: the recorded testnet stack, {@link DEPLOYMENTS}. */
  deployments?: Deployment;
}

/** The deployment to use: the caller's, or the recorded default. */
export function resolveDeployment(opts?: DeploymentOptions): Deployment {
  return opts?.deployments ?? DEPLOYMENTS;
}

const ADDR = /^0x[0-9a-fA-F]{40}$/;

function checkAddresses(v: unknown, path: string): void {
  if (typeof v === "string") {
    if (/^0x[0-9a-fA-F]*$/.test(v) && v.length === 42 && !ADDR.test(v)) throw new WracklineError("INVALID_ARGUMENT", `${path} is not an address`);
    // Anything not all-lowercase must carry the correct EIP-55 checksum.
    if (ADDR.test(v) && !isAddress(v, { strict: true })) throw new WracklineError("INVALID_ARGUMENT", `${path} has an invalid EIP-55 checksum`);
    return;
  }
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) checkAddresses(x, `${path}.${k}`);
}

/**
 * Validate and freeze your own deployment. Checks that `infrastructure.system` and `infrastructure.callbackProxy
 * .baseSepolia` exist and that every 20-byte value is a valid address (mixed-case values must carry a correct EIP-55
 * checksum). Returns the same object, deeply frozen, so the relay policy built from it cannot change at runtime.
 *
 * @example
 * ```ts
 * const mine = defineDeployment({
 *   infrastructure: DEPLOYMENTS.infrastructure,
 *   live: { baseSepolia: { gate: "0x…" }, lasna: { watch: "0x…" } },
 * });
 * const d = await diagnoseWatch(clients, mine.live!.lasna!.watch!, undefined, { deployments: mine });
 * const report = await monitorAll(clients, { deployments: mine });
 * ```
 *
 * @throws {@link WracklineError} `INVALID_ARGUMENT` or `CONFIG_ERROR`.
 */
export function defineDeployment<T extends Deployment>(d: T): Readonly<T> {
  if (!d || typeof d !== "object" || !d.infrastructure) throw new WracklineError("CONFIG_ERROR", "a deployment needs an `infrastructure` section");
  for (const [p, v] of [["infrastructure.system", d.infrastructure.system], ["infrastructure.callbackProxy.baseSepolia", d.infrastructure.callbackProxy?.baseSepolia]] as const) {
    if (typeof v !== "string" || !ADDR.test(v)) throw new WracklineError("CONFIG_ERROR", `a deployment needs ${p} (an address)`);
  }
  checkAddresses(d, "deployment");
  return deepFreeze(d);
}
