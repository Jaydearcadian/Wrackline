import { z } from "zod";
import {
  type Clients, type Address, type Hex, DEPLOYMENTS, LIMITS, diagnoseWatch, getCommitment, getGateState, getWatchState, verifyRun, findWracklined,
  talos, cleara, simulateTransaction, sendSignedTransaction, getTransactionStatus, RelayRejected, prepareCommit, prepareReclaim, prepareClaim, prepareDepositToWatch, prepareDepositToGate, clearaObligationKey, talosSagaKey, commitmentIdOf,
} from "@wrackline/sdk";
import { toJson } from "./serialize.js";

/**
 * One definition per tool, shared by the MCP server and the HTTP API. None of these signs a transaction. The `prepare_*`
 * tools return an UNSIGNED transaction for the caller's own wallet. The single `write` tool broadcasts a transaction the
 * caller already signed, and only when the operator enabled writes.
 */
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "a 20-byte hex address");
const bytes32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "a 32-byte hex value");
const uint = z.string().regex(/^[0-9]+$/, "a non-negative integer as a decimal string");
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
      originChainId: z.number().int().positive().optional(),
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
      if (!originChainId || !originContract || !key) throw new Error("Provide originChainId, originContract and key, or origin and label.");
      return withLimits(await getCommitment(c, { gate, originChainId, originContract, key }));
    },
  },
  {
    name: "wrackline_verify_run",
    title: "Verify an end-to-end run from chain state",
    kind: "read",
    description:
      "Read one end-to-end run back from the chains: origin tx, the watch's reactive tx on Lasna, and the gate's destination tx. Nothing you pass is trusted. Every hop is checked, including that the destination tx was a delivery through the callback proxy, that the receipt's eventId recomputes from the origin log, and that the beneficiary's balance moved by exactly the payout. Anything it cannot confirm is UNVERIFIED, never OK. Set mock=true if the origin was the mock emitter.",
    input: { originTx: bytes32, originChain, reactiveTx: bytes32, destTx: bytes32, gate: address.optional(), watch: address.optional(), mock: z.boolean().optional() },
    run: async (c, a: { originTx: string; originChain: "sepolia" | "baseSepolia"; reactiveTx: string; destTx: string; gate?: string; watch?: string; mock?: boolean }) =>
      withLimits(await verifyRun(c, { originTx: a.originTx as Hex, originChain: a.originChain, reactiveTx: a.reactiveTx as Hex, destTx: a.destTx as Hex, gate: (a.gate ?? DEPLOYMENTS.live.baseSepolia.gate) as Address, watch: (a.watch ?? DEPLOYMENTS.live.lasna.watch) as Address, mock: a.mock })),
  },
  {
    name: "wrackline_find_receipts",
    title: "Find Wracklined receipts on a gate",
    kind: "read",
    description:
      "List recent Wracklined receipts on a gate by walking block windows the RPC accepts. Base Sepolia makes about 5 blocks per second and the public RPC allows 200 blocks per query, so guessing a window misses receipts. Optionally filter by commitmentId.",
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
      if (!id) throw new Error("Provide sagaId or label.");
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
      if (!id) throw new Error("Provide obligationId or label.");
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
    run: async (c, a: { chain: "sepolia" | "baseSepolia" | "lasna"; from: string; to: string; data: string; value?: string }) =>
      withLimits(await simulateTransaction(c, { chain: a.chain, from: a.from as Address, to: a.to as Address, data: a.data as Hex, value: a.value ? BigInt(a.value) : undefined })),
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
    name: "wrackline_prepare_commit",
    title: "Prepare an unsigned commit (approve + commit)",
    kind: "prepare",
    description:
      "Build the two UNSIGNED transactions that fund a commitment: approve the token, then commit. You sign and send them with your own wallet. COMMIT BEFORE THE ORIGIN EVENT: an event that arrives first is consumed and is not retroactively released. `amount` is the payout in the TOKEN's units, never the origin's reported amount. `reclaimAfter` is unix seconds and must be at least the chain's time plus the gate's minimum reclaim delay.",
    input: {
      gate: address.optional(), originChainId: z.number().int().positive(), originContract: address, key: bytes32, beneficiary: address,
      token: address.optional().describe("Default: Talos' 6-decimal demo USDC on Base Sepolia."), amount: uint, minOriginAmount: uint.optional(), reclaimAfter: uint,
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
