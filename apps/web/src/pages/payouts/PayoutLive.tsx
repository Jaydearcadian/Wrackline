import { useEffect, useState } from "react";
import type { Address } from "viem";
import { getCommitmentById, getReleasingProof, getTestUsdBalance, saga, settlement, type Commitment } from "@wrackline/sdk";

type Saga = saga.Saga;
import { Icon, StatusPill } from "../../components/art";
import { TxRunner } from "../../components/TxRunner";
import { AddrChip, Advanced } from "../../components/ui";
import { useApp } from "../../lib/context";
import { humanAmount } from "../../lib/plain";
import { fmtAmount, fmtTime, InputError } from "../../lib/format";
import { prepareMintTestUsdc } from "../../lib/harness";
import { useAsync } from "../../lib/useAsync";
import { CommitmentCard } from "../release/CommitmentCard";
import { D, DECIMALS, GATE, OUTCOME_WORDS, payoutSentence, type PayoutRecord } from "./model";

type StepState = "done" | "current" | "todo" | "off";
interface TStep { id: string; title: string; text: string; state: StepState; /** Who acts in this step: shown as a badge. */ by?: string; /** The step nobody signs. */ auto?: boolean; link?: { chain: "sepolia" | "baseSepolia"; hash?: string } }

/** Read everything the story needs: the commitment on the gate, its releasing proof, and the trigger's state. */
async function readLive(clients: ReturnType<typeof useApp>["clients"], rec: PayoutRecord, me?: Address) {
  const c = await getCommitmentById(clients, GATE, rec.id).catch(() => undefined);
  const proof = c?.status === "Funded" ? await getReleasingProof(clients, GATE, rec.id).catch(() => null) : null;
  let bill: { settled: boolean; settledAt: bigint } | undefined;
  let job: Saga | undefined;
  if (rec.trigger === "bill") bill = await settlement.getObligation(clients, D.sepolia.settlementDesk, rec.key);
  else job = await saga.getSaga(clients, D.baseSepolia.sagaDesk, rec.key);
  const partyIsMe = !!me && me.toLowerCase() === rec.party.toLowerCase();
  const balance = partyIsMe ? await getTestUsdBalance(clients, rec.trigger === "bill" ? "sepolia" : "baseSepolia", rec.trigger === "bill" ? D.sepolia.testUsd : D.baseSepolia.testUsd, me!).catch(() => undefined) : undefined;
  return { c, proof, bill, job, partyIsMe, balance };
}

type Live = Awaited<ReturnType<typeof readLive>>;

/** Does the job's end release this payout? */
function jobPays(rec: PayoutRecord, j?: Saga): boolean {
  if (!j) return false;
  if (j.status === "RECOVERED") return rec.outcome !== "rolledBack";
  if (j.status === "ROLLED_BACK") return rec.outcome !== "recovered";
  return false;
}

export function timelineOf(rec: PayoutRecord, l: Live | undefined): TStep[] {
  const c: Commitment | undefined = l?.c && l.c.exists ? l.c : undefined;
  const released = c?.status === "Released", reclaimed = c?.status === "Reclaimed";
  const triggered = rec.trigger === "bill" ? !!l?.bill?.settled : jobPays(rec, l?.job);
  const jobEndedOther = rec.trigger === "job" && !!l?.job && ["RECOVERED", "ROLLED_BACK", "COMPLETED"].includes(l.job.status) && !triggered;
  const proven = released || !!l?.proof;
  const amount = `${humanAmount(BigInt(rec.amount), DECIMALS)} tUSD`;
  const steps: TStep[] = [
    { id: "locked", title: "Locked", by: "You signed", text: c ? `${amount} is held by the Wrackline gate on Base Sepolia. It can only go to the recipient, or back to you after the deadline.` : "Waiting for the lock to be mined…", state: c ? "done" : "current" },
    {
      id: "trigger",
      title: rec.trigger === "bill" ? "Payment made" : "Job ended",
      by: rec.trigger === "bill" ? "The payer signs" : "The agent signs",
      text: rec.trigger === "bill"
        ? (triggered ? `The payer paid '${rec.label}' on Ethereum Sepolia at ${fmtTime(l!.bill!.settledAt)}.` : `Waiting for the payer to pay '${rec.label}' on Ethereum Sepolia.`)
        : triggered ? `Job '${rec.label}' ${l!.job!.status === "RECOVERED" ? "was recovered" : "was rolled back"} on Base Sepolia.`
          : jobEndedOther ? `Job '${rec.label}' ended ${l!.job!.status === "COMPLETED" ? "completed" : l!.job!.status === "RECOVERED" ? "recovered" : "rolled back"}, which does not pay this payout. You can take it back after the deadline.`
            : l?.job?.status === "OPEN" ? `Job '${rec.label}' is running. This payout pays when it ${OUTCOME_WORDS[rec.outcome]}.` : `Job '${rec.label}' has not started yet.`,
      state: triggered ? "done" : jobEndedOther || reclaimed ? "off" : c ? "current" : "todo",
    },
    {
      id: "proof", title: "Proof on Base", by: "Automatic: nobody signs", auto: true,
      text: proven ? "Reactive Network saw the event and recorded the proof on the gate." : triggered ? "Reactive Network is carrying the event to Base Sepolia. It usually lands 1 to 2 seconds after the event's block; this page checks every few seconds." : "Reactive Network records a proof on Base Sepolia once the event happens, and pays the recipient in the same step. Nobody runs a bot and nobody clicks.",
      state: proven ? "done" : triggered ? "current" : "todo",
    },
    {
      id: "paid", title: reclaimed ? "Taken back" : "Paid", by: released || reclaimed ? (released ? "Automatic, in the same step as the proof" : undefined) : proven ? "One click, from any account (fallback)" : "Automatic, in the same step as the proof",
      text: released ? `${amount} was paid to the recipient by the same callback that recorded the proof. Nobody sent a release.` : reclaimed ? `${amount} went back to the sponsor: no trigger came before the deadline.` : proven ? "The proof is recorded, but this payout was not reached by the automatic payout: more than four payouts were waiting on the same event, or the callback ran low on gas. Release it below: one transaction, from any account. It can only pay the recipient." : `If nothing happens, the sponsor can take it back after ${c ? fmtTime(c.reclaimAfter) : "the deadline"}.`,
      state: released || reclaimed ? "done" : proven ? "current" : "todo",
    },
  ];
  return steps;
}

export function Timeline({ steps, label }: { steps: TStep[]; label: string }) {
  return (
    <ol className="timeline" aria-label={label}>
      {steps.map((s) => (
        <li key={s.id} className={`tl tl-${s.state}`} aria-current={s.state === "current" ? "step" : undefined}>
          <span className="tl-dot" aria-hidden="true">{s.state === "done" ? <Icon name="check" size={14} /> : null}</span>
          <div className="tl-body">
            <b>{s.title}<span className="sr-only">{s.state === "done" ? " (done)" : s.state === "current" ? " (now)" : s.state === "off" ? " (skipped)" : ""}</span>{s.by && <span className={`tl-by${s.auto ? " auto" : ""}`}>{s.by}</span>}</b>
            <p>{s.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One payout's whole story: the timeline, what to do to make the trigger happen, and the gate's actions. */
export function PayoutLive({ rec, compact }: { rec: PayoutRecord; compact?: boolean }) {
  const { clients, account } = useApp();
  const [final, setFinal] = useState(false);
  const live = useAsync((_s) => readLive(clients, rec, account), [clients, rec.id, account], { intervalMs: final ? undefined : 6000 });
  const l = live.data;
  const status = l?.c?.status;
  useEffect(() => { if (status === "Released" || status === "Reclaimed") setFinal(true); }, [status]);
  const steps = timelineOf(rec, l);
  const triggerDone = steps[1]!.state === "done" || steps[1]!.state === "off";
  const pill = status === "Released" ? <StatusPill status="ok">Paid automatically</StatusPill> : status === "Reclaimed" ? <StatusPill status="info">Taken back</StatusPill>
    : steps[2]!.state === "done" ? <StatusPill status="info">Ready to release</StatusPill> : <StatusPill status="pending">Waiting for the trigger</StatusPill>;

  return (
    <article className="card wide payout" aria-label={`Payout ${payoutSentence(rec)}`}>
      <header className="card-head">
        <h2>{humanAmount(BigInt(rec.amount), DECIMALS)} tUSD <span className="muted">{payoutSentence(rec)}</span></h2>
        {pill}
      </header>
      {live.error && !l && <p className="error small">Couldn't read the chains: {live.error.slice(0, 140)}. Retrying.</p>}
      <Timeline steps={steps} label={`Story of the payout ${payoutSentence(rec)}`} />
      {!triggerDone && l?.c && <MakeItHappen rec={rec} live={l} onDone={live.refresh} />}
      {l?.c?.exists && (compact ? (
        <Advanced title="Payout details and actions"><CommitmentCard id={rec.id} /></Advanced>
      ) : <CommitmentCard id={rec.id} />)}
    </article>
  );
}

const BILL_TIMEOUT_NOTE = "Each payment name can be used once.";

/** The other side of the payout, which a visitor can play on testnet: settle the bill, or run and end the job. */
function MakeItHappen({ rec, live, onDone }: { rec: PayoutRecord; live: Live; onDone: () => void }) {
  const { account } = useApp();
  const [end, setEnd] = useState<"recover" | "rollBack" | "complete">(rec.outcome === "rolledBack" ? "rollBack" : "recover");
  const party = <AddrChip chain={rec.trigger === "bill" ? "sepolia" : "baseSepolia"} address={rec.party} />;
  if (!live.partyIsMe) {
    return (
      <section className="make" aria-labelledby={`make-${rec.id}`}>
        <h3 id={`make-${rec.id}`}>Make it happen</h3>
        <p>This step belongs to {party}: only that account can {rec.trigger === "bill" ? `make payment '${rec.label}'` : `run and end job '${rec.label}'`}. Connect that wallet{account ? "" : " (or connect yours, if it is you)"} to do it here, or give them the name '{rec.label}'. Once they have, the rest happens by itself.</p>
      </section>
    );
  }
  if (rec.trigger === "bill") {
    const amount = BigInt(rec.billAmount ?? "0");
    const short = live.balance !== undefined && live.balance < amount ? amount - live.balance : 0n;
    return (
      <section className="make" aria-labelledby={`make-${rec.id}`}>
        <h3 id={`make-${rec.id}`}>Make it happen: make the payment</h3>
        <p>You chose to be the payer, so this step is yours. Paying sends {humanAmount(amount, DECIMALS)} tUSD to <AddrChip chain="sepolia" address={rec.creditor!} /> on Ethereum Sepolia. Reactive Network then sees it and records the proof on Base Sepolia, with no further signature from you. {BILL_TIMEOUT_NOTE}</p>
        {short > 0n && <p className="small muted">You have {humanAmount(live.balance!, DECIMALS)} tUSD on Ethereum Sepolia, so the first step mints the {humanAmount(short, DECIMALS)} tUSD you are short (free test tokens).</p>}
        <TxRunner label="make the payment" plain={{ keyLabels: { [rec.key.toLowerCase()]: rec.label } }} onDone={onDone} build={() => {
          if (!account) throw new InputError("Connect a wallet first.");
          return [
            ...(short > 0n ? [prepareMintTestUsdc(account, short, "sepolia")] : []),
            settlement.prepareApproveSettlement(D.sepolia.testUsd, D.sepolia.settlementDesk, amount),
            settlement.prepareSettle(D.sepolia.settlementDesk, { label: rec.label, creditor: rec.creditor!, token: D.sepolia.testUsd, amount }),
          ];
        }} />
      </section>
    );
  }
  const j = live.job;
  if (!j || j.status === "NONE") {
    const amount = 1_000_000n;
    const short = live.balance !== undefined && live.balance < amount ? amount - live.balance : 0n;
    return (
      <section className="make" aria-labelledby={`make-${rec.id}`}>
        <h3 id={`make-${rec.id}`}>Make it happen: start the job</h3>
        <p>You chose to be the agent, so these steps are yours. Starting job '{rec.label}' puts 1.00 tUSD in escrow on Base Sepolia for up to an hour. Then you decide how the job ends, and that is what the payout waits for.</p>
        <TxRunner label="start the job" onDone={onDone} build={() => {
          if (!account) throw new InputError("Connect a wallet first.");
          return [
            ...(short > 0n ? [prepareMintTestUsdc(account, short, "baseSepolia")] : []),
            saga.prepareApproveSaga(D.baseSepolia.testUsd, D.baseSepolia.sagaDesk, amount),
            saga.prepareOpenSaga(D.baseSepolia.sagaDesk, { label: rec.label, token: D.baseSepolia.testUsd, amount, timeoutSeconds: 3600n }),
          ];
        }} />
      </section>
    );
  }
  if (j.status !== "OPEN") return null;
  const pays = end === "complete" ? false : end === "recover" ? rec.outcome !== "rolledBack" : rec.outcome !== "recovered";
  return (
    <section className="make" aria-labelledby={`make-${rec.id}`}>
      <h3 id={`make-${rec.id}`}>Make it happen: end the job</h3>
      <fieldset className="choices compact">
        <legend>How does job '{rec.label}' end?</legend>
        {([["recover", "Recovered", "It failed and was recovered. The escrow comes back to you."], ["rollBack", "Rolled back", "It was abandoned cleanly. The escrow comes back to you."], ["complete", "Completed", "It finished. The escrow goes to you as the recipient."]] as const).map(([v, t, s]) => (
          <label key={v} className={`choice${end === v ? " on" : ""}`}>
            <input type="radio" name={`end-${rec.id}`} checked={end === v} onChange={() => setEnd(v)} />
            <span className="choice-title">{t}</span><span className="choice-sub">{s}</span>
          </label>
        ))}
      </fieldset>
      <p className={pays ? "yes small" : "warn small"} role="status">{pays ? "This releases the payout." : `This does not release the payout: it pays when the job ${OUTCOME_WORDS[rec.outcome]}.`}</p>
      <TxRunner label="end the job" onDone={onDone} build={() => {
        if (!account) throw new InputError("Connect a wallet first.");
        const desk = D.baseSepolia.sagaDesk;
        return [end === "complete" ? saga.prepareCompleteSaga(desk, rec.key, account) : end === "recover" ? saga.prepareRecoverSaga(desk, rec.key, "ended in the Wrackline app") : saga.prepareRollBackSaga(desk, rec.key, "ended in the Wrackline app")];
      }} />
    </section>
  );
}

