import { decodeEventLog, encodeFunctionData, erc20Abi, getAddress, pad, toEventSelector, toHex, type Address, type Hex, type PublicClient, type TransactionReceipt } from "viem";
import { wracklineGateAbi, wracklineWatchAbi } from "./abis.js";
import { CHAINS } from "./chains.js";
import type { Clients } from "./clients.js";
import { resolveDeployment, type Deployment, type DeploymentOptions } from "./config.js";
import { DELIVER_CALLBACK_SELECTOR } from "./deployments.js";
import { describeError } from "./errors.js";
import { assertNonNegativeNumber, assertPositiveInteger, errorChainHas, throwIfAborted, topicHex } from "./internal.js";
import { PROVEN_EVENT, TOPICS, WATCHED_ORIGIN_TOPICS, WRACKLINED_EVENT } from "./events.js";
import { commitmentIdOf, eventIdOf, keyIdOf } from "./ids.js";
import { getWatchState, type WatchOriginInfo } from "./wrackline.js";
import type { CheckRow } from "./types.js";

/**
 * Arguments of {@link verifyRun}: the transactions of one run, and the watch and gate it ran through. A run has four
 * transactions: the origin event, the watch's `react()` on Lasna, the callback that records the proof (`Proven`) on Base
 * Sepolia, and the `release` that pays (`Wracklined`).
 */
export interface VerifyRunArgs extends DeploymentOptions {
  originTx: Hex;
  originChain: "sepolia" | "baseSepolia";
  reactiveTx: Hex;
  /** The callback delivery on Base Sepolia (through the callback proxy). It carries the gate's `Proven` event. */
  destTx: Hex;
  /**
   * The `release` transaction on Base Sepolia, which carries the `Wracklined` receipt. Without it the payout is
   * UNVERIFIED: the callback only records a proof. Find it with `findWracklined`.
   */
  releaseTx?: Hex;
  gate: Address;
  watch: Address;
  /**
   * Your assertion that the origin was the mock emitter. It never makes a run look more real: the label is derived from
   * the origin log's emitter. `true` labels an unrecognised-but-configured emitter MOCK, and contradicting a recorded
   * live Cleara or Talos emitter is a FAIL row.
   */
  mock?: boolean;
}

/** The result of {@link verifyRun}. */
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
export function knownOriginLabel(chain: "sepolia" | "baseSepolia", emitter: Address, deployments: Deployment = resolveDeployment()): string | undefined {
  const D = deployments;
  const known: Record<"sepolia" | "baseSepolia", [Address | undefined, string][]> = {
    sepolia: [[D.live?.sepolia?.clearaSettlementAdapter, "the live Cleara settlement adapter"], [D.preExisting?.sepolia?.clearaSettlementAdapter, "the pre-existing Cleara settlement adapter"]],
    baseSepolia: [[D.live?.baseSepolia?.talosSagaVault, "the live Talos saga vault"], [D.preExisting?.baseSepolia?.talosSagaVault, "the pre-existing Talos saga vault"]],
  };
  return known[chain].find(([a]) => !!a && lc(a) === lc(emitter))?.[1];
}

/**
 * topic0 of the Reactive system contract's callback-request log on Lasna. Observed on every live run (docs/EVIDENCE.md
 * Runs 1 and 2). Its other topics are (destination chain id, requesting reactive contract, destination contract).
 */
export const CALLBACK_REQUEST_TOPIC = "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133" as const;

const lc = (s: string) => s.toLowerCase();
const same = (a?: string, b?: string) => !!a && !!b && lc(a) === lc(b);

/** A receipt, or why there is none: the node does not know the hash, or the read failed (never conflated). */
async function readReceipt(client: PublicClient, hash: Hex): Promise<{ receipt: TransactionReceipt | null; failure?: string }> {
  try {
    return { receipt: await client.getTransactionReceipt({ hash }) };
  } catch (e) {
    if (errorChainHas(e, "TransactionReceiptNotFoundError", "TransactionNotFoundError")) return { receipt: null };
    return { receipt: null, failure: `could not read the receipt (${describeError(e).code}); this is not "no receipt"` };
  }
}

/**
 * Read one end-to-end run back from the chains and check every hop. Nothing you pass in is trusted: each row is checked
 * against chain state, and anything that cannot be confirmed is UNVERIFIED, never OK.
 *
 * This is a port of `script/evidence.sh`. Since the audit fixes (C-05) a run has two Base Sepolia transactions: the
 * callback records a `Proven` proof, and a separate `release` pays and emits `Wracklined`. Both are checked and bound:
 * the proof's `eventId` and `keyId` are recomputed from the origin log, the release must use that proof, and the
 * released commitment's id must recompute from the origin key and its recorded sponsor and outcome.
 *
 * `getCallbacks` on the system contract is reported as a NOTE and never gates. It returned empty for two live
 * deliveries that the callback-proxy row proves happened (docs/EVIDENCE.md).
 */
export async function verifyRun(clients: Clients, a: VerifyRunArgs): Promise<RunVerification> {
  const D = resolveDeployment(a);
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
    const ws = await getWatchState(clients, a.watch, a);
    if (ws.hasCode) { configured = ws.origins; configuredTruncated = ws.originsTruncated; }
  } catch {
    configured = null;
  }
  const isConfigured = (emitter: Address, topic0?: Hex) =>
    !!configured?.some((c) => Number(c.chainId) === originInfo.chain.id && same(c.emitter, emitter) && same(c.topic0, topic0));

  // Read the receipts first: the callback's Proven eventId decides which origin log is the one (a tx can emit several
  // origin events).
  const [oR, rR, dR, xR] = await Promise.all([
    readReceipt(originClient, a.originTx), readReceipt(clients.lasna, a.reactiveTx), readReceipt(clients.baseSepolia, a.destTx),
    a.releaseTx ? readReceipt(clients.baseSepolia, a.releaseTx) : Promise.resolve(undefined),
  ]);
  const o = oR.receipt, r = rR.receipt, d = dR.receipt;
  const provenLog = d?.logs.find((l) => same(l.address, a.gate) && same(l.topics[0], TOPICS.proven));
  const proofEventId = provenLog ? (provenLog.topics[1] as Hex | undefined) : undefined;

  let originKey: Hex | undefined;
  let originTopic0: Hex | undefined;
  if (!o) {
    unv(`1 origin tx (${a.originChain})`, oR.failure ?? `no receipt for ${a.originTx}`);
  } else {
    o.status === "success" ? ok(`1 origin tx (${a.originChain}, chain ${originInfo.chain.id})`, `success, block ${o.blockNumber}`) : bad("1 origin tx", "reverted");
    const watchedTopic = (t?: Hex) => !!t && (WATCHED_ORIGIN_TOPICS.some((w) => same(w, t)) || !!configured?.some((c) => same(c.topic0, t)));
    const candidates = o.logs.filter((l) => watchedTopic(l.topics[0]));
    const matchesProof = (l: (typeof candidates)[number]) =>
      !!proofEventId && same(eventIdOf(originInfo.chain.id, l.address, a.originTx, Number(l.logIndex)), proofEventId);
    const hit = candidates.find(matchesProof) ?? candidates.find((l) => isConfigured(l.address, l.topics[0])) ?? candidates[0];
    if (hit) {
      originLog = { address: hit.address, logIndex: Number(hit.logIndex) };
      originKey = hit.topics[1] as Hex | undefined;
      originTopic0 = hit.topics[0] as Hex | undefined;
      ok("  origin event emitted", `${hit.address} ${hit.topics[0]} (${hit.topics.length} topics)`);
      const known = knownOriginLabel(a.originChain, hit.address, D);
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
  if (!r) {
    unv("2 reactive tx (Lasna 5318007)", rR.failure ?? `no receipt for ${a.reactiveTx} (wrong hash, or react() not yet run)`);
    note("3 system contract getCallbacks record", "cannot be checked without a reactive tx");
  } else {
    r.status === "success" ? ok("2 reactive tx (Lasna 5318007)", "success") : bad("2 reactive tx", `status ${r.status}`);
    const fromWatch = r.logs.filter((l) => same(l.address, a.watch)).length;
    fromWatch > 0 ? ok("  watch emitted logs in this tx", `${fromWatch} log(s) from ${a.watch} (Seen / Requested)`) : bad("  watch emitted logs in this tx", `none from ${a.watch}. react() did not run for our contract in this tx`);
    // A callback request for THIS gate, from THIS watch, to Base Sepolia: topic0, then (chain id, reactive contract,
    // destination contract). Any other 4-topic system log does not count.
    const topicOf = (x: bigint | Address) => (typeof x === "bigint" ? pad(toHex(x), { size: 32 }) : pad(x.toLowerCase() as Hex, { size: 32 }));
    const reqs = r.logs.filter((l) =>
      same(l.address, D.infrastructure.system) && l.topics.length === 4 && same(l.topics[0], CALLBACK_REQUEST_TOPIC) &&
      same(l.topics[1], topicOf(BigInt(CHAINS.baseSepolia.chain.id))) && same(l.topics[2], topicOf(a.watch)) && same(l.topics[3], topicOf(a.gate))).length;
    reqs > 0 ? ok("  CallbackRequest emitted by system contract", `${reqs} request(s) from the watch to the gate on Base Sepolia`) : bad("  CallbackRequest emitted by system contract", "none from this watch to this gate on Base Sepolia: the watch did not request this callback in this tx");

    try {
      const raw = (await clients.lasna.call({
        to: D.infrastructure.system,
        data: encodeFunctionData({ abi: [{ type: "function", name: "getCallbacks", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "bytes" }] }], functionName: "getCallbacks", args: [BigInt(a.reactiveTx)] }),
      })).data;
      // An empty dynamic array ABI-encodes to 0x20 followed by 0, 64 bytes.
      const empty = !raw || raw === "0x" || /^0x0{62}20(0{64})$/.test(raw);
      note("3 system contract getCallbacks record", empty ? "empty. NOT used as the delivery proof: it stayed empty for deliveries that hop 4 shows went through the proxy." : "non-empty");
    } catch {
      note("3 system contract getCallbacks record", "could not be read");
    }
  }

  // 4. Callback (proof) transaction ----------------------------------------------------------------------------
  let proven: { eventId: Hex; keyId: Hex; topic0: Hex; originAmount: bigint; originTxHash: Hex } | undefined;
  if (!d) {
    unv("4 callback tx (Base Sepolia 84532)", dR.failure ?? `no receipt for ${a.destTx}`);
  } else {
    d.status === "success" ? ok("4 callback tx (Base Sepolia 84532)", `success, block ${d.blockNumber}`) : bad("4 callback tx", `status ${d.status}`);

    // Delivery path: the callback tx must be the proxy's deliverCallback, not a direct call.
    try {
      const tx = await clients.baseSepolia.getTransaction({ hash: a.destTx });
      const proxy = D.infrastructure.callbackProxy.baseSepolia;
      const sel = tx.input.slice(0, 10);
      if (same(tx.to ?? "", proxy) && sel === DELIVER_CALLBACK_SELECTOR) {
        ok("  delivered through the callback proxy", `to proxy ${proxy}, deliverCallback(${sel}), sent by ${tx.from}, tx gas limit ${tx.gas}`);
      } else {
        bad("  delivered through the callback proxy", `tx went to ${tx.to} with selector ${sel}, expected the proxy ${proxy} and ${DELIVER_CALLBACK_SELECTOR}. This was not a network delivery`);
      }
    } catch {
      unv("  delivered through the callback proxy", "could not read the callback transaction");
    }

    if (!provenLog) {
      const dup = d.logs.some((l) => same(l.address, a.gate) && same(l.topics[0], toEventSelector("Duplicate(bytes32)")));
      bad("  Proven event from the gate", dup ? `the gate logged Duplicate in this tx: this origin log had already been proven by an earlier callback` : `no Proven log from ${a.gate} in this tx`);
    } else {
      const dec = decodeEventLog({ abi: [PROVEN_EVENT], data: provenLog.data, topics: provenLog.topics as [Hex, ...Hex[]] });
      const v = dec.args as { eventId: Hex; keyId: Hex; topic0: bigint; originAmount: bigint; originTxHash: Hex };
      proven = { eventId: v.eventId, keyId: v.keyId, topic0: topicHex(v.topic0), originAmount: v.originAmount, originTxHash: v.originTxHash };
      ok("  Proven event from the gate", `event ${v.eventId.slice(0, 14)}.. key ${v.keyId.slice(0, 14)}.. topic0 ${proven.topic0.slice(0, 12)}..`);
      ok("  origin amount proven", `${v.originAmount} (origin units, NOT the payout)`);
      same(v.originTxHash, a.originTx) ? ok("  proof names the origin tx we cited", "matches") : bad("  proof names the origin tx we cited", `proof says ${v.originTxHash}, you cited ${a.originTx}`);
      // Extra: recompute the gate's eventId and keyId from the origin log.
      if (originLog) {
        const expect = eventIdOf(originInfo.chain.id, originLog.address, a.originTx, originLog.logIndex);
        same(expect, v.eventId) ? ok("  eventId recomputed from the origin log", "equals the proof's eventId") : bad("  eventId recomputed from the origin log", `recomputed ${expect}, proof has ${v.eventId}`);
        if (originKey) {
          const kid = keyIdOf(originInfo.chain.id, originLog.address, originKey);
          same(kid, v.keyId) ? ok("  keyId recomputed from the origin log", "keyIdOf(chain, emitter, topic1) equals the proof's keyId") : bad("  keyId recomputed from the origin log", `recomputed ${kid}, proof has ${v.keyId}`);
        } else {
          bad("  keyId recomputed from the origin log", "the origin log has no topic1 (key)");
        }
        same(originTopic0, proven.topic0) ? ok("  outcome (topic0) matches the origin log", proven.topic0) : bad("  outcome (topic0) matches the origin log", `origin log has ${originTopic0}, proof has ${proven.topic0}`);
      } else {
        unv("  eventId and keyId recomputed from the origin log", "needs the origin log from hop 1");
      }
    }
  }

  // 5. Release transaction ---------------------------------------------------------------------------------------
  if (!a.releaseTx) {
    unv("5 release tx (Base Sepolia 84532)", "not given. The callback only records a proof; the payout needs a release transaction. Pass releaseTx (find it with findWracklined).");
  } else if (!xR?.receipt) {
    unv("5 release tx (Base Sepolia 84532)", xR?.failure ?? `no receipt for ${a.releaseTx}`);
  } else {
    const x = xR.receipt;
    x.status === "success" ? ok("5 release tx (Base Sepolia 84532)", `success, block ${x.blockNumber}`) : bad("5 release tx", `status ${x.status}`);
    if (d && x.blockNumber < d.blockNumber) bad("  release came after the proof", `release block ${x.blockNumber} is before the callback block ${d.blockNumber}`);
    else if (d) ok("  release came after the proof", `block ${x.blockNumber} >= callback block ${d.blockNumber}`);
    const recLog = x.logs.find((l) => same(l.address, a.gate) && same(l.topics[0], TOPICS.wracklined) && (!proven || same(l.topics[2], proven.eventId)))
      ?? x.logs.find((l) => same(l.address, a.gate) && same(l.topics[0], TOPICS.wracklined));
    if (!recLog) {
      bad("  Wracklined receipt from the gate", `no Wracklined log from ${a.gate} in this tx`);
    } else {
      const dec = decodeEventLog({ abi: [WRACKLINED_EVENT], data: recLog.data, topics: recLog.topics as [Hex, ...Hex[]] });
      const v = dec.args as { commitmentId: Hex; eventId: Hex; beneficiary: Address; token: Address; amount: bigint; originAmount: bigint; originTxHash: Hex; delivered: boolean };
      ok("  Wracklined receipt from the gate", `commitment ${v.commitmentId.slice(0, 14)}.. event ${v.eventId.slice(0, 14)}..`);
      ok("  beneficiary / token / payout", `${v.beneficiary}  token ${v.token}  payout ${v.amount}`);
      v.delivered ? ok("  direct delivery", "true: beneficiary was paid in this tx") : bad("  direct delivery", "false: the transfer failed and the payout sits in escrow. The beneficiary must claim()");
      same(v.originTxHash, a.originTx) ? ok("  receipt names the origin tx we cited", "matches") : bad("  receipt names the origin tx we cited", `receipt says ${v.originTxHash}, you cited ${a.originTx}`);
      if (proven) same(v.eventId, proven.eventId) ? ok("  release used the proof from hop 4", "same eventId") : bad("  release used the proof from hop 4", `receipt has event ${v.eventId}, the callback proved ${proven.eventId}`);
      else unv("  release used the proof from hop 4", "no proof was read from hop 4");

      // The commitment released is this origin's key: its id recomputes from (chain, emitter, key, sponsor, outcome).
      try {
        const c = await clients.baseSepolia.readContract({ address: a.gate, abi: wracklineGateAbi, functionName: "commitmentOf", args: [v.commitmentId] });
        if (originLog && originKey) {
          const want = commitmentIdOf(originInfo.chain.id, originLog.address, originKey, c.sponsor, c.requiredTopic0);
          same(want, v.commitmentId)
            ? ok("  commitment id is this origin's key", `commitmentIdOf(${originInfo.chain.id}, emitter, key, sponsor ${c.sponsor}, ${c.requiredTopic0 === 0n ? "any outcome" : `topic ${topicHex(c.requiredTopic0).slice(0, 12)}..`})`)
            : bad("  commitment id is this origin's key", `receipt has ${v.commitmentId}, which is not derived from this origin's chain, emitter and key with the recorded sponsor`);
        } else {
          unv("  commitment id is this origin's key", "needs the origin log from hop 1");
        }
        if (proven) same(c.keyId, proven.keyId) ? ok("  commitment and proof share the key", c.keyId) : bad("  commitment and proof share the key", `commitment key ${c.keyId}, proof key ${proven.keyId}`);
      } catch {
        unv("  commitment id is this origin's key", "could not read commitmentOf on the gate");
      }

      // State delta, from historic balances.
      try {
        const pre = await clients.baseSepolia.readContract({ address: v.token, abi: erc20Abi, functionName: "balanceOf", args: [v.beneficiary], blockNumber: x.blockNumber - 1n });
        const post = await clients.baseSepolia.readContract({ address: v.token, abi: erc20Abi, functionName: "balanceOf", args: [v.beneficiary], blockNumber: x.blockNumber });
        post - pre === v.amount ? ok("  state delta (beneficiary balance)", `+${post - pre}  (${pre} -> ${post})  equals the receipt's payout`) : bad("  state delta (beneficiary balance)", `delta ${post - pre} but the receipt says ${v.amount}`);
      } catch {
        unv("  state delta (beneficiary balance)", "could not read historic balances (the RPC may not serve archive state)");
      }
    }
  }

  // 6. The binding ---------------------------------------------------------------------------------------------
  try {
    const sender = await clients.baseSepolia.readContract({ address: a.gate, abi: wracklineGateAbi, functionName: "_CALLBACK_SENDER" });
    same(sender, a.watch) ? ok("6 gate trusts exactly this watch", sender) : bad("6 gate trusts exactly this watch", `gate trusts '${sender}', watch is ${a.watch}`);
  } catch {
    bad("6 gate trusts exactly this watch", "could not read the gate's callback sender");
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


// ---------------------------------------------------------------------------------------------------------------
// Finding receipts without guessing block windows
// ---------------------------------------------------------------------------------------------------------------

/** One `Wracklined` receipt (a released payout) found by {@link findWracklined}. */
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

/** The result of {@link findWracklined}. */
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
  opts: { lookbackSeconds?: number; limit?: number; commitmentId?: Hex; fromBlock?: bigint; toBlock?: bigint; maxWindows?: number; signal?: AbortSignal } = {},
): Promise<WracklinedScan> {
  if (opts.lookbackSeconds !== undefined) assertNonNegativeNumber(opts.lookbackSeconds, "lookbackSeconds");
  const limit = opts.limit ?? 50;
  assertPositiveInteger(limit, "limit");
  const maxWindows = opts.maxWindows ?? RECEIPT_SCAN_MAX_WINDOWS;
  assertPositiveInteger(maxWindows, "maxWindows");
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
    throwIfAborted(opts.signal);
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

