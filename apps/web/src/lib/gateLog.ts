import { decodeEventLog, type Address, type Hex, type PublicClient } from "viem";
import { abis, CHAINS, DEPLOYMENTS, keyIdOf, type Clients } from "@wrackline/sdk";
import { GATE_DEPLOYED_AT_BLOCK } from "../config";
import { logRangeFor, rpcUrls } from "./rpc";

/**
 * Every event of the live gate since it was deployed, read from Base Sepolia's logs. The public RPC answers at most 200
 * blocks per `eth_getLogs` and makes 5 blocks a second, so this walks 200-block windows (batched by the transport),
 * caches what is final in localStorage, and on later reads only walks the new blocks. A window that fails is never
 * skipped silently: the index says it is incomplete, and the cache stops before the first gap.
 *
 * Used for the over-time chart, the commitment states, "My commitments" and the sidebar count. Nothing here is
 * estimated: event times are the blocks' own timestamps.
 */

export const GATE = DEPLOYMENTS.live.baseSepolia.gate;
/** Blocks per window: 9,000 on the app's default Base Sepolia RPC (PublicNode), 200 on sepolia.base.org. */
const DEFAULT_WINDOW = logRangeFor(rpcUrls(import.meta.env as unknown as Record<string, string | undefined>).baseSepolia);
/** Blocks this deep below the head are treated as final and cached. Base Sepolia reorgs are far shallower. */
const FINAL_DEPTH = 64n;
/** Windows requested together (one batched HTTP request on the default transport), and the pause between batches, so
 *  a first walk of a few hundred windows leaves room for the page's other reads on the same public RPC. */
const PARALLEL = 10;
const PAUSE_MS = 150;
/** At most this many windows per read (about 22 hours at 5 blocks/s). Beyond it the index says where it starts. */
export const MAX_WINDOWS = 2_000;
const CACHE_KEY = `wrackline.gatelog.v1.${GATE.toLowerCase()}`;

export type GateEventKind = "Committed" | "Proven" | "Wracklined" | "Reclaimed" | "Claimed";

export interface GateEvent {
  kind: GateEventKind;
  block: bigint;
  logIndex: number;
  tx: Hex;
  /** Decoded arguments, bigint-valued where the ABI says uint. */
  args: Record<string, unknown>;
}

export interface GateIndex {
  /** The first block read (the gate's deploy block, unless the look-back was capped). */
  fromBlock: bigint;
  /** Every block up to and including this one was read without a gap. */
  scannedTo: bigint;
  head: bigint;
  events: GateEvent[];
  /** Block number to unix seconds, for every block that holds an event, plus `fromBlock`. */
  times: Record<string, number>;
  /** False if a window failed or the look-back was capped. `missing` says which. */
  complete: boolean;
  missing: { from: bigint; to: bigint }[];
  capped: boolean;
  readAt: number;
}

interface Cache { scannedTo: string; fromBlock: string; events: { kind: GateEventKind; block: string; logIndex: number; tx: Hex; args: Record<string, string> }[]; times: Record<string, number> }

const KINDS = new Set<GateEventKind>(["Committed", "Proven", "Wracklined", "Reclaimed", "Claimed"]);

function loadCache(): Cache | undefined {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return undefined;
    const c = JSON.parse(raw) as Cache;
    return typeof c.scannedTo === "string" && Array.isArray(c.events) ? c : undefined;
  } catch {
    return undefined;
  }
}

function saveCache(idx: GateIndex, upTo: bigint) {
  try {
    const events = idx.events.filter((e) => e.block <= upTo).map((e) => ({
      kind: e.kind, block: e.block.toString(), logIndex: e.logIndex, tx: e.tx,
      args: Object.fromEntries(Object.entries(e.args).map(([k, v]) => [k, typeof v === "bigint" ? `n:${v}` : String(v)])),
    }));
    const c: Cache = { scannedTo: upTo.toString(), fromBlock: idx.fromBlock.toString(), events, times: idx.times };
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch {
    // storage full or blocked: the next read walks again
  }
}

const revive = (args: Record<string, string>) => Object.fromEntries(Object.entries(args).map(([k, v]) => [k, v.startsWith("n:") ? BigInt(v.slice(2)) : v]));

function decode(log: { data: Hex; topics: Hex[]; blockNumber: bigint | null; logIndex: number | null; transactionHash: Hex | null }): GateEvent | undefined {
  try {
    const d = decodeEventLog({ abi: abis.wracklineGateAbi, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
    if (!KINDS.has(d.eventName as GateEventKind) || log.blockNumber === null || log.logIndex === null || !log.transactionHash) return undefined;
    return { kind: d.eventName as GateEventKind, block: log.blockNumber, logIndex: log.logIndex, tx: log.transactionHash, args: (d.args ?? {}) as Record<string, unknown> };
  } catch {
    return undefined;
  }
}

export interface IndexProgress { done: number; total: number }

/**
 * Read the gate's events. `prev` (or the localStorage cache) supplies what was already read; only newer blocks are
 * walked. `onProgress` reports windows done out of windows needed.
 */
export async function readGateIndex(clients: Clients, opts: { prev?: GateIndex; signal?: AbortSignal; onProgress?: (p: IndexProgress) => void; useCache?: boolean; pauseMs?: number; window?: bigint } = {}): Promise<GateIndex> {
  const WINDOW = opts.window ?? DEFAULT_WINDOW;
  const c = clients.baseSepolia as PublicClient;
  const head = await c.getBlockNumber();
  let fromBlock = GATE_DEPLOYED_AT_BLOCK;
  let start = GATE_DEPLOYED_AT_BLOCK;
  let events: GateEvent[] = [];
  let times: Record<string, number> = {};

  const cached = opts.prev ? undefined : opts.useCache === false ? undefined : loadCache();
  if (opts.prev && opts.prev.complete) {
    fromBlock = opts.prev.fromBlock;
    start = opts.prev.scannedTo + 1n;
    events = opts.prev.events.filter((e) => e.block <= opts.prev!.scannedTo);
    times = { ...opts.prev.times };
  } else if (cached) {
    fromBlock = BigInt(cached.fromBlock);
    start = BigInt(cached.scannedTo) + 1n;
    events = cached.events.map((e) => ({ kind: e.kind, block: BigInt(e.block), logIndex: e.logIndex, tx: e.tx, args: revive(e.args) }));
    times = { ...cached.times };
  }

  let capped = false;
  const span = head >= start ? head - start + 1n : 0n;
  if (span > WINDOW * BigInt(MAX_WINDOWS)) {
    // Too far behind to walk in one read: start later and say so. Earlier events are not shown as absent.
    start = head - WINDOW * BigInt(MAX_WINDOWS) + 1n;
    if (start > fromBlock && events.length === 0) fromBlock = start;
    capped = true;
    events = [];
  }

  const windows: [bigint, bigint][] = [];
  for (let s = start; s <= head; s += WINDOW) windows.push([s, s + WINDOW - 1n > head ? head : s + WINDOW - 1n]);
  const missing: { from: bigint; to: bigint }[] = [];
  let done = 0;
  opts.onProgress?.({ done, total: windows.length });
  for (let i = 0; i < windows.length; i += PARALLEL) {
    opts.signal?.throwIfAborted();
    const chunk = windows.slice(i, i + PARALLEL);
    const results = await Promise.all(chunk.map(async ([from, to]) => {
      try {
        return { from, to, logs: await c.getLogs({ address: GATE, fromBlock: from, toBlock: to }) };
      } catch {
        return { from, to, logs: undefined };
      }
    }));
    for (const r of results) {
      if (!r.logs) { missing.push({ from: r.from, to: r.to }); continue; }
      for (const l of r.logs) {
        const e = decode(l as never);
        if (e) events.push(e);
      }
    }
    done += chunk.length;
    opts.onProgress?.({ done, total: windows.length });
    if (i + PARALLEL < windows.length && (opts.pauseMs ?? PAUSE_MS) > 0) await new Promise((r) => setTimeout(r, opts.pauseMs ?? PAUSE_MS));
  }
  // One slower second pass over failed windows (a rate-limited batch fails as a whole).
  if (missing.length) {
    const retry = missing.splice(0, missing.length);
    for (let i = 0; i < retry.length; i += 5) {
      opts.signal?.throwIfAborted();
      const results = await Promise.all(retry.slice(i, i + 5).map(async (w) => {
        try { return { w, logs: await c.getLogs({ address: GATE, fromBlock: w.from, toBlock: w.to }) }; } catch { return { w, logs: undefined }; }
      }));
      for (const r of results) {
        if (!r.logs) { missing.push(r.w); continue; }
        for (const l of r.logs) { const e = decode(l as never); if (e) events.push(e); }
      }
    }
  }
  events.sort((a, b) => (a.block === b.block ? a.logIndex - b.logIndex : a.block < b.block ? -1 : 1));

  // Block timestamps for the blocks that hold events, plus the first block (the chart's start).
  const need = [...new Set([fromBlock, ...events.map((e) => e.block)].map(String))].filter((b) => times[b] === undefined);
  await Promise.all(need.map(async (b) => {
    try {
      const blk = await c.getBlock({ blockNumber: BigInt(b) });
      times[b] = Number(blk.timestamp);
    } catch {
      // left out: events in this block are not placed on the time axis, and the chart says so
    }
  }));

  const firstGap = missing.length ? missing.reduce((m, x) => (x.from < m ? x.from : m), missing[0]!.from) : undefined;
  const scannedTo = firstGap !== undefined ? firstGap - 1n : head;
  const idx: GateIndex = { fromBlock, scannedTo, head, events, times, complete: !missing.length && !capped, missing, capped, readAt: Date.now() };
  const finalTo = head - FINAL_DEPTH;
  if (!capped) saveCache(idx, scannedTo < finalTo ? scannedTo : finalTo);
  return idx;
}

// ---------------------------------------------------------------------------------------------------- derived views

export type CommitmentState = "funded" | "proven" | "released" | "reclaimed";

export interface IndexedCommitment {
  id: Hex;
  sponsor: Address;
  beneficiary: Address;
  originChainId: bigint;
  originContract: Address;
  key: Hex;
  token: Address;
  amount: bigint;
  minOriginAmount: bigint;
  reclaimAfter: bigint;
  requiredTopic0: bigint;
  keyId: Hex;
  block: bigint;
  tx: Hex;
  state: CommitmentState;
  /** The first Proven event after the commit that matches its key, outcome and minimum, from the logs. */
  provenBy?: { eventId: Hex; tx: Hex };
  releasedTx?: Hex;
  reclaimedTx?: Hex;
  /** From the release receipt: false means the payout was escrowed for the beneficiary to claim. */
  delivered?: boolean;
}

const after = (a: GateEvent, b: GateEvent) => a.block > b.block || (a.block === b.block && a.logIndex > b.logIndex);

/**
 * Each commitment's state from the gate's events. "Proven" means a Proven event recorded after the commit matches its
 * key, its required outcome and its minimum origin amount (the same rules as the gate's release check), and it is not
 * yet released or reclaimed. The gate's own `releasingProofOf` stays the authority for actions.
 */
export function commitmentsOf(idx: GateIndex): IndexedCommitment[] {
  const out = new Map<string, IndexedCommitment>();
  const commits = idx.events.filter((e) => e.kind === "Committed");
  const proofs = idx.events.filter((e) => e.kind === "Proven");
  for (const e of commits) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const a = e.args as Record<string, any>;
    const id = (a.commitmentId as Hex).toLowerCase() as Hex;
    const originChainId = a.originChainId as bigint;
    const originContract = a.originContract as Address;
    const key = a.key as Hex;
    const keyId = keyIdOf(originChainId, originContract, key).toLowerCase() as Hex;
    const requiredTopic0 = a.requiredTopic0 as bigint;
    const minOriginAmount = a.minOriginAmount as bigint;
    const p = proofs.find((x) => after(x, e)
      && String(x.args.keyId).toLowerCase() === keyId
      && (requiredTopic0 === 0n || x.args.topic0 === requiredTopic0)
      && (x.args.originAmount as bigint) >= minOriginAmount);
    out.set(id, {
      id, sponsor: a.sponsor, beneficiary: a.beneficiary, originChainId, originContract, key, token: a.token, amount: a.amount as bigint,
      minOriginAmount, reclaimAfter: a.reclaimAfter as bigint, requiredTopic0, keyId, block: e.block, tx: e.tx,
      state: p ? "proven" : "funded", provenBy: p ? { eventId: p.args.eventId as Hex, tx: p.tx } : undefined,
    });
  }
  for (const e of idx.events) {
    const id = String(e.args.commitmentId ?? "").toLowerCase();
    const c = out.get(id);
    if (!c) continue;
    if (e.kind === "Wracklined") { c.state = "released"; c.releasedTx = e.tx; c.delivered = e.args.delivered as boolean; }
    if (e.kind === "Reclaimed") { c.state = "reclaimed"; c.reclaimedTx = e.tx; }
  }
  return [...out.values()];
}

export const isMine = (c: IndexedCommitment, me?: Address) => !!me && (c.sponsor.toLowerCase() === me.toLowerCase() || c.beneficiary.toLowerCase() === me.toLowerCase());

export function stateCounts(cs: IndexedCommitment[]): Record<CommitmentState, number> {
  const n: Record<CommitmentState, number> = { funded: 0, proven: 0, released: 0, reclaimed: 0 };
  for (const c of cs) n[c.state]++;
  return n;
}

export interface HourBucket { start: number; proven: number; released: number }

/**
 * Proven and Wracklined events per hour, from the first block read to now. Events whose block time could not be read
 * are counted in `unplaced` instead of being put in a guessed hour.
 */
export function hourlySeries(idx: GateIndex, nowSeconds = Math.floor(Date.now() / 1000)): { buckets: HourBucket[]; unplaced: number } {
  const t0 = idx.times[idx.fromBlock.toString()];
  if (t0 === undefined) return { buckets: [], unplaced: idx.events.filter((e) => e.kind === "Proven" || e.kind === "Wracklined").length };
  const first = Math.floor(t0 / 3600) * 3600;
  const buckets: HourBucket[] = [];
  for (let s = first; s <= nowSeconds; s += 3600) buckets.push({ start: s, proven: 0, released: 0 });
  let unplaced = 0;
  for (const e of idx.events) {
    if (e.kind !== "Proven" && e.kind !== "Wracklined") continue;
    const t = idx.times[e.block.toString()];
    const b = t === undefined ? undefined : buckets[Math.floor((t - first) / 3600)];
    if (!b) { unplaced++; continue; }
    if (e.kind === "Proven") b.proven++;
    else b.released++;
  }
  return { buckets, unplaced };
}
