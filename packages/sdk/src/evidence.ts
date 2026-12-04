import { decodeEventLog, encodeFunctionData, erc20Abi, toFunctionSelector, type Address, type Hex, type PublicClient, type TransactionReceipt } from "viem";
import { wracklineGateAbi, wracklineWatchAbi } from "./abis.js";
import { CHAINS, type ChainKey } from "./chains.js";
import type { Clients } from "./clients.js";
import { DELIVER_CALLBACK_SELECTOR, DEPLOYMENTS } from "./deployments.js";
import { TOPICS, WATCHED_ORIGIN_TOPICS, WRACKLINED_EVENT } from "./events.js";
import { eventIdOf } from "./ids.js";
import { systemContractAbi } from "./wrackline.js";
import type { CheckRow } from "./types.js";

export interface VerifyRunArgs {
  originTx: Hex;
  originChain: "sepolia" | "baseSepolia";
  reactiveTx: Hex;
  destTx: Hex;
  gate: Address;
  watch: Address;
  /** Set when the origin was the mock emitter. The result then carries a notice and must not be called an integration. */
  mock?: boolean;
}

export interface RunVerification {
  /** True only if no row is FAIL or UNVERIFIED. NOTE rows never gate. */
  verified: boolean;
  origin: "REAL ORIGIN" | "MOCK ORIGIN";
  rows: CheckRow[];
  notice?: string;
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
  const o = await receiptOrNull(originClient, a.originTx);
  if (!o) {
    unv(`1 origin tx (${a.originChain})`, `no receipt for ${a.originTx}`);
  } else {
    o.status === "success" ? ok(`1 origin tx (${a.originChain}, chain ${originInfo.chain.id})`, `success, block ${o.blockNumber}`) : bad("1 origin tx", "reverted");
    const hit = o.logs.find((l) => l.topics[0] && WATCHED_ORIGIN_TOPICS.some((t) => same(t, l.topics[0])));
    if (hit) {
      originLog = { address: hit.address, logIndex: Number(hit.logIndex) };
      ok("  origin event emitted", `${hit.address} ${hit.topics[0]} (${hit.topics.length} topics)`);
    } else {
      bad("  origin event emitted", "no SettlementExecuted / SagaRecovered / SagaRolledBack log in this tx");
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
  return {
    verified,
    origin: a.mock ? "MOCK ORIGIN" : "REAL ORIGIN",
    rows,
    notice: a.mock ? "The origin was the MOCK emitter. This proves the reactive loop and the gate. It does NOT prove Cleara or Talos integration. Do not describe it as one." : undefined,
  };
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

/**
 * Find `Wracklined` receipts on a gate, scanning backwards in windows the RPC will accept. Base Sepolia produces about
 * 5 blocks per second and the public RPC allows 200 blocks per query, so one window covers only about 40 seconds.
 * Guessing a window is how a receipt gets missed. This walks back `lookbackSeconds`, stopping early after `limit`.
 */
export async function findWracklined(
  clients: Clients,
  gate: Address,
  opts: { lookbackSeconds?: number; limit?: number; commitmentId?: Hex; fromBlock?: bigint; toBlock?: bigint } = {},
): Promise<{ receipts: WracklinedReceipt[]; scannedFromBlock: bigint; scannedToBlock: bigint; windows: number; complete: boolean }> {
  const info = CHAINS.baseSepolia;
  const client = clients.baseSepolia;
  // An explicit block range wins over a time-relative lookback. Use it when you know where to look: a lookback counted
  // back from "now" silently stops covering an event as it ages.
  const head = opts.toBlock ?? (await client.getBlockNumber());
  const lookback = BigInt(Math.ceil((opts.lookbackSeconds ?? 900) * info.blocksPerSecond));
  const floor = opts.fromBlock ?? (head > lookback ? head - lookback : 0n);
  const limit = opts.limit ?? 50;
  const out: WracklinedReceipt[] = [];
  let to = head;
  let windows = 0;
  while (to >= floor && out.length < limit && windows < 400) {
    const from = to - info.maxLogRange + 1n > floor ? to - info.maxLogRange + 1n : floor;
    windows++;
    const logs = await client.getLogs({ address: gate, event: WRACKLINED_EVENT, fromBlock: from, toBlock: to, args: opts.commitmentId ? { commitmentId: opts.commitmentId } : undefined });
    for (const l of logs.reverse()) {
      const v = l.args as Record<string, unknown>;
      out.push({
        commitmentId: v.commitmentId as Hex, eventId: v.eventId as Hex, beneficiary: v.beneficiary as Address, token: v.token as Address,
        amount: v.amount as bigint, originAmount: v.originAmount as bigint, originTxHash: v.originTxHash as Hex, delivered: v.delivered as boolean,
        txHash: l.transactionHash as Hex, blockNumber: l.blockNumber as bigint,
      });
    }
    if (from === floor) break;
    to = from - 1n;
  }
  return { receipts: out.slice(0, limit), scannedFromBlock: floor, scannedToBlock: head, windows, complete: to < floor || out.length < limit };
}

export type { ChainKey };
