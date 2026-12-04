import { z } from "zod";
import {
  type Clients, type Address, type Hex, DEPLOYMENTS, LIMITS, diagnoseWatch, getCommitment, getGateState, getWatchState, verifyRun, findWracklined,
  talos, cleara, breaker, clearing, monitorAll, simulateTransaction, sendSignedTransaction, getTransactionStatus, RelayRejected, prepareCommit, prepareReclaim, prepareClaim, prepareDepositToWatch, prepareDepositToGate, clearaObligationKey, talosSagaKey, commitmentIdOf,
} from "@wrackline/sdk";
import { toJson } from "./serialize.js";
import { ToolInputError, labelUntrusted } from "./untrusted.js";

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
  run: (clients: Clients, args: any) => Promise<unknown>;
}

const withLimits = (result: unknown) => ({ result: toJson(result), limits: LIMITS.map((l) => l.text) });

export const TOOLS: ToolDef[] = [
  {
    name: "wrackline_get_deployments",
    title: "Live deployments",
    kind: "read",
    description:
      "Return the addresses of the live testnet deployments (Wrackline watch and gate, the Cleara settlement adapter, the Talos vault, the Reactive infrastructure). All testnet, unaudited. The Cleara and Talos origins are the owner's unmodified code freshly deployed by the same operator, so they are not independent systems.",
    input: {},
    run: async () => withLimits(DEPLOYMENTS),
  },
  {
    name: "wrackline_diagnose_watch",
    title: "Diagnose a watch (silent-failure detector)",
    kind: "read",
    description:
      "Check whether a Wrackline watch on Reactive Lasna can still receive events. A watch that owes money stops receiving events with NO error anywhere. Observed live: a watch with no REACT still received its first event, then went into debt and lost every later one, and funding afterwards did not replay what was missed. Pass the gate to also cross-check the watch/gate binding and the gate's own debt. Defaults to the live watch and gate.",
    input: { watch: address.optional().describe("Watch address on Lasna. Default: the live watch."), gate: address.optional().describe("Gate address on Base Sepolia. Default: the live gate when the watch is the live watch.") },
    run: async (c, a: { watch?: string; gate?: string }) => {
      const watch = (a.watch ?? DEPLOYMENTS.live.lasna.watch) as Address;
      const gate = (a.gate ?? (a.watch ? undefined : DEPLOYMENTS.live.baseSepolia.gate)) as Address | undefined;
      return withLimits(await diagnoseWatch(c, watch, gate));
    },
  },
  {
    name: "wrackline_get_watch_state",
    title: "Raw watch state",
    kind: "read",
    description: "Read a watch's counters (seen, requested, skipped*), active flag, bound gate, configured origins, REACT balance, reserves and debt.",
    input: { watch: address.optional() },
    run: async (c, a: { watch?: string }) => withLimits(await getWatchState(c, (a.watch ?? DEPLOYMENTS.live.lasna.watch) as Address)),
  },
  {
    name: "wrackline_get_gate_state",
    title: "Raw gate state",
    kind: "read",
    description: "Read a gate's trusted callback sender, service provider, minimum reclaim delay, released count, ETH balance and its debt at the callback proxy.",
    input: { gate: address.optional() },
    run: async (c, a: { gate?: string }) => withLimits(await getGateState(c, (a.gate ?? DEPLOYMENTS.live.baseSepolia.gate) as Address)),
  },
  {
    name: "wrackline_get_commitment",
    title: "Read a commitment",
    kind: "read",
    description:
      "Read one commitment on a gate. Identify it by (originChainId, originContract, key) where key is the origin event's topic1 (a Cleara obligationId or a Talos sagaId), or by `label` plus `origin` to use the repo's label convention. Returns its status (None, Funded, Released, Reclaimed), amounts, and whether it is reclaimable by the CHAIN's clock.",
    input: {
      gate: address.optional(),
      originChainId: chainIdNumber.optional(),
      originContract: address.optional(),
      key: bytes32.optional(),
      origin: z.enum(["cleara", "talos"]).optional().describe("With `label`: derive the key as the repo's origins.sh does."),
      label: z.string().min(1).max(64).optional(),
    },
    run: async (c, a: { gate?: string; originChainId?: number; originContract?: string; key?: string; origin?: "cleara" | "talos"; label?: string }) => {
      const gate = (a.gate ?? DEPLOYMENTS.live.baseSepolia.gate) as Address;
      let originChainId = a.originChainId, originContract = a.originContract as Address | undefined, key = a.key as Hex | undefined;
      if (a.label && a.origin) {
        key = a.origin === "cleara" ? clearaObligationKey(a.label) : talosSagaKey(a.label);
        originChainId ??= a.origin === "cleara" ? 11155111 : 84532;
        originContract ??= a.origin === "cleara" ? DEPLOYMENTS.live.sepolia.clearaSettlementAdapter : DEPLOYMENTS.live.baseSepolia.talosSagaVault;
      }
      if (!originChainId || !originContract || !key) throw new ToolInputError("Provide originChainId, originContract and key, or origin and label.");
      return withLimits(await getCommitment(c, { gate, originChainId, originContract, key }));
    },
  },
  {
    name: "wrackline_verify_run",
    title: "Verify an end-to-end run from chain state",
    kind: "read",
    description:
      "Read one end-to-end run back from the chains: origin tx, the watch's reactive tx on Lasna, and the gate's destination tx. Nothing you pass is trusted. Every hop is checked, including that the destination tx was a delivery through the callback proxy, that the receipt's eventId recomputes from the origin log, and that the beneficiary's balance moved by exactly the payout. Anything it cannot confirm is UNVERIFIED, never OK. The REAL/MOCK origin label is derived from the origin log's emitter (a recorded live Cleara or Talos contract, or a configured origin of the watch), never from the caller; an emitter that is not a configured origin of the watch is a FAIL. Set mock=true if the origin was the mock emitter: it can only downgrade the label, and it is a FAIL if it contradicts a recorded live emitter.",
    input: { originTx: bytes32, originChain, reactiveTx: bytes32, destTx: bytes32, gate: address.optional(), watch: address.optional(), mock: z.boolean().optional() },
    run: async (c, a: { originTx: string; originChain: "sepolia" | "baseSepolia"; reactiveTx: string; destTx: string; gate?: string; watch?: string; mock?: boolean }) =>
      withLimits(await verifyRun(c, { originTx: a.originTx as Hex, originChain: a.originChain, reactiveTx: a.reactiveTx as Hex, destTx: a.destTx as Hex, gate: (a.gate ?? DEPLOYMENTS.live.baseSepolia.gate) as Address, watch: (a.watch ?? DEPLOYMENTS.live.lasna.watch) as Address, mock: a.mock })),
  },
  {
    name: "wrackline_find_receipts",
    title: "Find Wracklined receipts on a gate",
    kind: "read",
    description:
      "List recent Wracklined receipts on a gate by walking block windows the RPC accepts. Base Sepolia makes about 5 blocks per second and the public RPC allows 200 blocks per query, so guessing a window misses receipts. Optionally filter by commitmentId. The walk is capped at 400 queries (about 4.4 hours of blocks). `complete` is true only if the whole requested range was scanned; otherwise `truncated` says why (window-cap or limit) and `scannedFromBlock` says how far back it actually got. An incomplete scan that found nothing does NOT mean no receipt exists.",
    input: { gate: address.optional(), lookbackSeconds: z.number().int().min(60).max(86_400).optional(), limit: z.number().int().min(1).max(100).optional(), commitmentId: bytes32.optional() },
    run: async (c, a: { gate?: string; lookbackSeconds?: number; limit?: number; commitmentId?: string }) =>
      withLimits(await findWracklined(c, (a.gate ?? DEPLOYMENTS.live.baseSepolia.gate) as Address, { lookbackSeconds: a.lookbackSeconds, limit: a.limit, commitmentId: a.commitmentId as Hex | undefined })),
  },
  {
    name: "talos_get_saga",
    title: "Read a Talos saga (recoverability slice)",
    kind: "read",
    description: "Read a Talos saga: its state, the amounts escrowed, forwarded, charged as fees and still held, its deadline, and which event its terminal state emits. SagaRecovered and SagaRolledBack are watched by Wrackline. SagaContained is deliberately not.",
    input: { vault: address.optional(), sagaId: bytes32.optional(), label: z.string().min(1).max(64).optional() },
    run: async (c, a: { vault?: string; sagaId?: string; label?: string }) => {
      const id = (a.sagaId ?? (a.label ? talosSagaKey(a.label) : undefined)) as Hex | undefined;
      if (!id) throw new ToolInputError("Provide sagaId or label.");
      return withLimits(await talos.getSaga(c, (a.vault ?? DEPLOYMENTS.live.baseSepolia.talosSagaVault) as Address, id));
    },
  },
  {
    name: "cleara_get_authorization",
    title: "Read a Cleara settlement authorization (settlement slice)",
    kind: "read",
    description:
      "Read a settlement authorization on Cleara's source-chain adapter (Ethereum Sepolia): status (NONE, AUTHORIZED, CONSUMED, CANCELLED), parties, token, amount in the token's own units (18 decimals for the mock), expiry, and whether it can be executed now. SCOPE: this is the settlement adapter only. Cleara's clearing engine, which nets reciprocal obligations, is on Creditcoin and is not covered.",
    input: { adapter: address.optional(), obligationId: bytes32.optional(), label: z.string().min(1).max(64).optional() },
    run: async (c, a: { adapter?: string; obligationId?: string; label?: string }) => {
      const id = (a.obligationId ?? (a.label ? clearaObligationKey(a.label) : undefined)) as Hex | undefined;
      if (!id) throw new ToolInputError("Provide obligationId or label.");
      return withLimits(await cleara.getAuthorization(c, (a.adapter ?? DEPLOYMENTS.live.sepolia.clearaSettlementAdapter) as Address, id));
    },
  },
  {
    name: "wrackline_simulate_transaction",
    title: "Simulate a transaction before anyone signs it",
    kind: "read",
    description:
      "Run a prepared transaction as `from` against the chain's current state WITHOUT sending it. Returns whether it would succeed, a gas estimate, the sender's nonce, and, on failure, the revert decoded to its name and arguments (for example ReclaimLocked(1796330859) or NotSponsor). Only contracts and functions in this stack are allowed. Simulating is not a way around that policy. Use it on the output of a prepare tool, then have the user sign.",
    input: { chain: z.enum(["sepolia", "baseSepolia", "lasna"]), from: address, to: address, data: z.string().regex(/^0x([0-9a-fA-F]{2})*$/).max(16_384), value: uint.optional() },
    run: async (c, a: { chain: "sepolia" | "baseSepolia" | "lasna"; from: string; to: string; data: string; value?: string }) => {
      const sim = await simulateTransaction(c, { chain: a.chain, from: a.from as Address, to: a.to as Address, data: a.data as Hex, value: a.value ? BigInt(a.value) : undefined });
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
    run: async (c, a: { signedTransaction: string; waitSeconds?: number }) => {
      try {
        const r = await sendSignedTransaction(c, a.signedTransaction as Hex, { waitSeconds: a.waitSeconds });
        return withLimits({ ...r, note: r.status.status === "success" ? "Mined successfully." : r.status.status === "reverted" ? "Mined but REVERTED. Funds were not moved by this call." : "Not yet confirmed. This is not success. Check wrackline_get_transaction." });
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
    run: async (c) => withLimits(await monitorAll(c)),
  },
  {
    name: "breaker_diagnose",
    title: "Diagnose a circuit breaker",
    kind: "read",
    description:
      "Check a breaker watch on Lasna (kind 'decision' for a guardian-triggered breaker, 'detection' for the automatic detector) and every receiver it freezes. Flags an unfunded or indebted watch (a trip that would never freeze), destinations not set, a receiver that trusts a different watch, a latched detector, and a frozen GLOBAL scope. Defaults to the live decision breaker.",
    input: { kind: z.enum(["decision", "detection"]).optional(), watch: address.optional() },
    run: async (c, a: { kind?: "decision" | "detection"; watch?: string }) => {
      const kind = a.kind ?? "decision";
      const watch = (a.watch ?? (kind === "decision" ? DEPLOYMENTS.breaker.lasna.watch : DEPLOYMENTS.detection.lasna.watch)) as Address;
      return withLimits(await breaker.diagnoseBreaker(c, watch, kind));
    },
  },
  {
    name: "breaker_get_scope",
    title: "Is a scope frozen?",
    kind: "read",
    description:
      "Read a scope on a breaker receiver: frozen or not (a scope also reads frozen when GLOBAL is frozen), who froze it and in which origin transaction, and any pending unfreeze with whether the chain's clock has passed it. Defaults to the live decision breaker's scope. Pass breaker:'detection' for the detector's.",
    input: { breaker: z.enum(["decision", "detection"]).optional(), receiver: address.optional(), scope: bytes32.optional(), label: z.string().min(1).max(64).optional() },
    run: async (c, a: { breaker?: "decision" | "detection"; receiver?: string; scope?: string; label?: string }) => {
      const set = a.breaker === "detection" ? DEPLOYMENTS.detection : DEPLOYMENTS.breaker;
      const scope = (a.scope ?? (a.label ? breaker.scopeOf(a.label) : set.scope)) as Hex;
      return withLimits(await breaker.getScopeState(c, (a.receiver ?? set.baseSepolia.receiver) as Address, scope));
    },
  },
  {
    name: "breaker_get_vault",
    title: "Read a guarded vault",
    kind: "read",
    description: "Read a Guardable vault: frozen or not, its scope and breaker, and an account's credited balance. Deposits stay open while frozen; withdrawals revert.",
    input: { breaker: z.enum(["decision", "detection"]).optional(), vault: address.optional(), account: address.optional() },
    run: async (c, a: { breaker?: "decision" | "detection"; vault?: string; account?: string }) => {
      const set = a.breaker === "detection" ? DEPLOYMENTS.detection : DEPLOYMENTS.breaker;
      return withLimits(await breaker.getGuardedVault(c, (a.vault ?? set.baseSepolia.vault) as Address, a.account as Address | undefined));
    },
  },
  {
    name: "breaker_prepare_trip",
    title: "Prepare an unsigned breaker trip (the decision)",
    kind: "prepare",
    description:
      "Build the UNSIGNED trip transaction for the guardian controller on Sepolia. Once delivered it freezes the scope on every destination chain. There is NO remote undo: unfreezing is local to each chain, guardian-only and timelocked. The GLOBAL scope (0x00..00) freezes every guarded contract. Confirm intent with the user before they sign.",
    input: { controller: address.optional(), scope: bytes32.optional(), label: z.string().min(1).max(64).optional(), reason: z.string().min(1).max(200) },
    run: async (_c, a: { controller?: string; scope?: string; label?: string; reason: string }) => {
      const scope = (a.scope ?? (a.label ? breaker.scopeOf(a.label) : DEPLOYMENTS.breaker.scope)) as Hex;
      return withLimits(breaker.prepareTrip((a.controller ?? DEPLOYMENTS.breaker.sepolia.controller) as Address, scope, a.reason));
    },
  },
  {
    name: "breaker_prepare_unfreeze",
    title: "Prepare an unsigned local unfreeze step",
    kind: "prepare",
    description: "Build the UNSIGNED unfreeze step on a receiver: 'request' starts the timelock, 'execute' lifts the freeze once the chain's clock passes it, 'cancel' abandons a pending one. Local guardian only, this chain only.",
    input: { step: z.enum(["request", "execute", "cancel"]), breaker: z.enum(["decision", "detection"]).optional(), receiver: address.optional(), scope: bytes32.optional() },
    run: async (_c, a: { step: "request" | "execute" | "cancel"; breaker?: "decision" | "detection"; receiver?: string; scope?: string }) => {
      const set = a.breaker === "detection" ? DEPLOYMENTS.detection : DEPLOYMENTS.breaker;
      const r = (a.receiver ?? set.baseSepolia.receiver) as Address, sc = (a.scope ?? set.scope) as Hex;
      const fn = a.step === "request" ? breaker.prepareRequestUnfreeze : a.step === "execute" ? breaker.prepareExecuteUnfreeze : breaker.prepareCancelUnfreeze;
      return withLimits(fn(r, sc));
    },
  },
  {
    name: "breaker_prepare_rearm",
    title: "Prepare an unsigned detector re-arm",
    kind: "prepare",
    description: "Build the UNSIGNED re-arm for a latched detector on Lasna. After a trip the detector will not trip again until re-armed, so a persistent condition cannot loop. Owner only. Handle the alert first.",
    input: { watch: address.optional() },
    run: async (_c, a: { watch?: string }) => withLimits(breaker.prepareRearmDetector((a.watch ?? DEPLOYMENTS.detection.lasna.watch) as Address)),
  },
  {
    name: "clearing_diagnose",
    title: "Diagnose the clearing engine",
    kind: "read",
    description: "Check the clearing engine on Lasna: funding (an indebted engine means a closed epoch never clears, silently), and that the engine, ledger and settlement vault are bound to each other.",
    input: { engine: address.optional() },
    run: async (c, a: { engine?: string }) => {
      const e = (a.engine ?? DEPLOYMENTS.clearing.lasna.engine) as Address;
      const exp = a.engine ? undefined : { ledger: DEPLOYMENTS.clearing.baseSepolia.ledger, vault: DEPLOYMENTS.clearing.baseSepolia.vault };
      return withLimits(await clearing.diagnoseClearing(c, e, exp));
    },
  },
  {
    name: "clearing_get_epoch",
    title: "Read a clearing epoch end to end",
    kind: "read",
    description:
      "Read one epoch: its obligations from the ledger, the expected netting (gross, net per participant, the payments, the amount moved), the engine's progress (close seen, obligations seen, cleared), and the vault's settlement (settled, participant balances). Defaults to the ledger's current epoch. Single token, single chain. If `obligationsComplete` is false the netting preview is partial; `obligationsScan.truncated` says whether the log walk hit its window cap.",
    input: { epoch: uint.optional(), lookbackSeconds: z.number().int().min(60).max(86_400).optional() },
    run: async (c, a: { epoch?: string; lookbackSeconds?: number }) => {
      const D = DEPLOYMENTS.clearing;
      const ledger = await clearing.getLedgerState(c, D.baseSepolia.ledger);
      const epoch = a.epoch !== undefined ? BigInt(a.epoch) : ledger.currentEpoch;
      const ob = await clearing.getEpochObligations(c, D.baseSepolia.ledger, epoch, { lookbackSeconds: a.lookbackSeconds ?? 86_400, fromBlock: D.ledgerDeployedAtBlock });
      const preview = clearing.previewClearing(ob.obligations);
      const engine = await clearing.getEngineEpoch(c, D.lasna.engine, epoch);
      const participants = [...preview.net.keys()];
      const settlement = await clearing.getSettlement(c, D.baseSepolia.vault, epoch, participants, preview.payments.map((p) => ({ from: p.from, to: p.to })));
      return withLimits({ ledger, epoch, obligations: ob.obligations, obligationsComplete: ob.complete, expectedCount: ob.expected, obligationsScan: { scannedFromBlock: ob.scannedFromBlock, scannedToBlock: ob.scannedToBlock, requestedFromBlock: ob.requestedFromBlock, windows: ob.windows, truncated: ob.truncated }, preview: { gross: preview.gross, moved: preview.moved, payments: preview.payments, net: Object.fromEntries(preview.net) }, engine, settlement });
    },
  },
  {
    name: "clearing_preview",
    title: "Preview netting for a set of obligations (offline)",
    kind: "read",
    description: "Compute the multilateral netting the engine would run, for obligations you supply, without touching a chain. Returns gross, each participant's net, the minimal payments (at most n-1) and the amount moved.",
    input: { obligations: z.array(z.object({ debtor: address, creditor: address, amount: uint })).min(1).max(64) },
    run: async (_c, a: { obligations: { debtor: string; creditor: string; amount: string }[] }) => {
      const p = clearing.previewClearing(a.obligations.map((o) => ({ debtor: o.debtor as Address, creditor: o.creditor as Address, amount: BigInt(o.amount) })));
      return withLimits({ gross: p.gross, moved: p.moved, payments: p.payments, net: Object.fromEntries(p.net) });
    },
  },
  {
    name: "clearing_prepare_register",
    title: "Prepare an unsigned obligation registration",
    kind: "prepare",
    description: "Build the UNSIGNED registration of an obligation the SENDER owes to `creditor`, in the ledger's current epoch. The sender is always the debtor: nobody can register a debt in someone else's name. Amount in the token's units (6 decimals for the demo token).",
    input: { creditor: address, amount: uint, ledger: address.optional() },
    run: async (_c, a: { creditor: string; amount: string; ledger?: string }) => withLimits(clearing.prepareRegisterObligation((a.ledger ?? DEPLOYMENTS.clearing.baseSepolia.ledger) as Address, a.creditor as Address, BigInt(a.amount))),
  },
  {
    name: "clearing_prepare_close",
    title: "Prepare an unsigned epoch close",
    kind: "prepare",
    description: "Build the UNSIGNED close of the current epoch. Clearer only. The engine nets the epoch once it has seen every obligation, then the vault moves only the net. Check clearing_diagnose first: an unfunded engine means the epoch never clears.",
    input: { ledger: address.optional() },
    run: async (_c, a: { ledger?: string }) => withLimits(clearing.prepareRequestClearing((a.ledger ?? DEPLOYMENTS.clearing.baseSepolia.ledger) as Address)),
  },
  {
    name: "clearing_prepare_deposit",
    title: "Prepare unsigned settlement-vault deposit or withdrawal",
    kind: "prepare",
    description: "Build UNSIGNED transactions to deposit collateral into the settlement vault (approve + deposit) or withdraw credited balance. Net payers need enough deposited before an epoch settles, or they get a recorded shortfall.",
    input: { action: z.enum(["deposit", "withdraw"]), amount: uint, vault: address.optional(), token: address.optional() },
    run: async (_c, a: { action: "deposit" | "withdraw"; amount: string; vault?: string; token?: string }) => {
      const v = (a.vault ?? DEPLOYMENTS.clearing.baseSepolia.vault) as Address;
      return withLimits(a.action === "deposit" ? clearing.prepareSettlementDeposit(v, (a.token ?? DEPLOYMENTS.live.baseSepolia.talosTestUsdc) as Address, BigInt(a.amount)) : clearing.prepareSettlementWithdraw(v, BigInt(a.amount)));
    },
  },
  {
    name: "clearing_prepare_cover_shortfall",
    title: "Prepare an unsigned shortfall cover",
    kind: "prepare",
    description: "Build the UNSIGNED cover of a recorded shortfall. It only ever moves the payer's own deposited funds to the receiver the engine named for that epoch.",
    input: { epoch: uint, from: address, to: address, amount: uint, vault: address.optional() },
    run: async (_c, a: { epoch: string; from: string; to: string; amount: string; vault?: string }) => withLimits(clearing.prepareCoverShortfall((a.vault ?? DEPLOYMENTS.clearing.baseSepolia.vault) as Address, BigInt(a.epoch), a.from as Address, a.to as Address, BigInt(a.amount))),
  },
  {
    name: "wrackline_prepare_commit",
    title: "Prepare an unsigned commit (approve + commit)",
    kind: "prepare",
    description:
      "Build the two UNSIGNED transactions that fund a commitment: approve the token, then commit. You sign and send them with your own wallet. COMMIT BEFORE THE ORIGIN EVENT: an event that arrives first is consumed and is not retroactively released. `amount` is the payout in the TOKEN's units, never the origin's reported amount. `reclaimAfter` is unix seconds and must be at least the chain's time plus the gate's minimum reclaim delay.",
    input: {
      gate: address.optional(), originChainId: chainIdNumber, originContract: address, key: bytes32, beneficiary: address,
      token: address.optional().describe("Default: Talos' 6-decimal demo USDC on Base Sepolia."), amount: uint128, minOriginAmount: uint128.optional(), reclaimAfter: uint64,
    },
    run: async (_c, a: { gate?: string; originChainId: number; originContract: string; key: string; beneficiary: string; token?: string; amount: string; minOriginAmount?: string; reclaimAfter: string }) =>
      withLimits({
        commitmentId: commitmentIdOf(a.originChainId, a.originContract as Address, a.key as Hex),
        transactions: prepareCommit((a.gate ?? DEPLOYMENTS.live.baseSepolia.gate) as Address, {
          originChainId: a.originChainId, originContract: a.originContract as Address, key: a.key as Hex, beneficiary: a.beneficiary as Address,
          token: (a.token ?? DEPLOYMENTS.live.baseSepolia.talosTestUsdc) as Address, amount: BigInt(a.amount), minOriginAmount: a.minOriginAmount ? BigInt(a.minOriginAmount) : 0n, reclaimAfter: BigInt(a.reclaimAfter),
        }),
      }),
  },
  {
    name: "wrackline_prepare_reclaim",
    title: "Prepare an unsigned reclaim",
    kind: "prepare",
    description: "Build the UNSIGNED reclaim transaction for a commitment. The only recovery when no origin event comes. Sponsor only, only while Funded, only at or after reclaimAfter by the chain's clock.",
    input: { gate: address.optional(), commitmentId: bytes32 },
    run: async (_c, a: { gate?: string; commitmentId: string }) => withLimits(prepareReclaim((a.gate ?? DEPLOYMENTS.live.baseSepolia.gate) as Address, a.commitmentId as Hex)),
  },
  {
    name: "wrackline_prepare_claim",
    title: "Prepare an unsigned claim of escrowed payout",
    kind: "prepare",
    description: "Build the UNSIGNED claim transaction for a payout that could not be sent directly and was credited to escrow. Beneficiary only.",
    input: { gate: address.optional(), token: address.optional() },
    run: async (_c, a: { gate?: string; token?: string }) => withLimits(prepareClaim((a.gate ?? DEPLOYMENTS.live.baseSepolia.gate) as Address, (a.token ?? DEPLOYMENTS.live.baseSepolia.talosTestUsdc) as Address)),
  },
  {
    name: "wrackline_prepare_fund_watch",
    title: "Prepare an unsigned REACT deposit for a watch",
    kind: "prepare",
    description: "Build the UNSIGNED depositTo transaction that funds a watch on Reactive Lasna. It repays any debt first and credits the rest to reserves. It fixes delivery of NEW events only. Missed events are not replayed. valueWei is in REACT wei (1 REACT = 1000000000000000000).",
    input: { watch: address.optional(), valueWei: uint },
    run: async (_c, a: { watch?: string; valueWei: string }) => withLimits(prepareDepositToWatch((a.watch ?? DEPLOYMENTS.live.lasna.watch) as Address, BigInt(a.valueWei))),
  },
  {
    name: "wrackline_prepare_fund_gate",
    title: "Prepare an unsigned ETH deposit for a gate",
    kind: "prepare",
    description: "Build the UNSIGNED depositTo transaction that funds a gate at the Base Sepolia callback proxy. The gate pays for every callback in ETH, and a gate in debt receives no callbacks with no error. valueWei is in wei.",
    input: { gate: address.optional(), valueWei: uint },
    run: async (_c, a: { gate?: string; valueWei: string }) => withLimits(prepareDepositToGate((a.gate ?? DEPLOYMENTS.live.baseSepolia.gate) as Address, BigInt(a.valueWei))),
  },
];

export const TOOL_NAMES = TOOLS.map((t) => t.name);
export const WRITE_TOOL_NAMES = TOOLS.filter((t) => t.kind === "write").map((t) => t.name);
