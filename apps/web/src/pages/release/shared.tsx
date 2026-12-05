import { isHex, parseEther, type Address, type Hex } from "viem";
import {
  ANY_OUTCOME, DEPLOYMENTS, TOPICS, clearaObligationKey, outcomeLabel, prepareRelease, talosSagaKey, type Commitment, type ProofSearch, type WatchOriginInfo,
} from "@wrackline/sdk";
import { TxRunner } from "../../components/TxRunner";
import { KV, TxLink } from "../../components/ui";
import { InputError, parseBytes32 } from "../../lib/format";
import { releaseSnippet } from "./snippets";
import { StepExtras } from "./details";

/** The one release stack: the live watch on Lasna and its gate on Base Sepolia (Cleara and Talos origins). */
export const WATCH = DEPLOYMENTS.live.lasna.watch;
export const GATE = DEPLOYMENTS.live.baseSepolia.gate;
/** The payout token: Talos' open-mint test USDC on Base Sepolia, 6 decimals. */
export const TOKEN = DEPLOYMENTS.live.baseSepolia.talosTestUsdc;

export const KIND_LABEL: Record<number, string> = { 1: "Cleara settlement", 2: "Talos recovered", 3: "Talos rolled back" };

/**
 * "Only this outcome" (audit C-13): which origin event may release a commitment. A Talos saga ends either recovered or
 * rolled back, and both events carry the same key, so "any" lets a rolled-back saga pay a commitment meant for recovery.
 */
export const OUTCOMES = {
  any: { label: "Any watched event for the key", topic0: ANY_OUTCOME },
  recovered: { label: "Only if it recovers (SagaRecovered)", topic0: TOPICS.talosSagaRecovered },
  rolledBack: { label: "Only if it rolls back (SagaRolledBack)", topic0: TOPICS.talosSagaRolledBack },
} as const;
export type OutcomeKey = keyof typeof OUTCOMES;

/** The outcome's topic0 for a commitment on `origin`. A Talos outcome on a Cleara origin could never release it. */
export function outcomeFor(origin: Pick<WatchOriginInfo, "kind">, key: OutcomeKey): Hex {
  if (key !== "any" && origin.kind === 1) throw new InputError("outcome: a Talos outcome can never release a Cleara commitment. Choose 'Any watched event'.");
  return OUTCOMES[key].topic0;
}

/** Upper bound for one gate top-up (ETH on Base Sepolia) from the app. */
export const MAX_GATE_TOP_UP = parseEther("1");

/**
 * A key is the origin event's topic1. Accept it raw, or derive it from a label with the origin's convention, exactly as
 * origins/origins.sh does: `clearaObligationKey(label)` for Cleara, `talosSagaKey(label)` for Talos.
 */
export function keyFor(origin: Pick<WatchOriginInfo, "kind">, input: string): Hex {
  const t = input.trim();
  if (!t) throw new InputError("key: enter a label or a bytes32 key");
  if (isHex(t)) return parseBytes32(t, "key");
  return origin.kind === 1 ? clearaObligationKey(t) : talosSagaKey(t);
}

/** The commitment ids this browser committed, so they are listed even before (or without) the log walk. */
const MINE_KEY = "wrackline.mine.v1";
export function rememberedIds(account?: Address): Hex[] {
  if (!account) return [];
  try {
    const all = JSON.parse(window.localStorage.getItem(MINE_KEY) ?? "{}") as Record<string, Hex[]>;
    return (all[account.toLowerCase()] ?? []).filter((h) => /^0x[0-9a-f]{64}$/i.test(h));
  } catch {
    return [];
  }
}
export function rememberId(account: Address, id: Hex) {
  try {
    const all = JSON.parse(window.localStorage.getItem(MINE_KEY) ?? "{}") as Record<string, Hex[]>;
    const k = account.toLowerCase();
    all[k] = [...new Set([id.toLowerCase() as Hex, ...(all[k] ?? [])])].slice(0, 50);
    window.localStorage.setItem(MINE_KEY, JSON.stringify(all));
  } catch {
    // not remembered: the log walk still finds it
  }
}

/** The `Proven` proof found for a commitment, why each candidate cannot release it, and the Release button. */
export function ProofResult({ gate, commitment, search, onDone }: { gate: Address; commitment: Commitment; search: ProofSearch; onDone: () => void }) {
  const m = search.match;
  return (
    <div className="proof">
      {m ? (
        <>
          <KV rows={[
            ["Proof (event id)", <span className="mono small break">{m.proof.eventId}</span>],
            // A proof the gate named directly (releasingProofOf, audit R-01) comes without a log, so without a tx hash.
            ["Proven in", m.txHash === "0x" ? "named by the gate (releasingProofOf), no log scan" : <TxLink chain="baseSepolia" hash={m.txHash} />],
            ["Outcome", outcomeLabel(m.proof.topic0).replace(/ only$/, "")],
            ["Origin amount (origin units)", String(m.proof.originAmount)],
            ["Proof sequence", `${m.proof.seq} (after the commit's ${commitment.createdSeq})`],
          ]} />
          <TxRunner label="release the payout" plain={{ commitment: { amount: commitment.amount, token: commitment.token, beneficiary: commitment.beneficiary } }}
            build={() => [prepareRelease(gate, commitment.commitmentId, m.proof.eventId)]} onDone={onDone}
            details={() => <StepExtras snippet={releaseSnippet(gate, commitment.commitmentId, m.proof.eventId)} />} />
        </>
      ) : (
        <p className={search.complete ? "muted" : "error"}>
          {search.complete
            ? "No proof that can release this commitment exists yet. If the origin event has happened, its callback may still be in flight, or the watch or gate may be in debt (see the Overview)."
            : `No usable proof found in the last ${search.windows} log windows, and the search did not reach the commit. It may be older: this is not proof that there is none.`}
        </p>
      )}
      {search.candidates.filter((c) => c.blockers.length > 0).length > 0 && (
        <>
          <h4>Proofs for this key that cannot release it</h4>
          <ul className="plain">
            {search.candidates.filter((c) => c.blockers.length > 0).map((c) => (
              <li key={c.proof.eventId}><TxLink chain="baseSepolia" hash={c.txHash} />: {c.blockers.map((b) => `${b.code}: ${b.message}`).join(" ")}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
