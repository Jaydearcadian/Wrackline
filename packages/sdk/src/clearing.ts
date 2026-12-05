import { encodeFunctionData, erc20Abi, getAddress, parseAbiItem, type Address, type Hex } from "viem";
import { clearingEngineAbi, obligationLedgerAbi, settlementVaultAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { type DeploymentOptions } from "./config.js";
import { WracklineError } from "./errors.js";
import { assertNonNegativeNumber, assertPositiveInteger, throwIfAborted } from "./internal.js";
import { LIMITS } from "./limits.js";
import { fundingFindings, getReactiveHealth, type ReactiveHealth } from "./reactive.js";
import { isHealthy, worstSeverity, type DiagnosisBase, type Finding, type PreparedTx } from "./types.js";
import { getProxyFunding, proxyFundingFindings, type ProxyFunding } from "./wrackline.js";

/**
 * Reactive multilateral clearing slice.
 *
 * Debtors register what THEY owe on an ObligationLedger. A clearer closes the epoch. The ClearingEngine on Lasna nets
 * every obligation in the epoch and asks the SettlementVault to move only the net. A 3-party ring owing 240 gross moved 40
 * live (docs/EVIDENCE.md Run I).
 *
 * Scope: single token per ledger, and netting is within one chain. Cross-chain netting would need a bridge and a price and
 * is not attempted.
 *
 * Collateral (since the 2026-12 audit fixes): a debtor deposits into the SettlementVault FIRST; registering locks the
 * amount from that free balance for the epoch, so a shortfall cannot occur. Every finalised epoch gets exactly one
 * settlement callback (a balanced one with no payments, a failed one with an empty settlement), which returns every
 * remaining lock. If no settlement lands within the vault's SETTLEMENT_TIMEOUT after the close, anyone may `unwind`
 * the epoch and every lock is returned without netting.
 */

/** One registered obligation: the debtor owes the creditor `amount` (token base units) in `epoch`. */
export interface Obligation {
  epoch: bigint;
  seq: bigint;
  debtor: Address;
  creditor: Address;
  amount: bigint;
}

/** One payment of a netting result. */
export interface Payment {
  from: Address;
  to: Address;
  amount: bigint;
}

/**
 * The same multilateral netting the engine runs on-chain (`ClearingMath.clear`), in TypeScript, so a UI or an agent can
 * show the expected result BEFORE an epoch is closed. Greedy largest-payer to largest-receiver; at most n-1 payments.
 * A test checks it gives the same answer as the contract for the live epoch.
 */
export function netPositions(obligations: Pick<Obligation, "debtor" | "creditor" | "amount">[]): Map<Address, bigint> {
  const net = new Map<Address, bigint>();
  for (const [i, o] of obligations.entries()) {
    // Solidity compares addresses as values: "0xAb.." and "0xab.." are one party. Address keys are EIP-55 checksummed.
    // Anything that is not a 20-byte hex address (a scratchpad label such as "A") is kept exactly as given.
    const party = (v: unknown): Address => {
      if (typeof v !== "string" || v.length === 0) throw new WracklineError("INVALID_ARGUMENT", `obligation ${i}: debtor and creditor must be non-empty strings`);
      return (/^0x[0-9a-fA-F]{40}$/.test(v) ? getAddress(v.toLowerCase()) : v) as Address;
    };
    const debtor = party(o.debtor), creditor = party(o.creditor);
    if (typeof o.amount !== "bigint" || o.amount < 0n) throw new WracklineError("INVALID_ARGUMENT", `obligation ${i}: amount must be a non-negative bigint`);
    net.set(debtor, (net.get(debtor) ?? 0n) - o.amount);
    net.set(creditor, (net.get(creditor) ?? 0n) + o.amount);
  }
  return net;
}

/** The engine's hard cap on obligations in one epoch (`ClearingEngine.MAX_OBLIGATIONS`, and the ledger's `MAX_OBLIGATIONS_LIMIT`). */
export const ENGINE_MAX_OBLIGATIONS = 32;
/** Largest obligation amount the ledger accepts and the engine clears: 2^128-1 (`MAX_AMOUNT`). */
export const MAX_OBLIGATION_AMOUNT = 2n ** 128n - 1n;

/**
 * Why an epoch would not clear normally. The ledger's reasons (`refusedBy: "ledger"`) are reverts at registration; the
 * engine's (`refusedBy: "engine"`) make it mark the epoch FAILED and request an empty settlement, so every lock is
 * returned and nothing moves.
 */
export type ClearingRefusal =
  | "NoObligations" | "TooManyObligations" | "TooManyParticipants" | "AmountOutOfRange" | "InvalidParty" | "AmountTooSmall";

/** The result of {@link previewClearing}. */
export interface ClearingPreview {
  /** False if the ledger would refuse these obligations or the engine would fail the epoch (`reason` says why). */
  ok: boolean;
  /** Why it would not clear. The netting fields are still computed, but a failed epoch moves NOTHING. */
  reason?: ClearingRefusal;
  /** Who refuses: the ledger reverts the registration; the engine fails the epoch and returns every lock. */
  refusedBy?: "ledger" | "engine";
  /** Distinct parties after address normalisation. */
  participants: number;
  /** Sum of every obligation. */
  gross: bigint;
  /** Each party's net position (negative pays, positive receives), keyed by checksummed address. */
  net: Map<Address, bigint>;
  /** The payments the engine would make: at most participants - 1. Empty for a balanced epoch (it still gets one settlement callback). */
  payments: Payment[];
  /** Sum of the payments. */
  moved: bigint;
}

/** Limits {@link previewClearing} checks. Pass what `getLedgerState` and `getEngineState` read for the real stack. */
export interface ClearingLimits {
  /** The engine's `MAX_PARTICIPANTS` (the ledger's is never larger). */
  maxParticipants?: number | bigint;
  /** The ledger's `MAX_OBLIGATIONS_PER_EPOCH`. Always capped at {@link ENGINE_MAX_OBLIGATIONS}. */
  maxObligations?: number | bigint;
  /** The ledger's `MIN_AMOUNT`. */
  minAmount?: bigint;
}

const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

/**
 * Preview the engine's multilateral netting for a set of obligations, offline. Addresses are normalised, so differently
 * cased spellings of one address are one party. With the stack's limits (see {@link ClearingLimits}) it also says
 * whether the ledger would refuse the obligations (too small, too many) or the engine would fail the epoch (more than
 * the participant cap, more than 32 obligations, an amount outside 1..2^128-1, a zero or self party).
 */
export function previewClearing(obligations: Pick<Obligation, "debtor" | "creditor" | "amount">[], opts: ClearingLimits = {}): ClearingPreview {
  const net = netPositions(obligations);
  const gross = obligations.reduce((s, o) => s + o.amount, 0n);
  const parts = [...net.keys()];
  const bal = parts.map((p) => net.get(p)!);
  const payments: Payment[] = [];
  for (;;) {
    let payer = -1, receiver = -1, lo = 0n, hi = 0n;
    for (let i = 0; i < bal.length; i++) {
      if (bal[i]! < lo) { lo = bal[i]!; payer = i; }
      if (bal[i]! > hi) { hi = bal[i]!; receiver = i; }
    }
    if (payer < 0 || receiver < 0) break;
    const pay = -bal[payer]! < bal[receiver]! ? -bal[payer]! : bal[receiver]!;
    if (pay === 0n) break;
    payments.push({ from: parts[payer]!, to: parts[receiver]!, amount: pay });
    bal[payer]! += pay;
    bal[receiver]! -= pay;
  }
  const moved = payments.reduce((s, p) => s + p.amount, 0n);
  const base = { participants: net.size, gross, net, payments, moved };
  const refuse = (reason: ClearingRefusal, refusedBy: "ledger" | "engine"): ClearingPreview => ({ ok: false, reason, refusedBy, ...base });
  const lc = (v: string) => v.toLowerCase();
  // Ledger checks first (they revert the registration), then the engine's, in the order _tryClear applies them.
  const ledgerMax = opts.maxObligations !== undefined ? BigInt(opts.maxObligations) : undefined;
  if (ledgerMax !== undefined && BigInt(obligations.length) > ledgerMax) return refuse("TooManyObligations", "ledger");
  if (opts.minAmount !== undefined && obligations.some((o) => o.amount > 0n && o.amount < opts.minAmount!)) return refuse("AmountTooSmall", "ledger");
  if (obligations.length === 0) return refuse("NoObligations", "engine");
  if (obligations.length > ENGINE_MAX_OBLIGATIONS) return refuse("TooManyObligations", "engine");
  if (obligations.some((o) => o.amount === 0n || o.amount > MAX_OBLIGATION_AMOUNT)) return refuse("AmountOutOfRange", "engine");
  if (obligations.some((o) => lc(o.debtor) === ZERO_ADDR || lc(o.creditor) === ZERO_ADDR || lc(o.debtor) === lc(o.creditor))) return refuse("InvalidParty", "engine");
  if (opts.maxParticipants !== undefined && BigInt(net.size) > BigInt(opts.maxParticipants)) return refuse("TooManyParticipants", "engine");
  return { ok: true, ...base };
}

/** An obligation ledger, as `getLedgerState` reads it. */
export interface LedgerState {
  ledger: Address;
  token: Address;
  clearer: Address;
  /** The settlement vault collateral is locked in. The zero address until the deployer calls `bindVault`: `register` reverts. */
  vault: Address;
  /** True once `bindVault` has run. */
  vaultBound: boolean;
  maxObligationsPerEpoch: bigint;
  /** Distinct addresses (debtors and creditors) allowed in one epoch. */
  maxParticipants: bigint;
  /** Smallest obligation, in token units. */
  minAmount: bigint;
  /** The epoch new obligations go into. Closed epochs are all below this. */
  currentEpoch: bigint;
  currentEpochCount: bigint;
  /** Distinct participants in the open epoch so far. */
  currentEpochParticipants: bigint;
  /** Unix seconds when anyone (not only the clearer) may close the open epoch. 0 while it is empty. */
  openClosableAt: bigint;
}

/** Read a ledger on Base Sepolia: token, clearer, bound vault, caps, minimum, and the open epoch's counts. */
export async function getLedgerState(clients: Clients, ledger: Address): Promise<LedgerState> {
  const c = clients.baseSepolia;
  const r = (fn: "TOKEN" | "CLEARER" | "MAX_OBLIGATIONS_PER_EPOCH" | "MAX_PARTICIPANTS" | "MIN_AMOUNT" | "epoch" | "vault" | "openClosableAt") => c.readContract({ address: ledger, abi: obligationLedgerAbi, functionName: fn });
  const [token, clearer, max, maxP, min, epoch, vault, closable] = await Promise.all([r("TOKEN"), r("CLEARER"), r("MAX_OBLIGATIONS_PER_EPOCH"), r("MAX_PARTICIPANTS"), r("MIN_AMOUNT"), r("epoch"), r("vault"), r("openClosableAt")]);
  const [count, parts] = await Promise.all([
    c.readContract({ address: ledger, abi: obligationLedgerAbi, functionName: "obligationCount", args: [epoch as bigint] }),
    c.readContract({ address: ledger, abi: obligationLedgerAbi, functionName: "participantCount", args: [epoch as bigint] }),
  ]);
  return {
    ledger, token: token as Address, clearer: clearer as Address, vault: vault as Address, vaultBound: (vault as string).toLowerCase() !== ZERO_ADDR,
    maxObligationsPerEpoch: max as bigint, maxParticipants: maxP as bigint, minAmount: min as bigint,
    currentEpoch: epoch as bigint, currentEpochCount: count, currentEpochParticipants: parts, openClosableAt: closable as bigint,
  };
}

const REGISTERED = parseAbiItem("event ObligationRegistered(uint256 indexed epoch, uint256 indexed seq, address indexed debtor, address creditor, uint256 amount)");

/** Window caps for getEpochObligations: with a `fromBlock` floor (the ledger's deployment block) and without one. */
export const EPOCH_SCAN_MAX_WINDOWS = { withFromBlock: 2000, withoutFromBlock: 600 } as const;

/** The result of {@link getEpochObligations}. */
export interface EpochObligations {
  obligations: Obligation[];
  /** True only if every obligation the ledger counts for this epoch was found. */
  complete: boolean;
  /** `obligationCount(epoch)` read from the ledger. */
  expected: bigint;
  /** The lowest block actually queried (the scan walks backwards from `scannedToBlock`). */
  scannedFromBlock: bigint;
  scannedToBlock: bigint;
  /** The floor the scan was asked to reach. */
  requestedFromBlock: bigint;
  windows: number;
  /** "window-cap": the scan stopped at its window cap before reaching `requestedFromBlock`. null: it was not cut short. */
  truncated: "window-cap" | null;
}


/**
 * Read an epoch's obligations from the ledger's logs, walking back in windows the RPC accepts (Base Sepolia's public RPC
 * allows 200 blocks per query, about 40 seconds). `lookbackSeconds` bounds how far back to look. The walk is capped at
 * `maxWindows` RPC calls (default 2,000 with `fromBlock`, 600 without, which covers the 6 h default look-back). If the cap
 * stops it, `truncated` is "window-cap" and `scannedFromBlock` says how far back it got.
 */
export async function getEpochObligations(clients: Clients, ledger: Address, epoch: bigint, opts: { lookbackSeconds?: number; fromBlock?: bigint; toBlock?: bigint; maxWindows?: number; signal?: AbortSignal } = {}): Promise<EpochObligations> {
  if (opts.lookbackSeconds !== undefined) assertNonNegativeNumber(opts.lookbackSeconds, "lookbackSeconds");
  if (typeof epoch !== "bigint" || epoch < 0n) throw new WracklineError("INVALID_ARGUMENT", "epoch must be a non-negative bigint");
  const c = clients.baseSepolia;
  const info = CHAINS.baseSepolia;
  const maxWindows = opts.maxWindows ?? (opts.fromBlock !== undefined ? EPOCH_SCAN_MAX_WINDOWS.withFromBlock : EPOCH_SCAN_MAX_WINDOWS.withoutFromBlock);
  assertPositiveInteger(maxWindows, "maxWindows");
  const expected = await c.readContract({ address: ledger, abi: obligationLedgerAbi, functionName: "obligationCount", args: [epoch] });
  const head = opts.toBlock ?? (await c.getBlockNumber());
  const lookback = BigInt(Math.ceil((opts.lookbackSeconds ?? 6 * 3600) * info.blocksPerSecond));
  // Never search before `fromBlock` (pass the ledger's deployment block): nothing can be older, and every extra
  // 200-block window is another RPC round trip.
  const byTime = head > lookback ? head - lookback : 0n;
  const floor = opts.fromBlock !== undefined && opts.fromBlock > byTime ? opts.fromBlock : byTime;
  const found = new Map<bigint, Obligation>();
  let to = head;
  let windows = 0;
  let lowest = head + 1n;
  let truncated: EpochObligations["truncated"] = null;
  while (to >= floor && BigInt(found.size) < expected) {
    throwIfAborted(opts.signal);
    if (windows >= maxWindows) { truncated = "window-cap"; break; }
    const from = to - info.maxLogRange + 1n > floor ? to - info.maxLogRange + 1n : floor;
    windows++;
    const logs = await c.getLogs({ address: ledger, event: REGISTERED, args: { epoch }, fromBlock: from, toBlock: to });
    lowest = from;
    for (const l of logs) {
      const a = l.args as { epoch: bigint; seq: bigint; debtor: Address; creditor: Address; amount: bigint };
      found.set(a.seq, { epoch: a.epoch, seq: a.seq, debtor: a.debtor, creditor: a.creditor, amount: a.amount });
    }
    if (from === floor) break;
    to = from - 1n;
  }
  const obligations = [...found.values()].sort((x, y) => (x.seq < y.seq ? -1 : 1));
  return {
    obligations, complete: BigInt(obligations.length) === expected, expected,
    scannedFromBlock: windows > 0 ? lowest : floor, scannedToBlock: head, requestedFromBlock: floor, windows, truncated,
  };
}

/** The engine's progress on one epoch, as `getEngineEpoch` reads it. */
export interface EngineEpochState {
  engine: Address;
  epoch: bigint;
  /** Distinct obligations (by seq) the engine has seen, including rejected ones. */
  obligationsSeen: bigint;
  closeSeen: boolean;
  announcedCount: bigint;
  /** True once the epoch is FINALISED: cleared, or failed (see `failed`). */
  cleared: boolean;
  /** The engine failed the epoch (a rejected obligation, an out-of-range count, or the clearing math reverted). It requested an empty settlement, so the vault returns every lock and nothing moves. */
  failed: boolean;
  /** The close was seen but some obligations have not reached the engine yet. */
  waiting: boolean;
}

/** Read the engine's progress on one epoch: obligations seen, close seen, announced count, cleared, failed. */
export async function getEngineEpoch(clients: Clients, engine: Address, epoch: bigint): Promise<EngineEpochState> {
  const l = clients.lasna;
  const [seen, closeSeen, announced, cleared, failed] = await Promise.all([
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "obligationsSeen", args: [epoch] }),
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "closeSeen", args: [epoch] }),
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "announcedCount", args: [epoch] }),
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "cleared", args: [epoch] }),
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "failed", args: [epoch] }),
  ]);
  return { engine, epoch, obligationsSeen: seen, closeSeen, announcedCount: announced, cleared, failed, waiting: closeSeen && !cleared && seen < announced };
}

/** A clearing engine on Lasna, as `getEngineState` reads it. */
export interface EngineState {
  engine: Address;
  originChainId: bigint;
  ledger: Address;
  destinationChainId: bigint;
  vault: Address;
  seen: bigint;
  /** Epochs cleared normally (payments, or a balanced epoch with none). */
  epochsCleared: bigint;
  /** Epochs the engine failed (collateral returned, nothing moved). */
  epochsFailed: bigint;
  /** The engine's `MAX_PARTICIPANTS` (pass it to `previewClearing`). `null` if it could not be read. */
  maxParticipants: bigint | null;
  health: ReactiveHealth;
}

/** Read a clearing engine on Lasna: its bindings, counters (cleared and failed), participant cap and REACT funding. */
export async function getEngineState(clients: Clients, engine: Address, opts?: DeploymentOptions): Promise<EngineState> {
  const l = clients.lasna;
  const health = await getReactiveHealth(clients, engine, opts);
  const zero = ZERO_ADDR as Address;
  if (!health.hasCode) return { engine, originChainId: 0n, ledger: zero, destinationChainId: 0n, vault: zero, seen: 0n, epochsCleared: 0n, epochsFailed: 0n, maxParticipants: null, health };
  const r = (fn: "ORIGIN_CHAIN_ID" | "LEDGER" | "DESTINATION_CHAIN_ID" | "VAULT" | "seen" | "epochsCleared" | "epochsFailed") => l.readContract({ address: engine, abi: clearingEngineAbi, functionName: fn });
  const [o, led, dst, v, seen, cl, fl, maxP] = await Promise.all([
    r("ORIGIN_CHAIN_ID"), r("LEDGER"), r("DESTINATION_CHAIN_ID"), r("VAULT"), r("seen"), r("epochsCleared"), r("epochsFailed"),
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "MAX_PARTICIPANTS" }).then((x) => BigInt(x), () => null),
  ]);
  return { engine, originChainId: o as bigint, ledger: led as Address, destinationChainId: dst as bigint, vault: v as Address, seen: seen as bigint, epochsCleared: cl as bigint, epochsFailed: fl as bigint, maxParticipants: maxP, health };
}

/** How many entries of a vault's `lockersOf(epoch)` are returned at most. The ledger allows at most 8 participants. */
export const MAX_LOCKERS_READ = 32;

/** A settlement vault's view of one epoch, as `getSettlement` reads it. */
export interface SettlementView {
  vault: Address;
  engine: Address;
  token: Address;
  /** The settlement callback landed: payments made and every remaining lock returned. */
  settled: boolean;
  /** Nobody settled it in time and someone called `unwind`: every lock returned, nothing moved. */
  unwound: boolean;
  /** Unix seconds the ledger closed the epoch. 0 while it is open. */
  closedAt: bigint;
  /** Unix seconds from which anyone may `unwind` it. 0 while it is open. */
  unwindableAt: bigint;
  /** The vault's `SETTLEMENT_TIMEOUT` in seconds. */
  settlementTimeout: bigint;
  /** Chain time read at the same moment. */
  chainTime: bigint;
  /** True only if it is closed, neither settled nor unwound, and the chain's clock has reached `unwindableAt`. */
  unwindable: boolean;
  /** Accounts that locked collateral for this epoch (at most {@link MAX_LOCKERS_READ}). */
  lockers: Address[];
  /** For each account asked about: FREE (withdrawable) balance, and what it has locked in THIS epoch. */
  balances: { account: Address; balance: bigint; locked: bigint }[];
}

/**
 * Read a vault's view of one epoch: settled, unwound, closed/unwindable times by the chain's clock, the lockers, and for
 * each given account its free balance and its lock in this epoch. An account's total held is its free balance plus its
 * locks across every unsettled epoch (see {@link getCollateral}).
 */
export async function getSettlement(clients: Clients, vault: Address, epoch: bigint, accounts: Address[] = []): Promise<SettlementView> {
  if (typeof epoch !== "bigint" || epoch < 0n) throw new WracklineError("INVALID_ARGUMENT", "epoch must be a non-negative bigint");
  const c = clients.baseSepolia;
  const v = <F extends "_CALLBACK_SENDER" | "TOKEN" | "SETTLEMENT_TIMEOUT">(fn: F) => c.readContract({ address: vault, abi: settlementVaultAbi, functionName: fn });
  const [engine, token, timeout, settled, unwound, closedAt, unwindableAt, lockers, block] = await Promise.all([
    v("_CALLBACK_SENDER"), v("TOKEN"), v("SETTLEMENT_TIMEOUT"),
    c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "settled", args: [epoch] }),
    c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "unwound", args: [epoch] }),
    c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "closedAt", args: [epoch] }),
    c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "unwindableAt", args: [epoch] }),
    c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "lockersOf", args: [epoch] }),
    c.getBlock({ blockTag: "latest" }),
  ]);
  const balances = await Promise.all(accounts.map(async (account) => {
    const [balance, locked] = await Promise.all([
      c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "balanceOf", args: [account] }),
      c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "lockedOf", args: [epoch, account] }),
    ]);
    return { account, balance, locked };
  }));
  const closed = BigInt(closedAt as bigint | number), unwindAt = BigInt(unwindableAt as bigint | number);
  return {
    vault, engine: engine as Address, token: token as Address, settled: settled as boolean, unwound: unwound as boolean,
    closedAt: closed, unwindableAt: unwindAt, settlementTimeout: BigInt(timeout as bigint | number), chainTime: block.timestamp,
    unwindable: closed !== 0n && !settled && !unwound && block.timestamp >= unwindAt,
    lockers: (lockers as readonly Address[]).slice(0, MAX_LOCKERS_READ), balances,
  };
}

/** One epoch in which an account has collateral locked, as {@link getCollateral} reads it. */
export interface CollateralLock {
  epoch: bigint;
  amount: bigint;
  /** 0 while the epoch is open. */
  closedAt: bigint;
  /** 0 while the epoch is open. */
  unwindableAt: bigint;
  /** True if the chain's clock has reached `unwindableAt` and the epoch is still unsettled: `prepareUnwind` returns the lock. */
  unwindable: boolean;
}

/** An account's collateral in a settlement vault, as {@link getCollateral} reads it. */
export interface Collateral {
  vault: Address;
  account: Address;
  /** Withdrawable now, and what `register` locks from. */
  free: bigint;
  /** Locks found in the epochs scanned, newest first. Settled and unwound epochs hold no lock. */
  locks: CollateralLock[];
  /** Sum of `locks`. */
  lockedTotal: bigint;
  /** `free + lockedTotal`. */
  total: bigint;
  /** The epochs scanned: `[fromEpoch, toEpoch]`. Locks in older epochs are not included. */
  fromEpoch: bigint;
  toEpoch: bigint;
  chainTime: bigint;
}

/**
 * Read an account's FREE balance in a settlement vault and its LOCKED collateral in the most recent epochs. The vault has
 * no per-account total-locked getter (it would cost gas inside the settlement callback), so this reads `lockedOf` for
 * `epochs` epochs ending at `currentEpoch` (default 8, at most 64). Pass the ledger's `currentEpoch` from `getLedgerState`.
 */
export async function getCollateral(clients: Clients, vault: Address, account: Address, currentEpoch: bigint, opts: { epochs?: number } = {}): Promise<Collateral> {
  if (typeof currentEpoch !== "bigint" || currentEpoch < 0n) throw new WracklineError("INVALID_ARGUMENT", "currentEpoch must be a non-negative bigint");
  const n = opts.epochs ?? 8;
  assertPositiveInteger(n, "epochs");
  if (n > 64) throw new WracklineError("INVALID_ARGUMENT", "epochs: at most 64");
  const c = clients.baseSepolia;
  const fromEpoch = currentEpoch + 1n > BigInt(n) ? currentEpoch + 1n - BigInt(n) : 0n;
  const epochs: bigint[] = [];
  for (let e = currentEpoch; e >= fromEpoch; e--) { epochs.push(e); if (e === 0n) break; }
  const [free, block, rows] = await Promise.all([
    c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "balanceOf", args: [account] }),
    c.getBlock({ blockTag: "latest" }),
    Promise.all(epochs.map(async (epoch) => {
      const amount = await c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "lockedOf", args: [epoch, account] });
      if (amount === 0n) return undefined;
      const [closedAt, unwindableAt, settled, unwound] = await Promise.all([
        c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "closedAt", args: [epoch] }),
        c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "unwindableAt", args: [epoch] }),
        c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "settled", args: [epoch] }),
        c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "unwound", args: [epoch] }),
      ]);
      return { epoch, amount, closedAt: BigInt(closedAt), unwindableAt: BigInt(unwindableAt), settled, unwound };
    })),
  ]);
  const locks: CollateralLock[] = rows.filter((x): x is NonNullable<typeof x> => !!x).map((x) => ({
    epoch: x.epoch, amount: x.amount, closedAt: x.closedAt, unwindableAt: x.unwindableAt,
    unwindable: x.closedAt !== 0n && !x.settled && !x.unwound && block.timestamp >= x.unwindableAt,
  }));
  const lockedTotal = locks.reduce((s, l) => s + l.amount, 0n);
  return { vault, account, free, locks, lockedTotal, total: free + lockedTotal, fromEpoch, toEpoch: currentEpoch, chainTime: block.timestamp };
}

/** The settlement vault as diagnoseClearing reads it: its bindings and its callback funding at the proxy. */
export interface VaultCallbackState extends ProxyFunding {
  vault: Address;
  hasCode: boolean;
  callbackSender: Address;
  /** The vault's `LEDGER()`. Zero if it has no code. */
  ledger: Address;
  /** The vault's `SETTLEMENT_TIMEOUT` in seconds. 0 if it has no code. */
  settlementTimeout: bigint;
}

/** One recent epoch's state, as `diagnoseClearing` checks it. */
export interface RecentEpoch {
  epoch: bigint;
  failed: boolean;
  settled: boolean;
  unwound: boolean;
  unwindable: boolean;
  unwindableAt: bigint;
}

/** The result of {@link diagnoseClearing}. */
export interface ClearingDiagnosis extends DiagnosisBase {
  engine: EngineState;
  /** The vault the engine settles into, when the engine could be read. */
  vault?: VaultCallbackState;
  /** The ledger the engine watches, when it could be read. */
  ledger?: LedgerState;
  /** The closed epochs checked (the most recent {@link DIAGNOSE_RECENT_EPOCHS}), newest first. */
  recentEpochs: RecentEpoch[];
}

/** How many of the most recent closed epochs `diagnoseClearing` checks for failure and missed settlement. */
export const DIAGNOSE_RECENT_EPOCHS = 4;

/**
 * Check a clearing engine: its REACT funding on Lasna, that the engine, ledger and vault are bound to each other (including
 * the one-shot `ledger.bindVault`), the vault's callback funding at the Base Sepolia proxy (a vault in debt there never
 * receives the settlement callback), and the most recent closed epochs: a FAILED epoch and an epoch whose settlement
 * deadline has passed (anyone can `unwind` it) are warnings.
 */
export async function diagnoseClearing(clients: Clients, engine: Address, expected?: { ledger?: Address; vault?: Address }, opts?: DeploymentOptions): Promise<ClearingDiagnosis> {
  const e = await getEngineState(clients, engine, opts);
  const f: Finding[] = [...fundingFindings(e.health, "clearing engine", "a closed epoch would never clear and nothing would settle")];
  let vault: VaultCallbackState | undefined;
  let ledger: LedgerState | undefined;
  const recentEpochs: RecentEpoch[] = [];
  const same = (x: string, y: string) => x.toLowerCase() === y.toLowerCase();
  if (e.health.hasCode) {
    if (expected?.ledger && !same(e.ledger, expected.ledger)) f.push({ severity: "critical", code: "engine-wrong-ledger", message: `The engine watches ledger ${e.ledger}, not ${expected.ledger}.` });
    if (expected?.vault && !same(e.vault, expected.vault)) f.push({ severity: "critical", code: "engine-wrong-vault", message: `The engine settles into ${e.vault}, not ${expected.vault}.` });
    const vaultCode = await clients.baseSepolia.getCode({ address: e.vault });
    if (!vaultCode || vaultCode === "0x") {
      f.push({ severity: "critical", code: "vault-no-code", message: `No settlement vault at ${e.vault} on Base Sepolia: settlements would fail.` });
      vault = { vault: e.vault, hasCode: false, callbackSender: ZERO_ADDR as Address, ledger: ZERO_ADDR as Address, settlementTimeout: 0n, ethBalance: 0n, proxyDebt: null, proxyReserves: null };
    } else {
      const [sender, vLedger, timeout, funding] = await Promise.all([
        clients.baseSepolia.readContract({ address: e.vault, abi: settlementVaultAbi, functionName: "_CALLBACK_SENDER" }),
        clients.baseSepolia.readContract({ address: e.vault, abi: settlementVaultAbi, functionName: "LEDGER" }),
        clients.baseSepolia.readContract({ address: e.vault, abi: settlementVaultAbi, functionName: "SETTLEMENT_TIMEOUT" }),
        getProxyFunding(clients, e.vault, opts),
      ]);
      vault = { vault: e.vault, hasCode: true, callbackSender: sender as Address, ledger: vLedger as Address, settlementTimeout: BigInt(timeout), ...funding };
      if (!same(sender as string, engine)) f.push({ severity: "critical", code: "vault-wrong-engine", message: `The vault trusts ${sender}, not this engine. Every settlement would be rejected.` });
      if (!same(vLedger as string, e.ledger)) f.push({ severity: "critical", code: "vault-wrong-ledger", message: `The vault locks collateral only for ledger ${vLedger}, not the engine's ledger ${e.ledger}. Registration would revert.` });
      f.push(...proxyFundingFindings("vault", `The settlement vault ${e.vault}`, funding, "a cleared epoch would never settle, and its collateral stays locked until someone unwinds it"));
    }
    ledger = await getLedgerState(clients, e.ledger);
    if (!ledger.vaultBound) f.push({ severity: "critical", code: "ledger-vault-not-bound", message: `The ledger ${e.ledger} has no vault bound: every register reverts VaultNotBound.`, fix: "The ledger's deployer calls bindVault(vault) once." });
    else if (!same(ledger.vault, e.vault)) f.push({ severity: "critical", code: "ledger-wrong-vault", message: `The ledger locks collateral in ${ledger.vault}, but the engine settles into ${e.vault}. Settlement would be rejected and locks would only return by unwind.` });
    if (e.maxParticipants !== null && ledger.maxParticipants > e.maxParticipants) f.push({ severity: "warning", code: "ledger-participants-above-engine", message: `The ledger allows ${ledger.maxParticipants} participants per epoch but the engine clears at most ${e.maxParticipants}: a full epoch would fail.` });

    // The most recent closed epochs: failed ones, and ones whose settlement deadline passed.
    const closedEnd = ledger.currentEpoch; // epochs below this are closed
    const n = BigInt(DIAGNOSE_RECENT_EPOCHS);
    const start = closedEnd > n ? closedEnd - n : 0n;
    const epochs: bigint[] = [];
    for (let x = closedEnd; x > start; x--) epochs.push(x - 1n);
    if (vault.hasCode && epochs.length) {
      const states = await Promise.all(epochs.map(async (epoch) => {
        const [failed, st] = await Promise.all([
          clients.lasna.readContract({ address: engine, abi: clearingEngineAbi, functionName: "failed", args: [epoch] }),
          getSettlement(clients, e.vault, epoch),
        ]);
        return { epoch, failed, settled: st.settled, unwound: st.unwound, unwindable: st.unwindable, unwindableAt: st.unwindableAt };
      }));
      for (const x of states) {
        recentEpochs.push(x);
        if (x.failed) f.push({ severity: "warning", code: "epoch-failed", message: `The engine FAILED epoch ${x.epoch} (a rejected obligation, an out-of-range count, or the clearing math reverted). Nothing was netted; its collateral is returned by the empty settlement${x.settled ? " (it landed)" : ", or by unwind after the deadline"}.` });
        if (x.unwindable) f.push({ severity: "warning", code: "epoch-unwindable", message: `Epoch ${x.epoch} is closed but has not settled, and its settlement deadline (${x.unwindableAt}) has passed. Its collateral stays locked until someone unwinds it.`, fix: `Anyone may call unwind(${x.epoch}) on the vault (prepareUnwind).` });
      }
    }
    if (e.epochsFailed > 0n) f.push({ severity: "info", code: "epochs-failed-total", message: `${e.epochsFailed} epoch(s) have failed on this engine in total.` });
  }
  const severity = worstSeverity(f);
  return { severity, healthy: isHealthy(severity), findings: f, engine: e, vault, ledger, recentEpochs, limits: LIMITS };
}

// ---------------------------------------------------------------------------------------------------------------
// Prepared (unsigned) transactions
// ---------------------------------------------------------------------------------------------------------------

const baseTx = (to: Address, data: Hex, description: string, requires: string[]): PreparedTx => ({ chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to, data, value: 0n, description, requires });

/**
 * An unsigned `register(creditor, amount)`. The sender is always the debtor: nobody can register a debt in someone else's
 * name. Registering LOCKS `amount` from the sender's FREE balance in the ledger's vault, so the sender must deposit first.
 * Use {@link prepareRegister} to check the balance and get the deposit steps too.
 */
export function prepareRegisterObligation(ledger: Address, creditor: Address, amount: bigint): PreparedTx {
  return baseTx(ledger, encodeFunctionData({ abi: obligationLedgerAbi, functionName: "register", args: [creditor, amount] }),
    `Register on the ledger ${ledger} that the SENDER owes ${creditor} ${amount} base units of the ledger's token, in the current epoch. This LOCKS ${amount} of the sender's free balance in the ledger's settlement vault until the epoch settles or is unwound.`,
    [
      "The sender has deposited at least this amount into the ledger's settlement vault, and it is free (not locked in another epoch). Otherwise it reverts InsufficientBalance: deposit first.",
      "The creditor is not the sender and not the zero address.",
      "The amount is at least the ledger's MIN_AMOUNT and at most 2^128-1.",
      "The current epoch is not full, and adding the debtor and creditor keeps it within MAX_PARTICIPANTS.",
      "The ledger has a vault bound (bindVault).",
    ]);
}

/** The result of {@link prepareRegister}. */
export interface RegisterPlan {
  /** True if the registration should succeed once `transactions` are sent in order. */
  ok: boolean;
  /** Why it would revert (empty when ok). Nothing is returned to send when not ok. */
  problems: string[];
  /** [approve, deposit, register] when the free balance is short, else [register]. Empty when not ok. */
  transactions: PreparedTx[];
  /** The debtor's free balance in the vault now. */
  freeBalance: bigint;
  /** How much must be deposited first (0 if the free balance covers it). */
  depositNeeded: bigint;
  ledger: LedgerState;
}

/**
 * Plan an obligation registration with every check the ledger makes, read from the chain: vault bound, amount within
 * [MIN_AMOUNT, 2^128-1], epoch not full, participants within MAX_PARTICIPANTS, and the debtor's FREE vault balance. If
 * the free balance is short, the plan deposits the difference first (approve + deposit of `depositNeeded`), then
 * registers. `debtor` must be the account that will sign.
 */
export async function prepareRegister(clients: Clients, args: { ledger: Address; debtor: Address; creditor: Address; amount: bigint }): Promise<RegisterPlan> {
  const { debtor, creditor, amount } = args;
  if (typeof amount !== "bigint" || amount < 0n) throw new WracklineError("INVALID_ARGUMENT", "amount must be a non-negative bigint (token base units)");
  const ledger = await getLedgerState(clients, args.ledger);
  const c = clients.baseSepolia;
  const problems: string[] = [];
  const lc = (v: string) => v.toLowerCase();
  if (lc(creditor) === ZERO_ADDR) problems.push("The creditor is the zero address (ZeroParty).");
  if (lc(creditor) === lc(debtor)) problems.push("The creditor is the debtor (SelfDebt).");
  if (amount === 0n) problems.push("The amount is zero (ZeroAmount).");
  else if (amount < ledger.minAmount) problems.push(`The amount ${amount} is below the ledger's minimum ${ledger.minAmount} (AmountTooSmall).`);
  if (amount > MAX_OBLIGATION_AMOUNT) problems.push("The amount exceeds 2^128-1 (AmountTooLarge).");
  if (ledger.currentEpochCount >= ledger.maxObligationsPerEpoch) problems.push(`Epoch ${ledger.currentEpoch} is full (${ledger.currentEpochCount} of ${ledger.maxObligationsPerEpoch}): EpochFull. Wait for it to close.`);
  let freeBalance = 0n;
  if (!ledger.vaultBound) {
    problems.push("The ledger has no vault bound yet (VaultNotBound): its deployer must call bindVault.");
  } else {
    const [bal, dIn, cIn] = await Promise.all([
      c.readContract({ address: ledger.vault, abi: settlementVaultAbi, functionName: "balanceOf", args: [debtor] }),
      c.readContract({ address: args.ledger, abi: obligationLedgerAbi, functionName: "isParticipant", args: [ledger.currentEpoch, debtor] }),
      c.readContract({ address: args.ledger, abi: obligationLedgerAbi, functionName: "isParticipant", args: [ledger.currentEpoch, creditor] }),
    ]);
    freeBalance = bal;
    const added = BigInt(!dIn) + BigInt(!cIn && lc(creditor) !== lc(debtor));
    if (ledger.currentEpochParticipants + added > ledger.maxParticipants) problems.push(`Epoch ${ledger.currentEpoch} would have ${ledger.currentEpochParticipants + added} participants, above the ledger's ${ledger.maxParticipants} (TooManyParticipants).`);
  }
  const depositNeeded = amount > freeBalance ? amount - freeBalance : 0n;
  if (problems.length) return { ok: false, problems, transactions: [], freeBalance, depositNeeded, ledger };
  const register = prepareRegisterObligation(args.ledger, creditor, amount);
  const transactions = depositNeeded > 0n
    ? [...prepareSettlementDeposit(ledger.vault, ledger.token, depositNeeded).map((t) => ({ ...t, description: `${t.description} DEPOSIT FIRST: registering locks ${amount}, and the sender's free balance is ${freeBalance}.` })), register]
    : [register];
  return { ok: true, problems, transactions, freeBalance, depositNeeded, ledger };
}

/** An unsigned `requestClearing()`: close the current epoch for netting. */
export function prepareRequestClearing(ledger: Address): PreparedTx {
  return baseTx(ledger, encodeFunctionData({ abi: obligationLedgerAbi, functionName: "requestClearing" }),
    `Close the current epoch of the ledger ${ledger} for clearing. The engine nets it once it has seen every obligation and asks the vault to move only the net (one settlement callback per epoch, even a balanced one). If no settlement lands within the vault's SETTLEMENT_TIMEOUT, anyone may unwind it and every lock is returned.`,
    ["The sender is the ledger's clearer, or the epoch has been open at least the vault's SETTLEMENT_TIMEOUT (openClosableAt).", "The epoch has at least one obligation.", "The clearing engine is funded (diagnoseClearing), or the epoch will never clear and its collateral stays locked until it is unwound."]);
}

/** Two unsigned transactions: approve the settlement vault for `amount` of `token`, then deposit it as free clearing collateral. */
export function prepareSettlementDeposit(vault: Address, token: Address, amount: bigint): PreparedTx[] {
  return [
    baseTx(token, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [vault, amount] }), `Approve the settlement vault ${vault} to pull ${amount} base units of the token ${token} from the sender.`, ["The sender holds the tokens."]),
    baseTx(vault, encodeFunctionData({ abi: settlementVaultAbi, functionName: "deposit", args: [amount] }), `Deposit ${amount} base units of ${token} into the settlement vault ${vault} as FREE collateral. Registering an obligation locks part of it for that epoch.`, ["The approve above has been mined."]),
  ];
}

/** An unsigned `withdraw(amount)` of FREE balance from the settlement vault. Locked collateral is not withdrawable. */
export function prepareSettlementWithdraw(vault: Address, amount: bigint): PreparedTx {
  return baseTx(vault, encodeFunctionData({ abi: settlementVaultAbi, functionName: "withdraw", args: [amount] }), `Withdraw ${amount} base units of FREE balance from the settlement vault ${vault} to the sender. Collateral locked for an open or unsettled epoch is not withdrawable.`, ["The sender's free balance covers it."]);
}

/**
 * An unsigned `unwind(epoch)`: return every lock of a closed epoch whose settlement did not land by its deadline. Anyone
 * may call it once the chain's clock reaches `unwindableAt(epoch)` (see `getSettlement`). Nothing is paid; a settlement
 * callback that arrives later is ignored.
 */
export function prepareUnwind(vault: Address, epoch: bigint): PreparedTx {
  if (typeof epoch !== "bigint" || epoch < 0n) throw new WracklineError("INVALID_ARGUMENT", "epoch must be a non-negative bigint");
  return baseTx(vault, encodeFunctionData({ abi: settlementVaultAbi, functionName: "unwind", args: [epoch] }),
    `Unwind epoch ${epoch} on the settlement vault ${vault}: return every participant's locked collateral to their free balance without netting. A settlement for this epoch that arrives later is ignored.`,
    ["The epoch is closed and neither settled nor unwound.", "The chain's clock is at or after unwindableAt(epoch) (closedAt + SETTLEMENT_TIMEOUT)."]);
}
