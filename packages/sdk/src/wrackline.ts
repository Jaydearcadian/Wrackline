import { encodeFunctionData, erc20Abi, formatEther, type Address, type Hex } from "viem";
import { wracklineGateAbi, wracklineWatchAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { resolveDeployment, type DeploymentOptions } from "./config.js";
import { WracklineError } from "./errors.js";
import { PROVEN_EVENT, TOPICS } from "./events.js";
import { commitmentIdOf } from "./ids.js";
import { LIMITS, OBSERVED_REACT_COST_PER_EVENT_WEI } from "./limits.js";
import { assertHexBytes, assertNonNegativeBigint, assertNonNegativeNumber, assertPositiveInteger, throwIfAborted, topic0AsUint, topicHex } from "./internal.js";
import { isHealthy, worstSeverity, type DiagnosisBase, type Finding, type PreparedTx } from "./types.js";

/** Minimal ABI for the Reactive system contract. `debt` and `reserves` are the failure detector's two reads. */
export const systemContractAbi = [
  { type: "function", name: "debt", stateMutability: "view", inputs: [{ name: "contract_", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "reserves", stateMutability: "view", inputs: [{ name: "contract_", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "depositTo", stateMutability: "payable", inputs: [{ name: "contract_", type: "address" }], outputs: [] },
] as const;

/** Minimal ABI for the callback proxy on the destination chain. */
export const callbackProxyAbi = [
  { type: "function", name: "debt", stateMutability: "view", inputs: [{ name: "contract_", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "reserves", stateMutability: "view", inputs: [{ name: "contract_", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "depositTo", stateMutability: "payable", inputs: [{ name: "contract_", type: "address" }], outputs: [] },
] as const;

/** The gate's commitment statuses, indexed by the on-chain enum value. */
export const COMMITMENT_STATUS = ["None", "Funded", "Released", "Reclaimed"] as const;
/** One of {@link COMMITMENT_STATUS}. */
export type CommitmentStatus = (typeof COMMITMENT_STATUS)[number];

/** `requiredTopic0` meaning "any watched event for the key releases this commitment". */
export const ANY_OUTCOME: Hex = "0x0000000000000000000000000000000000000000000000000000000000000000";

/** One commitment on a gate, as `getCommitment` reads it. Amounts are in the payout token's base units. */
export interface Commitment {
  commitmentId: Hex;
  exists: boolean;
  status: CommitmentStatus;
  sponsor: Address;
  beneficiary: Address;
  token: Address;
  amount: bigint;
  /** Release only if the proof reports at least this, in the ORIGIN's own units. */
  minOriginAmount: bigint;
  /** Unix seconds. The sponsor may reclaim at or after this chain time. */
  reclaimAfter: bigint;
  /**
   * The commitment's position in the gate's commit/proof sequence. Only a proof with a LARGER `seq` (recorded after this
   * commit) can release it.
   */
  createdSeq: bigint;
  /** `keyIdOf(originChainId, originContract, key)`: which proofs can release it. */
  keyId: Hex;
  /** The one origin event signature that may release it, or {@link ANY_OUTCOME}. 32-byte hex. */
  requiredTopic0: Hex;
  /** Chain time read at the same moment, so `reclaimable` is not judged against the caller's clock. */
  chainTime: bigint;
  /** True only if the commitment is Funded and the chain's own clock has passed `reclaimAfter`. */
  reclaimable: boolean;
}

/**
 * Read one commitment from the gate by its origin key and sponsor. `key` is the origin event's topic1: a Cleara
 * obligationId or a Talos sagaId. `sponsor` is the account that sent `commit`; `requiredTopic0` is what it committed
 * with (default 0, any outcome).
 */
export async function getCommitment(
  clients: Clients,
  args: { gate: Address; originChainId: number | bigint; originContract: Address; key: Hex; sponsor: Address; requiredTopic0?: bigint | Hex },
): Promise<Commitment> {
  const id = commitmentIdOf(args.originChainId, args.originContract, args.key, args.sponsor, args.requiredTopic0 ?? 0n);
  return getCommitmentById(clients, args.gate, id);
}

/** Read one commitment by its id (see `commitmentIdOf`). A commitment that was never made reads as `status: "None"`. */
export async function getCommitmentById(clients: Clients, gate: Address, commitmentId: Hex): Promise<Commitment> {
  assertHexBytes(commitmentId, 32, "commitmentId");
  const c = clients.baseSepolia;
  const [raw, block] = await Promise.all([
    c.readContract({ address: gate, abi: wracklineGateAbi, functionName: "commitmentOf", args: [commitmentId] }),
    c.getBlock({ blockTag: "latest" }),
  ]);
  const status = COMMITMENT_STATUS[raw.status] ?? "None";
  return {
    commitmentId,
    exists: status !== "None",
    status,
    sponsor: raw.sponsor,
    beneficiary: raw.beneficiary,
    token: raw.token,
    amount: raw.amount,
    minOriginAmount: raw.minOriginAmount,
    reclaimAfter: BigInt(raw.reclaimAfter),
    createdSeq: BigInt(raw.createdSeq),
    keyId: raw.keyId,
    requiredTopic0: topicHex(raw.requiredTopic0),
    chainTime: block.timestamp,
    reclaimable: status === "Funded" && block.timestamp >= BigInt(raw.reclaimAfter),
  };
}

/** A gate's configuration and callback funding, as `getGateState` reads it. */
export interface GateState {
  gate: Address;
  hasCode: boolean;
  callbackSender: Address;
  serviceProvider: Address;
  minReclaimDelaySeconds: bigint;
  releasedCount: bigint;
  /** ETH the gate holds to pay for callbacks. */
  ethBalance: bigint;
  /** What the gate owes the callback proxy. Non-zero means it receives no callbacks. `null`: the read failed (unverified). */
  proxyDebt: bigint | null;
  proxyReserves: bigint | null;
}

/** How many entries of an on-chain list (origins, destinations) are read at most. The count comes from a contract the caller names. */
export const MAX_ENUMERATED = 32;

/**
 * Callback funding of any destination-side reactive callback contract (a gate, a breaker receiver, a settlement vault).
 * They all extend AbstractCallback and pay the Base Sepolia callback proxy for every callback. One that owes the proxy
 * receives no callbacks, with no error anywhere.
 */
export interface ProxyFunding {
  /** ETH the contract holds. */
  ethBalance: bigint;
  /** What it owes the callback proxy. `null` if the read failed: unverified, never "zero". */
  proxyDebt: bigint | null;
  /** Its reserves at the callback proxy. `null` if the read failed. */
  proxyReserves: bigint | null;
}

/** Read a contract's ETH balance and its debt and reserves at the Base Sepolia callback proxy. A failed proxy read is `null`. */
export async function getProxyFunding(clients: Clients, contract: Address, opts?: DeploymentOptions): Promise<ProxyFunding> {
  const c = clients.baseSepolia;
  const proxy = resolveDeployment(opts).infrastructure.callbackProxy.baseSepolia;
  const optional = async (fn: "debt" | "reserves"): Promise<bigint | null> => {
    try {
      return await c.readContract({ address: proxy, abi: callbackProxyAbi, functionName: fn, args: [contract] });
    } catch {
      return null;
    }
  };
  const [ethBalance, proxyDebt, proxyReserves] = await Promise.all([c.getBalance({ address: contract }), optional("debt"), optional("reserves")]);
  return { ethBalance, proxyDebt, proxyReserves };
}

/**
 * Findings for a callback contract's funding at the proxy. Codes are `<role>-in-debt` (critical), `<role>-unfunded`
 * (warning: no ETH and no reserves) and `<role>-proxy-unverified` (warning: the debt or reserves could not be read, so
 * the contract is not known to be able to receive callbacks).
 */
export function proxyFundingFindings(role: string, label: string, p: ProxyFunding, silentMeaning: string): Finding[] {
  const f: Finding[] = [];
  if (p.proxyDebt === null || p.proxyReserves === null) {
    f.push({
      severity: "warning",
      code: `${role}-proxy-unverified`,
      message: `Could not read ${label}'s debt or reserves at the Base Sepolia callback proxy. Whether it can still receive callbacks is UNVERIFIED, not healthy.`,
      fix: "Retry, or read debt(address) and reserves(address) on the callback proxy directly.",
    });
  }
  if (p.proxyDebt !== null && p.proxyDebt > 0n) {
    f.push({
      severity: "critical",
      code: `${role}-in-debt`,
      message: `${label} owes the callback proxy ${p.proxyDebt} wei. It receives NO callbacks and nothing announces this: ${silentMeaning}.`,
      fix: "Call depositTo(address) on the callback proxy (prepareDepositToGate works for any callback contract), then coverDebt() on the contract.",
    });
  }
  if (p.proxyReserves !== null && p.ethBalance + p.proxyReserves === 0n) {
    f.push({
      severity: "warning",
      code: `${role}-unfunded`,
      message: `${label} holds no ETH and no reserves at the callback proxy. It pays for every callback and will go into debt.`,
      fix: "Fund it at the callback proxy (prepareDepositToGate works for any callback contract).",
    });
  }
  return f;
}

/**
 * Read a gate on Base Sepolia: its trusted callback sender, service provider, minimum reclaim delay, released count, ETH
 * balance and its debt and reserves at the callback proxy. A contract with no code reads as `hasCode: false`.
 */
export async function getGateState(clients: Clients, gate: Address, opts?: DeploymentOptions): Promise<GateState> {
  const c = clients.baseSepolia;
  const code = await c.getCode({ address: gate });
  const hasCode = !!code && code !== "0x";
  if (!hasCode) {
    return { gate, hasCode, callbackSender: "0x0000000000000000000000000000000000000000", serviceProvider: "0x0000000000000000000000000000000000000000", minReclaimDelaySeconds: 0n, releasedCount: 0n, ethBalance: 0n, proxyDebt: null, proxyReserves: null };
  }
  const [callbackSender, serviceProvider, minDelay, releasedCount, funding] = await Promise.all([
    c.readContract({ address: gate, abi: wracklineGateAbi, functionName: "_CALLBACK_SENDER" }),
    c.readContract({ address: gate, abi: wracklineGateAbi, functionName: "_SERVICE_PROVIDER" }),
    c.readContract({ address: gate, abi: wracklineGateAbi, functionName: "MIN_RECLAIM_DELAY" }),
    c.readContract({ address: gate, abi: wracklineGateAbi, functionName: "releasedCount" }),
    getProxyFunding(clients, gate, opts),
  ]);
  return { gate, hasCode, callbackSender, serviceProvider, minReclaimDelaySeconds: BigInt(minDelay), releasedCount, ...funding };
}

/** One configured origin of a watch: which (chain, emitter, topic0) it reacts to. */
export interface WatchOriginInfo {
  chainId: bigint;
  emitter: Address;
  topic0: Hex;
  kind: number;
  minOriginAmount: bigint;
}

/** A watch's configuration, counters and REACT funding, as `getWatchState` reads it. */
export interface WatchState {
  watch: Address;
  hasCode: boolean;
  active: boolean;
  gate: Address;
  /** The configured origins, at most MAX_ENUMERATED of them. */
  origins: WatchOriginInfo[];
  /** The count the contract reports. */
  originCount: bigint;
  /** True if `originCount` exceeds MAX_ENUMERATED and only the first MAX_ENUMERATED origins were read. */
  originsTruncated: boolean;
  counters: {
    seen: bigint;
    requested: bigint;
    skippedUnrecognised: bigint;
    skippedMalformed: bigint;
    skippedDust: bigint;
    skippedNoGate: bigint;
    /** Logs the node had queued when the watch was paused, skipped by `react()` (audit C-15). */
    skippedPaused: bigint;
  };
  /** REACT held by the contract itself. */
  balance: bigint;
  /** REACT credited to the contract at the system contract. This, not `balance`, pays for `react()` after a deposit. */
  reserves: bigint;
  /** REACT owed to the system contract. Non-zero means the watch receives NO further events. */
  debt: bigint;
}

/**
 * Read a watch on Lasna: active flag, bound gate, configured origins (at most {@link MAX_ENUMERATED}), counters, and its
 * REACT balance, reserves and debt at the system contract.
 */
export async function getWatchState(clients: Clients, watch: Address, opts?: DeploymentOptions): Promise<WatchState> {
  const l = clients.lasna;
  const code = await l.getCode({ address: watch });
  const hasCode = !!code && code !== "0x";
  const zero = "0x0000000000000000000000000000000000000000" as Address;
  if (!hasCode) {
    return { watch, hasCode, active: false, gate: zero, origins: [], originCount: 0n, originsTruncated: false, counters: { seen: 0n, requested: 0n, skippedUnrecognised: 0n, skippedMalformed: 0n, skippedDust: 0n, skippedNoGate: 0n, skippedPaused: 0n }, balance: 0n, reserves: 0n, debt: 0n };
  }
  const sys = resolveDeployment(opts).infrastructure.system;
  const rd = <F extends "seen" | "requested" | "skippedUnrecognised" | "skippedMalformed" | "skippedDust" | "skippedNoGate" | "skippedPaused">(fn: F) =>
    l.readContract({ address: watch, abi: wracklineWatchAbi, functionName: fn });
  const [active, gate, originCount, seen, requested, su, sm, sd, sg, sp, balance, reserves, debt] = await Promise.all([
    l.readContract({ address: watch, abi: wracklineWatchAbi, functionName: "active" }),
    l.readContract({ address: watch, abi: wracklineWatchAbi, functionName: "gate" }),
    l.readContract({ address: watch, abi: wracklineWatchAbi, functionName: "originCount" }),
    rd("seen"), rd("requested"), rd("skippedUnrecognised"), rd("skippedMalformed"), rd("skippedDust"), rd("skippedNoGate"), rd("skippedPaused"),
    l.getBalance({ address: watch }),
    l.readContract({ address: sys, abi: systemContractAbi, functionName: "reserves", args: [watch] }),
    l.readContract({ address: sys, abi: systemContractAbi, functionName: "debt", args: [watch] }),
  ]);
  // The count comes from the contract at a caller-chosen address: never let it drive an unbounded loop.
  const n = originCount > BigInt(MAX_ENUMERATED) ? MAX_ENUMERATED : Number(originCount);
  const origins: WatchOriginInfo[] = await Promise.all(
    Array.from({ length: n }, async (_, i) => {
      const o = await l.readContract({ address: watch, abi: wracklineWatchAbi, functionName: "originAt", args: [BigInt(i)] });
      return { chainId: o.chainId, emitter: o.emitter, topic0: `0x${o.topic0.toString(16).padStart(64, "0")}` as Hex, kind: o.kind, minOriginAmount: o.minOriginAmount };
    }),
  );
  return { watch, hasCode, active, gate, origins, originCount, originsTruncated: originCount > BigInt(MAX_ENUMERATED), counters: { seen, requested, skippedUnrecognised: su, skippedMalformed: sm, skippedDust: sd, skippedNoGate: sg, skippedPaused: sp }, balance, reserves, debt };
}

/** The result of {@link diagnoseWatch}. */
export interface Diagnosis extends DiagnosisBase {
  watch: WatchState;
  gate?: GateState;
  /** Which gate was checked: the one passed in, the one the watch is bound to (no gate passed), or none. */
  gateChecked: "given" | "bound" | "none";
  /** Rough count of further events the watch can pay for. An estimate from live measurements, not a quote. */
  estimatedEventsRemaining: bigint;
}

const ZERO = "0x0000000000000000000000000000000000000000" as Address;

/**
 * Diagnose a watch, and optionally the gate it should be bound to. This is the detector for the failure the primitive
 * hides: a contract that owes money silently stops receiving events, with no error anywhere.
 *
 * Observed live (docs/EVIDENCE.md Run E): a watch with 0 REACT still received its FIRST event, ran, and then owed
 * 0.0188 REACT. Every later event was lost without any error. A watch "funded just enough for one event" therefore
 * looks healthy until the second. This function flags both the debt and the empty-funds precursor.
 */
export async function diagnoseWatch(clients: Clients, watch: Address, gate?: Address, opts?: DeploymentOptions): Promise<Diagnosis> {
  const proxy = resolveDeployment(opts).infrastructure.callbackProxy.baseSepolia;
  const w = await getWatchState(clients, watch, opts);
  // With no gate given, check the gate the watch is actually bound to: a bound gate in debt must not read as healthy.
  const gateAddr = gate ?? (w.hasCode && w.gate !== ZERO ? w.gate : undefined);
  const gateChecked: Diagnosis["gateChecked"] = gate ? "given" : gateAddr ? "bound" : "none";
  const g = gateAddr ? await getGateState(clients, gateAddr, opts) : undefined;
  const f: Finding[] = [];

  if (!w.hasCode) {
    f.push({ severity: "critical", code: "no-code", message: `No contract at ${watch} on Reactive Lasna. Wrong address or wrong chain.` });
    return { severity: "critical", healthy: false, findings: f, watch: w, gate: g, gateChecked, estimatedEventsRemaining: 0n, limits: LIMITS };
  }

  const funds = w.reserves + w.balance;
  const perEvent = OBSERVED_REACT_COST_PER_EVENT_WEI;
  const remaining = w.debt > 0n ? 0n : funds / perEvent;

  if (w.debt > 0n) {
    f.push({
      severity: "critical",
      code: "watch-in-debt",
      message: `The watch owes ${w.debt} wei of REACT to the system contract. It receives NO further events and nothing announces this. Events missed while in debt are not replayed.`,
      fix: "Call depositTo(watch) on the system contract with enough REACT to repay the debt and cover future events (prepareDepositToWatch).",
    });
  } else if (funds === 0n) {
    f.push({
      severity: "critical",
      code: "watch-unfunded",
      message: "The watch holds no REACT and has no reserves. It may still receive one event, but that event will put it in debt and every later event will be lost silently.",
      fix: "Fund it before any event arrives (prepareDepositToWatch).",
    });
  } else if (remaining < 5n) {
    f.push({
      severity: "warning",
      code: "watch-low-funds",
      message: `The watch can pay for roughly ${remaining} more event(s) at the observed ~0.02 REACT each. Running out puts it in debt.`,
      fix: "Top it up with depositTo(watch).",
    });
  } else {
    f.push({ severity: "ok", code: "watch-funded", message: `The watch has zero debt and can pay for roughly ${remaining} more events.` });
  }

  if (!w.active) f.push({ severity: "warning", code: "watch-paused", message: "The watch is PAUSED: its subscriptions are removed, it receives nothing until resumed, and origin events that happen meanwhile are not replayed. Commitments on its gate cannot be released by new events.", fix: "The watch's owner calls resume() (it covers any debt and resubscribes)." });
  if (w.counters.skippedPaused > 0n) f.push({ severity: "info", code: "skipped-paused", message: `${w.counters.skippedPaused} event(s) arrived while the watch was paused and were skipped. They are not replayed.` });
  if (w.gate === "0x0000000000000000000000000000000000000000") {
    f.push({ severity: "warning", code: "gate-not-set", message: "No gate is bound. Events are counted as skippedNoGate and no callback is requested.", fix: "Call setGate once, after deploying the gate with this watch as its callback sender." });
  }
  if (w.originCount === 0n) {
    f.push({ severity: "warning", code: "no-origins", message: "The watch has no configured origins. It is subscribed to nothing and can never request a callback." });
  }
  if (w.originsTruncated) {
    f.push({ severity: "warning", code: "origins-truncated", message: `The watch reports ${w.originCount} origins. Only the first ${MAX_ENUMERATED} were read, so the rest are unchecked. A count this large is implausible for a real watch.` });
  }
  const c = w.counters;
  if (c.skippedMalformed > 0n) f.push({ severity: "warning", code: "skipped-malformed", message: `${c.skippedMalformed} event(s) had a shape the decoder rejected. The origin's event layout may differ from what the watch expects.` });
  if (c.skippedUnrecognised > 0n) f.push({ severity: "info", code: "skipped-unrecognised", message: `${c.skippedUnrecognised} event(s) matched a subscription but not a configured (chain, emitter, topic).` });
  if (c.skippedDust > 0n) f.push({ severity: "info", code: "skipped-dust", message: `${c.skippedDust} event(s) were below the dust floor, in the origin's own units.` });
  if (c.seen === 0n) f.push({ severity: "info", code: "no-events-yet", message: "The watch has seen no events yet. If origin events have happened, its subscription may be dead (debt, wrong emitter, wrong topic)." });

  if (g && gateAddr) {
    if (!g.hasCode) {
      f.push({ severity: "critical", code: "gate-no-code", message: `No contract at ${gateAddr} on Base Sepolia.` });
    } else {
      if (g.callbackSender.toLowerCase() !== watch.toLowerCase()) {
        f.push({ severity: "critical", code: "gate-wrong-sender", message: `The gate trusts ${g.callbackSender}, not this watch. Every callback will be rejected. The gate's sender is immutable: redeploy the gate, then the watch.` });
      }
      if (w.gate.toLowerCase() !== gateAddr.toLowerCase() && w.gate !== ZERO) {
        f.push({ severity: "critical", code: "watch-wrong-gate", message: `The watch points at ${w.gate}, not ${gateAddr}. setGate is one-shot: redeploy the watch.` });
      }
      if (g.serviceProvider.toLowerCase() !== proxy.toLowerCase()) {
        f.push({ severity: "critical", code: "gate-wrong-proxy", message: `The gate's service provider is ${g.serviceProvider}, not the Base Sepolia callback proxy. Immutable: redeploy.` });
      }
      f.push(...proxyFundingFindings("gate", `The gate ${gateAddr}`, g, "no payout is released"));
    }
  }

  const severity = worstSeverity(f);
  return { severity, healthy: isHealthy(severity), findings: f, watch: w, gate: g, gateChecked, estimatedEventsRemaining: remaining, limits: LIMITS };
}

// ---------------------------------------------------------------------------------------------------------------
// Prepared (unsigned) transactions. None of these sign. The caller's wallet does.
// ---------------------------------------------------------------------------------------------------------------

/** Parameters of {@link prepareCommit}. */
export interface CommitParams {
  originChainId: number | bigint;
  originContract: Address;
  /** The origin event's topic1: a Cleara obligationId or a Talos sagaId. */
  key: Hex;
  /**
   * The account that will SIGN and send the commit (the connected wallet). The gate binds the commitment id to it, so a
   * different sender creates a different commitment than the id this returns.
   */
  sponsor: Address;
  beneficiary: Address;
  token: Address;
  /** Payout in the token's own units. NOT the origin's reported amount. */
  amount: bigint;
  /** Release only if the origin event reports at least this, in the ORIGIN's own units. Default 0. */
  minOriginAmount?: bigint;
  /** Unix seconds. Must be at least now + the gate's MIN_RECLAIM_DELAY, or the commit reverts. */
  reclaimAfter: bigint;
  /**
   * Only this origin event signature may release the commitment, for example `TOPICS.talosSagaRecovered` so a rolled-back
   * saga cannot pay. 0 (default) accepts any event the watch delivers for the key.
   */
  requiredTopic0?: bigint | Hex;
}

const UINT128_MAX = 2n ** 128n - 1n;
const UINT64_MAX = 2n ** 64n - 1n;

/** A human name for a topic0, when it is one of the origin events this stack knows. */
export function outcomeLabel(topic0: Hex | bigint): string {
  const t = typeof topic0 === "bigint" ? topicHex(topic0) : (topic0.toLowerCase() as Hex);
  if (BigInt(t) === 0n) return "any watched event for the key";
  if (t === TOPICS.talosSagaRecovered) return "Talos SagaRecovered only";
  if (t === TOPICS.talosSagaRolledBack) return "Talos SagaRolledBack only";
  if (t === TOPICS.clearaSettlementExecuted) return "Cleara SettlementExecuted only";
  return `only events with topic0 ${t}`;
}

/** The id `commit` will assign for these parameters: bound to `p.sponsor` and `p.requiredTopic0`. */
export function commitmentIdForParams(p: Pick<CommitParams, "originChainId" | "originContract" | "key" | "sponsor" | "requiredTopic0">): Hex {
  return commitmentIdOf(p.originChainId, p.originContract, p.key, p.sponsor, p.requiredTopic0 ?? 0n);
}

/**
 * Two transactions: approve the token for the gate, then commit. COMMIT BEFORE THE ORIGIN EVENT. Both must be sent by
 * `p.sponsor`: the commitment id (in the commit's description; also {@link commitmentIdForParams}) is bound to it.
 *
 * @throws {@link WracklineError} `INVALID_ARGUMENT` for an amount outside uint128, a negative minimum, a `reclaimAfter`
 * outside uint64, a missing sponsor or a malformed `requiredTopic0`.
 */
export function prepareCommit(gate: Address, p: CommitParams): PreparedTx[] {
  const chainId = CHAINS.baseSepolia.chain.id;
  assertNonNegativeBigint(p.amount, "amount");
  if (p.amount === 0n || p.amount > UINT128_MAX) throw new WracklineError("INVALID_ARGUMENT", "amount must be between 1 and 2^128-1 base units");
  const minOrigin = p.minOriginAmount ?? 0n;
  assertNonNegativeBigint(minOrigin, "minOriginAmount");
  if (minOrigin > UINT128_MAX) throw new WracklineError("INVALID_ARGUMENT", "minOriginAmount must fit in uint128");
  assertNonNegativeBigint(p.reclaimAfter, "reclaimAfter");
  if (p.reclaimAfter > UINT64_MAX) throw new WracklineError("INVALID_ARGUMENT", "reclaimAfter must fit in uint64 (unix seconds)");
  const required = topic0AsUint(p.requiredTopic0);
  const id = commitmentIdOf(p.originChainId, p.originContract, p.key, p.sponsor, required);
  return [
    {
      chain: "baseSepolia", chainId, to: p.token, value: 0n,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [gate, p.amount] }),
      description: `Approve the gate ${gate} to pull exactly ${p.amount} base units of the payout token ${p.token} from the sender ${p.sponsor}.`,
      requires: ["The sender holds at least that many tokens.", `The sender is ${p.sponsor}, the account that will also send the commit.`],
    },
    {
      chain: "baseSepolia", chainId, to: gate, value: 0n,
      data: encodeFunctionData({
        abi: wracklineGateAbi, functionName: "commit",
        args: [{ originChainId: BigInt(p.originChainId), originContract: p.originContract, key: p.key, beneficiary: p.beneficiary, token: p.token, amount: p.amount, minOriginAmount: minOrigin, reclaimAfter: p.reclaimAfter, requiredTopic0: required }],
      }),
      description: `Lock ${p.amount} base units of ${p.token} in the gate ${gate} for ${p.beneficiary} as commitment ${id} (sponsor ${p.sponsor}). It can be released only by a proof of the origin event with key ${p.key} from ${p.originContract} on chain ${p.originChainId}, ${outcomeLabel(required)}, with an origin amount of at least ${minOrigin}, recorded AFTER this commit. Release is a separate transaction anyone can send once the proof lands. The sponsor may reclaim it at or after ${p.reclaimAfter}, even if a proof has landed but nobody has released yet. COMMIT BEFORE THE EVENT: a proof recorded before this commit can never release it.`,
      requires: [
        "The approve transaction above has been mined.",
        `The sender is ${p.sponsor}: the commitment id ${id} is bound to the sender.`,
        "reclaimAfter is at least the chain's time plus the gate's MIN_RECLAIM_DELAY.",
        "This sponsor has no commitment yet for this (originChainId, originContract, key, requiredTopic0).",
        "The token delivers exactly `amount` (fee-on-transfer tokens are refused).",
      ],
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Proofs and release (audit C-05): the callback records a proof; anyone then releases a matching commitment.
// ---------------------------------------------------------------------------------------------------------------

/** A proof the gate recorded for one delivered origin log, as {@link getProof} reads it (`proofOf(eventId)`). */
export interface Proof {
  eventId: Hex;
  /** False if no callback has delivered this origin log (the gate's `seq` is 0). */
  exists: boolean;
  /** `keyIdOf(originChainId, originContract, key)` of the origin log. */
  keyId: Hex;
  /** The origin log's topic0 (which outcome it is), 32-byte hex. */
  topic0: Hex;
  /** The origin's reported amount, in the ORIGIN's units, saturated at 2^128-1. */
  originAmount: bigint;
  /** Position in the gate's commit/proof sequence. Releases only commitments with a smaller `createdSeq`. */
  seq: bigint;
  originTxHash: Hex;
}

/** Read the proof the gate holds for an origin log (`proofOf`). One that was never delivered reads `exists: false`. */
export async function getProof(clients: Clients, gate: Address, eventId: Hex): Promise<Proof> {
  assertHexBytes(eventId, 32, "eventId");
  const p = await clients.baseSepolia.readContract({ address: gate, abi: wracklineGateAbi, functionName: "proofOf", args: [eventId] });
  return { eventId, exists: p.seq !== 0n, keyId: p.keyId, topic0: topicHex(p.topic0), originAmount: p.originAmount, seq: BigInt(p.seq), originTxHash: p.originTxHash };
}

/** Why `release(commitment, proof)` would revert, by the gate's error name. Same order as the contract checks them. */
export type ReleaseBlocker = "NotFunded" | "NotProven" | "WrongKey" | "WrongOutcome" | "ProvenBeforeCommit" | "BelowMinimum";

/** The result of {@link checkRelease}. */
export interface ReleaseCheck {
  ok: boolean;
  /** Empty when `ok`. */
  blockers: { code: ReleaseBlocker; message: string }[];
}

/**
 * Would `release(commitment.commitmentId, proof.eventId)` succeed? Offline: the same checks, in the same order, as
 * `WracklineGate.release`. Reads nothing. A passing check is not a promise: a reclaim can still land first.
 */
export function checkRelease(c: Pick<Commitment, "status" | "keyId" | "requiredTopic0" | "createdSeq" | "minOriginAmount">, p: Pick<Proof, "exists" | "keyId" | "topic0" | "seq" | "originAmount">): ReleaseCheck {
  const blockers: ReleaseCheck["blockers"] = [];
  if (c.status !== "Funded") blockers.push({ code: "NotFunded", message: `The commitment is ${c.status}, not Funded.` });
  if (!p.exists) blockers.push({ code: "NotProven", message: "The gate holds no proof for this event: no callback has delivered it." });
  else {
    if (p.keyId.toLowerCase() !== c.keyId.toLowerCase()) blockers.push({ code: "WrongKey", message: "The proof is for a different origin key than the commitment." });
    if (BigInt(c.requiredTopic0) !== 0n && BigInt(c.requiredTopic0) !== BigInt(p.topic0)) blockers.push({ code: "WrongOutcome", message: `The commitment accepts ${outcomeLabel(c.requiredTopic0)}; the proof is ${outcomeLabel(p.topic0)}.` });
    if (p.seq < c.createdSeq) blockers.push({ code: "ProvenBeforeCommit", message: `The proof (seq ${p.seq}) was recorded before the commit (seq ${c.createdSeq}). Commit before the event: it can never release this commitment.` });
    if (p.originAmount < c.minOriginAmount) blockers.push({ code: "BelowMinimum", message: `The origin reported ${p.originAmount}, below the commitment's minimum ${c.minOriginAmount} (origin units). A later, larger event for the key can still release it.` });
  }
  return { ok: blockers.length === 0, blockers };
}

/** One `Proven` log found by {@link findProof}, with the stored proof it refers to. */
export interface ProofCandidate {
  proof: Proof;
  /** The callback transaction that recorded it. `0x` when the proof was found by the gate's direct lookup. */
  txHash: Hex;
  /** Block of that transaction. `0n` when the proof was found by the gate's direct lookup. */
  blockNumber: bigint;
  /** Why this proof cannot release the commitment. Empty: it can. */
  blockers: ReleaseCheck["blockers"];
}

/** The result of {@link findProof}. */
export interface ProofSearch {
  commitment: Commitment;
  /** The proof to release with: the first candidate found (newest first) with no blockers. Absent if none was found. */
  match?: ProofCandidate;
  /** Every `Proven` log for the commitment's key (and outcome) seen in the scanned range, newest first. */
  candidates: ProofCandidate[];
  scannedFromBlock: bigint;
  scannedToBlock: bigint;
  requestedFromBlock: bigint;
  windows: number;
  /**
   * True if the answer is final: a match was found, or the scan reached a proof recorded before the commit (nothing older
   * can match) or the requested floor. Only then does "no match" mean there is none in that range.
   */
  complete: boolean;
  /** "window-cap": stopped at `maxWindows`. "limit": stopped after `limit` candidates. null: not cut short. */
  truncated: "window-cap" | "limit" | null;
}

/** Default cap on `eth_getLogs` calls per findProof scan (400 windows of 200 blocks, about 4.4 hours of Base Sepolia). */
export const PROOF_SCAN_MAX_WINDOWS = 400;

/**
 * The newest proof already on the gate that would release `commitmentId` now, read with one `releasingProofOf` call
 * (audit R-01: the gate keeps a per-key proof list). `null` if none, or if the commitment is not Funded.
 */
export async function getReleasingProof(clients: Clients, gate: Address, commitmentId: Hex): Promise<Hex | null> {
  assertHexBytes(commitmentId, 32, "commitmentId");
  const id = (await clients.baseSepolia.readContract({ address: gate, abi: wracklineGateAbi, functionName: "releasingProofOf", args: [commitmentId] })) as Hex;
  return /^0x0{64}$/.test(id) ? null : id;
}

/**
 * Find the `Proven` event that can release a commitment. First asks the gate directly ({@link getReleasingProof}); if
 * it names a proof, that is the match and no logs are scanned. Otherwise falls back to `getLogs` on the gate filtered by the commitment's `keyId`
 * (and by its `requiredTopic0`, when set), walking back from the head in windows the RPC accepts. Each candidate's
 * stored proof is read and checked with {@link checkRelease}: `match` is a proof with `seq > createdSeq` and
 * `originAmount >= minOriginAmount` (and the right outcome). The walk stops at the first match, at a proof older than
 * the commit (seq only grows, so nothing further back can match), at the floor (`fromBlock`, or `lookbackSeconds`,
 * default 6 h), after `limit` candidates (default 20) or after `maxWindows` windows (default 400).
 *
 * @throws {@link WracklineError} `INVALID_ARGUMENT` if the commitment does not exist or an option is malformed.
 */
export async function findProof(
  clients: Clients,
  gate: Address,
  commitmentOrId: Hex | Commitment,
  opts: { lookbackSeconds?: number; fromBlock?: bigint; toBlock?: bigint; maxWindows?: number; limit?: number; signal?: AbortSignal } = {},
): Promise<ProofSearch> {
  if (opts.lookbackSeconds !== undefined) assertNonNegativeNumber(opts.lookbackSeconds, "lookbackSeconds");
  const maxWindows = opts.maxWindows ?? PROOF_SCAN_MAX_WINDOWS;
  assertPositiveInteger(maxWindows, "maxWindows");
  const limit = opts.limit ?? 20;
  assertPositiveInteger(limit, "limit");
  const commitment = typeof commitmentOrId === "string" ? await getCommitmentById(clients, gate, commitmentOrId) : commitmentOrId;
  if (!commitment.exists) throw new WracklineError("INVALID_ARGUMENT", `No commitment ${commitment.commitmentId} on the gate ${gate}.`);
  if (commitment.status === "Funded") {
    // A gate without the view (or a failed read) falls back to the log scan below.
    const direct = await getReleasingProof(clients, gate, commitment.commitmentId).catch(() => null);
    if (direct) {
      const proof = await getProof(clients, gate, direct);
      const { blockers } = checkRelease(commitment, proof);
      if (blockers.length === 0) {
        const head = await clients.baseSepolia.getBlockNumber();
        const match = { proof, txHash: "0x" as Hex, blockNumber: 0n, blockers };
        return { commitment, match, candidates: [match], scannedFromBlock: head, scannedToBlock: head, requestedFromBlock: head, windows: 0, complete: true, truncated: null };
      }
    }
  }
  const info = CHAINS.baseSepolia;
  const client = clients.baseSepolia;
  const head = opts.toBlock ?? (await client.getBlockNumber());
  const lookback = BigInt(Math.ceil((opts.lookbackSeconds ?? 6 * 3600) * info.blocksPerSecond));
  const floor = opts.fromBlock ?? (head > lookback ? head - lookback : 0n);
  const required = BigInt(commitment.requiredTopic0);
  const candidates: ProofCandidate[] = [];
  let to = head, windows = 0, lowest = head + 1n;
  let reachedFloor = to < floor, reachedCommit = false;
  let stoppedBy: ProofSearch["truncated"] = null;
  let found: ProofCandidate | undefined;
  while (!reachedFloor && !reachedCommit && !found) {
    throwIfAborted(opts.signal);
    if (candidates.length >= limit) { stoppedBy = "limit"; break; }
    if (windows >= maxWindows) { stoppedBy = "window-cap"; break; }
    const from = to - info.maxLogRange + 1n > floor ? to - info.maxLogRange + 1n : floor;
    windows++;
    const logs = await client.getLogs({
      address: gate, event: PROVEN_EVENT, fromBlock: from, toBlock: to,
      args: required !== 0n ? { keyId: commitment.keyId, topic0: required } : { keyId: commitment.keyId },
    });
    lowest = from;
    for (const l of [...logs].reverse()) {
      const eventId = (l.args as { eventId?: Hex }).eventId;
      if (!eventId) continue;
      const proof = await getProof(clients, gate, eventId);
      const { blockers } = checkRelease(commitment, proof);
      const cand = { proof, txHash: l.transactionHash as Hex, blockNumber: l.blockNumber as bigint, blockers };
      candidates.push(cand);
      if (blockers.length === 0) { found = cand; break; }
      // seq only grows: a proof older than the commit means everything further back is older too.
      if (proof.exists && proof.seq < commitment.createdSeq) { reachedCommit = true; break; }
    }
    if (found) break;
    if (from === floor) { reachedFloor = true; break; }
    to = from - 1n;
  }
  const complete = !!found || reachedCommit || reachedFloor;
  return {
    commitment, match: found, candidates, scannedFromBlock: windows > 0 ? lowest : floor, scannedToBlock: head, requestedFromBlock: floor,
    windows, complete, truncated: complete ? null : stoppedBy,
  };
}

/**
 * An unsigned `release(commitmentId, eventId)`: pay a funded commitment's beneficiary against a recorded proof. Anyone
 * may send it; it can only pay the commitment's beneficiary. Find `eventId` with {@link findProof}.
 */
export function prepareRelease(gate: Address, commitmentId: Hex, eventId: Hex): PreparedTx {
  assertHexBytes(commitmentId, 32, "commitmentId");
  assertHexBytes(eventId, 32, "eventId");
  return {
    chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to: gate, value: 0n,
    data: encodeFunctionData({ abi: wracklineGateAbi, functionName: "release", args: [commitmentId, eventId] }),
    description: `Release commitment ${commitmentId} on the gate ${gate} against the proof of origin event ${eventId}. It pays the commitment's committed amount to its recorded beneficiary (or escrows it if the transfer fails) and emits the Wracklined receipt. Anyone may send it; it cannot pay anyone else.`,
    requires: [
      "The commitment is Funded (not released, not reclaimed).",
      "The gate holds a proof for this event (its Proven event was emitted by a delivered callback).",
      "The proof is for the commitment's key and, if the commitment names one, its outcome (topic0).",
      "The proof was recorded after the commit, and its origin amount is at least the commitment's minimum.",
    ],
  };
}

/** An unsigned `reclaim(commitmentId)`: return an unreleased commitment to its sponsor after `reclaimAfter`. */
export function prepareReclaim(gate: Address, commitmentId: Hex): PreparedTx {
  return {
    chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to: gate, value: 0n,
    data: encodeFunctionData({ abi: wracklineGateAbi, functionName: "reclaim", args: [commitmentId] }),
    description: `Return the unreleased commitment ${commitmentId} on the gate ${gate} to its sponsor. The only recovery when no origin event comes.`,
    requires: ["The sender is the sponsor.", "The commitment is Funded.", "The chain's time is at or after reclaimAfter.", "No proof recorded on the gate would release it (otherwise ReleasableByProof: send release instead)."],
  };
}

/** An unsigned `claim(token)`: withdraw a payout that was credited to escrow because the direct transfer failed. */
export function prepareClaim(gate: Address, token: Address): PreparedTx {
  return {
    chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to: gate, value: 0n,
    data: encodeFunctionData({ abi: wracklineGateAbi, functionName: "claim", args: [token] }),
    description: `Withdraw the sender's escrowed payout in ${token} from the gate ${gate} (a payout that could not be sent directly).`,
    requires: ["The sender is the beneficiary with a non-zero escrowed balance in this token."],
  };
}

/**
 * Fund a watch on Reactive Lasna through the system contract's `depositTo`. It repays debt first and credits the rest to
 * reserves, which is what pays for later events. Verified live: depositing 1 REACT on a watch owing 0.0188 REACT left
 * debt 0 and reserves 0.9812 REACT, exactly.
 */
export function prepareDepositToWatch(watch: Address, valueWei: bigint, opts?: DeploymentOptions): PreparedTx {
  assertNonNegativeBigint(valueWei, "valueWei");
  const system = resolveDeployment(opts).infrastructure.system;
  return {
    chain: "lasna", chainId: CHAINS.lasna.chain.id, to: system, value: valueWei,
    data: encodeFunctionData({ abi: systemContractAbi, functionName: "depositTo", args: [watch] }),
    description: `Send ${valueWei} wei (${formatEther(valueWei)} REACT) to the Reactive system contract ${system} on Lasna for ${watch}: repay its debt first, then credit the rest to its reserves. Missed events are not replayed.`,
    requires: ["The sender holds the REACT sent as value on Lasna."],
  };
}

/** Fund a gate at the Base Sepolia callback proxy. It pays for every callback in ETH. */
export function prepareDepositToGate(gate: Address, valueWei: bigint, opts?: DeploymentOptions): PreparedTx {
  assertNonNegativeBigint(valueWei, "valueWei");
  const proxy = resolveDeployment(opts).infrastructure.callbackProxy.baseSepolia;
  return {
    chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to: proxy, value: valueWei,
    data: encodeFunctionData({ abi: callbackProxyAbi, functionName: "depositTo", args: [gate] }),
    description: `Send ${valueWei} wei (${formatEther(valueWei)} ETH) to the Base Sepolia callback proxy ${proxy} for ${gate}: repay its debt first, then credit the rest to its reserves.`,
    requires: ["The sender holds the ETH sent as value on Base Sepolia."],
  };
}

/**
 * An unsigned `coverDebt()` on a reactive contract (Lasna) or a callback contract (Base Sepolia): settle its debt from its
 * own balance. Note the argument order: chain first, unlike the other `prepare*` functions.
 */
export function prepareCoverDebt(chain: "lasna" | "baseSepolia", contract: Address): PreparedTx {
  return {
    chain, chainId: CHAINS[chain].chain.id, to: contract, value: 0n,
    data: encodeFunctionData({ abi: wracklineGateAbi, functionName: "coverDebt" }),
    description: `Settle the outstanding debt of ${contract} on ${chain} from that contract's own balance. Callable by anyone.`,
    requires: ["The contract holds enough balance to cover the debt."],
  };
}

