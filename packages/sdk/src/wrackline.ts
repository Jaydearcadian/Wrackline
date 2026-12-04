import { encodeFunctionData, erc20Abi, type Address, type Hex, type PublicClient } from "viem";
import { wracklineGateAbi, wracklineWatchAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { DEPLOYMENTS } from "./deployments.js";
import { commitmentIdOf } from "./ids.js";
import { LIMITS, OBSERVED_REACT_COST_PER_EVENT_WEI } from "./limits.js";
import type { Finding, PreparedTx, Severity } from "./types.js";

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

export const COMMITMENT_STATUS = ["None", "Funded", "Released", "Reclaimed"] as const;
export type CommitmentStatus = (typeof COMMITMENT_STATUS)[number];

export interface Commitment {
  commitmentId: Hex;
  exists: boolean;
  status: CommitmentStatus;
  sponsor: Address;
  beneficiary: Address;
  token: Address;
  amount: bigint;
  minOriginAmount: bigint;
  /** Unix seconds. The sponsor may reclaim at or after this chain time. */
  reclaimAfter: bigint;
  /** Chain time read at the same moment, so `reclaimable` is not judged against the caller's clock. */
  chainTime: bigint;
  /** True only if the commitment is Funded and the chain's own clock has passed `reclaimAfter`. */
  reclaimable: boolean;
}

/** Read one commitment from the gate. `key` is the origin event's topic1: a Cleara obligationId or a Talos sagaId. */
export async function getCommitment(
  clients: Clients,
  args: { gate: Address; originChainId: number | bigint; originContract: Address; key: Hex },
): Promise<Commitment> {
  const id = commitmentIdOf(args.originChainId, args.originContract, args.key);
  return getCommitmentById(clients, args.gate, id);
}

export async function getCommitmentById(clients: Clients, gate: Address, commitmentId: Hex): Promise<Commitment> {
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
    chainTime: block.timestamp,
    reclaimable: status === "Funded" && block.timestamp >= BigInt(raw.reclaimAfter),
  };
}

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
export async function getProxyFunding(clients: Clients, contract: Address): Promise<ProxyFunding> {
  const c = clients.baseSepolia;
  const proxy = DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia;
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

export async function getGateState(clients: Clients, gate: Address): Promise<GateState> {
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
    getProxyFunding(clients, gate),
  ]);
  return { gate, hasCode, callbackSender, serviceProvider, minReclaimDelaySeconds: BigInt(minDelay), releasedCount, ...funding };
}

export interface WatchOriginInfo {
  chainId: bigint;
  emitter: Address;
  topic0: Hex;
  kind: number;
  minOriginAmount: bigint;
}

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
  };
  /** REACT held by the contract itself. */
  balance: bigint;
  /** REACT credited to the contract at the system contract. This, not `balance`, pays for `react()` after a deposit. */
  reserves: bigint;
  /** REACT owed to the system contract. Non-zero means the watch receives NO further events. */
  debt: bigint;
}

export async function getWatchState(clients: Clients, watch: Address): Promise<WatchState> {
  const l = clients.lasna;
  const code = await l.getCode({ address: watch });
  const hasCode = !!code && code !== "0x";
  const zero = "0x0000000000000000000000000000000000000000" as Address;
  if (!hasCode) {
    return { watch, hasCode, active: false, gate: zero, origins: [], originCount: 0n, originsTruncated: false, counters: { seen: 0n, requested: 0n, skippedUnrecognised: 0n, skippedMalformed: 0n, skippedDust: 0n, skippedNoGate: 0n }, balance: 0n, reserves: 0n, debt: 0n };
  }
  const sys = DEPLOYMENTS.infrastructure.system;
  const rd = <F extends "seen" | "requested" | "skippedUnrecognised" | "skippedMalformed" | "skippedDust" | "skippedNoGate">(fn: F) =>
    l.readContract({ address: watch, abi: wracklineWatchAbi, functionName: fn });
  const [active, gate, originCount, seen, requested, su, sm, sd, sg, balance, reserves, debt] = await Promise.all([
    l.readContract({ address: watch, abi: wracklineWatchAbi, functionName: "active" }),
    l.readContract({ address: watch, abi: wracklineWatchAbi, functionName: "gate" }),
    l.readContract({ address: watch, abi: wracklineWatchAbi, functionName: "originCount" }),
    rd("seen"), rd("requested"), rd("skippedUnrecognised"), rd("skippedMalformed"), rd("skippedDust"), rd("skippedNoGate"),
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
  return { watch, hasCode, active, gate, origins, originCount, originsTruncated: originCount > BigInt(MAX_ENUMERATED), counters: { seen, requested, skippedUnrecognised: su, skippedMalformed: sm, skippedDust: sd, skippedNoGate: sg }, balance, reserves, debt };
}

export interface Diagnosis {
  /** Worst severity among the findings. */
  severity: Severity;
  /** True only if there is nothing at `warning` or above. */
  healthy: boolean;
  findings: Finding[];
  watch: WatchState;
  gate?: GateState;
  /** Which gate was checked: the one passed in, the one the watch is bound to (no gate passed), or none. */
  gateChecked: "given" | "bound" | "none";
  /** Rough count of further events the watch can pay for. An estimate from live measurements, not a quote. */
  estimatedEventsRemaining: bigint;
  limits: readonly { id: string; text: string }[];
}

const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const RANK: Record<Severity, number> = { ok: 0, info: 1, warning: 2, critical: 3 };
const worst = (fs: Finding[]): Severity => fs.reduce<Severity>((w, f) => (RANK[f.severity] > RANK[w] ? f.severity : w), "ok");

/**
 * Diagnose a watch, and optionally the gate it should be bound to. This is the detector for the failure the primitive
 * hides: a contract that owes money silently stops receiving events, with no error anywhere.
 *
 * Observed live (docs/EVIDENCE.md Run E): a watch with 0 REACT still received its FIRST event, ran, and then owed
 * 0.0188 REACT. Every later event was lost without any error. A watch "funded just enough for one event" therefore
 * looks healthy until the second. This function flags both the debt and the empty-funds precursor.
 */
export async function diagnoseWatch(clients: Clients, watch: Address, gate?: Address): Promise<Diagnosis> {
  const w = await getWatchState(clients, watch);
  // With no gate given, check the gate the watch is actually bound to: a bound gate in debt must not read as healthy.
  const gateAddr = gate ?? (w.hasCode && w.gate !== ZERO ? w.gate : undefined);
  const gateChecked: Diagnosis["gateChecked"] = gate ? "given" : gateAddr ? "bound" : "none";
  const g = gateAddr ? await getGateState(clients, gateAddr) : undefined;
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

  if (!w.active) f.push({ severity: "info", code: "watch-paused", message: "The watch is paused: its subscriptions are removed and it receives nothing until resumed." });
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
      if (g.serviceProvider.toLowerCase() !== DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia.toLowerCase()) {
        f.push({ severity: "critical", code: "gate-wrong-proxy", message: `The gate's service provider is ${g.serviceProvider}, not the Base Sepolia callback proxy. Immutable: redeploy.` });
      }
      f.push(...proxyFundingFindings("gate", `The gate ${gateAddr}`, g, "no payout is released"));
    }
  }

  const severity = worst(f);
  return { severity, healthy: RANK[severity] < RANK.warning, findings: f, watch: w, gate: g, gateChecked, estimatedEventsRemaining: remaining, limits: LIMITS };
}

// ---------------------------------------------------------------------------------------------------------------
// Prepared (unsigned) transactions. None of these sign. The caller's wallet does.
// ---------------------------------------------------------------------------------------------------------------

export interface CommitParams {
  originChainId: number | bigint;
  originContract: Address;
  /** The origin event's topic1: a Cleara obligationId or a Talos sagaId. */
  key: Hex;
  beneficiary: Address;
  token: Address;
  /** Payout in the token's own units. NOT the origin's reported amount. */
  amount: bigint;
  /** Release only if the origin event reports at least this, in the ORIGIN's own units. Default 0. */
  minOriginAmount?: bigint;
  /** Unix seconds. Must be at least now + the gate's MIN_RECLAIM_DELAY, or the commit reverts. */
  reclaimAfter: bigint;
}

/** Two transactions: approve the token for the gate, then commit. COMMIT BEFORE THE ORIGIN EVENT. */
export function prepareCommit(gate: Address, p: CommitParams): PreparedTx[] {
  const chainId = CHAINS.baseSepolia.chain.id;
  return [
    {
      chain: "baseSepolia", chainId, to: p.token, value: 0n,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [gate, p.amount] }),
      description: `Approve the gate to pull exactly ${p.amount} units of the payout token.`,
      requires: ["The sender holds at least that many tokens."],
    },
    {
      chain: "baseSepolia", chainId, to: gate, value: 0n,
      data: encodeFunctionData({
        abi: wracklineGateAbi, functionName: "commit",
        args: [{ originChainId: BigInt(p.originChainId), originContract: p.originContract, key: p.key, beneficiary: p.beneficiary, token: p.token, amount: p.amount, minOriginAmount: p.minOriginAmount ?? 0n, reclaimAfter: p.reclaimAfter }],
      }),
      description: `Lock ${p.amount} units for ${p.beneficiary}, released only when the origin event with key ${p.key} is proven. COMMIT BEFORE THE EVENT: an event that arrives first is consumed and is not retroactively released.`,
      requires: [
        "The approve transaction above has been mined.",
        "reclaimAfter is at least the chain's time plus the gate's MIN_RECLAIM_DELAY.",
        "No commitment already exists for this (originChainId, originContract, key).",
        "The token delivers exactly `amount` (fee-on-transfer tokens are refused).",
      ],
    },
  ];
}

export function prepareReclaim(gate: Address, commitmentId: Hex): PreparedTx {
  return {
    chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to: gate, value: 0n,
    data: encodeFunctionData({ abi: wracklineGateAbi, functionName: "reclaim", args: [commitmentId] }),
    description: "Return an unreleased commitment to the sponsor. The only recovery when no origin event comes.",
    requires: ["The sender is the sponsor.", "The commitment is Funded.", "The chain's time is at or after reclaimAfter."],
  };
}

export function prepareClaim(gate: Address, token: Address): PreparedTx {
  return {
    chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to: gate, value: 0n,
    data: encodeFunctionData({ abi: wracklineGateAbi, functionName: "claim", args: [token] }),
    description: "Withdraw a payout that could not be sent directly and was credited to escrow.",
    requires: ["The sender is the beneficiary with a non-zero escrowed balance in this token."],
  };
}

/**
 * Fund a watch on Reactive Lasna through the system contract's `depositTo`. It repays debt first and credits the rest to
 * reserves, which is what pays for later events. Verified live: depositing 1 REACT on a watch owing 0.0188 REACT left
 * debt 0 and reserves 0.9812 REACT, exactly.
 */
export function prepareDepositToWatch(watch: Address, valueWei: bigint): PreparedTx {
  return {
    chain: "lasna", chainId: CHAINS.lasna.chain.id, to: DEPLOYMENTS.infrastructure.system, value: valueWei,
    data: encodeFunctionData({ abi: systemContractAbi, functionName: "depositTo", args: [watch] }),
    description: `Repay any debt of ${watch}, then credit the rest to its reserves. Missed events are not replayed.`,
    requires: ["The sender holds the REACT sent as value on Lasna."],
  };
}

/** Fund a gate at the Base Sepolia callback proxy. It pays for every callback in ETH. */
export function prepareDepositToGate(gate: Address, valueWei: bigint): PreparedTx {
  return {
    chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to: DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia, value: valueWei,
    data: encodeFunctionData({ abi: callbackProxyAbi, functionName: "depositTo", args: [gate] }),
    description: `Credit ${gate}'s reserves at the callback proxy, repaying any debt first.`,
    requires: ["The sender holds the ETH sent as value on Base Sepolia."],
  };
}

export function prepareCoverDebt(chain: "lasna" | "baseSepolia", contract: Address): PreparedTx {
  return {
    chain, chainId: CHAINS[chain].chain.id, to: contract, value: 0n,
    data: encodeFunctionData({ abi: wracklineGateAbi, functionName: "coverDebt" }),
    description: "Settle outstanding debt from the contract's own balance. Callable by anyone.",
    requires: ["The contract holds enough balance to cover the debt."],
  };
}

export type { PublicClient };
