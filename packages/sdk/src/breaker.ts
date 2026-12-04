import { encodeFunctionData, erc20Abi, keccak256, toHex, type Address, type Hex } from "viem";
import { breakerReceiverAbi, breakerWatchAbi, detectionWatchAbi, freezableVaultAbi, guardianControllerAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { DEPLOYMENTS } from "./deployments.js";
import { LIMITS } from "./limits.js";
import { fundingFindings, getReactiveHealth, type ReactiveHealth } from "./reactive.js";
import type { Finding, PreparedTx, Severity } from "./types.js";
import { MAX_ENUMERATED, getProxyFunding, proxyFundingFindings, type ProxyFunding } from "./wrackline.js";

/**
 * Cross-chain circuit breaker slice.
 *
 * A decision (a guardian's `trip` on Sepolia) or a detection (a reactive rule breach) freezes a scope on every destination
 * chain. Guarded contracts read `isFrozen(scope)` from their chain's receiver. Freezing is fast and cross-chain;
 * unfreezing is local to each chain, guardian-only and timelocked. There is no cross-chain unfreeze.
 *
 * It contains, it does not prevent: the event that caused a freeze has already happened by the time the freeze lands.
 */

/** The scope that, when frozen, freezes every guarded contract regardless of its own scope. */
export const GLOBAL_SCOPE: Hex = "0x0000000000000000000000000000000000000000000000000000000000000000";

/** Derive a scope from a human label, the convention the live deployments use (`keccak256(label)`). */
export function scopeOf(label: string): Hex {
  return keccak256(toHex(label));
}

export interface ScopeState {
  receiver: Address;
  scope: Hex;
  /** True if this scope OR the global scope is frozen. This is what a guarded contract sees. */
  frozen: boolean;
  /** True only if this exact scope has its own freeze record. False with `frozen` true means GLOBAL is what froze it. */
  frozenDirectly: boolean;
  /** Unix seconds when it was frozen. Zero if not directly frozen. */
  since: bigint;
  originChainId: bigint;
  originController: Address;
  originTxHash: Hex;
  /** Unix seconds when a requested unfreeze becomes executable. Zero if none is pending. */
  unfreezeReadyAt: bigint;
  /** True only if an unfreeze is pending AND the chain's own clock has passed `unfreezeReadyAt`. */
  unfreezeExecutable: boolean;
  chainTime: bigint;
}

export async function getScopeState(clients: Clients, receiver: Address, scope: Hex): Promise<ScopeState> {
  const c = clients.baseSepolia;
  const [frozen, info, readyAt, block] = await Promise.all([
    c.readContract({ address: receiver, abi: breakerReceiverAbi, functionName: "isFrozen", args: [scope] }),
    c.readContract({ address: receiver, abi: breakerReceiverAbi, functionName: "frozenInfo", args: [scope] }),
    c.readContract({ address: receiver, abi: breakerReceiverAbi, functionName: "unfreezeReadyAt", args: [scope] }),
    c.getBlock({ blockTag: "latest" }),
  ]);
  const ready = BigInt(readyAt);
  return {
    receiver, scope, frozen, frozenDirectly: info.frozen, since: BigInt(info.since),
    originChainId: info.originChainId, originController: info.originController,
    originTxHash: `0x${info.originTxHash.toString(16).padStart(64, "0")}` as Hex,
    unfreezeReadyAt: ready, unfreezeExecutable: ready !== 0n && block.timestamp >= ready, chainTime: block.timestamp,
  };
}

export interface ReceiverState extends ProxyFunding {
  receiver: Address;
  hasCode: boolean;
  callbackSender: Address;
  serviceProvider: Address;
  guardian: Address;
  unfreezeDelaySeconds: bigint;
  tripsReceived: bigint;
  globalFrozen: boolean;
}

export async function getReceiverState(clients: Clients, receiver: Address): Promise<ReceiverState> {
  const c = clients.baseSepolia;
  const code = await c.getCode({ address: receiver });
  const zero = "0x0000000000000000000000000000000000000000" as Address;
  if (!code || code === "0x") return { receiver, hasCode: false, callbackSender: zero, serviceProvider: zero, guardian: zero, unfreezeDelaySeconds: 0n, tripsReceived: 0n, globalFrozen: false, ethBalance: 0n, proxyDebt: null, proxyReserves: null };
  const r = (fn: "_CALLBACK_SENDER" | "_SERVICE_PROVIDER" | "guardian" | "UNFREEZE_DELAY" | "tripsReceived") =>
    c.readContract({ address: receiver, abi: breakerReceiverAbi, functionName: fn });
  const [callbackSender, serviceProvider, guardian, delay, trips, globalFrozen, funding] = await Promise.all([
    r("_CALLBACK_SENDER"), r("_SERVICE_PROVIDER"), r("guardian"), r("UNFREEZE_DELAY"), r("tripsReceived"),
    c.readContract({ address: receiver, abi: breakerReceiverAbi, functionName: "isFrozen", args: [GLOBAL_SCOPE] }),
    getProxyFunding(clients, receiver),
  ]);
  return { receiver, hasCode: true, callbackSender: callbackSender as Address, serviceProvider: serviceProvider as Address, guardian: guardian as Address, unfreezeDelaySeconds: BigInt(delay as number | bigint), tripsReceived: trips as bigint, globalFrozen, ...funding };
}

export interface BreakerWatchState {
  watch: Address;
  kind: "decision" | "detection";
  hasCode: boolean;
  destinationsSet: boolean;
  /** At most MAX_ENUMERATED destinations. */
  destinations: { chainId: bigint; receiver: Address }[];
  /** The count the contract reports. */
  destinationCount: bigint;
  /** True if `destinationCount` exceeds MAX_ENUMERATED and only the first MAX_ENUMERATED were read. */
  destinationsTruncated: boolean;
  seen: bigint;
  /** decision: freeze callbacks requested. detection: trips. */
  fired: bigint;
  skipped: bigint;
  /** detection only */
  latched?: boolean;
  rule?: { perEventCap: bigint; cumulativeCap: bigint; windowSeconds: bigint };
  windowSum?: bigint;
  scope?: Hex;
  health: ReactiveHealth;
}

export async function getBreakerWatchState(clients: Clients, watch: Address, kind: "decision" | "detection"): Promise<BreakerWatchState> {
  const l = clients.lasna;
  const health = await getReactiveHealth(clients, watch);
  if (!health.hasCode) return { watch, kind, hasCode: false, destinationsSet: false, destinations: [], destinationCount: 0n, destinationsTruncated: false, seen: 0n, fired: 0n, skipped: 0n, health };
  const abi = kind === "decision" ? breakerWatchAbi : detectionWatchAbi;
  const rd = (fn: string) => l.readContract({ address: watch, abi: abi as never, functionName: fn as never }) as Promise<unknown>;
  const [set, count, seen, fired, skipped] = await Promise.all([
    rd("destinationsSet"), rd("destinationCount"), rd("seen"), rd(kind === "decision" ? "requested" : "tripped"), rd("skipped"),
  ]);
  // The count comes from the contract at a caller-chosen address: never let it drive an unbounded loop.
  const destinationCount = BigInt(count as bigint);
  const n = destinationCount > BigInt(MAX_ENUMERATED) ? MAX_ENUMERATED : Number(destinationCount);
  const destinations = await Promise.all(
    Array.from({ length: n }, async (_, i) => {
      const d = (await l.readContract({ address: watch, abi: abi as never, functionName: "destinationAt" as never, args: [BigInt(i)] as never })) as { chainId: bigint; receiver: Address };
      return { chainId: d.chainId, receiver: d.receiver };
    }),
  );
  const out: BreakerWatchState = { watch, kind, hasCode: true, destinationsSet: set as boolean, destinations, destinationCount, destinationsTruncated: destinationCount > BigInt(MAX_ENUMERATED), seen: seen as bigint, fired: fired as bigint, skipped: skipped as bigint, health };
  if (kind === "detection") {
    const [latched, rule, windowSum, scope] = await Promise.all([rd("latched"), rd("rule"), rd("windowSum"), rd("SCOPE")]);
    const r = rule as readonly [bigint, bigint, bigint | number];
    out.latched = latched as boolean;
    out.rule = { perEventCap: r[0], cumulativeCap: r[1], windowSeconds: BigInt(r[2]) };
    out.windowSum = windowSum as bigint;
    out.scope = scope as Hex;
  }
  return out;
}

export interface GuardedVaultState {
  vault: Address;
  frozen: boolean;
  scope: Hex;
  breaker: Address;
  token: Address;
  /** The account's credited balance, when an account is given. */
  balance?: bigint;
}

export async function getGuardedVault(clients: Clients, vault: Address, account?: Address): Promise<GuardedVaultState> {
  const c = clients.baseSepolia;
  const r = (fn: "frozen" | "BREAKER_SCOPE" | "BREAKER" | "TOKEN") => c.readContract({ address: vault, abi: freezableVaultAbi, functionName: fn });
  const [frozen, scope, breaker, token] = await Promise.all([r("frozen"), r("BREAKER_SCOPE"), r("BREAKER"), r("TOKEN")]);
  const out: GuardedVaultState = { vault, frozen: frozen as boolean, scope: scope as Hex, breaker: breaker as Address, token: token as Address };
  if (account) out.balance = await c.readContract({ address: vault, abi: freezableVaultAbi, functionName: "balanceOf", args: [account] });
  return out;
}

export async function isGuardian(clients: Clients, controller: Address, account: Address): Promise<boolean> {
  return clients.sepolia.readContract({ address: controller, abi: guardianControllerAbi, functionName: "isGuardian", args: [account] });
}

// ---------------------------------------------------------------------------------------------------------------
// Diagnosis
// ---------------------------------------------------------------------------------------------------------------

const RANK: Record<Severity, number> = { ok: 0, info: 1, warning: 2, critical: 3 };
const worst = (fs: Finding[]): Severity => fs.reduce<Severity>((w, f) => (RANK[f.severity] > RANK[w] ? f.severity : w), "ok");

export interface BreakerDiagnosis {
  severity: Severity;
  healthy: boolean;
  findings: Finding[];
  watch: BreakerWatchState;
  receivers: ReceiverState[];
  limits: typeof LIMITS;
}

/**
 * Check a breaker watch (decision or detection) and every receiver it fans out to. The worst failure for a breaker is a
 * trip that never freezes and nobody knowing, so an unfunded or indebted watch and a mis-bound receiver are critical.
 */
export async function diagnoseBreaker(clients: Clients, watch: Address, kind: "decision" | "detection"): Promise<BreakerDiagnosis> {
  const w = await getBreakerWatchState(clients, watch, kind);
  const f: Finding[] = [];
  const silent = kind === "decision" ? "a guardian's trip would never freeze anything" : "the detector goes blind and a breach would never freeze anything";
  f.push(...fundingFindings(w.health, kind === "decision" ? "breaker watch" : "detection watch", silent));

  const receivers: ReceiverState[] = [];
  if (w.hasCode) {
    if (!w.destinationsSet) f.push({ severity: "critical", code: "destinations-not-set", message: "The watch has no destinations. Every decision is counted and skipped, so nothing can be frozen.", fix: "Call setDestinations once, after deploying the receivers." });
    if (kind === "detection" && w.latched) f.push({ severity: "warning", code: "detector-latched", message: "The detector has tripped and is latched. It will not trip again until the owner re-arms it.", fix: "Handle the alert, then rearm() as the owner." });
    if (w.destinationsTruncated) {
      f.push({ severity: "warning", code: "destinations-truncated", message: `The watch reports ${w.destinationCount} destinations. Only the first ${MAX_ENUMERATED} were read, so the rest are unchecked. A count this large is implausible for a real breaker.` });
    }
    const base = w.destinations.filter((d) => Number(d.chainId) === CHAINS.baseSepolia.chain.id);
    for (const d of w.destinations) {
      if (Number(d.chainId) !== CHAINS.baseSepolia.chain.id) {
        // Not checked is not healthy: a freeze on that chain may never land and nothing here would know.
        f.push({ severity: "warning", code: "destination-not-checked", message: `Destination ${d.receiver} on chain ${d.chainId} was NOT checked: only Base Sepolia receivers are read by this SDK. Treat it as unverified.` });
      }
    }
    const states = await Promise.all(base.map((d) => getReceiverState(clients, d.receiver)));
    for (const [i, d] of base.entries()) {
      const r = states[i]!;
      receivers.push(r);
      if (!r.hasCode) { f.push({ severity: "critical", code: "receiver-no-code", message: `No receiver contract at ${d.receiver} on Base Sepolia.` }); continue; }
      if (r.callbackSender.toLowerCase() !== watch.toLowerCase()) f.push({ severity: "critical", code: "receiver-wrong-sender", message: `Receiver ${d.receiver} trusts ${r.callbackSender}, not this watch. Every freeze would be rejected. Immutable: redeploy the receiver.` });
      if (r.serviceProvider.toLowerCase() !== DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia.toLowerCase()) f.push({ severity: "critical", code: "receiver-wrong-proxy", message: `Receiver ${d.receiver} has service provider ${r.serviceProvider}, not the Base Sepolia callback proxy.` });
      f.push(...proxyFundingFindings("receiver", `Receiver ${d.receiver}`, r, "a trip would never freeze anything on this chain"));
      if (r.globalFrozen) f.push({ severity: "warning", code: "global-frozen", message: `Receiver ${d.receiver} has the GLOBAL scope frozen: every guarded contract on this chain is stopped.` });
    }
  }
  const severity = worst(f);
  return { severity, healthy: RANK[severity] < RANK.warning, findings: f, watch: w, receivers, limits: LIMITS };
}

// ---------------------------------------------------------------------------------------------------------------
// Prepared (unsigned) transactions
// ---------------------------------------------------------------------------------------------------------------

const sepoliaTx = (to: Address, data: Hex, description: string, requires: string[]): PreparedTx => ({ chain: "sepolia", chainId: CHAINS.sepolia.chain.id, to, data, value: 0n, description, requires });
const baseTx = (to: Address, data: Hex, description: string, requires: string[]): PreparedTx => ({ chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to, data, value: 0n, description, requires });
const lasnaTx = (to: Address, data: Hex, description: string, requires: string[]): PreparedTx => ({ chain: "lasna", chainId: CHAINS.lasna.chain.id, to, data, value: 0n, description, requires });

/** The decision. Freezes `scope` on every destination of the watch subscribed to this controller. Irreversible remotely. */
export function prepareTrip(controller: Address, scope: Hex, reason: string): PreparedTx {
  return sepoliaTx(controller, encodeFunctionData({ abi: guardianControllerAbi, functionName: "trip", args: [scope, reason] }),
    `Trip the breaker for scope ${scope}${scope === GLOBAL_SCOPE ? " (GLOBAL: freezes EVERY guarded contract)" : ""}. Every destination chain freezes it. Unfreezing is local, slow and per chain; there is no remote undo.`,
    ["The sender is a guardian on the controller.", "The breaker watch is funded (diagnoseBreaker), or the trip will never be delivered."]);
}

export function prepareRequestUnfreeze(receiver: Address, scope: Hex): PreparedTx {
  return baseTx(receiver, encodeFunctionData({ abi: breakerReceiverAbi, functionName: "requestUnfreeze", args: [scope] }),
    `Start the unfreeze timer for ${scope} on this chain only.`, ["The sender is this receiver's local guardian.", "The scope is frozen."]);
}

export function prepareExecuteUnfreeze(receiver: Address, scope: Hex): PreparedTx {
  return baseTx(receiver, encodeFunctionData({ abi: breakerReceiverAbi, functionName: "executeUnfreeze", args: [scope] }),
    `Lift the freeze on ${scope} on this chain only.`, ["The sender is the local guardian.", "An unfreeze was requested and the chain's clock has passed unfreezeReadyAt.", "No fresh trip arrived since (a trip cancels a pending unfreeze)."]);
}

export function prepareCancelUnfreeze(receiver: Address, scope: Hex): PreparedTx {
  return baseTx(receiver, encodeFunctionData({ abi: breakerReceiverAbi, functionName: "cancelUnfreeze", args: [scope] }),
    `Abandon the pending unfreeze for ${scope}. The scope stays frozen.`, ["The sender is the local guardian.", "An unfreeze is pending."]);
}

export function prepareRearmDetector(watch: Address): PreparedTx {
  return lasnaTx(watch, encodeFunctionData({ abi: detectionWatchAbi, functionName: "rearm" }),
    "Re-arm the detector after a trip has been handled. It will trip again on the next breach.", ["The sender is the detector's owner.", "The detector is latched."]);
}

/** Guarded vault deposits are always open, even while frozen. Two transactions: approve, then deposit. */
export function prepareGuardedDeposit(vault: Address, token: Address, amount: bigint): PreparedTx[] {
  return [
    baseTx(token, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [vault, amount] }), `Approve the vault to pull ${amount}.`, ["The sender holds the tokens."]),
    baseTx(vault, encodeFunctionData({ abi: freezableVaultAbi, functionName: "deposit", args: [amount] }), `Deposit ${amount} into the guarded vault. Allowed even while frozen.`, ["The approve above has been mined."]),
  ];
}

export function prepareGuardedWithdraw(vault: Address, amount: bigint): PreparedTx {
  return baseTx(vault, encodeFunctionData({ abi: freezableVaultAbi, functionName: "withdraw", args: [amount] }),
    `Withdraw ${amount}. Reverts Frozen(scope) while the vault's scope or GLOBAL is frozen.`, ["The scope is not frozen.", "The sender's credited balance covers the amount."]);
}
