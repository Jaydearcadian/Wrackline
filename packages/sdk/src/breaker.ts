import { encodeFunctionData, erc20Abi, keccak256, toHex, type Address, type Hex } from "viem";
import { breakerReceiverAbi, breakerWatchAbi, detectionWatchAbi, freezableVaultAbi, guardianControllerAbi, playgroundGuardianAbi, playgroundTripperAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { resolveDeployment, type DeploymentOptions } from "./config.js";
import { LIMITS } from "./limits.js";
import { WracklineError } from "./errors.js";
import { fundingFindings, getReactiveHealth, type ReactiveHealth } from "./reactive.js";
import { isHealthy, worstSeverity, type DiagnosisBase, type Finding, type PreparedTx } from "./types.js";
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

/** A scope on a breaker receiver, as `getScopeState` reads it. */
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

/** Read a scope on a Base Sepolia receiver: frozen or not, who froze it, and any pending unfreeze judged by the chain clock. */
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

/** A breaker receiver's configuration and callback funding, as `getReceiverState` reads it. */
export interface ReceiverState extends ProxyFunding {
  receiver: Address;
  hasCode: boolean;
  callbackSender: Address;
  serviceProvider: Address;
  guardian: Address;
  /** Proposed by `setGuardian`; becomes the guardian only when it calls `acceptGuardian`. Zero when none is pending. */
  pendingGuardian: Address;
  unfreezeDelaySeconds: bigint;
  tripsReceived: bigint;
  globalFrozen: boolean;
}

/** Read a breaker receiver on Base Sepolia, including its debt and reserves at the callback proxy. */
export async function getReceiverState(clients: Clients, receiver: Address, opts?: DeploymentOptions): Promise<ReceiverState> {
  const c = clients.baseSepolia;
  const code = await c.getCode({ address: receiver });
  const zero = "0x0000000000000000000000000000000000000000" as Address;
  if (!code || code === "0x") return { receiver, hasCode: false, callbackSender: zero, serviceProvider: zero, guardian: zero, pendingGuardian: zero, unfreezeDelaySeconds: 0n, tripsReceived: 0n, globalFrozen: false, ethBalance: 0n, proxyDebt: null, proxyReserves: null };
  const r = (fn: "_CALLBACK_SENDER" | "_SERVICE_PROVIDER" | "guardian" | "pendingGuardian" | "UNFREEZE_DELAY" | "tripsReceived") =>
    c.readContract({ address: receiver, abi: breakerReceiverAbi, functionName: fn });
  const [callbackSender, serviceProvider, guardian, pendingGuardian, delay, trips, globalFrozen, funding] = await Promise.all([
    r("_CALLBACK_SENDER"), r("_SERVICE_PROVIDER"), r("guardian"), r("pendingGuardian"), r("UNFREEZE_DELAY"), r("tripsReceived"),
    c.readContract({ address: receiver, abi: breakerReceiverAbi, functionName: "isFrozen", args: [GLOBAL_SCOPE] }),
    getProxyFunding(clients, receiver, opts),
  ]);
  return { receiver, hasCode: true, callbackSender: callbackSender as Address, serviceProvider: serviceProvider as Address, guardian: guardian as Address, pendingGuardian: pendingGuardian as Address, unfreezeDelaySeconds: BigInt(delay as number | bigint), tripsReceived: trips as bigint, globalFrozen, ...funding };
}

/** A breaker or detection watch on Lasna, as `getBreakerWatchState` reads it. */
export interface BreakerWatchState {
  watch: Address;
  kind: "decision" | "detection";
  hasCode: boolean;
  /** False while the owner has paused it (`pause()`): its subscriptions are removed and it reacts to nothing. */
  active: boolean;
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

/** Read a breaker watch (`decision`) or detector (`detection`) on Lasna: destinations (at most MAX_ENUMERATED), counters, rule and funding. */
export async function getBreakerWatchState(clients: Clients, watch: Address, kind: "decision" | "detection", opts?: DeploymentOptions): Promise<BreakerWatchState> {
  const l = clients.lasna;
  const health = await getReactiveHealth(clients, watch, opts);
  if (!health.hasCode) return { watch, kind, hasCode: false, active: false, destinationsSet: false, destinations: [], destinationCount: 0n, destinationsTruncated: false, seen: 0n, fired: 0n, skipped: 0n, health };
  const abi = kind === "decision" ? breakerWatchAbi : detectionWatchAbi;
  const rd = (fn: string) => l.readContract({ address: watch, abi: abi as never, functionName: fn as never }) as Promise<unknown>;
  const [active, set, count, seen, fired, skipped] = await Promise.all([
    rd("active"), rd("destinationsSet"), rd("destinationCount"), rd("seen"), rd(kind === "decision" ? "requested" : "tripped"), rd("skipped"),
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
  const out: BreakerWatchState = { watch, kind, hasCode: true, active: active as boolean, destinationsSet: set as boolean, destinations, destinationCount, destinationsTruncated: destinationCount > BigInt(MAX_ENUMERATED), seen: seen as bigint, fired: fired as bigint, skipped: skipped as bigint, health };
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

/** A guarded (freezable) vault, as `getGuardedVault` reads it. */
export interface GuardedVaultState {
  vault: Address;
  frozen: boolean;
  scope: Hex;
  breaker: Address;
  token: Address;
  /** The account's credited balance, when an account is given. */
  balance?: bigint;
}

/** Read a guarded vault on Base Sepolia, and optionally one account's credited balance. */
export async function getGuardedVault(clients: Clients, vault: Address, account?: Address): Promise<GuardedVaultState> {
  const c = clients.baseSepolia;
  const r = (fn: "frozen" | "BREAKER_SCOPE" | "BREAKER" | "TOKEN") => c.readContract({ address: vault, abi: freezableVaultAbi, functionName: fn });
  const [frozen, scope, breaker, token] = await Promise.all([r("frozen"), r("BREAKER_SCOPE"), r("BREAKER"), r("TOKEN")]);
  const out: GuardedVaultState = { vault, frozen: frozen as boolean, scope: scope as Hex, breaker: breaker as Address, token: token as Address };
  if (account) out.balance = await c.readContract({ address: vault, abi: freezableVaultAbi, functionName: "balanceOf", args: [account] });
  return out;
}

/** A Sepolia guardian controller's ownership, as `getControllerState` reads it. */
export interface ControllerState {
  controller: Address;
  owner: Address;
  /** Proposed by `transferOwnership`; becomes owner (and guardian) only when it calls `acceptOwnership`. Zero when none is pending. */
  pendingOwner: Address;
}

/** Read a guardian controller's owner and pending owner on Sepolia. */
export async function getControllerState(clients: Clients, controller: Address): Promise<ControllerState> {
  const c = clients.sepolia;
  const [owner, pendingOwner] = await Promise.all([
    c.readContract({ address: controller, abi: guardianControllerAbi, functionName: "owner" }),
    c.readContract({ address: controller, abi: guardianControllerAbi, functionName: "pendingOwner" }),
  ]);
  return { controller, owner, pendingOwner };
}

/** Minimal ABI of the demo metric source (`MetricEmitter`) and the mock origin (`WracklineEmitter`): both are owner-only. */
export const emitterOwnerAbi = [
  { type: "function", name: "OWNER", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "error", name: "NotOwner", inputs: [{ name: "caller", type: "address" }] },
] as const;

/**
 * The only account that may emit on a demo `MetricEmitter` (Sepolia, detection breaker) or a mock `WracklineEmitter`: its
 * deployer (`OWNER()`, audit C-06/C-09). Any other sender reverts `NotOwner(caller)`.
 */
export async function getEmitterOwner(clients: Clients, chain: "sepolia" | "baseSepolia", emitter: Address): Promise<Address> {
  return clients[chain].readContract({ address: emitter, abi: emitterOwnerAbi, functionName: "OWNER" });
}

/** True if `account` is a guardian on the Sepolia guardian controller (may call `trip`). */
export async function isGuardian(clients: Clients, controller: Address, account: Address): Promise<boolean> {
  return clients.sepolia.readContract({ address: controller, abi: guardianControllerAbi, functionName: "isGuardian", args: [account] });
}

// ---------------------------------------------------------------------------------------------------------------
// Diagnosis
// ---------------------------------------------------------------------------------------------------------------

/** The result of {@link diagnoseBreaker}. */
export interface BreakerDiagnosis extends DiagnosisBase {
  watch: BreakerWatchState;
  /** Every Base Sepolia receiver the watch fans out to. */
  receivers: ReceiverState[];
}

/**
 * Check a breaker watch (decision or detection) and every receiver it fans out to. The worst failure for a breaker is a
 * trip that never freezes and nobody knowing, so an unfunded or indebted watch and a mis-bound receiver are critical.
 */
export async function diagnoseBreaker(clients: Clients, watch: Address, kind: "decision" | "detection", opts?: DeploymentOptions): Promise<BreakerDiagnosis> {
  const proxy = resolveDeployment(opts).infrastructure.callbackProxy.baseSepolia;
  const w = await getBreakerWatchState(clients, watch, kind, opts);
  const f: Finding[] = [];
  const silent = kind === "decision" ? "a guardian's trip would never freeze anything" : "the detector goes blind and a breach would never freeze anything";
  f.push(...fundingFindings(w.health, kind === "decision" ? "breaker watch" : "detection watch", silent));

  const receivers: ReceiverState[] = [];
  if (w.hasCode) {
    if (!w.active) f.push({ severity: "warning", code: "watch-paused", message: `The ${kind === "decision" ? "breaker watch" : "detector"} is PAUSED: it is unsubscribed and reacts to nothing, so ${silent}. Events that happen meanwhile are not replayed.`, fix: "The watch's owner calls resume() (it covers any debt and resubscribes)." });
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
    const states = await Promise.all(base.map((d) => getReceiverState(clients, d.receiver, opts)));
    for (const [i, d] of base.entries()) {
      const r = states[i]!;
      receivers.push(r);
      if (!r.hasCode) { f.push({ severity: "critical", code: "receiver-no-code", message: `No receiver contract at ${d.receiver} on Base Sepolia.` }); continue; }
      if (r.callbackSender.toLowerCase() !== watch.toLowerCase()) f.push({ severity: "critical", code: "receiver-wrong-sender", message: `Receiver ${d.receiver} trusts ${r.callbackSender}, not this watch. Every freeze would be rejected. Immutable: redeploy the receiver.` });
      if (r.serviceProvider.toLowerCase() !== proxy.toLowerCase()) f.push({ severity: "critical", code: "receiver-wrong-proxy", message: `Receiver ${d.receiver} has service provider ${r.serviceProvider}, not the Base Sepolia callback proxy.` });
      f.push(...proxyFundingFindings("receiver", `Receiver ${d.receiver}`, r, "a trip would never freeze anything on this chain"));
      if (r.pendingGuardian.toLowerCase() !== "0x0000000000000000000000000000000000000000") f.push({ severity: "info", code: "guardian-handover-pending", message: `Receiver ${d.receiver} has a guardian handover pending to ${r.pendingGuardian}. The guardian stays ${r.guardian} until that account calls acceptGuardian().` });
      if (r.globalFrozen) f.push({ severity: "warning", code: "global-frozen", message: `Receiver ${d.receiver} has the GLOBAL scope frozen: every guarded contract on this chain is stopped.` });
    }
  }
  const severity = worstSeverity(f);
  return { severity, healthy: isHealthy(severity), findings: f, watch: w, receivers, limits: LIMITS };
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
    `Trip the breaker on the guardian controller ${controller} (Sepolia) for scope ${scope}${scope === GLOBAL_SCOPE ? " (GLOBAL: freezes EVERY guarded contract)" : ""}. Every destination chain freezes it. Unfreezing is local, slow and per chain; there is no remote undo.`,
    ["The sender is a guardian on the controller.", "The breaker watch is funded (diagnoseBreaker), or the trip will never be delivered."]);
}

/** An unsigned `requestUnfreeze(scope)`: start the local unfreeze timelock on this receiver. Local guardian only. */
export function prepareRequestUnfreeze(receiver: Address, scope: Hex): PreparedTx {
  return baseTx(receiver, encodeFunctionData({ abi: breakerReceiverAbi, functionName: "requestUnfreeze", args: [scope] }),
    `Start the unfreeze timer for ${scope} on the receiver ${receiver} (Base Sepolia only).`, ["The sender is this receiver's local guardian.", "The scope is frozen."]);
}

/** An unsigned `executeUnfreeze(scope)`: lift the freeze once the timelock has passed. Local guardian only. */
export function prepareExecuteUnfreeze(receiver: Address, scope: Hex): PreparedTx {
  return baseTx(receiver, encodeFunctionData({ abi: breakerReceiverAbi, functionName: "executeUnfreeze", args: [scope] }),
    `Lift the freeze on ${scope} on the receiver ${receiver} (Base Sepolia only).`, ["The sender is the local guardian.", "An unfreeze was requested and the chain's clock has passed unfreezeReadyAt.", "No fresh trip arrived since (a trip cancels a pending unfreeze)."]);
}

/** An unsigned `cancelUnfreeze(scope)`: abandon a pending unfreeze. Local guardian only. */
export function prepareCancelUnfreeze(receiver: Address, scope: Hex): PreparedTx {
  return baseTx(receiver, encodeFunctionData({ abi: breakerReceiverAbi, functionName: "cancelUnfreeze", args: [scope] }),
    `Abandon the pending unfreeze for ${scope} on the receiver ${receiver}. The scope stays frozen.`, ["The sender is the local guardian.", "An unfreeze is pending."]);
}

/** An unsigned `rearm()` for a latched detector on Lasna. Owner only. */
export function prepareRearmDetector(watch: Address): PreparedTx {
  return lasnaTx(watch, encodeFunctionData({ abi: detectionWatchAbi, functionName: "rearm" }),
    `Re-arm the detector ${watch} on Lasna after a trip has been handled. It will trip again on the next breach.`, ["The sender is the detector's owner.", "The detector is latched."]);
}

/**
 * Step 1 of 2 of a controller ownership handover: `transferOwnership(next)` from the current owner. It only PROPOSES:
 * the owner (and its guardian role) is unchanged until `next` calls `acceptOwnership` ({@link prepareAcceptOwnership}).
 * Not in the relay's default allowlist: send it from the owner's wallet directly.
 */
export function prepareTransferOwnership(controller: Address, next: Address): PreparedTx {
  return sepoliaTx(controller, encodeFunctionData({ abi: guardianControllerAbi, functionName: "transferOwnership", args: [next] }),
    `Propose ${next} as the new owner of the guardian controller ${controller} (Sepolia). Nothing changes until ${next} accepts; a later proposal replaces this one.`,
    ["The sender is the controller's current owner.", `${next} is not the zero address and can sign on Sepolia (it must send acceptOwnership).`]);
}

/**
 * Step 2 of 2: `acceptOwnership()` from the pending owner. It makes the sender owner, REVOKES the previous owner's
 * guardian role and grants the sender the guardian role.
 */
export function prepareAcceptOwnership(controller: Address): PreparedTx {
  return sepoliaTx(controller, encodeFunctionData({ abi: guardianControllerAbi, functionName: "acceptOwnership" }),
    `Accept ownership of the guardian controller ${controller} (Sepolia). The sender becomes owner and a guardian; the previous owner loses its guardian role.`,
    ["The sender is the controller's pendingOwner (proposed with transferOwnership)."]);
}

/**
 * Step 1 of 2 of a receiver guardian handover: `setGuardian(next)` from the current local guardian. It only PROPOSES:
 * the guardian is unchanged until `next` calls `acceptGuardian` ({@link prepareAcceptGuardian}). Not in the relay's
 * default allowlist: send it from the guardian's wallet directly.
 */
export function prepareProposeGuardian(receiver: Address, next: Address): PreparedTx {
  return baseTx(receiver, encodeFunctionData({ abi: breakerReceiverAbi, functionName: "setGuardian", args: [next] }),
    `Propose ${next} as the local guardian of the breaker receiver ${receiver} (Base Sepolia). Nothing changes until ${next} accepts; the current guardian keeps every unfreeze right until then.`,
    ["The sender is the receiver's current guardian.", `${next} is not the zero address and can sign on Base Sepolia (it must send acceptGuardian).`]);
}

/** Step 2 of 2: `acceptGuardian()` from the pending guardian. The sender becomes the receiver's local guardian. */
export function prepareAcceptGuardian(receiver: Address): PreparedTx {
  return baseTx(receiver, encodeFunctionData({ abi: breakerReceiverAbi, functionName: "acceptGuardian" }),
    `Accept the local guardian role of the breaker receiver ${receiver} (Base Sepolia): the sender alone may then request, execute and cancel unfreezes here.`,
    ["The sender is the receiver's pendingGuardian (proposed with setGuardian)."]);
}

/**
 * An unsigned `pause()` (owner only) on a breaker watch or detector on Lasna. A paused watch is unsubscribed and reacts to
 * NOTHING: a trip or a breach while paused never freezes anything, and is not replayed on resume.
 */
export function preparePauseWatch(watch: Address, kind: "decision" | "detection"): PreparedTx {
  return lasnaTx(watch, encodeFunctionData({ abi: kind === "decision" ? breakerWatchAbi : detectionWatchAbi, functionName: "pause" }),
    `PAUSE the ${kind === "decision" ? "breaker watch" : "detector"} ${watch} on Lasna: it unsubscribes and reacts to nothing until resumed. A ${kind === "decision" ? "guardian's trip" : "rule breach"} while paused freezes NOTHING and is not replayed.`,
    ["The sender is the watch's owner.", "The watch is active."]);
}

/** An unsigned `resume()` (owner only): cover any debt and resubscribe. Events missed while paused are not replayed. */
export function prepareResumeWatch(watch: Address, kind: "decision" | "detection"): PreparedTx {
  return lasnaTx(watch, encodeFunctionData({ abi: kind === "decision" ? breakerWatchAbi : detectionWatchAbi, functionName: "resume" }),
    `Resume the ${kind === "decision" ? "breaker watch" : "detector"} ${watch} on Lasna: cover its debt from its balance and resubscribe. Events missed while paused are not replayed.`,
    ["The sender is the watch's owner.", "The watch is paused.", "It holds enough REACT to cover any debt."]);
}

/** Guarded vault deposits are always open, even while frozen. Two transactions: approve, then deposit. */
export function prepareGuardedDeposit(vault: Address, token: Address, amount: bigint): PreparedTx[] {
  return [
    baseTx(token, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [vault, amount] }), `Approve the guarded vault ${vault} to pull ${amount} base units of the token ${token} from the sender.`, ["The sender holds the tokens."]),
    baseTx(vault, encodeFunctionData({ abi: freezableVaultAbi, functionName: "deposit", args: [amount] }), `Deposit ${amount} base units of ${token} into the guarded vault ${vault}. Allowed even while frozen.`, ["The approve above has been mined."]),
  ];
}

/** An unsigned `withdraw(amount)` from a guarded vault. Reverts while the vault's scope or GLOBAL is frozen. */
export function prepareGuardedWithdraw(vault: Address, amount: bigint): PreparedTx {
  return baseTx(vault, encodeFunctionData({ abi: freezableVaultAbi, functionName: "withdraw", args: [amount] }),
    `Withdraw ${amount} base units from the guarded vault ${vault} to the sender. Reverts Frozen(scope) while the vault's scope or GLOBAL is frozen.`, ["The scope is not frozen.", "The sender's credited balance covers the amount."]);
}

// ------------------------------------------------------------------------------------------------ The playground

/**
 * The public playground breaker as one read: whether its scope is frozen (and since when, by which trip), whether an
 * unfreeze is pending and when it can be executed, when the next trip is allowed, and optionally an account's balance
 * in the playground vault. All times are the CHAINS' clocks (unix seconds): compare them with `nowBase` / `nowSepolia`,
 * never with the browser's clock.
 */
export interface PlaygroundState {
  scope: Hex;
  tripper: Address;
  guardian: Address;
  receiver: Address;
  vault: Address;
  frozen: boolean;
  /** Unix seconds when the current freeze landed on Base Sepolia, 0 if open. */
  frozenAt: bigint;
  /** Unix seconds when a requested unfreeze becomes executable, 0 if none is pending. */
  unfreezeReadyAt: bigint;
  /** Unix seconds after which the tripper accepts a trip (0: now). */
  nextTripAt: bigint;
  trips: bigint;
  cooldownSeconds: number;
  /** Latest block timestamps, to compare the times above with. */
  nowBase: bigint;
  nowSepolia: bigint;
  /** The account's credited balance in the playground vault (base units), when an account is given. */
  balance?: bigint;
  /** What a visitor can do right now: trip, wait for the cooldown, request the unfreeze, wait for the timelock, or unfreeze. */
  next: "trip" | "cooling-down" | "request-unfreeze" | "wait-for-timelock" | "unfreeze";
}

/** Read the playground breaker (default: `DEPLOYMENTS.playground`). */
export async function getPlaygroundState(clients: Clients, opts: DeploymentOptions & { account?: Address } = {}): Promise<PlaygroundState> {
  const P = resolveDeployment(opts).playground;
  if (!P) throw new WracklineError("CONFIG_ERROR", "this deployment has no playground breaker");
  const r = P.baseSepolia.receiver, t = P.sepolia.tripper;
  try {
    const [info, readyAt, nextTripAt, trips, bBlock, sBlock, balance] = await Promise.all([
      clients.baseSepolia.readContract({ address: r, abi: breakerReceiverAbi, functionName: "frozenInfo", args: [P.scope] }),
      clients.baseSepolia.readContract({ address: r, abi: breakerReceiverAbi, functionName: "unfreezeReadyAt", args: [P.scope] }),
      clients.sepolia.readContract({ address: t, abi: playgroundTripperAbi, functionName: "nextTripAt" }),
      clients.sepolia.readContract({ address: t, abi: playgroundTripperAbi, functionName: "trips" }),
      clients.baseSepolia.getBlock(),
      clients.sepolia.getBlock(),
      opts.account ? clients.baseSepolia.readContract({ address: P.baseSepolia.vault, abi: freezableVaultAbi, functionName: "balanceOf", args: [opts.account] }) : Promise.resolve(undefined),
    ]);
    const frozen = (info as { frozen: boolean }).frozen;
    const frozenAt = BigInt((info as { since: bigint | number }).since);
    const ready = BigInt(readyAt as bigint | number);
    const nextTrip = BigInt(nextTripAt as bigint | number);
    const next: PlaygroundState["next"] = !frozen
      ? (sBlock.timestamp < nextTrip ? "cooling-down" : "trip")
      : ready === 0n ? "request-unfreeze" : bBlock.timestamp < ready ? "wait-for-timelock" : "unfreeze";
    return {
      scope: P.scope, tripper: t, guardian: P.baseSepolia.guardian, receiver: r, vault: P.baseSepolia.vault,
      frozen, frozenAt: frozen ? frozenAt : 0n, unfreezeReadyAt: ready, nextTripAt: nextTrip, trips: BigInt(trips as bigint | number),
      cooldownSeconds: P.cooldownSeconds, nowBase: bBlock.timestamp, nowSepolia: sBlock.timestamp,
      ...(balance !== undefined ? { balance: balance as bigint } : {}), next,
    };
  } catch (e) {
    throw new WracklineError("READ_FAILED", "Could not read the playground breaker.", { cause: e });
  }
}

/** An unsigned `PlaygroundTripper.trip(reason)` on Sepolia: anyone may send it, once per cooldown. Freezes the playground scope only. */
export function preparePlaygroundTrip(tripper: Address, reason: string): PreparedTx {
  if (new TextEncoder().encode(reason).length > 120) throw new WracklineError("INVALID_ARGUMENT", "reason is longer than 120 bytes");
  return sepoliaTx(tripper, encodeFunctionData({ abi: playgroundTripperAbi, functionName: "trip", args: [reason] }),
    `Trip the PLAYGROUND breaker through ${tripper} (Sepolia). Reactive Network carries it to Base Sepolia and freezes the playground vault only, within seconds. Anyone may unfreeze it after the 600 s timelock.`,
    ["The cooldown since the last trip has passed (getPlaygroundState().next is \"trip\")."]);
}

/** An unsigned playground unfreeze step on Base Sepolia: `request` starts the timelock, `execute` lifts the freeze. Anyone may send either. */
export function preparePlaygroundUnfreeze(guardian: Address, step: "request" | "execute"): PreparedTx {
  return baseTx(guardian, encodeFunctionData({ abi: playgroundGuardianAbi, functionName: step === "request" ? "requestUnfreeze" : "executeUnfreeze" }),
    step === "request"
      ? `Start the 600 s unfreeze timer for the playground scope, through the PlaygroundGuardian ${guardian} (Base Sepolia).`
      : `Lift the playground freeze through the PlaygroundGuardian ${guardian} (Base Sepolia).`,
    step === "request" ? ["The playground scope is frozen.", "No unfreeze is pending."] : ["An unfreeze was requested and the chain's clock has passed unfreezeReadyAt."]);
}
