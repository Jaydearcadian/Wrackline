import { useMemo, useState } from "react";
import type { Address } from "viem";
import { diagnoseWatch, prepareCommit } from "@wrackline/sdk";
import { TxRunner } from "../../components/TxRunner";
import { Advanced, Card, Field, KV } from "../../components/ui";
import { useApp } from "../../lib/context";
import { humanAmount } from "../../lib/plain";
import { fmtAmount, fmtDuration, InputError, parseUint, short } from "../../lib/format";
import { prepareMintTestUsdc } from "../../lib/harness";
import { readToken } from "../../lib/token";
import { useAsync } from "../../lib/useAsync";
import { href } from "../../routes";
import { PageHead } from "../common";
import { GATE, WATCH } from "../release/shared";
import {
  commitParams, commitmentIdFor, DECIMALS, DEMO_CREDITOR, newDraft, OUTCOME_WORDS, PAYOUT_TOKEN, payoutRecord, payoutSentence, rememberPayout, resolveDraft,
  suggestLabel, type Draft, type JobOutcome, type Trigger,
} from "./model";
import { PayoutLive } from "./PayoutLive";

/** Extra minutes on top of the gate's minimum take-back delay: inclusion takes a few seconds, and clocks drift. */
export const MARGIN_MINUTES = 5;
export const minMinutesFor = (minDelaySeconds: bigint) => Math.ceil(Number(minDelaySeconds) / 60) + MARGIN_MINUTES;
const DEFAULT_MINUTES = 60;

const TRIGGERS: { id: Trigger; title: string; sub: string; example: string }[] = [
  { id: "bill", title: "When a payment is made", sub: "Watches Ethereum Sepolia for one payment: a named payer paying a named payee at least a set amount.", example: "Example: you promise a courier 1 tUSD. It pays out when your client pays you invoice 'inv-17'." },
  { id: "job", title: "When a job ends a certain way", sub: "Watches Base Sepolia for a job run by an agent, with money held in escrow. A job ends completed, recovered (it failed and was cleaned up) or rolled back (it was cancelled).", example: "Example: an insurance payout that is released only if an agent's job fails and has to be recovered." },
];

/** What happens, in order, and who does each part. The third step is the one nobody signs. */
function HowItWorks() {
  const steps: [string, string, string][] = [
    ["You lock the money", "From your wallet, on Base Sepolia. It sits in the Wrackline gate and can only go to the recipient you name.", "You sign"],
    ["The trigger happens", "A payment is made on Ethereum Sepolia, or a job ends on Base Sepolia. This is someone else's action, not yours.", "The payer or the agent signs"],
    ["The proof is recorded and the money is sent", "Reactive Network sees the event and, in the same step on Base Sepolia, records the proof and pays the recipient. This usually lands 1 to 2 seconds after the event's block. No bot, no server, no signature, no release click.", "Automatic"],
  ];
  return (
    <Card title="How a payout works" className="wide">
      <ol className="how">
        {steps.map(([t, text, by], i) => (
          <li key={t}><b>{i + 1}. {t}</b> <span className={`tl-by${i === 2 ? " auto" : ""}`}>{by}</span><p>{text}</p></li>
        ))}
      </ol>
      <p className="small muted">On testnet one wallet can play every role, so you can try it all alone, and you then sign steps 1 and 2 yourself. In real use different people do those, and step 3 is the part nobody touches. If more than four payouts wait on the same event, the rest need one release click, from any account.</p>
    </Card>
  );
}

/**
 * Create a payout, in three steps, then follow it live. The page keeps the payout it created and shows its story:
 * locked, the trigger, the proof on Base, paid. On testnet the visitor can play the other side ("Make it happen").
 */
export function NewPayoutPage() {
  const { clients, account, connect } = useApp();
  const diag = useAsync(() => diagnoseWatch(clients, WATCH, GATE), [clients]);
  const token = useAsync(() => readToken(clients, PAYOUT_TOKEN, account), [clients, account]);
  const minDelay = diag.data?.gate?.minReclaimDelaySeconds ?? 600n;
  const minMinutes = minMinutesFor(minDelay);
  const [d, setD] = useState<Draft>(() => newDraft());
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));
  const [lockedId, setLockedId] = useState<`0x${string}`>();

  const resolved = useMemo(() => { try { return { r: resolveDraft(d, account) }; } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; } }, [d, account]);
  const r = "r" in resolved ? resolved.r : undefined;
  const minutes = (() => { try { return d.minutes.trim() ? Number(parseUint(d.minutes, "take back after")) : Math.max(DEFAULT_MINUTES, minMinutes); } catch { return NaN; } })();
  const balance = token.data?.balance;
  const shortBy = r && balance !== undefined && r.amount > balance ? r.amount - balance : 0n;
  const rec = lockedId && account ? payoutRecord(account, lockedId) : undefined;

  const pickTrigger = (t: Trigger) => setD((p) => ({ ...p, trigger: t, label: p.label.startsWith(p.trigger) ? suggestLabel(t) : p.label }));

  return (
    <div>
      <PageHead kicker="Payouts" title="Create a payout"
        lede="Lock test money for someone on Base Sepolia, and choose what has to happen before they get it. Reactive Network watches for it and records the proof by itself, so there is no bot to run. If it never happens, you take your money back after the deadline you set." />

      {rec ? (
        <>
          <p className="yes" role="status">Locked. Here is its story: it updates by itself.</p>
          <PayoutLive rec={rec} />
          <div className="row">
            <button className="btn" onClick={() => { setLockedId(undefined); setD(newDraft(d.trigger)); }}>Create another</button>
            <a className="btn" href={href("payouts")}>All my payouts</a>
          </div>
        </>
      ) : (
        <>
          <HowItWorks />
          <Card title="1. When should it pay?" className="wide">
            <fieldset className="choices two">
              <legend className="sr-only">Trigger</legend>
              {TRIGGERS.map((t) => (
                <label key={t.id} className={`choice big${d.trigger === t.id ? " on" : ""}`}>
                  <input type="radio" name="trigger" value={t.id} checked={d.trigger === t.id} onChange={() => pickTrigger(t.id)} />
                  <span className="choice-title">{t.title}</span>
                  <span className="choice-sub">{t.example}</span>
                  <span className="choice-sub muted">{t.sub}</span>
                </label>
              ))}
            </fieldset>
            <div className="grid-two tight">
              <Field label={d.trigger === "bill" ? "Payment name" : "Job name"} value={d.label} onChange={(v) => set("label", v)}
                hint={d.trigger === "bill" ? "A short name for this payment, up to 31 characters, like an invoice number. The payer uses the same name." : "A short name for the job, up to 31 characters. The agent uses the same name."} />
              <Field label={d.trigger === "bill" ? "Payer (who makes the payment)" : "Agent (who runs the job)"} value={d.party} onChange={(v) => set("party", v)}
                placeholder={account ? `${short(account)} (you)` : "0x…"} hint="Only this account can make the trigger happen. Left empty it is your own wallet, so you can try both sides. Paste another address to give the role to someone else." />
              {d.trigger === "bill" ? (
                <>
                  <Field label="Payee (who gets paid)" value={d.creditor} onChange={(v) => set("creditor", v)} placeholder={`${short(DEMO_CREDITOR)} (a demo account)`}
                    hint="Part of the trigger: a payment to anyone else, or in another token, doesn't count." />
                  <Field label="Payment amount (tUSD)" value={d.billAmount} onChange={(v) => set("billAmount", v)} inputMode="decimal"
                    hint="The payout waits for a payment of at least this much, in tUSD on Ethereum Sepolia." />
                </>
              ) : (
                <fieldset className="choices compact">
                  <legend>Pay when the job…</legend>
                  {(["recovered", "rolledBack", "either"] as JobOutcome[]).map((o) => (
                    <label key={o} className={`choice${d.outcome === o ? " on" : ""}`}>
                      <input type="radio" name="outcome" checked={d.outcome === o} onChange={() => set("outcome", o)} />
                      <span className="choice-title">{OUTCOME_WORDS[o]}</span>
                    </label>
                  ))}
                  <p className="small muted">A completed job pays nothing here. The agent alone decides how its job ends, so lock on a job only if you trust its agent.</p>
                </fieldset>
              )}
            </div>
            {d.trigger === "bill" && <p className="small muted">The payer decides when to pay, so lock on a payment only if you trust that payer to make it for real.</p>}
          </Card>

          <Card title="2. Who is paid, how much, and the take-back deadline" className="wide">
            <div className="grid-two tight">
              <Field label="Recipient (gets the payout)" value={d.beneficiary} onChange={(v) => set("beneficiary", v)} placeholder={account ? `${short(account)} (you)` : "0x…"} hint="Left empty it is your own wallet. Paste another address to pay someone else." />
              <Field label="Payout (tUSD)" value={d.amount} onChange={(v) => set("amount", v)} inputMode="decimal"
                hint={balance === undefined ? (account ? "Reading your tUSD…" : "tUSD is a free test dollar, 6 decimals.") : `You have ${humanAmount(balance, DECIMALS)} tUSD on Base Sepolia.${shortBy > 0n ? ` The lock mints the ${humanAmount(shortBy, DECIMALS)} tUSD you are short first.` : ""}`} />
              <Field label="Take it back after (minutes)" value={d.minutes} onChange={(v) => set("minutes", v)} inputMode="numeric" placeholder={String(Math.max(DEFAULT_MINUTES, minMinutes))}
                hint={`At least ${minMinutes} (the gate's ${fmtDuration(minDelay)} plus ${MARGIN_MINUTES} minutes). Once the proof lands you can no longer take it back.`} />
            </div>
          </Card>

          <Card title="3. Review and lock" className="wide">
            {r ? <p className="plain-sum">Lock <b>{humanAmount(r.amount, DECIMALS)} tUSD</b> for {account && r.beneficiary.toLowerCase() === account.toLowerCase() ? "you" : short(r.beneficiary)}, paid {payoutSentence(r)}{Number.isFinite(minutes) ? `. You can take it back after ${minutes} minutes if nothing happens.` : "."}</p>
              : <p className="muted">{resolved.error}</p>}
            {r && account && <Roles r={r} account={account} lockSigs={(shortBy > 0n ? 1 : 0) + 2} />}
            {!account ? <button className="btn btn-primary" onClick={connect}>Connect a wallet to lock</button> : (
              <TxRunner label="lock the payout"
                plain={r ? { keyLabels: { [r.key.toLowerCase()]: r.label } } : undefined}
                build={({ nowSeconds }) => {
                  const x = resolveDraft(d, account);
                  if (!Number.isFinite(minutes)) throw new InputError("take back after: a whole number of minutes");
                  if (minutes < minMinutes) throw new InputError(`take back after: at least ${minMinutes} minutes`);
                  if (minutes > 5_256_000) throw new InputError("take back after: at most 10 years");
                  return [...(shortBy > 0n ? [prepareMintTestUsdc(account, shortBy, "baseSepolia")] : []), ...prepareCommit(GATE, commitParams(x, account, minutes, nowSeconds))];
                }}
                onDone={() => { if (r && account) { const id = commitmentIdFor(r, account); rememberPayout(account, r, id); setLockedId(id); } token.refresh(); }} />
            )}
            {r && account && (
              <Advanced>
                <KV rows={[
                  ["Payout id", <span className="mono small break" data-testid="commit-id">{commitmentIdFor(r, account)}</span>],
                  [r.trigger === "bill" ? "Obligation id" : "Saga id", <span className="mono small break">{r.key}</span>],
                  ["Origin", <span className="mono small">{r.originContract} on chain {r.originChainId}</span>],
                  ["requiredTopic0", <span className="mono small break">{r.requiredTopic0}</span>],
                ]} />
              </Advanced>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

/** Who plays each role, with the roles the connected wallet fills called out: nothing here is filled in silently. */
function Roles({ r, account, lockSigs }: { r: ReturnType<typeof resolveDraft>; account: Address; lockSigs: number }) {
  const you = (a: Address) => a.toLowerCase() === account.toLowerCase();
  const who = (a: Address) => (you(a) ? "you (your connected wallet)" : short(a));
  const rows: [string, Address][] = [
    ["Locks the money (sponsor)", account],
    r.trigger === "bill" ? ["Makes the payment (payer)", r.party] : ["Runs the job (agent)", r.party],
    ...(r.trigger === "bill" && r.creditor ? [["Gets the payment (payee)", r.creditor] as [string, Address]] : []),
    ["Gets the payout (recipient)", r.beneficiary],
  ];
  const mine = rows.filter(([, a]) => you(a)).length;
  return (
    <div className="roles" role="group" aria-label="Who plays each role">
      <b>Who is who</b>
      <dl>{rows.map(([k, a]) => (<div key={k}><dt>{k}</dt><dd>{who(a)}</dd></div>))}</dl>
      <p className="small muted">
        {mine > 1 ? `Your wallet fills ${mine} of these ${rows.length} roles, so you will sign for each of them in turn. ` : "Your wallet only locks the money. Someone else has to make the trigger happen. "}
        Locking takes {lockSigs} signatures: {lockSigs > 2 ? "mint the free test tUSD you are short, allow the gate to hold it, then lock it" : "allow the gate to hold the tUSD, then lock it"}. Change an address above to hand a role to someone else.
      </p>
    </div>
  );
}
