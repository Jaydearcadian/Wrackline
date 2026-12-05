import { useMemo, useState } from "react";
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
  { id: "bill", title: "When a bill is settled", sub: "SettlementDesk on Ethereum Sepolia", example: "Example: pay a courier 1 tUSD as soon as the client settles invoice 'inv-17'." },
  { id: "job", title: "When a job ends", sub: "SagaDesk on Base Sepolia", example: "Example: pay an insurer only if an agent's job has to be recovered." },
];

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
        lede="Lock tUSD for someone on Base Sepolia. It pays out by itself when something happens on another chain, carried by Reactive Network with no bot to run. If it never happens, you take it back after the time you choose." />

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
              <Field label={d.trigger === "bill" ? "Bill name" : "Job name"} value={d.label} onChange={(v) => set("label", v)}
                hint="A short name, up to 31 characters. The debtor or agent uses the same name." />
              <Field label={d.trigger === "bill" ? "Debtor (who settles the bill)" : "Agent (who runs the job)"} value={d.party} onChange={(v) => set("party", v)}
                placeholder={account ? `${short(account)} (you)` : "0x…"} hint="Only this account can make it happen. Leave empty for you, so you can try both sides." />
              {d.trigger === "bill" ? (
                <>
                  <Field label="Creditor (who the debtor pays)" value={d.creditor} onChange={(v) => set("creditor", v)} placeholder={`${short(DEMO_CREDITOR)} (a demo account)`}
                    hint="Part of the bill: a settlement to anyone else, or in another token, doesn't count." />
                  <Field label="Bill amount (tUSD)" value={d.billAmount} onChange={(v) => set("billAmount", v)} inputMode="decimal"
                    hint="The payout waits for a settlement of at least this much, in tUSD on Ethereum Sepolia." />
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
            {d.trigger === "bill" && <p className="small muted">The debtor decides when to settle, so lock on a bill only if you trust that debtor to settle it for real.</p>}
          </Card>

          <Card title="2. Who gets it, how much, until when" className="wide">
            <div className="grid-two tight">
              <Field label="Recipient" value={d.beneficiary} onChange={(v) => set("beneficiary", v)} placeholder={account ? `${short(account)} (you)` : "0x…"} hint="Leave empty to pay yourself." />
              <Field label="Payout (tUSD)" value={d.amount} onChange={(v) => set("amount", v)} inputMode="decimal"
                hint={balance === undefined ? (account ? "Reading your tUSD…" : "tUSD is a free test dollar, 6 decimals.") : `You have ${humanAmount(balance, DECIMALS)} tUSD on Base Sepolia.${shortBy > 0n ? ` The lock mints the ${humanAmount(shortBy, DECIMALS)} tUSD you are short first.` : ""}`} />
              <Field label="Take it back after (minutes)" value={d.minutes} onChange={(v) => set("minutes", v)} inputMode="numeric" placeholder={String(Math.max(DEFAULT_MINUTES, minMinutes))}
                hint={`At least ${minMinutes} (the gate's ${fmtDuration(minDelay)} plus ${MARGIN_MINUTES} minutes). Once the proof lands you can no longer take it back.`} />
            </div>
          </Card>

          <Card title="3. Review and lock" className="wide">
            {r ? <p className="plain-sum">Lock <b>{humanAmount(r.amount, DECIMALS)} tUSD</b> for {account && r.beneficiary.toLowerCase() === account.toLowerCase() ? "you" : short(r.beneficiary)}, paid {payoutSentence(r)}{Number.isFinite(minutes) ? `. You can take it back after ${minutes} minutes if nothing happens.` : "."}</p>
              : <p className="muted">{resolved.error}</p>}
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
