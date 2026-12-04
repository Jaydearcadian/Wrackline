import { decodeEventLog, encodeFunctionData, erc20Abi, getAddress, toFunctionSelector, type Address, type Hex, type PublicClient, type TransactionReceipt } from "viem";
import { wracklineGateAbi, wracklineWatchAbi } from "./abis.js";
import { CHAINS, type ChainKey } from "./chains.js";
import type { Clients } from "./clients.js";
import { DELIVER_CALLBACK_SELECTOR, DEPLOYMENTS } from "./deployments.js";
import { TOPICS, WATCHED_ORIGIN_TOPICS, WRACKLINED_EVENT } from "./events.js";
import { eventIdOf } from "./ids.js";
import { getWatchState, systemContractAbi, type WatchOriginInfo } from "./wrackline.js";
import type { CheckRow } from "./types.js";

export interface VerifyRunArgs {
  originTx: Hex;
  originChain: "sepolia" | "baseSepolia";
  reactiveTx: Hex;
  destTx: Hex;
  gate: Address;
  watch: Address;
  /**
   * Your assertion that the origin was the mock emitter. It never makes a run look more real: the label is derived from
   * the origin log's emitter. `true` labels an unrecognised-but-configured emitter MOCK, and contradicting a recorded
   * live Cleara or Talos emitter is a FAIL row.
   */
  mock?: boolean;
}

export interface RunVerification {
  /** True only if no row is FAIL or UNVERIFIED. NOTE rows never gate. */
  verified: boolean;
  /**
   * Derived from the origin log's EMITTER, not from the caller. REAL: the emitter is a recorded live Cleara/Talos
   * deployment, or a configured origin of the watch (see the NOTE row for the latter). MOCK: you said mock and the emitter
   * is not a recorded live origin. UNVERIFIED: no origin log, or the emitter is not a configured origin of the watch.
   */
  origin: "REAL ORIGIN" | "MOCK ORIGIN" | "UNVERIFIED ORIGIN";
  /** The address that emitted the origin event, when one was found. */
  originEmitter?: Address;
  rows: CheckRow[];
  notice?: string;
}

/** The origin contracts recorded in DEPLOYMENTS (Cleara settlement adapters on Sepolia, Talos vaults on Base Sepolia). */
export function knownOriginLabel(chain: "sepolia" | "baseSepolia", emitter: Address): string | undefined {
  const D = DEPLOYMENTS;
  const known: Record<"sepolia" | "baseSepolia", [Address, string][]> = {
    sepolia: [[D.live.sepolia.clearaSettlementAdapter, "the live Cleara settlement adapter"], [D.preExisting.sepolia.clearaSettlementAdapter, "the pre-existing Cleara settlement adapter"]],
    baseSepolia: [[D.live.baseSepolia.talosSagaVault, "the live Talos saga vault"], [D.preExisting.baseSepolia.talosSagaVault, "the pre-existing Talos saga vault"]],
  };
  return known[chain].find(([a]) => lc(a) === lc(emitter))?.[1];
}

const lc = (s: string) => s.toLowerCase();
const same = (a?: string, b?: string) => !!a && !!b && lc(a) === lc(b);

async function receiptOrNull(client: PublicClient, hash: Hex): Promise<TransactionReceipt | null> {
  try {
    return await client.getTransactionReceipt({ hash });
  } catch {
    return null;
  }
}

/**
 * Read one end-to-end run back from the chains and check every hop. Nothing you pass in is trusted: each row is checked
 * against chain state, and anything that cannot be confirmed is UNVERIFIED, never OK.
 *
 * This is a port of `script/evidence.sh`, plus one extra check: the gate's `eventId` is recomputed from the origin log
 * and must equal the receipt's, so a receipt cannot be paired with the wrong origin event.
 *
 * `getCallbacks` on the system contract is reported as a NOTE and never gates. It returned empty for two live
 * deliveries that the callback-proxy row proves happened (docs/EVIDENCE.md).
 */
export async function verifyRun(clients: Clients, a: VerifyRunArgs): Promise<RunVerification> {
  const rows: CheckRow[] = [];
  const ok = (hop: string, detail: string) => rows.push({ status: "OK", hop, detail });
  const bad = (hop: string, detail: string) => rows.push({ status: "FAIL", hop, detail });
  const unv = (hop: string, detail: string) => rows.push({ status: "UNVERIFIED", hop, detail });
  const note = (hop: string, detail: string) => rows.push({ status: "NOTE", hop, detail });

  const originInfo = CHAINS[a.originChain];
  const originClient = clients[a.originChain];

  // 1. Origin transaction -------------------------------------------------------------------------------------
  let originLog: { address: Address; logIndex: number } | null = null;
  let originLabel: RunVerification["origin"] = a.mock ? "MOCK ORIGIN" : "UNVERIFIED ORIGIN";
  let notice: string | undefined;
  // The watch's configured origins decide which emitters count. Read once; a failed read is UNVERIFIED, never OK.
  let configured: WatchOriginInfo[] | null = null;
  let configuredTruncated = false;
  try {
    const ws = await getWatchState(clients, a.watch);
    if (ws.hasCode) { configured = ws.origins; configuredTruncated = ws.originsTruncated; }
  } catch {
    configured = null;
  }
  const isConfigured = (emitter: Address, topic0?: Hex) =>
    !!configured?.some((c) => Number(c.chainId) === originInfo.chain.id && same(c.emitter, emitter) && same(c.topic0, topic0));

  const o = await receiptOrNull(originClient, a.originTx);
  if (!o) {
    unv(`1 origin tx (${a.originChain})`, `no receipt for ${a.originTx}`);
  } else {
    o.status === "success" ? ok(`1 origin tx (${a.originChain}, chain ${originInfo.chain.id})`, `success, block ${o.blockNumber}`) : bad("1 origin tx", "reverted");
    const watchedTopic = (t?: Hex) => !!t && (WATCHED_ORIGIN_TOPICS.some((w) => same(w, t)) || !!configured?.some((c) => same(c.topic0, t)));
    const candidates = o.logs.filter((l) => watchedTopic(l.topics[0]));
    const hit = candidates.find((l) => isConfigured(l.address, l.topics[0])) ?? candidates[0];
    if (hit) {
      originLog = { address: hit.address, logIndex: Number(hit.logIndex) };
      ok("  origin event emitted", `${hit.address} ${hit.topics[0]} (${hit.topics.length} topics)`);
      const known = knownOriginLabel(a.originChain, hit.address);
      const conf = isConfigured(hit.address, hit.topics[0]);
      if (configured === null) unv("  emitter is a configured origin of the watch", `could not read the configured origins of ${a.watch}`);
      else if (conf) ok("  emitter is a configured origin of the watch", `${hit.address} on chain ${originInfo.chain.id} with topic ${hit.topics[0]}`);
      else if (configuredTruncated) unv("  emitter is a configured origin of the watch", `not among the first ${configured.length} origins read; the watch reports more`);
      else bad("  emitter is a configured origin of the watch", `${hit.address} on chain ${originInfo.chain.id} with topic ${hit.topics[0]} is not one of the watch's ${configured.length} configured origins`);

      if (known) {
        originLabel = "REAL ORIGIN";
        if (a.mock) bad("  mock flag agrees with the emitter", `you said mock, but the emitter is ${known}`);
      } else if (conf) {
        originLabel = a.mock ? "MOCK ORIGIN" : "REAL ORIGIN";
        if (!a.mock) {
          note("  origin emitter is not a recorded Cleara/Talos deployment", `${hit.address} is configured on the watch but is not in DEPLOYMENTS. REAL here means only that the watch listens to it. If it is the mock emitter, pass mock: true`);
          notice = `The origin emitter ${hit.address} is a configured origin of the watch but not a recorded Cleara or Talos deployment. Do not describe this as a Cleara or Talos integration without checking what that contract is.`;
        }
      } else {
        originLabel = a.mock ? "MOCK ORIGIN" : "UNVERIFIED ORIGIN";
      }
    } else {
      bad("  origin event emitted", "no SettlementExecuted / SagaRecovered / SagaRolledBack log (or configured origin topic) in this tx");
    }
  }

  // 2. Reactive transaction -----------------------------------------------------------------------------------
  const r = await receiptOrNull(clients.lasna, a.reactiveTx);
  if (!r) {
    unv("2 reactive tx (Lasna 5318007)", `no receipt for ${a.reactiveTx} (wrong hash, or react() not yet run)`);
    note("3 system contract getCallbacks record", "cannot be checked without a reactive tx");
  } else {
    r.status === "success" ? ok("2 reactive tx (Lasna 5318007)", "success") : bad("2 reactive tx", `status ${r.status}`);
    const fromWatch = r.logs.filter((l) => same(l.address, a.watch)).length;
    fromWatch > 0 ? ok("  watch emitted logs in this tx", `${fromWatch} log(s) from ${a.watch} (Seen / Requested)`) : bad("  watch emitted logs in this tx", `none from ${a.watch}. react() did not run for our contract in this tx`);
    const reqs = r.logs.filter((l) => same(l.address, DEPLOYMENTS.infrastructure.system) && l.topics.length === 4).length;
    reqs > 0 ? ok("  CallbackRequest emitted by system contract", `${reqs} request(s)`) : bad("  CallbackRequest emitted by system contract", "none: the watch did not request a callback in this tx");

    try {
      const raw = (await clients.lasna.call({
        to: DEPLOYMENTS.infrastructure.system,
        data: encodeFunctionData({ abi: [{ type: "function", name: "getCallbacks", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "bytes" }] }], functionName: "getCallbacks", args: [BigInt(a.reactiveTx)] }),
      })).data;
      // An empty dynamic array ABI-encodes to 0x20 followed by 0, 64 bytes.
      const empty = !raw || raw === "0x" || /^0x0{62}20(0{64})$/.test(raw);
      note("3 system contract getCallbacks record", empty ? "empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy." : "non-empty");
    } catch {
      note("3 system contract getCallbacks record", "could not be read");
    }
  }

  // 4. Destination transaction --------------------------------------------------------------------------------
  const d = await receiptOrNull(clients.baseSepolia, a.destTx);
  if (!d) {
    unv("4 destination tx (Base Sepolia 84532)", `no receipt for ${a.destTx}`);
  } else {
    d.status === "success" ? ok("4 destination tx (Base Sepolia 84532)", `success, block ${d.blockNumber}`) : bad("4 destination tx", `status ${d.status}`);

    // Delivery path: the destination tx must be the proxy's deliverCallback, not a direct call.
    try {
      const tx = await clients.baseSepolia.getTransaction({ hash: a.destTx });
      const proxy = DEPLOYMENTS.infrastructure.callbackProxy.baseSepolia;
      const sel = tx.input.slice(0, 10);
      if (same(tx.to ?? "", proxy) && sel === DELIVER_CALLBACK_SELECTOR) {
        ok("  delivered through the callback proxy", `to proxy ${proxy}, deliverCallback(${sel}), sent by ${tx.from}, tx gas limit ${tx.gas}`);
      } else {
        bad("  delivered through the callback proxy", `tx went to ${tx.to} with selector ${sel}, expected the proxy ${proxy} and ${DELIVER_CALLBACK_SELECTOR}. This was not a network delivery`);
      }
    } catch {
      unv("  delivered through the callback proxy", "could not read the destination transaction");
    }

    // The gate's receipt.
    const recLog = d.logs.find((l) => same(l.address, a.gate) && same(l.topics[0], TOPICS.wracklined));
    if (!recLog) {
      bad("  Wracklined receipt from the gate", `no Wracklined log from ${a.gate} in this tx`);
    } else {
      const dec = decodeEventLog({ abi: [WRACKLINED_EVENT], data: recLog.data, topics: recLog.topics as [Hex, ...Hex[]] });
      const v = dec.args as { commitmentId: Hex; eventId: Hex; beneficiary: Address; token: Address; amount: bigint; originAmount: bigint; originTxHash: Hex; delivered: boolean };
      ok("  Wracklined receipt from the gate", `commitment ${v.commitmentId.slice(0, 14)}.. event ${v.eventId.slice(0, 14)}..`);
      ok("  beneficiary / token / payout", `${v.beneficiary}  token ${v.token}  payout ${v.amount}`);
      ok("  origin amount reported", `${v.originAmount} (origin units, NOT the payout)`);
      v.delivered ? ok("  direct delivery", "true: beneficiary was paid in this tx") : bad("  direct delivery", "false: the transfer failed and the payout sits in escrow. The beneficiary must claim()");
      same(v.originTxHash, a.originTx) ? ok("  receipt names the origin tx we cited", "matches") : bad("  receipt names the origin tx we cited", `receipt says ${v.originTxHash}, you cited ${a.originTx}`);

      // Extra: recompute the gate's eventId from the origin log.
      if (originLog) {
        const expect = eventIdOf(originInfo.chain.id, originLog.address, a.originTx, originLog.logIndex);
        same(expect, v.eventId) ? ok("  eventId recomputed from the origin log", "equals the receipt's eventId") : bad("  eventId recomputed from the origin log", `recomputed ${expect}, receipt has ${v.eventId}`);
      } else {
        unv("  eventId recomputed from the origin log", "needs the origin log from hop 1");
      }

      // State delta, from historic balances.
      try {
        const pre = await clients.baseSepolia.readContract({ address: v.token, abi: erc20Abi, functionName: "balanceOf", args: [v.beneficiary], blockNumber: d.blockNumber - 1n });
        const post = await clients.baseSepolia.readContract({ address: v.token, abi: erc20Abi, functionName: "balanceOf", args: [v.beneficiary], blockNumber: d.blockNumber });
        post - pre === v.amount ? ok("  state delta (beneficiary balance)", `+${post - pre}  (${pre} -> ${post})  equals the receipt's payout`) : bad("  state delta (beneficiary balance)", `delta ${post - pre} but the receipt says ${v.amount}`);
      } catch {
        unv("  state delta (beneficiary balance)", "could not read historic balances (the RPC may not serve archive state)");
      }
    }
  }

  // 5. The binding ---------------------------------------------------------------------------------------------
  try {
    const sender = await clients.baseSepolia.readContract({ address: a.gate, abi: wracklineGateAbi, functionName: "_CALLBACK_SENDER" });
    same(sender, a.watch) ? ok("5 gate trusts exactly this watch", sender) : bad("5 gate trusts exactly this watch", `gate trusts '${sender}', watch is ${a.watch}`);
  } catch {
    bad("5 gate trusts exactly this watch", "could not read the gate's callback sender");
  }
  try {
    const bound = await clients.lasna.readContract({ address: a.watch, abi: wracklineWatchAbi, functionName: "gate" });
    same(bound, a.gate) ? ok("  watch points at this gate", bound) : bad("  watch points at this gate", `watch.gate() is '${bound}'`);
  } catch {
    bad("  watch points at this gate", "could not read the watch's gate");
  }

  const verified = !rows.some((x) => x.status === "FAIL" || x.status === "UNVERIFIED");
  if (originLabel === "MOCK ORIGIN") notice = "The origin was the MOCK emitter. This proves the reactive loop and the gate. It does NOT prove Cleara or Talos integration. Do not describe it as one.";
  else if (originLabel === "UNVERIFIED ORIGIN") notice = "The origin emitter could not be confirmed as a configured origin of this watch. Do not describe this run as an integration.";
  return { verified, origin: originLabel, originEmitter: originLog ? getAddress(originLog.address) : undefined, rows, notice };
}

export { toFunctionSelector, systemContractAbi };

// ---------------------------------------------------------------------------------------------------------------
// Finding receipts without guessing block windows
// ---------------------------------------------------------------------------------------------------------------

export interface WracklinedReceipt {
  commitmentId: Hex;
  eventId: Hex;
  beneficiary: Address;
  token: Address;
  amount: bigint;
  originAmount: bigint;
  originTxHash: Hex;
  delivered: boolean;
  txHash: Hex;
  blockNumber: bigint;
}

/** Default cap on `eth_getLogs` calls per findWracklined scan: 400 windows of 200 blocks, about 4.4 hours of Base Sepolia. */
export const RECEIPT_SCAN_MAX_WINDOWS = 400;

export interface WracklinedScan {
  receipts: WracklinedReceipt[];
  /** The lowest block actually queried. Compare with `requestedFromBlock`: anything below this was NOT scanned. */
  scannedFromBlock: bigint;
  scannedToBlock: bigint;
  /** The floor the scan was asked to reach (from `fromBlock` or the look-back). */
  requestedFromBlock: bigint;
  windows: number;
  /** True only if the whole requested range was scanned and every receipt found in it is returned. */
  complete: boolean;
  /**
   * Why the scan is incomplete. "window-cap": it stopped at `maxWindows` before reaching `requestedFromBlock`.
   * "limit": it found more than `limit` receipts, or stopped at `limit` before reaching the floor. null: not cut short.
   */
  truncated: "window-cap" | "limit" | null;
}

/**
 * Find `Wracklined` receipts on a gate, scanning backwards in windows the RPC will accept. Base Sepolia produces about
 * 5 blocks per second and the public RPC allows 200 blocks per query, so one window covers only about 40 seconds.
 * Guessing a window is how a receipt gets missed. This walks back `lookbackSeconds` (or to `fromBlock`), stopping after
 * `limit` receipts or `maxWindows` queries (default 400, about 4.4 h). It reports honestly where it stopped: `complete`
 * is true only if the requested floor was reached, and `truncated` says why not.
 */
export async function findWracklined(
  clients: Clients,
  gate: Address,
  opts: { lookbackSeconds?: number; limit?: number; commitmentId?: Hex; fromBlock?: bigint; toBlock?: bigint; maxWindows?: number } = {},
): Promise<WracklinedScan> {
  if (opts.lookbackSeconds !== undefined && (typeof opts.lookbackSeconds !== "number" || !Number.isFinite(opts.lookbackSeconds) || opts.lookbackSeconds < 0)) {
    throw new Error("lookbackSeconds must be a finite, non-negative number of seconds");
  }
  const limit = opts.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1) throw new Error("limit must be a positive integer");
  const maxWindows = opts.maxWindows ?? RECEIPT_SCAN_MAX_WINDOWS;
  if (!Number.isInteger(maxWindows) || maxWindows < 1) throw new Error("maxWindows must be a positive integer");
  const info = CHAINS.baseSepolia;
  const client = clients.baseSepolia;
  // An explicit block range wins over a time-relative lookback. Use it when you know where to look: a lookback counted
  // back from "now" silently stops covering an event as it ages.
  const head = opts.toBlock ?? (await client.getBlockNumber());
  const lookback = BigInt(Math.ceil((opts.lookbackSeconds ?? 900) * info.blocksPerSecond));
  const floor = opts.fromBlock ?? (head > lookback ? head - lookback : 0n);
  const out: WracklinedReceipt[] = [];
  let to = head;
  let windows = 0;
  let lowest = head + 1n;
  let reachedFloor = to < floor; // an empty range is trivially fully scanned
  let stoppedBy: "window-cap" | "limit" | null = null;
  while (!reachedFloor) {
    if (out.length >= limit) { stoppedBy = "limit"; break; }
    if (windows >= maxWindows) { stoppedBy = "window-cap"; break; }
    const from = to - info.maxLogRange + 1n > floor ? to - info.maxLogRange + 1n : floor;
    windows++;
    const logs = await client.getLogs({ address: gate, event: WRACKLINED_EVENT, fromBlock: from, toBlock: to, args: opts.commitmentId ? { commitmentId: opts.commitmentId } : undefined });
    lowest = from;
    for (const l of logs.reverse()) {
      const v = l.args as Record<string, unknown>;
      out.push({
        commitmentId: v.commitmentId as Hex, eventId: v.eventId as Hex, beneficiary: v.beneficiary as Address, token: v.token as Address,
        amount: v.amount as bigint, originAmount: v.originAmount as bigint, originTxHash: v.originTxHash as Hex, delivered: v.delivered as boolean,
        txHash: l.transactionHash as Hex, blockNumber: l.blockNumber as bigint,
      });
    }
    if (from === floor) { reachedFloor = true; break; }
    to = from - 1n;
  }
  const overLimit = out.length > limit;
  const truncated: WracklinedScan["truncated"] = overLimit ? "limit" : stoppedBy;
  return {
    receipts: out.slice(0, limit),
    scannedFromBlock: windows > 0 ? lowest : floor,
    scannedToBlock: head,
    requestedFromBlock: floor,
    windows,
    complete: reachedFloor && !overLimit,
    truncated: reachedFloor && !overLimit ? null : truncated,
  };
}

export type { ChainKey };
