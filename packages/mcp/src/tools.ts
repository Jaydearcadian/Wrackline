import { z } from "zod";
import {
  type Clients, type Address, type Hex, LIMITS, diagnoseWatch, getCommitment, getGateState, getWatchState, verifyRun, findWracklined,
  saga, settlement, obligationIdOf, sagaIdOf, breaker, clearing, monitorAll, simulateTransaction, sendSignedTransaction, getTransactionStatus, RelayRejected, prepareCommit, prepareReclaim, prepareClaim, prepareDepositToWatch, prepareDepositToGate, commitmentIdOf,
  keyIdOf, getCommitmentById, getProof, checkRelease, findProof, prepareRelease, outcomeLabel, TOPICS, prepareMintTestUsd, TEST_USD_MAX_MINT,
} from "@wrackline/sdk";
import { toJson } from "./serialize.js";
import { labelUntrusted } from "./untrusted.js";
import { ToolInputError, checkTargets, makeToolContext, need, type ToolContext } from "./context.js";

/**
 * One definition per tool, shared by the MCP server and the HTTP API. None of these signs a transaction. The `prepare_*`
 * tools return an UNSIGNED transaction for the caller's own wallet. The single `write` tool broadcasts a transaction the
 * caller already signed, and only when the operator enabled writes.
 */
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "a 20-byte hex address");
const bytes32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "a 32-byte hex value");
/** A non-negative decimal integer string that fits `bits` bits. Out-of-range input is the caller's error (400), not an RPC failure. */
const uintBits = (bits: number) => {
  const max = 2n ** BigInt(bits) - 1n;
  const digits = max.toString().length;
  return z
    .string()
    .regex(/^[0-9]+$/, "a non-negative integer as a decimal string")
    .max(digits, `at most ${digits} digits (uint${bits})`)
    .refine((v) => !/^[0-9]+$/.test(v) || v.length > digits || BigInt(v) <= max, `must fit in uint${bits} (at most ${max})`);
};
const uint = uintBits(256);
const uint128 = uintBits(128);
const uint64 = uintBits(64);
const chainIdNumber = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
/** Which origin event may release a commitment: a name for the watched saga outcomes, "any", or a raw 32-byte topic0. */
const outcome = z
  .union([z.enum(["any", "sagaRecovered", "sagaRolledBack", "settlementExecuted"]), bytes32])
  .describe("Only this origin event releases the commitment: 'any' (default, any watched event for the key), 'sagaRecovered', 'sagaRolledBack', 'settlementExecuted', or a raw 32-byte topic0.");
const topicOf = (o: string | undefined): Hex =>
  !o || o === "any" ? (("0x" + "00".repeat(32)) as Hex) : o.startsWith("0x") ? (o as Hex) : TOPICS[o as "sagaRecovered" | "sagaRolledBack" | "settlementExecuted"];
const originChain = z.enum(["sepolia", "baseSepolia"]);

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  /**
   * "read" only reads chains. "prepare" builds an unsigned transaction. Neither writes. "write" broadcasts a transaction
   * the CALLER already signed. It holds no key, only works if the operator enabled writes, and only for allowlisted
   * contracts and functions.
   */
  kind: "read" | "prepare" | "write";
  input: z.ZodRawShape;
  /**
   * Run the tool. `ctx` carries the deployment the defaults come from, the target policy for `prepare_*` tools and the
   * call's cancellation signal. Callers that omit it get the recorded deployment and "warn".
   */
  run: (clients: Clients, args: any, ctx?: ToolContext) => Promise<unknown>;
}

type Def = Omit<ToolDef, "run"> & { run: (clients: Clients, args: any, ctx: ToolContext) => Promise<unknown> };

const withLimits = (result: unknown) => ({ result: toJson(result), limits: LIMITS.map((l) => l.text) });

const DEFS: Def[] = [
  {
    name: "wrackline_get_deployments",
    title: "Live deployments",
    kind: "read",
    description:
      "Return the addresses of the live testnet deployments (Wrackline watch and gate, the SettlementDesk and SagaDesk origins, TestUSD, the Reactive infrastructure). All testnet, unaudited. The origins are Wrackline's own demo contracts, deployed and driven by the same operator, so they are not independent.",
    input: {},
    run: async (_c, _a, ctx) => withLimits(ctx.deployments),
  },
  {
    name: "wrackline_diagnose_watch",
    title: "Diagnose a watch (silent-failure detector)",
    kind: "read",
    description:
      "Check whether a Wrackline watch on Reactive Lasna can still receive events. A watch that owes money stops receiving events with NO error anywhere. Observed live: a watch with no REACT still received its first event, then went into debt and lost every later one, and funding afterwards did not replay what was missed. Pass the gate to also cross-check the watch/gate binding and the gate's own debt. Defaults to the live watch and gate.",
    input: { watch: address.optional().describe("Watch address on Lasna. Default: the live watch."), gate: address.optional().describe("Gate address on Base Sepolia. Default: the live gate when the watch is the live watch.") },
    run: async (c, a: { watch?: string; gate?: string }, ctx) => {
      const L = ctx.deployments.live;
      const watch = (a.watch ?? need(L?.lasna?.watch, "watch")) as Address;
      const gate = (a.gate ?? (a.watch ? undefined : L?.baseSepolia?.gate)) as Address | undefined;
      return withLimits(await diagnoseWatch(c, watch, gate, ctx));
    },
  },
  {
    name: "wrackline_get_watch_state",
    title: "Raw watch state",
    kind: "read",
    description: "Read a watch's counters (seen, requested, skipped*), active flag, bound gate, configured origins, REACT balance, reserves and debt.",
    input: { watch: address.optional() },
    run: async (c, a: { watch?: string }, ctx) => withLimits(await getWatchState(c, (a.watch ?? need(ctx.deployments.live?.lasna?.watch, "watch")) as Address, ctx)),
  },
  {
    name: "wrackline_get_gate_state",
    title: "Raw gate state",
    kind: "read",
    description: "Read a gate's trusted callback sender, service provider, minimum reclaim delay, released count, ETH balance and its debt at the callback proxy.",
    input: { gate: address.optional() },
    run: async (c, a: { gate?: string }, ctx) => withLimits(await getGateState(c, (a.gate ?? need(ctx.deployments.live?.baseSepolia?.gate, "gate")) as Address, ctx)),
  },
  {
    name: "wrackline_get_commitment",
    title: "Read a commitment",
    kind: "read",
    description:
      "Read one commitment on a gate. Identify it by `commitmentId`, or by (originChainId, originContract, key, sponsor, requiredTopic0) where key is the origin event's topic1 (a SettlementDesk obligation id or a SagaDesk saga id) and sponsor is the account that sent commit: commitment ids are bound to their sponsor and required outcome. `origin`, `label` and `party` (the debtor or agent) derive the key the way the desk does; a settlement key also needs `creditor` (and `token`, default TestUSD on Sepolia), because the obligation id binds both. Returns its status (None, Funded, Released, Reclaimed), amounts, keyId, createdSeq, required outcome, and whether it is reclaimable by the CHAIN's clock.",
    input: {
      gate: address.optional(),
      commitmentId: bytes32.optional(),
      originChainId: chainIdNumber.optional(),
      originContract: address.optional(),
      key: bytes32.optional(),
      sponsor: address.optional().describe("The account that sent commit. Needed unless commitmentId is given."),
      requiredTopic0: outcome.optional(),
      origin: z.enum(["settlement", "saga"]).optional().describe("With `label` and `party`: derive the key as SettlementDesk.obligationIdOf / SagaDesk.sagaIdOf do."),
      label: z.string().min(1).max(31).optional(),
      party: address.optional().describe("The debtor (settlement) or agent (saga) that settles or ends it."),
      creditor: address.optional().describe("Settlement only: who the debtor pays. Part of the obligation id."),
      token: address.optional().describe("Settlement only: the token the debtor pays in. Default: TestUSD on Sepolia."),
    },
    run: async (c, a: { gate?: string; commitmentId?: string; originChainId?: number; originContract?: string; key?: string; sponsor?: string; requiredTopic0?: string; origin?: "settlement" | "saga"; label?: string; party?: string; creditor?: string; token?: string }, ctx) => {
      const L = ctx.deployments.live;
      const gate = (a.gate ?? need(L?.baseSepolia?.gate, "gate")) as Address;
      if (a.commitmentId) return withLimits(await getCommitmentById(c, gate, a.commitmentId as Hex));
      let originChainId = a.originChainId, originContract = a.originContract as Address | undefined, key = a.key as Hex | undefined;
      if (a.label && a.origin) {
        if (!a.party) throw new ToolInputError("With origin and label, provide party: the debtor (settlement) or agent (saga). Keys are bound to them.");
        originChainId ??= a.origin === "settlement" ? 11155111 : 84532;
        originContract ??= a.origin === "settlement" ? need(L?.sepolia?.settlementDesk, "SettlementDesk") : need(L?.baseSepolia?.sagaDesk, "SagaDesk");
        if (a.origin === "settlement" && !a.creditor) throw new ToolInputError("A settlement key needs creditor (and optionally token): the obligation id binds the debtor, creditor, token and label.");
        key = a.origin === "settlement"
          ? obligationIdOf({ desk: originContract, debtor: a.party as Address, creditor: a.creditor as Address, token: (a.token ?? need(L?.sepolia?.testUsd, "TestUSD on Sepolia")) as Address, label: a.label })
          : sagaIdOf({ desk: originContract, agent: a.party as Address, label: a.label });
      }
      if (!originChainId || !originContract || !key) throw new ToolInputError("Provide commitmentId, or originChainId, originContract, key and sponsor (or origin, label and party instead of the key).");
      if (!a.sponsor) throw new ToolInputError("Provide sponsor: the account that sent commit. Commitment ids are bound to their sponsor.");
      return withLimits(await getCommitment(c, { gate, originChainId, originContract, key, sponsor: a.sponsor as Address, requiredTopic0: topicOf(a.requiredTopic0) }));
    },
  },
  {
    name: "wrackline_verify_run",
    title: "Verify an end-to-end run from chain state",
    kind: "read",
    description:
      "Read one end-to-end run back from the chains: origin tx, the watch's reactive tx on Lasna, the CALLBACK tx on Base Sepolia (`destTx`, which carries the gate's Proven proof) and the RELEASE tx (`releaseTx`, which carries the Wracklined receipt and pays). Nothing you pass is trusted. Every hop is checked, including that the callback was a delivery through the callback proxy, that the proof's eventId and keyId recompute from the origin log, that the release used that proof, that the released commitment's id recomputes from the origin key and its recorded sponsor, and that the beneficiary's balance moved by exactly the payout in the release block. Without releaseTx the payout is UNVERIFIED. Anything it cannot confirm is UNVERIFIED, never OK. The REAL/MOCK origin label is derived from the origin log's emitter (a recorded SettlementDesk or SagaDesk, or a configured origin of the watch), never from the caller; an emitter that is not a configured origin of the watch is a FAIL. Set mock=true if the origin was the mock emitter: it can only downgrade the label, and it is a FAIL if it contradicts a recorded live emitter.",
    input: { originTx: bytes32, originChain, reactiveTx: bytes32, destTx: bytes32.describe("The callback delivery tx (Proven)."), releaseTx: bytes32.optional().describe("The release tx (Wracklined). Find it with wrackline_find_receipts."), gate: address.optional(), watch: address.optional(), mock: z.boolean().optional() },
    run: async (c, a: { originTx: string; originChain: "sepolia" | "baseSepolia"; reactiveTx: string; destTx: string; releaseTx?: string; gate?: string; watch?: string; mock?: boolean }, ctx) =>
      withLimits(await verifyRun(c, { originTx: a.originTx as Hex, originChain: a.originChain, reactiveTx: a.reactiveTx as Hex, destTx: a.destTx as Hex, releaseTx: a.releaseTx as Hex | undefined, gate: (a.gate ?? need(ctx.deployments.live?.baseSepolia?.gate, "gate")) as Address, watch: (a.watch ?? need(ctx.deployments.live?.lasna?.watch, "watch")) as Address, mock: a.mock, deployments: ctx.deployments })),
  },
  {
    name: "wrackline_find_receipts",
    title: "Find Wracklined receipts on a gate",
    kind: "read",
    description:
      "List recent Wracklined receipts (released payouts; each is in a release transaction, not in the callback) on a gate by walking block windows the RPC accepts. Base Sepolia makes about 5 blocks per second and the public RPC allows 200 blocks per query, so guessing a window misses receipts. Optionally filter by commitmentId. The walk is capped at 400 queries (about 4.4 hours of blocks). `complete` is true only if the whole requested range was scanned; otherwise `truncated` says why (window-cap or limit) and `scannedFromBlock` says how far back it actually got. An incomplete scan that found nothing does NOT mean no receipt exists.",
    input: { gate: address.optional(), lookbackSeconds: z.number().int().min(60).max(86_400).optional(), limit: z.number().int().min(1).max(100).optional(), commitmentId: bytes32.optional() },
    run: async (c, a: { gate?: string; lookbackSeconds?: number; limit?: number; commitmentId?: string }, ctx) =>
      withLimits(await findWracklined(c, (a.gate ?? need(ctx.deployments.live?.baseSepolia?.gate, "gate")) as Address, { lookbackSeconds: a.lookbackSeconds, limit: a.limit, commitmentId: a.commitmentId as Hex | undefined, signal: ctx.signal })),
  },
  {
    name: "saga_get",
    title: "Read a saga on the SagaDesk",
    kind: "read",
    description: "Read a saga on Wrackline's SagaDesk (Base Sepolia): status (NONE, OPEN, COMPLETED, RECOVERED, ROLLED_BACK), agent, token, escrowed amount, deadline, and which watched event its end emitted (SagaRecovered or SagaRolledBack; a completed saga emits nothing watched). Identify it by sagaId, or by label and agent.",
    input: { desk: address.optional(), sagaId: bytes32.optional(), label: z.string().min(1).max(31).optional(), agent: address.optional() },
    run: async (c, a: { desk?: string; sagaId?: string; label?: string; agent?: string }, ctx) => {
      const desk = (a.desk ?? need(ctx.deployments.live?.baseSepolia?.sagaDesk, "SagaDesk")) as Address;
      const id = (a.sagaId ?? (a.label && a.agent ? sagaIdOf({ desk, agent: a.agent as Address, label: a.label }) : undefined)) as Hex | undefined;
      if (!id) throw new ToolInputError("Provide sagaId, or label and agent.");
      return withLimits(await saga.getSaga(c, desk, id));
    },
  },
  {
    name: "settlement_get_obligation",
    title: "Read an obligation on the SettlementDesk",
    kind: "read",
    description: "Read whether an obligation on Wrackline's SettlementDesk (Ethereum Sepolia) is settled, and when. Identify it by obligationId, or by label, debtor and creditor (and token, default TestUSD): the id binds all four, so only that debtor, paying that creditor in that token, can settle it.",
    input: { desk: address.optional(), obligationId: bytes32.optional(), label: z.string().min(1).max(31).optional(), debtor: address.optional(), creditor: address.optional(), token: address.optional() },
    run: async (c, a: { desk?: string; obligationId?: string; label?: string; debtor?: string; creditor?: string; token?: string }, ctx) => {
      const desk = (a.desk ?? need(ctx.deployments.live?.sepolia?.settlementDesk, "SettlementDesk")) as Address;
      const token = (a.token ?? ctx.deployments.live?.sepolia?.testUsd) as Address | undefined;
      const id = (a.obligationId ?? (a.label && a.debtor && a.creditor && token ? obligationIdOf({ desk, debtor: a.debtor as Address, creditor: a.creditor as Address, token, label: a.label }) : undefined)) as Hex | undefined;
      if (!id) throw new ToolInputError("Provide obligationId, or label, debtor and creditor (and token if not TestUSD).");
      return withLimits(await settlement.getObligation(c, desk, id));
    },
  },
  {
    name: "testusd_prepare_mint",
    title: "Prepare an unsigned TestUSD mint (the faucet)",
    kind: "prepare",
    description:
      "Build the UNSIGNED faucet transaction: TestUSD.mint(to, amount) on Ethereum Sepolia or Base Sepolia. TestUSD (tUSD, 6 decimals) is a test token with no value; anyone may mint up to 10,000 tUSD (10000000000 base units) per call. Settlements pay in it on Sepolia; payouts, guarded vaults and clearing use it on Base Sepolia. The sender pays gas.",
    input: {
      chain: z.enum(["sepolia", "baseSepolia"]).describe("Where to mint: sepolia (to settle obligations) or baseSepolia (payouts, sagas, vaults, clearing)."),
      to: address, amount: uint64.describe("Base units (6 decimals), 1 to 10000000000."), token: address.optional(),
    },
    run: async (_c, a: { chain: "sepolia" | "baseSepolia"; to: string; amount: string; token?: string }, ctx) => {
      const token = (a.token ?? need(ctx.deployments.live?.[a.chain]?.testUsd, `TestUSD on ${a.chain}`)) as Address;
      if (BigInt(a.amount) < 1n || BigInt(a.amount) > TEST_USD_MAX_MINT) throw new ToolInputError(`amount must be 1 to ${TEST_USD_MAX_MINT} base units (10,000 tUSD).`);
      return withLimits({ balanceUnit: "base units, 6 decimals", transactions: checkTargets(ctx, [prepareMintTestUsd({ chain: a.chain, token, to: a.to as Address, amount: BigInt(a.amount) })]) });
    },
  },
  {
    name: "settlement_prepare_settle",
    title: "Prepare an unsigned settlement (approve + settle)",
    kind: "prepare",
    description:
      "Build the two UNSIGNED transactions a debtor sends on Ethereum Sepolia to settle an obligation on Wrackline's SettlementDesk: approve the desk for the amount, then settle(label, creditor, token, amount). The settle emits SettlementExecuted under obligationId = obligationIdOf(debtor, creditor, token, label), which releases any Wrackline payout committed to that id on Base Sepolia (after the watch's callback lands, someone sends the release). Sign both from `debtor`: a different sender settles a different obligation. Each obligation settles once. The debtor needs the tUSD on Sepolia (testusd_prepare_mint) and a little Sepolia ETH.",
    input: {
      desk: address.optional(), debtor: address.describe("The account that will sign and send both transactions."), label: z.string().min(1).max(31),
      creditor: address, amount: uint128.describe("Base units of the token (TestUSD: 6 decimals)."), token: address.optional().describe("Default: TestUSD on Sepolia."),
    },
    run: async (_c, a: { desk?: string; debtor: string; label: string; creditor: string; amount: string; token?: string }, ctx) => {
      const desk = (a.desk ?? need(ctx.deployments.live?.sepolia?.settlementDesk, "SettlementDesk")) as Address;
      const token = (a.token ?? need(ctx.deployments.live?.sepolia?.testUsd, "TestUSD on Sepolia")) as Address;
      if (a.creditor.toLowerCase() === a.debtor.toLowerCase()) throw new ToolInputError("The creditor must not be the debtor: the desk refuses it.");
      if (BigInt(a.amount) === 0n) throw new ToolInputError("amount must be more than 0.");
      return withLimits({
        obligationId: obligationIdOf({ desk, debtor: a.debtor as Address, creditor: a.creditor as Address, token, label: a.label }), debtor: a.debtor,
        transactions: checkTargets(ctx, [settlement.prepareApproveSettlement(token, desk, BigInt(a.amount)), settlement.prepareSettle(desk, { label: a.label, creditor: a.creditor as Address, token, amount: BigInt(a.amount) })]),
      });
    },
  },
  {
    name: "saga_prepare_open",
    title: "Prepare an unsigned saga open (approve + open)",
    kind: "prepare",
    description:
      "Build the two UNSIGNED transactions an agent sends on Base Sepolia to open a saga on Wrackline's SagaDesk: approve the desk, then open(label, token, amount, timeout), which escrows the job's funds. sagaId = sagaIdOf(agent, label). Commit payouts to the saga (wrackline_prepare_commit with originContract = the desk and key = sagaId) BEFORE it ends. It ends with saga_prepare_end. Sign both from `agent`.",
    input: {
      desk: address.optional(), agent: address.describe("The account that will sign and send both transactions."), label: z.string().min(1).max(31),
      amount: uint128.describe("Base units of the token (TestUSD: 6 decimals)."), timeoutSeconds: uint64.describe("1 to 2592000 (30 days). After it anyone may roll the saga back."),
      token: address.optional().describe("Default: TestUSD on Base Sepolia."),
    },
    run: async (_c, a: { desk?: string; agent: string; label: string; amount: string; timeoutSeconds: string; token?: string }, ctx) => {
      const desk = (a.desk ?? need(ctx.deployments.live?.baseSepolia?.sagaDesk, "SagaDesk")) as Address;
      const token = (a.token ?? need(ctx.deployments.live?.baseSepolia?.testUsd, "TestUSD on Base Sepolia")) as Address;
      const timeout = BigInt(a.timeoutSeconds);
      if (timeout < 1n || timeout > 2_592_000n) throw new ToolInputError("timeoutSeconds must be 1 to 2592000 (30 days).");
      if (BigInt(a.amount) === 0n) throw new ToolInputError("amount must be more than 0.");
      return withLimits({
        sagaId: sagaIdOf({ desk, agent: a.agent as Address, label: a.label }), agent: a.agent,
        transactions: checkTargets(ctx, [saga.prepareApproveSaga(token, desk, BigInt(a.amount)), saga.prepareOpenSaga(desk, { label: a.label, token, amount: BigInt(a.amount), timeoutSeconds: timeout })]),
      });
    },
  },
  {
    name: "saga_prepare_end",
    title: "Prepare an unsigned saga end (complete, recover or roll back)",
    kind: "prepare",
    description:
      "Build the UNSIGNED transaction that ends an open saga on the SagaDesk (Base Sepolia). outcome 'recover' emits SagaRecovered and 'rollback' emits SagaRolledBack: both are watched, and each releases the Wrackline payouts committed to the saga for any outcome or for that outcome only. 'complete' pays the escrow to `recipient` and emits SagaCompleted, which is NOT watched and releases nothing. The agent sends it; after the deadline anyone may roll back. Identify the saga by sagaId, or by label and agent.",
    input: {
      desk: address.optional(), sagaId: bytes32.optional(), label: z.string().min(1).max(31).optional(), agent: address.optional(),
      outcome: z.enum(["complete", "recover", "rollback"]), reason: z.string().max(256).optional().describe("Recorded in the event (recover and rollback). At most 256 bytes."),
      recipient: address.optional().describe("Required for complete: who receives the escrow."),
    },
    run: async (_c, a: { desk?: string; sagaId?: string; label?: string; agent?: string; outcome: "complete" | "recover" | "rollback"; reason?: string; recipient?: string }, ctx) => {
      const desk = (a.desk ?? need(ctx.deployments.live?.baseSepolia?.sagaDesk, "SagaDesk")) as Address;
      const id = (a.sagaId ?? (a.label && a.agent ? sagaIdOf({ desk, agent: a.agent as Address, label: a.label }) : undefined)) as Hex | undefined;
      if (!id) throw new ToolInputError("Provide sagaId, or label and agent.");
      const reason = a.reason ?? "";
      if (new TextEncoder().encode(reason).length > 256) throw new ToolInputError("reason is longer than 256 bytes.");
      let tx;
      if (a.outcome === "complete") {
        if (!a.recipient) throw new ToolInputError("complete needs a recipient.");
        tx = saga.prepareCompleteSaga(desk, id, a.recipient as Address);
      } else tx = a.outcome === "recover" ? saga.prepareRecoverSaga(desk, id, reason) : saga.prepareRollBackSaga(desk, id, reason);
      return withLimits({ sagaId: id, outcome: a.outcome, watched: a.outcome !== "complete", transactions: checkTargets(ctx, [tx]) });
    },
  },
  {
    name: "wrackline_simulate_transaction",
    title: "Simulate a transaction before anyone signs it",
    kind: "read",
    description:
      "Run a prepared transaction as `from` against the chain's current state WITHOUT sending it. Returns whether it would succeed, a gas estimate, the sender's nonce, and, on failure, the revert decoded to its name and arguments (for example ReclaimLocked(1796330859) or NotSponsor). Only contracts and functions in this stack are allowed. Simulating is not a way around that policy. Use it on the output of a prepare tool, then have the user sign.",
    input: { chain: z.enum(["sepolia", "baseSepolia", "lasna"]), from: address, to: address, data: z.string().regex(/^0x([0-9a-fA-F]{2})*$/).max(16_384), value: uint.optional() },
    run: async (c, a: { chain: "sepolia" | "baseSepolia" | "lasna"; from: string; to: string; data: string; value?: string }, ctx) => {
      const sim = await simulateTransaction(c, { chain: a.chain, from: a.from as Address, to: a.to as Address, data: a.data as Hex, value: a.value ? BigInt(a.value) : undefined }, ctx.rules);
      if (!sim.revert) return withLimits(sim);
      // A revert's message and decoded arguments come from the contract (and anything it called): label them as data.
      const r = sim.revert;
      const args = r.args?.map((x) => (typeof x === "string" ? labelUntrusted(x) : x));
      return withLimits({ ...sim, revert: { raw: r.raw, name: r.name, args, message: labelUntrusted(r.message, 240), untrusted: true } });
    },
  },
  {
    name: "wrackline_get_transaction",
    title: "Status of a transaction",
    kind: "read",
    description: "Return whether a transaction is success, reverted, pending or not-found on a chain. Use it after sending, and never treat pending or not-found as success.",
    input: { chain: z.enum(["sepolia", "baseSepolia", "lasna"]), hash: bytes32 },
    run: async (c, a: { chain: "sepolia" | "baseSepolia" | "lasna"; hash: string }) => withLimits(await getTransactionStatus(c, a.chain, a.hash as Hex)),
  },
  {
    name: "wrackline_send_signed_transaction",
    title: "Broadcast a transaction YOU already signed",
    kind: "write",
    description:
      "WRITE. Broadcast a transaction the caller has already signed with their own wallet. This holds no key and signs nothing. It is available only if the operator enabled writes, and it refuses anything that is not a signed, chain-id-protected call to an allowlisted function of an allowlisted contract in this stack (no transfers, no mint, no contract creation, no plain value sends). The sender pays their own gas. Idempotent: sending the same bytes twice returns the same hash. A returned status of pending is not success. Read the transaction afterwards. The signed bytes name their own chain, so there is no chain argument to get wrong.",
    input: { signedTransaction: z.string().regex(/^0x([0-9a-fA-F]{2})+$/, "a signed, serialized transaction as hex").max(16_384), waitSeconds: z.number().int().min(0).max(60).optional() },
    run: async (c, a: { signedTransaction: string; waitSeconds?: number }, ctx) => {
      try {
        const r = await sendSignedTransaction(c, a.signedTransaction as Hex, { waitSeconds: a.waitSeconds, rules: ctx.rules, signal: ctx.signal });
        return withLimits({ ...r, note: r.status.status === "success" ? "Mined successfully." : r.status.status === "reverted" ? "Mined but REVERTED. Funds were not moved by this call." : r.status.status === "unknown" ? "Broadcast, but its status could not be read. This is not success. Check wrackline_get_transaction; do not re-sign." : "Not yet confirmed. This is not success. Check wrackline_get_transaction." });
      } catch (e) {
        if (e instanceof RelayRejected) return withLimits({ refused: true, reasons: e.inspection.reasons, inspection: e.inspection });
        throw e;
      }
    },
  },
  {
    name: "wrackline_monitor",
    title: "Monitor every component (silent-failure board)",
    kind: "read",
    description:
      "Check every deployed component at once: the Wrackline watches and gates, the decision breaker, the automatic-detection breaker, and the clearing engine. Each reports a status (ok, info, warning, critical, or unknown if its reads failed), a one-line headline and key metrics. Every reactive contract here goes silent with no error when it owes REACT, so this is the check that something is still listening. 'unknown' is never healthy.",
    input: {},
    run: async (c, _a, ctx) => withLimits(await monitorAll(c, ctx)),
  },
  {
    name: "breaker_diagnose",
    title: "Diagnose a circuit breaker",
    kind: "read",
    description:
      "Check a breaker watch on Lasna (kind 'decision' for a guardian-triggered breaker, 'detection' for the automatic detector) and every receiver it freezes. Flags an unfunded or indebted watch (a trip that would never freeze), a PAUSED watch, destinations not set, a receiver that trusts a different watch, a pending guardian handover, a latched detector, and a frozen GLOBAL scope. For the recorded decision breaker it also returns the controller's owner and pendingOwner; for the recorded detection breaker, the demo MetricEmitter's OWNER, the ONLY account whose emitWithdrawal is accepted (any other sender reverts NotOwner). Defaults to the live decision breaker.",
    input: { kind: z.enum(["decision", "detection"]).optional(), watch: address.optional() },
    run: async (c, a: { kind?: "decision" | "detection"; watch?: string }, ctx) => {
      const kind = a.kind ?? "decision";
      const D = ctx.deployments;
      const watch = (a.watch ?? (kind === "decision" ? need(D.breaker?.lasna.watch, "breaker watch") : need(D.detection?.lasna.watch, "detection watch"))) as Address;
      const diagnosis = await breaker.diagnoseBreaker(c, watch, kind, ctx);
      if (a.watch) return withLimits(diagnosis);
      if (kind === "decision" && D.breaker) return withLimits({ ...diagnosis, controller: await breaker.getControllerState(c, D.breaker.sepolia.controller) });
      if (kind === "detection" && D.detection) {
        const emitter = D.detection.sepolia.metricEmitter;
        return withLimits({ ...diagnosis, metricEmitter: { address: emitter, owner: await breaker.getEmitterOwner(c, "sepolia", emitter), note: "Only this owner may call emitWithdrawal; any other sender reverts NotOwner(caller)." } });
      }
      return withLimits(diagnosis);
    },
  },
  {
    name: "breaker_get_scope",
    title: "Is a scope frozen?",
    kind: "read",
    description:
      "Read a scope on a breaker receiver: frozen or not (a scope also reads frozen when GLOBAL is frozen), who froze it and in which origin transaction, and any pending unfreeze with whether the chain's clock has passed it. Defaults to the live decision breaker's scope. Pass breaker:'detection' for the detector's.",
    input: { breaker: z.enum(["decision", "detection"]).optional(), receiver: address.optional(), scope: bytes32.optional(), label: z.string().min(1).max(64).optional() },
    run: async (c, a: { breaker?: "decision" | "detection"; receiver?: string; scope?: string; label?: string }, ctx) => {
      const set = a.breaker === "detection" ? ctx.deployments.detection : ctx.deployments.breaker;
      const scope = (a.scope ?? (a.label ? breaker.scopeOf(a.label) : need(set?.scope, "scope"))) as Hex;
      return withLimits(await breaker.getScopeState(c, (a.receiver ?? need(set?.baseSepolia.receiver, "receiver")) as Address, scope));
    },
  },
  {
    name: "breaker_get_vault",
    title: "Read a guarded vault",
    kind: "read",
    description: "Read a Guardable vault: frozen or not, its scope and breaker, and an account's credited balance. Deposits stay open while frozen; withdrawals revert.",
    input: { breaker: z.enum(["decision", "detection"]).optional(), vault: address.optional(), account: address.optional() },
    run: async (c, a: { breaker?: "decision" | "detection"; vault?: string; account?: string }, ctx) => {
      const set = a.breaker === "detection" ? ctx.deployments.detection : ctx.deployments.breaker;
      return withLimits(await breaker.getGuardedVault(c, (a.vault ?? need(set?.baseSepolia.vault, "guarded vault")) as Address, a.account as Address | undefined));
    },
  },
  {
    name: "playground_get",
    title: "Read the public playground breaker",
    kind: "read",
    description:
      "Read the PUBLIC playground breaker, a separate stack anyone can use to try a freeze: whether its scope is frozen and since when, whether an unfreeze is pending and when it can run, when the next trip is allowed (300 s cooldown), how many trips it has had, and optionally an account's balance in its vault. `next` says what a visitor can do now: trip, cooling-down, request-unfreeze, wait-for-timelock or unfreeze. Times are the chains' clocks (nowBase, nowSepolia).",
    input: { account: address.optional() },
    run: async (c, a: { account?: string }, ctx) => withLimits(await breaker.getPlaygroundState(c, { deployments: ctx.deployments, ...(a.account ? { account: a.account as Address } : {}) })),
  },
  {
    name: "playground_prepare_trip",
    title: "Prepare an unsigned playground trip",
    kind: "prepare",
    description:
      "Build the UNSIGNED trip of the PUBLIC playground breaker (Sepolia). Anyone may send it, at most once per 300 s. Reactive Network carries it to Base Sepolia within seconds and freezes the playground vault only: never another scope, never GLOBAL. Anyone may unfreeze it afterwards with playground_prepare_unfreeze (request, then execute after 600 s).",
    input: { reason: z.string().min(1).max(120) },
    run: async (_c, a: { reason: string }, ctx) => withLimits({ transactions: checkTargets(ctx, [breaker.preparePlaygroundTrip(need(ctx.deployments.playground?.sepolia.tripper, "playground tripper"), a.reason)]) }),
  },
  {
    name: "playground_prepare_unfreeze",
    title: "Prepare an unsigned playground unfreeze step",
    kind: "prepare",
    description:
      "Build one UNSIGNED unfreeze step of the PUBLIC playground breaker (Base Sepolia). `request` starts the receiver's 600 s timelock; `execute` lifts the freeze once it has run. Anyone may send either. Check playground_get first: `next` must be request-unfreeze or unfreeze.",
    input: { step: z.enum(["request", "execute"]) },
    run: async (_c, a: { step: "request" | "execute" }, ctx) => withLimits({ transactions: checkTargets(ctx, [breaker.preparePlaygroundUnfreeze(need(ctx.deployments.playground?.baseSepolia.guardian, "playground guardian"), a.step)]) }),
  },
  {
    name: "breaker_prepare_trip",
    title: "Prepare an unsigned breaker trip (the decision)",
    kind: "prepare",
    description:
      "Build the UNSIGNED trip transaction for the guardian controller on Sepolia. Once delivered it freezes the scope on every destination chain. There is NO remote undo: unfreezing is local to each chain, guardian-only and timelocked. The GLOBAL scope (0x00..00) freezes every guarded contract. Confirm intent with the user before they sign.",
    input: { controller: address.optional(), scope: bytes32.optional(), label: z.string().min(1).max(64).optional(), reason: z.string().min(1).max(200) },
    run: async (_c, a: { controller?: string; scope?: string; label?: string; reason: string }, ctx) => {
      const B = ctx.deployments.breaker;
      const scope = (a.scope ?? (a.label ? breaker.scopeOf(a.label) : need(B?.scope, "breaker scope"))) as Hex;
      return withLimits(checkTargets(ctx, breaker.prepareTrip((a.controller ?? need(B?.sepolia.controller, "guardian controller")) as Address, scope, a.reason)));
    },
  },
  {
    name: "breaker_prepare_unfreeze",
    title: "Prepare an unsigned local unfreeze step",
    kind: "prepare",
    description: "Build the UNSIGNED unfreeze step on a receiver: 'request' starts the timelock, 'execute' lifts the freeze once the chain's clock passes it, 'cancel' abandons a pending one. Local guardian only, this chain only.",
    input: { step: z.enum(["request", "execute", "cancel"]), breaker: z.enum(["decision", "detection"]).optional(), receiver: address.optional(), scope: bytes32.optional() },
    run: async (_c, a: { step: "request" | "execute" | "cancel"; breaker?: "decision" | "detection"; receiver?: string; scope?: string }, ctx) => {
      const set = a.breaker === "detection" ? ctx.deployments.detection : ctx.deployments.breaker;
      const r = (a.receiver ?? need(set?.baseSepolia.receiver, "receiver")) as Address, sc = (a.scope ?? need(set?.scope, "scope")) as Hex;
      const fn = a.step === "request" ? breaker.prepareRequestUnfreeze : a.step === "execute" ? breaker.prepareExecuteUnfreeze : breaker.prepareCancelUnfreeze;
      return withLimits(checkTargets(ctx, fn(r, sc)));
    },
  },
  {
    name: "breaker_prepare_rearm",
    title: "Prepare an unsigned detector re-arm",
    kind: "prepare",
    description: "Build the UNSIGNED re-arm for a latched detector on Lasna. After a trip the detector will not trip again until re-armed, so a persistent condition cannot loop. Owner only. Handle the alert first.",
    input: { watch: address.optional() },
    run: async (_c, a: { watch?: string }, ctx) => withLimits(checkTargets(ctx, breaker.prepareRearmDetector((a.watch ?? need(ctx.deployments.detection?.lasna.watch, "detection watch")) as Address))),
  },
  {
    name: "breaker_prepare_handover",
    title: "Prepare an unsigned two-step owner or guardian handover",
    kind: "prepare",
    description:
      "Build one UNSIGNED step of a two-step handover. role 'owner' is the guardian controller's ownership on Sepolia (propose = transferOwnership(next) from the current owner; accept = acceptOwnership() from the proposed owner, which also revokes the previous owner's guardian role and makes the new owner a guardian). role 'guardian' is a breaker receiver's local guardian on Base Sepolia (propose = setGuardian(next) from the current guardian; accept = acceptGuardian() from the proposed guardian). Nothing changes until the accept step is mined. The relay broadcasts only the accept steps: the current holder signs and sends the propose step from their own wallet.",
    input: {
      role: z.enum(["owner", "guardian"]), step: z.enum(["propose", "accept"]), next: address.optional().describe("Required for propose: the incoming owner or guardian."),
      breaker: z.enum(["decision", "detection"]).optional().describe("Which receiver for role 'guardian'. Default decision."), controller: address.optional(), receiver: address.optional(),
    },
    run: async (_c, a: { role: "owner" | "guardian"; step: "propose" | "accept"; next?: string; breaker?: "decision" | "detection"; controller?: string; receiver?: string }, ctx) => {
      if (a.step === "propose" && !a.next) throw new ToolInputError("Provide next: the address that will accept.");
      if (a.step === "accept" && a.next) throw new ToolInputError("The accept step takes no next: it is sent BY the proposed account.");
      if (a.role === "owner") {
        const ctl = (a.controller ?? need(ctx.deployments.breaker?.sepolia.controller, "guardian controller")) as Address;
        return withLimits(checkTargets(ctx, a.step === "propose" ? breaker.prepareTransferOwnership(ctl, a.next as Address) : breaker.prepareAcceptOwnership(ctl)));
      }
      const set = a.breaker === "detection" ? ctx.deployments.detection : ctx.deployments.breaker;
      const r = (a.receiver ?? need(set?.baseSepolia.receiver, "receiver")) as Address;
      return withLimits(checkTargets(ctx, a.step === "propose" ? breaker.prepareProposeGuardian(r, a.next as Address) : breaker.prepareAcceptGuardian(r)));
    },
  },
  {
    name: "clearing_diagnose",
    title: "Diagnose the clearing engine",
    kind: "read",
    description: "Check the clearing engine on Lasna: funding (an indebted engine means a closed epoch never clears, silently), and that the engine, ledger and settlement vault are bound to each other.",
    input: { engine: address.optional() },
    run: async (c, a: { engine?: string }, ctx) => {
      const C = ctx.deployments.clearing;
      const e = (a.engine ?? need(C?.lasna.engine, "clearing engine")) as Address;
      const exp = a.engine || !C ? undefined : { ledger: C.baseSepolia.ledger, vault: C.baseSepolia.vault };
      return withLimits(await clearing.diagnoseClearing(c, e, exp, ctx));
    },
  },
  {
    name: "clearing_get_epoch",
    title: "Read a clearing epoch end to end",
    kind: "read",
    description:
      "Read one epoch: its obligations from the ledger, the expected netting (gross, net per participant, the payments, the amount moved, and whether the ledger or engine limits refuse it), the engine's progress (close seen, obligations seen, cleared, FAILED), the ledger's limits and the open epoch's participant count, and the vault's view (settled, unwound, closedAt, unwindableAt, unwindable now, the lockers, and per participant the FREE balance and the amount LOCKED in this epoch). A failed epoch moves nothing and returns every lock; an unwindable one can be unwound by anyone (clearing_prepare_unwind). Defaults to the ledger's current epoch. Single token, single chain. If `obligationsComplete` is false the netting preview is partial; `obligationsScan.truncated` says whether the log walk hit its window cap.",
    input: { epoch: uint.optional(), lookbackSeconds: z.number().int().min(60).max(86_400).optional() },
    run: async (c, a: { epoch?: string; lookbackSeconds?: number }, ctx) => {
      const D = need(ctx.deployments.clearing, "clearing stack");
      const ledger = await clearing.getLedgerState(c, D.baseSepolia.ledger);
      const epoch = a.epoch !== undefined ? BigInt(a.epoch) : ledger.currentEpoch;
      const ob = await clearing.getEpochObligations(c, D.baseSepolia.ledger, epoch, { lookbackSeconds: a.lookbackSeconds ?? 86_400, fromBlock: D.ledgerDeployedAtBlock, signal: ctx.signal });
      const preview = clearing.previewClearing(ob.obligations, { maxParticipants: ledger.maxParticipants, maxObligations: ledger.maxObligationsPerEpoch, minAmount: ledger.minAmount });
      const engine = await clearing.getEngineEpoch(c, D.lasna.engine, epoch);
      const participants = [...preview.net.keys()];
      const settlement = await clearing.getSettlement(c, D.baseSepolia.vault, epoch, participants);
      return withLimits({
        ledger, epoch, obligations: ob.obligations, obligationsComplete: ob.complete, expectedCount: ob.expected,
        obligationsScan: { scannedFromBlock: ob.scannedFromBlock, scannedToBlock: ob.scannedToBlock, requestedFromBlock: ob.requestedFromBlock, windows: ob.windows, truncated: ob.truncated },
        preview: { ok: preview.ok, reason: preview.reason, refusedBy: preview.refusedBy, gross: preview.gross, moved: preview.moved, participants: preview.participants, payments: preview.payments, net: Object.fromEntries(preview.net) },
        engine, settlement,
        status: engine.failed ? "failed: nothing netted, every lock returned" : settlement.settled ? "settled" : settlement.unwound ? "unwound: every lock returned, nothing netted" : settlement.unwindable ? "unwindable: the settlement deadline passed; anyone may unwind" : settlement.closedAt === 0n ? "open" : "closed, awaiting settlement",
      });
    },
  },
  {
    name: "clearing_preview",
    title: "Preview netting for a set of obligations (offline)",
    kind: "read",
    description: "Compute the multilateral netting the engine would run, for obligations you supply, without touching a chain. Returns gross, each participant's net, the minimal payments (at most n-1) and the amount moved, plus `ok` and `reason`: whether the ledger would refuse the obligations (more than maxObligations, an amount below minAmount) or the engine would FAIL the epoch (more than 32 obligations, more than maxParticipants, an amount outside 1..2^128-1, a zero or self party). A failed epoch moves nothing. Pass the ledger's limits (clearing_get_epoch returns them); without them only the engine's fixed limits are checked.",
    input: {
      obligations: z.array(z.object({ debtor: address, creditor: address, amount: uint })).min(1).max(64),
      maxParticipants: z.number().int().min(2).max(16).optional(), maxObligations: z.number().int().min(1).max(32).optional(), minAmount: uint.optional(),
    },
    run: async (_c, a: { obligations: { debtor: string; creditor: string; amount: string }[]; maxParticipants?: number; maxObligations?: number; minAmount?: string }) => {
      const p = clearing.previewClearing(a.obligations.map((o) => ({ debtor: o.debtor as Address, creditor: o.creditor as Address, amount: BigInt(o.amount) })), { maxParticipants: a.maxParticipants, maxObligations: a.maxObligations, minAmount: a.minAmount ? BigInt(a.minAmount) : undefined });
      return withLimits({ ok: p.ok, reason: p.reason, refusedBy: p.refusedBy, gross: p.gross, moved: p.moved, participants: p.participants, payments: p.payments, net: Object.fromEntries(p.net) });
    },
  },
  {
    name: "clearing_prepare_register",
    title: "Prepare an unsigned obligation registration",
    kind: "prepare",
    description:
      "Build the UNSIGNED registration of an obligation the SENDER (`debtor`) owes to `creditor`, in the ledger's current epoch. The sender is always the debtor: nobody can register a debt in someone else's name. Registering LOCKS the amount from the debtor's FREE balance in the settlement vault until the epoch settles or is unwound, so the debtor must DEPOSIT FIRST. With `debtor`, every ledger check is read from the chain (vault bound, minimum amount, epoch full, participant cap, free balance) and, if the free balance is short, the result starts with approve + deposit of the difference. Without `debtor` only the register step is returned and the balance is NOT checked. Amount in the token's units (6 decimals for the demo token).",
    input: { creditor: address, amount: uint128, debtor: address.optional().describe("The account that will sign (the debtor). Enables the balance and limit checks."), ledger: address.optional() },
    run: async (c, a: { creditor: string; amount: string; debtor?: string; ledger?: string }, ctx) => {
      const ledger = (a.ledger ?? need(ctx.deployments.clearing?.baseSepolia.ledger, "ledger")) as Address;
      if (!a.debtor) {
        return withLimits({ checked: false, note: "Not checked: pass debtor to read the free vault balance and the ledger's limits. Registering reverts InsufficientBalance unless the debtor deposited at least the amount first (clearing_prepare_deposit).", transactions: checkTargets(ctx, [clearing.prepareRegisterObligation(ledger, a.creditor as Address, BigInt(a.amount))]) });
      }
      const plan = await clearing.prepareRegister(c, { ledger, debtor: a.debtor as Address, creditor: a.creditor as Address, amount: BigInt(a.amount) });
      return withLimits({
        checked: true, ok: plan.ok, problems: plan.problems, freeBalance: plan.freeBalance, depositNeeded: plan.depositNeeded,
        note: !plan.ok ? "The ledger would revert: nothing to sign. Fix the problems first." : plan.depositNeeded > 0n ? `DEPOSIT FIRST: the free balance is ${plan.freeBalance}; send the approve and deposit (of ${plan.depositNeeded}) before the register, in order.` : "The free balance covers the amount: only the register step.",
        ledger: { vault: plan.ledger.vault, minAmount: plan.ledger.minAmount, maxParticipants: plan.ledger.maxParticipants, currentEpoch: plan.ledger.currentEpoch, currentEpochParticipants: plan.ledger.currentEpochParticipants },
        transactions: checkTargets(ctx, plan.transactions),
      });
    },
  },
  {
    name: "clearing_prepare_close",
    title: "Prepare an unsigned epoch close",
    kind: "prepare",
    description: "Build the UNSIGNED close of the current epoch. The clearer may close at any time; anyone may close an epoch that has been open for the vault's SETTLEMENT_TIMEOUT (the ledger's openClosableAt). The engine nets the epoch once it has seen every obligation, then the vault moves only the net (one settlement callback per epoch, even a balanced one). Check clearing_diagnose first: an unfunded engine means the epoch never clears and its collateral stays locked until someone unwinds it.",
    input: { ledger: address.optional() },
    run: async (_c, a: { ledger?: string }, ctx) => withLimits(checkTargets(ctx, clearing.prepareRequestClearing((a.ledger ?? need(ctx.deployments.clearing?.baseSepolia.ledger, "ledger")) as Address))),
  },
  {
    name: "clearing_prepare_deposit",
    title: "Prepare unsigned settlement-vault deposit or withdrawal",
    kind: "prepare",
    description: "Build UNSIGNED transactions to deposit collateral into the settlement vault (approve + deposit) or withdraw FREE balance. Deposit BEFORE registering an obligation: registering locks the amount from the free balance. Locked collateral is not withdrawable until its epoch settles or is unwound.",
    input: { action: z.enum(["deposit", "withdraw"]), amount: uint, vault: address.optional(), token: address.optional() },
    run: async (_c, a: { action: "deposit" | "withdraw"; amount: string; vault?: string; token?: string }, ctx) => {
      const v = (a.vault ?? need(ctx.deployments.clearing?.baseSepolia.vault, "settlement vault")) as Address;
      return withLimits(a.action === "deposit"
        ? checkTargets(ctx, clearing.prepareSettlementDeposit(v, (a.token ?? need(ctx.deployments.live?.baseSepolia?.testUsd, "token")) as Address, BigInt(a.amount)))
        : checkTargets(ctx, clearing.prepareSettlementWithdraw(v, BigInt(a.amount))));
    },
  },
  {
    name: "clearing_prepare_unwind",
    title: "Prepare an unsigned unwind of an unsettled epoch",
    kind: "prepare",
    description:
      "Build the UNSIGNED unwind of a closed epoch whose settlement did not land by its deadline (closedAt + the vault's SETTLEMENT_TIMEOUT). Anyone may send it. It returns every participant's locked collateral to their free balance WITHOUT netting, and a settlement callback that arrives later is ignored. The result includes the epoch's state read from the vault (`status.unwindable` false means it would revert now: NotClosed, AlreadyFinal or TooEarly).",
    input: { epoch: uint, vault: address.optional() },
    run: async (c, a: { epoch: string; vault?: string }, ctx) => {
      const vault = (a.vault ?? need(ctx.deployments.clearing?.baseSepolia.vault, "settlement vault")) as Address;
      const epoch = BigInt(a.epoch);
      const s = await clearing.getSettlement(c, vault, epoch);
      const why = s.closedAt === 0n ? "NotClosed: the epoch is still open" : s.settled || s.unwound ? `AlreadyFinal: the epoch is already ${s.settled ? "settled" : "unwound"}` : !s.unwindable ? `TooEarly: unwindable from ${s.unwindableAt} (chain time now ${s.chainTime})` : undefined;
      return withLimits({ status: { unwindable: s.unwindable, closedAt: s.closedAt, unwindableAt: s.unwindableAt, chainTime: s.chainTime, settled: s.settled, unwound: s.unwound, wouldRevert: why ?? null }, transactions: checkTargets(ctx, [clearing.prepareUnwind(vault, epoch)]) });
    },
  },
  {
    name: "wrackline_prepare_commit",
    title: "Prepare an unsigned commit (approve + commit)",
    kind: "prepare",
    description:
      "Build the two UNSIGNED transactions that fund a commitment: approve the token, then commit. You sign and send them with your own wallet, from `sponsor`: the returned commitmentId is bound to the sponsor and the required outcome, so a different sender creates a different commitment. COMMIT BEFORE THE ORIGIN EVENT: a proof recorded before the commit can never release it. `requiredTopic0` limits which origin event may release it (for a saga, 'sagaRecovered' so a rolled-back saga cannot pay). `amount` is the payout in the TOKEN's units, never the origin's reported amount. `reclaimAfter` is unix seconds and must be at least the chain's time plus the gate's minimum reclaim delay (at least 600 s). After the origin event's callback lands, someone must RELEASE it (wrackline_prepare_release).",
    input: {
      gate: address.optional(), originChainId: chainIdNumber, originContract: address, key: bytes32,
      sponsor: address.describe("The account that will sign and send the commit."), beneficiary: address,
      token: address.optional().describe("Default: TestUSD (6 decimals) on Base Sepolia."), amount: uint128, minOriginAmount: uint128.optional(), reclaimAfter: uint64,
      requiredTopic0: outcome.optional(),
    },
    run: async (_c, a: { gate?: string; originChainId: number; originContract: string; key: string; sponsor: string; beneficiary: string; token?: string; amount: string; minOriginAmount?: string; reclaimAfter: string; requiredTopic0?: string }, ctx) => {
      const required = topicOf(a.requiredTopic0);
      return withLimits({
        commitmentId: commitmentIdOf(a.originChainId, a.originContract as Address, a.key as Hex, a.sponsor as Address, required),
        keyId: keyIdOf(a.originChainId, a.originContract as Address, a.key as Hex),
        sponsor: a.sponsor, requiredTopic0: required, outcome: outcomeLabel(required),
        transactions: checkTargets(ctx, prepareCommit((a.gate ?? need(ctx.deployments.live?.baseSepolia?.gate, "gate")) as Address, {
          originChainId: a.originChainId, originContract: a.originContract as Address, key: a.key as Hex, sponsor: a.sponsor as Address, beneficiary: a.beneficiary as Address,
          token: (a.token ?? need(ctx.deployments.live?.baseSepolia?.testUsd, "token")) as Address, amount: BigInt(a.amount), minOriginAmount: a.minOriginAmount ? BigInt(a.minOriginAmount) : 0n, reclaimAfter: BigInt(a.reclaimAfter), requiredTopic0: required,
        })),
      });
    },
  },
  {
    name: "wrackline_prepare_release",
    title: "Prepare an unsigned release (auto-finds the proof)",
    kind: "prepare",
    description:
      "Build the UNSIGNED release(commitmentId, eventId) that pays a funded commitment's beneficiary against the gate's recorded proof of the origin event. Anyone may send it; it can only pay the recorded beneficiary. Without `eventId` it first asks the gate (`releasingProofOf`, one read); if the gate names no proof it searches the gate's Proven events for the commitment's key (and required outcome), walking back up to `lookbackSeconds` (default 6 h) or from `fromBlock`, and picks a proof recorded AFTER the commit with an origin amount at least the commitment's minimum. The result carries the commitment, the proof, `check` (the gate's own checks, run offline: NotFunded, NotProven, WrongKey, WrongOutcome, ProvenBeforeCommit, BelowMinimum) and `search` (where the scan stopped; an incomplete scan that found nothing does NOT mean there is no proof). No transaction is returned when the check fails. Once a releasing proof is on the gate the sponsor can no longer reclaim the commitment (ReleasableByProof); until the proof lands, the sponsor can reclaim it from reclaimAfter.",
    input: { gate: address.optional(), commitmentId: bytes32, eventId: bytes32.optional(), lookbackSeconds: z.number().int().min(60).max(86_400).optional(), fromBlock: uint64.optional() },
    run: async (c, a: { gate?: string; commitmentId: string; eventId?: string; lookbackSeconds?: number; fromBlock?: string }, ctx) => {
      const gate = (a.gate ?? need(ctx.deployments.live?.baseSepolia?.gate, "gate")) as Address;
      const commitment = await getCommitmentById(c, gate, a.commitmentId as Hex);
      if (!commitment.exists) throw new ToolInputError(`No commitment ${a.commitmentId} on the gate ${gate}.`);
      let proof, search;
      if (a.eventId) {
        proof = await getProof(c, gate, a.eventId as Hex);
      } else {
        const s = await findProof(c, gate, commitment, { lookbackSeconds: a.lookbackSeconds, fromBlock: a.fromBlock ? BigInt(a.fromBlock) : undefined, signal: ctx.signal });
        proof = s.match?.proof;
        search = { found: !!s.match, complete: s.complete, truncated: s.truncated, scannedFromBlock: s.scannedFromBlock, scannedToBlock: s.scannedToBlock, windows: s.windows, candidates: s.candidates.map((x) => ({ eventId: x.proof.eventId, txHash: x.txHash, blockNumber: x.blockNumber, seq: x.proof.seq, topic0: x.proof.topic0, originAmount: x.proof.originAmount, blockers: x.blockers.map((b) => b.code) })) };
      }
      if (!proof) {
        return withLimits({ commitment, search, check: { ok: false, blockers: [{ code: "NotProven", message: search?.complete ? "No proof that can release this commitment exists in the scanned range." : "No usable proof found, and the scan did not reach the commit: widen lookbackSeconds or pass fromBlock." }] }, transactions: [] });
      }
      const check = checkRelease(commitment, proof);
      return withLimits({ commitment, proof, search, check, transactions: check.ok ? checkTargets(ctx, [prepareRelease(gate, commitment.commitmentId, proof.eventId)]) : [] });
    },
  },
  {
    name: "wrackline_prepare_reclaim",
    title: "Prepare an unsigned reclaim",
    kind: "prepare",
    description: "Build the UNSIGNED reclaim transaction for a commitment. The only recovery when no origin event comes. Sponsor only, only while Funded, only at or after reclaimAfter by the chain's clock, and only while no proof recorded on the gate would release it (otherwise the gate reverts ReleasableByProof(commitmentId, eventId): release it instead). Simulate before signing.",
    input: { gate: address.optional(), commitmentId: bytes32 },
    run: async (_c, a: { gate?: string; commitmentId: string }, ctx) => withLimits(checkTargets(ctx, prepareReclaim((a.gate ?? need(ctx.deployments.live?.baseSepolia?.gate, "gate")) as Address, a.commitmentId as Hex))),
  },
  {
    name: "wrackline_prepare_claim",
    title: "Prepare an unsigned claim of escrowed payout",
    kind: "prepare",
    description: "Build the UNSIGNED claim transaction for a payout that could not be sent directly and was credited to escrow. Beneficiary only.",
    input: { gate: address.optional(), token: address.optional() },
    run: async (_c, a: { gate?: string; token?: string }, ctx) => withLimits(checkTargets(ctx, prepareClaim((a.gate ?? need(ctx.deployments.live?.baseSepolia?.gate, "gate")) as Address, (a.token ?? need(ctx.deployments.live?.baseSepolia?.testUsd, "token")) as Address))),
  },
  {
    name: "wrackline_prepare_fund_watch",
    title: "Prepare an unsigned REACT deposit for a watch",
    kind: "prepare",
    description: "Build the UNSIGNED depositTo transaction that funds a watch on Reactive Lasna. It repays any debt first and credits the rest to reserves. It fixes delivery of NEW events only. Missed events are not replayed. valueWei is in REACT wei (1 REACT = 1000000000000000000).",
    input: { watch: address.optional(), valueWei: uint },
    run: async (_c, a: { watch?: string; valueWei: string }, ctx) => withLimits(checkTargets(ctx, prepareDepositToWatch((a.watch ?? need(ctx.deployments.live?.lasna?.watch, "watch")) as Address, BigInt(a.valueWei), ctx))),
  },
  {
    name: "wrackline_prepare_fund_gate",
    title: "Prepare an unsigned ETH deposit for a gate",
    kind: "prepare",
    description: "Build the UNSIGNED depositTo transaction that funds a gate at the Base Sepolia callback proxy. The gate pays for every callback in ETH, and a gate in debt receives no callbacks with no error. valueWei is in wei.",
    input: { gate: address.optional(), valueWei: uint },
    run: async (_c, a: { gate?: string; valueWei: string }, ctx) => withLimits(checkTargets(ctx, prepareDepositToGate((a.gate ?? need(ctx.deployments.live?.baseSepolia?.gate, "gate")) as Address, BigInt(a.valueWei), ctx))),
  },
];

let defaultContext: ToolContext | undefined;
/** Every tool. `run` without a context uses the recorded deployment and the "warn" target policy. */
export const TOOLS: ToolDef[] = DEFS.map((t) => ({ ...t, run: (c, a, ctx) => t.run(c, a, ctx ?? (defaultContext ??= makeToolContext())) }));

/** Every tool name. */
export const TOOL_NAMES = TOOLS.map((t) => t.name);
/** The names of the write tools (one: the broadcast of a caller-signed transaction). */
export const WRITE_TOOL_NAMES = TOOLS.filter((t) => t.kind === "write").map((t) => t.name);
