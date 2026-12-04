import { encodeFunctionData, erc20Abi, parseAbiItem, type Address, type Hex } from "viem";
import { clearingEngineAbi, obligationLedgerAbi, settlementVaultAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { LIMITS } from "./limits.js";
import { fundingFindings, getReactiveHealth, type ReactiveHealth } from "./reactive.js";
import type { Finding, PreparedTx, Severity } from "./types.js";
import { getProxyFunding, proxyFundingFindings, type ProxyFunding } from "./wrackline.js";

/**
 * Reactive multilateral clearing slice.
 *
 * Debtors register what THEY owe on an ObligationLedger. A clearer closes the epoch. The ClearingEngine on Lasna nets
 * every obligation in the epoch and asks the SettlementVault to move only the net. A 3-party ring owing 240 gross moved 40
 * live (docs/EVIDENCE.md Run I).
 *
 * Scope: single token per ledger, and netting is within one chain. Cross-chain netting would need a bridge and a price and
 * is not attempted. A payer short of deposited funds produces a recorded shortfall, not a revert; it is covered locally.
 */

export interface Obligation {
  epoch: bigint;
  seq: bigint;
  debtor: Address;
  creditor: Address;
  amount: bigint;
}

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
  for (const o of obligations) {
    net.set(o.debtor, (net.get(o.debtor) ?? 0n) - o.amount);
    net.set(o.creditor, (net.get(o.creditor) ?? 0n) + o.amount);
  }
  return net;
}

export function previewClearing(obligations: Pick<Obligation, "debtor" | "creditor" | "amount">[]): {
  gross: bigint;
  net: Map<Address, bigint>;
  payments: Payment[];
  moved: bigint;
} {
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
  return { gross, net, payments, moved: payments.reduce((s, p) => s + p.amount, 0n) };
}

export interface LedgerState {
  ledger: Address;
  token: Address;
  clearer: Address;
  maxObligationsPerEpoch: bigint;
  /** The epoch new obligations go into. Closed epochs are all below this. */
  currentEpoch: bigint;
  currentEpochCount: bigint;
}

export async function getLedgerState(clients: Clients, ledger: Address): Promise<LedgerState> {
  const c = clients.baseSepolia;
  const r = (fn: "TOKEN" | "CLEARER" | "MAX_OBLIGATIONS_PER_EPOCH" | "epoch") => c.readContract({ address: ledger, abi: obligationLedgerAbi, functionName: fn });
  const [token, clearer, max, epoch] = await Promise.all([r("TOKEN"), r("CLEARER"), r("MAX_OBLIGATIONS_PER_EPOCH"), r("epoch")]);
  const count = await c.readContract({ address: ledger, abi: obligationLedgerAbi, functionName: "obligationCount", args: [epoch as bigint] });
  return { ledger, token: token as Address, clearer: clearer as Address, maxObligationsPerEpoch: max as bigint, currentEpoch: epoch as bigint, currentEpochCount: count };
}

const REGISTERED = parseAbiItem("event ObligationRegistered(uint256 indexed epoch, uint256 indexed seq, address indexed debtor, address creditor, uint256 amount)");

/** Window caps for getEpochObligations: with a `fromBlock` floor (the ledger's deployment block) and without one. */
export const EPOCH_SCAN_MAX_WINDOWS = { withFromBlock: 2000, withoutFromBlock: 600 } as const;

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

function checkLookback(v: number | undefined, name = "lookbackSeconds"): void {
  if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) throw new Error(`${name} must be a finite, non-negative number of seconds`);
}

/**
 * Read an epoch's obligations from the ledger's logs, walking back in windows the RPC accepts (Base Sepolia's public RPC
 * allows 200 blocks per query, about 40 seconds). `lookbackSeconds` bounds how far back to look. The walk is capped at
 * `maxWindows` RPC calls (default 2,000 with `fromBlock`, 600 without, which covers the 6 h default look-back). If the cap
 * stops it, `truncated` is "window-cap" and `scannedFromBlock` says how far back it got.
 */
export async function getEpochObligations(clients: Clients, ledger: Address, epoch: bigint, opts: { lookbackSeconds?: number; fromBlock?: bigint; toBlock?: bigint; maxWindows?: number } = {}): Promise<EpochObligations> {
  checkLookback(opts.lookbackSeconds);
  const c = clients.baseSepolia;
  const info = CHAINS.baseSepolia;
  const maxWindows = opts.maxWindows ?? (opts.fromBlock !== undefined ? EPOCH_SCAN_MAX_WINDOWS.withFromBlock : EPOCH_SCAN_MAX_WINDOWS.withoutFromBlock);
  if (!Number.isInteger(maxWindows) || maxWindows < 1) throw new Error("maxWindows must be a positive integer");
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

export interface EngineEpochState {
  engine: Address;
  epoch: bigint;
  obligationsSeen: bigint;
  closeSeen: boolean;
  announcedCount: bigint;
  cleared: boolean;
  /** The close was seen but some obligations have not reached the engine yet. */
  waiting: boolean;
}

export async function getEngineEpoch(clients: Clients, engine: Address, epoch: bigint): Promise<EngineEpochState> {
  const l = clients.lasna;
  const [seen, closeSeen, announced, cleared] = await Promise.all([
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "obligationsSeen", args: [epoch] }),
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "closeSeen", args: [epoch] }),
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "announcedCount", args: [epoch] }),
    l.readContract({ address: engine, abi: clearingEngineAbi, functionName: "cleared", args: [epoch] }),
  ]);
  return { engine, epoch, obligationsSeen: seen, closeSeen, announcedCount: announced, cleared, waiting: closeSeen && !cleared && seen < announced };
}

export interface EngineState {
  engine: Address;
  originChainId: bigint;
  ledger: Address;
  destinationChainId: bigint;
  vault: Address;
  seen: bigint;
  epochsCleared: bigint;
  health: ReactiveHealth;
}

export async function getEngineState(clients: Clients, engine: Address): Promise<EngineState> {
  const l = clients.lasna;
  const health = await getReactiveHealth(clients, engine);
  const zero = "0x0000000000000000000000000000000000000000" as Address;
  if (!health.hasCode) return { engine, originChainId: 0n, ledger: zero, destinationChainId: 0n, vault: zero, seen: 0n, epochsCleared: 0n, health };
  const r = (fn: "ORIGIN_CHAIN_ID" | "LEDGER" | "DESTINATION_CHAIN_ID" | "VAULT" | "seen" | "epochsCleared") => l.readContract({ address: engine, abi: clearingEngineAbi, functionName: fn });
  const [o, led, dst, v, seen, cl] = await Promise.all([r("ORIGIN_CHAIN_ID"), r("LEDGER"), r("DESTINATION_CHAIN_ID"), r("VAULT"), r("seen"), r("epochsCleared")]);
  return { engine, originChainId: o as bigint, ledger: led as Address, destinationChainId: dst as bigint, vault: v as Address, seen: seen as bigint, epochsCleared: cl as bigint, health };
}

export interface SettlementView {
  vault: Address;
  engine: Address;
  token: Address;
  settled: boolean;
  balances: { account: Address; balance: bigint }[];
  shortfalls: { from: Address; to: Address; amount: bigint }[];
}

/** Read a vault's settlement state for an epoch: whether it settled, the given accounts' balances, and open shortfalls. */
export async function getSettlement(clients: Clients, vault: Address, epoch: bigint, accounts: Address[], pairs: { from: Address; to: Address }[] = []): Promise<SettlementView> {
  const c = clients.baseSepolia;
  const [engine, token, settled] = await Promise.all([
    c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "_CALLBACK_SENDER" }),
    c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "TOKEN" }),
    c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "settled", args: [epoch] }),
  ]);
  const balances = await Promise.all(accounts.map(async (account) => ({ account, balance: await c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "balanceOf", args: [account] }) })));
  const shortfalls = (await Promise.all(pairs.map(async (p) => ({ ...p, amount: await c.readContract({ address: vault, abi: settlementVaultAbi, functionName: "shortfall", args: [epoch, p.from, p.to] }) })))).filter((s) => s.amount > 0n);
  return { vault, engine: engine as Address, token: token as Address, settled, balances, shortfalls };
}

const RANK: Record<Severity, number> = { ok: 0, info: 1, warning: 2, critical: 3 };

/** The settlement vault as diagnoseClearing reads it: its binding and its callback funding at the proxy. */
export interface VaultCallbackState extends ProxyFunding {
  vault: Address;
  hasCode: boolean;
  callbackSender: Address;
}

export interface ClearingDiagnosis {
  severity: Severity;
  healthy: boolean;
  findings: Finding[];
  engine: EngineState;
  /** The vault the engine settles into, when the engine could be read. */
  vault?: VaultCallbackState;
  limits: typeof LIMITS;
}

/**
 * Check a clearing engine: its REACT funding on Lasna, that the engine, ledger and vault are bound to each other, and the
 * vault's callback funding at the Base Sepolia proxy (a vault in debt there never receives the settlement callback).
 */
export async function diagnoseClearing(clients: Clients, engine: Address, expected?: { ledger?: Address; vault?: Address }): Promise<ClearingDiagnosis> {
  const e = await getEngineState(clients, engine);
  const f: Finding[] = [...fundingFindings(e.health, "clearing engine", "a closed epoch would never clear and nothing would settle")];
  let vault: VaultCallbackState | undefined;
  if (e.health.hasCode) {
    if (expected?.ledger && e.ledger.toLowerCase() !== expected.ledger.toLowerCase()) f.push({ severity: "critical", code: "engine-wrong-ledger", message: `The engine watches ledger ${e.ledger}, not ${expected.ledger}.` });
    if (expected?.vault && e.vault.toLowerCase() !== expected.vault.toLowerCase()) f.push({ severity: "critical", code: "engine-wrong-vault", message: `The engine settles into ${e.vault}, not ${expected.vault}.` });
    const vaultCode = await clients.baseSepolia.getCode({ address: e.vault });
    if (!vaultCode || vaultCode === "0x") {
      f.push({ severity: "critical", code: "vault-no-code", message: `No settlement vault at ${e.vault} on Base Sepolia: settlements would fail.` });
      vault = { vault: e.vault, hasCode: false, callbackSender: "0x0000000000000000000000000000000000000000", ethBalance: 0n, proxyDebt: null, proxyReserves: null };
    } else {
      const [sender, funding] = await Promise.all([
        clients.baseSepolia.readContract({ address: e.vault, abi: settlementVaultAbi, functionName: "_CALLBACK_SENDER" }),
        getProxyFunding(clients, e.vault),
      ]);
      vault = { vault: e.vault, hasCode: true, callbackSender: sender as Address, ...funding };
      if ((sender as string).toLowerCase() !== engine.toLowerCase()) f.push({ severity: "critical", code: "vault-wrong-engine", message: `The vault trusts ${sender}, not this engine. Every settlement would be rejected.` });
      f.push(...proxyFundingFindings("vault", `The settlement vault ${e.vault}`, funding, "a cleared epoch would never settle"));
    }
  }
  const severity = f.reduce<Severity>((w, x) => (RANK[x.severity] > RANK[w] ? x.severity : w), "ok");
  return { severity, healthy: RANK[severity] < RANK.warning, findings: f, engine: e, vault, limits: LIMITS };
}

// ---------------------------------------------------------------------------------------------------------------
// Prepared (unsigned) transactions
// ---------------------------------------------------------------------------------------------------------------

const baseTx = (to: Address, data: Hex, description: string, requires: string[]): PreparedTx => ({ chain: "baseSepolia", chainId: CHAINS.baseSepolia.chain.id, to, data, value: 0n, description, requires });

/** The sender is always the debtor: nobody can register a debt in someone else's name. */
export function prepareRegisterObligation(ledger: Address, creditor: Address, amount: bigint): PreparedTx {
  return baseTx(ledger, encodeFunctionData({ abi: obligationLedgerAbi, functionName: "register", args: [creditor, amount] }),
    `Register that the SENDER owes ${creditor} ${amount}, in the current epoch.`, ["The creditor is not the sender.", "The current epoch is not full."]);
}

export function prepareRequestClearing(ledger: Address): PreparedTx {
  return baseTx(ledger, encodeFunctionData({ abi: obligationLedgerAbi, functionName: "requestClearing" }),
    "Close the current epoch for clearing. The engine nets it once it has seen every obligation, then the vault moves only the net.",
    ["The sender is the ledger's clearer.", "The epoch has at least one obligation.", "The clearing engine is funded (diagnoseClearing), or the epoch will never clear."]);
}

export function prepareSettlementDeposit(vault: Address, token: Address, amount: bigint): PreparedTx[] {
  return [
    baseTx(token, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [vault, amount] }), `Approve the settlement vault to pull ${amount}.`, ["The sender holds the tokens."]),
    baseTx(vault, encodeFunctionData({ abi: settlementVaultAbi, functionName: "deposit", args: [amount] }), `Deposit ${amount} as collateral for clearing.`, ["The approve above has been mined."]),
  ];
}

export function prepareSettlementWithdraw(vault: Address, amount: bigint): PreparedTx {
  return baseTx(vault, encodeFunctionData({ abi: settlementVaultAbi, functionName: "withdraw", args: [amount] }), `Withdraw ${amount} of credited balance.`, ["The sender's credited balance covers it."]);
}

/** Anyone may call it, but it only ever moves the payer's own funds to the receiver the engine named. */
export function prepareCoverShortfall(vault: Address, epoch: bigint, from: Address, to: Address, amount: bigint): PreparedTx {
  return baseTx(vault, encodeFunctionData({ abi: settlementVaultAbi, functionName: "coverShortfall", args: [epoch, from, to, amount] }),
    `Settle ${amount} of a recorded shortfall from ${from} to ${to} for epoch ${epoch}.`, ["A shortfall of at least this amount is recorded for exactly (epoch, from, to).", "The payer has deposited enough."]);
}
