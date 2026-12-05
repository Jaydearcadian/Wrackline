import { useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { CHAIN_BY_ID, commitmentIdOf, diagnoseWatch, prepareCommit, prepareDepositToGate, type CommitParams, type WatchOriginInfo } from "@wrackline/sdk";
import { ReactiveFunding } from "../../components/Funding";
import { TxRunner } from "../../components/TxRunner";
import { Advanced, Badge, Card, Field, Findings, KV, Select } from "../../components/ui";
import { useApp } from "../../lib/context";
import { useGateData } from "../../lib/data";
import { fmtAmount, fmtDuration, InputError, parseAddress, parseAmount, parseNativeAmount, parseUint, short } from "../../lib/format";
import { prepareMintTestUsdc } from "../../lib/harness";
import { readToken } from "../../lib/token";
import { useAsync } from "../../lib/useAsync";
import { href } from "../../routes";
import { PageHead } from "../common";
import { StepExtras } from "./details";
import { Stepper } from "./Stepper";
import { GATE, keyFor, MAX_GATE_TOP_UP, OUTCOMES, outcomeFor, rememberId, TOKEN, WATCH, type OutcomeKey } from "./shared";
import { commitSnippet } from "./snippets";

type Source = "settlement" | "saga";
/** Extra minutes on top of the gate's minimum reclaim delay: inclusion takes a few seconds, and clocks drift. */
export const RECLAIM_MARGIN_MINUTES = 5;

/** Pick the watched origin for a source: a settlement is kind 1; a saga is kind 2 or 3 (one desk, two outcomes). */
export function originFor(origins: WatchOriginInfo[], source: Source): WatchOriginInfo | undefined {
  return origins.find((o) => (source === "settlement" ? o.kind === 1 : o.kind === 2 || o.kind === 3));
}

/** The minimum reclaim time in minutes the form offers: the gate's delay rounded up, plus the margin. */
export const minReclaimMinutes = (minDelaySeconds: bigint) => Math.ceil(Number(minDelaySeconds) / 60) + RECLAIM_MARGIN_MINUTES;

export interface LockForm {
  source: Source; keyMode: "label" | "raw"; key: string; party: string; toMe: boolean; beneficiary: string; amount: string; outcome: OutcomeKey; minutes: string;
}

/** Build the commit parameters from the form. Throws InputError with a sentence for the first problem. */
export function lockParams(f: LockForm, ctx: { origins: WatchOriginInfo[]; account?: Address; minDelay: bigint; decimals: number; nowSeconds: number }): CommitParams {
  const o = originFor(ctx.origins, f.source);
  if (!o) throw new InputError("what to watch: the watch reports no such origin right now");
  if (!ctx.account) throw new InputError("Connect a wallet first: the commitment id is bound to the account that commits.");
  if (f.keyMode === "raw" && !/^0x/i.test(f.key.trim())) throw new InputError("key: paste 0x followed by 64 hex characters");
  const minMinutes = minReclaimMinutes(ctx.minDelay);
  const mins = f.minutes.trim() ? Number(parseUint(f.minutes, "reclaim time")) : minMinutes;
  if (mins > 5_256_000) throw new InputError("reclaim time: at most 10 years (5256000 minutes)");
  if (BigInt(mins * 60) < ctx.minDelay) throw new InputError(`reclaim time: at least ${fmtDuration(ctx.minDelay)} (the gate's minimum)`);
  return {
    originChainId: o.chainId, originContract: o.emitter, key: keyFor(o, f.key, f.keyMode === "label" ? (f.party.trim() ? parseAddress(f.party, "who settles it") : ctx.account) : undefined), sponsor: ctx.account,
    requiredTopic0: outcomeFor(o, f.source === "settlement" ? "any" : f.outcome),
    beneficiary: f.toMe ? ctx.account : parseAddress(f.beneficiary, "beneficiary"),
    token: TOKEN, amount: parseAmount(f.amount, ctx.decimals),
    minOriginAmount: 0n,
    // Relative to the review time, so rebuilding the same inputs to check the review is still current is identical.
    reclaimAfter: BigInt(ctx.nowSeconds + mins * 60),
  };
}

export function LockPage() {
  const { clients, account } = useApp();
  const gateData = useGateData();
  const diag = useAsync(() => diagnoseWatch(clients, WATCH, GATE), [clients]);
  const token = useAsync(() => readToken(clients, TOKEN, account), [clients, account]);
  const d = diag.data;
  const origins = d?.watch.origins ?? [];
  const minDelay = d?.gate?.minReclaimDelaySeconds ?? 600n;
  const dec = token.data?.decimals ?? 6;
  const sym = token.data?.symbol ?? "tUSDC";

  const [f, setF] = useState<LockForm>({ source: "settlement", keyMode: "label", key: "", party: "", toMe: true, beneficiary: "", amount: "1", outcome: "any", minutes: "" });
  const set = <K extends keyof LockForm>(k: K, v: LockForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const [mint, setMint] = useState("100");
  const [locked, setLocked] = useState<Hex>();

  const origin = originFor(origins, f.source);
  // The id shown before committing: sponsor-bound, so it needs the account.
  const preview = useMemo(() => {
    if (!origin) return { error: "Reading the watch's origins…" };
    if (!f.key.trim()) return { error: "Enter a label or a key to see the id." };
    if (!account) return { error: "Connect a wallet to see your commitment id: it includes your address." };
    try {
      const party = f.keyMode === "label" ? (f.party.trim() ? parseAddress(f.party, "who settles it") : account) : undefined;
      const key = keyFor(origin, f.key, party);
      const topic0 = outcomeFor(origin, f.source === "settlement" ? "any" : f.outcome);
      return { key, topic0, id: commitmentIdOf(origin.chainId, origin.emitter, key, account, topic0) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [origin, f.key, f.keyMode, f.party, f.source, f.outcome, account]);

  const minMinutes = minReclaimMinutes(minDelay);
  const balance = token.data?.balance;
  const short_ = (() => { try { const a = parseAmount(f.amount, dec); return balance !== undefined && a > balance ? a - balance : 0n; } catch { return 0n; } })();

  return (
    <div>
      <PageHead kicker="Release" title="Lock a payout"
        lede="Lock tUSD (TestUSD) on Base Sepolia against an event on another chain. When the event happens, Reactive Network proves it on the gate and anyone can release the payout. If it never happens, you take it back after the reclaim time." />
      <Stepper stage="lock" />

      <div className="grid-two">
        <Card title="1. What to watch" className="form-card">
          <fieldset className="choices">
            <legend className="sr-only">Origin event</legend>
            {(["settlement", "saga"] as const).map((s) => {
              const o = originFor(origins, s);
              const chain = o ? CHAIN_BY_ID[Number(o.chainId)]?.chain.name : undefined;
              return (
                <label key={s} className={`choice${f.source === s ? " on" : ""}`}>
                  <input type="radio" name="source" value={s} checked={f.source === s} onChange={() => set("source", s)} />
                  <span className="choice-title">{s === "settlement" ? "A settlement" : "A saga"}</span>
                  <span className="choice-sub">{s === "settlement" ? "SettlementExecuted on Ethereum Sepolia" : "SagaRecovered or SagaRolledBack on Base Sepolia"}{o ? ` · ${short(o.emitter)}${chain ? "" : ""}` : d ? " · not watched right now" : ""}</span>
                </label>
              );
            })}
          </fieldset>
          {f.source === "saga" && (
            <Select label="Only if…" value={f.outcome} onChange={(v) => set("outcome", v)}
              options={(Object.keys(OUTCOMES) as OutcomeKey[]).map((k) => ({ value: k, label: OUTCOMES[k].label }))}
              hint="Part of the commitment id. A saga ends either recovered or rolled back, with the same key: choose which one pays." />
          )}
          <div className="seg-toggle" role="radiogroup" aria-label="How to give the key">
            <label className={f.keyMode === "label" ? "on" : ""}><input type="radio" name="keymode" checked={f.keyMode === "label"} onChange={() => set("keyMode", "label")} /> A label</label>
            <label className={f.keyMode === "raw" ? "on" : ""}><input type="radio" name="keymode" checked={f.keyMode === "raw"} onChange={() => set("keyMode", "raw")} /> Paste a key</label>
          </div>
          <Field label={f.keyMode === "label" ? "Label" : "Key (bytes32)"} value={f.key} onChange={(v) => set("key", v)}
            placeholder={f.keyMode === "label" ? "for example run-42" : "0x…"}
            hint={f.keyMode === "label" ? `At most 31 characters. The key is derived the way the ${f.source === "settlement" ? "SettlementDesk" : "SagaDesk"} derives it, from this label and who settles it.` : "The origin event's topic1."} />
          {f.keyMode === "label" && <Field label={f.source === "settlement" ? "Who settles it (the debtor)" : "Who runs the saga (the agent)"} value={f.party} onChange={(v) => set("party", v)} placeholder={account ?? "0x…"} hint="Only this address can produce the event. Default: you." />}
          {origin && f.key.trim() && "key" in preview && <p className="small muted">Key: <span className="mono break">{preview.key}</span></p>}
        </Card>

        <Card title="2. Who gets it, how much, until when" className="form-card">
          <div className="seg-toggle" role="radiogroup" aria-label="Beneficiary">
            <label className={f.toMe ? "on" : ""}><input type="radio" name="ben" checked={f.toMe} onChange={() => set("toMe", true)} /> Me</label>
            <label className={!f.toMe ? "on" : ""}><input type="radio" name="ben" checked={!f.toMe} onChange={() => set("toMe", false)} /> Someone else</label>
          </div>
          {!f.toMe && <Field label="Beneficiary address" value={f.beneficiary} onChange={(v) => set("beneficiary", v)} placeholder="0x…" />}
          <Field label={`Amount (${sym})`} value={f.amount} onChange={(v) => set("amount", v)} inputMode="decimal"
            hint={balance === undefined ? (account ? "Reading your balance…" : "Test USDC, 6 decimals. Worthless testnet tokens.") : `You have ${fmtAmount(balance, dec)} ${sym}.${short_ > 0n ? ` Mint at least ${fmtAmount(short_, dec)} more first.` : ""}`} />
          <Field label="Reclaim after (minutes from now)" value={f.minutes} onChange={(v) => set("minutes", v)} placeholder={String(minMinutes)} inputMode="numeric"
            hint={`At least ${fmtDuration(minDelay)} (the gate's minimum) plus ${RECLAIM_MARGIN_MINUTES} minutes' margin. Leave time for delivery: once a proof lands, you can no longer reclaim.`} />
          <Advanced title="Mint tUSD">
            <p className="small muted">The test token lets anyone mint. The app mints only to your own address, at most 1,000,000 per mint.</p>
            <Field label={`Mint ${sym} to yourself`} value={mint} onChange={setMint} inputMode="decimal" />
            <TxRunner label={`mint ${sym}`} build={() => {
              if (!account) throw new InputError("Connect a wallet first.");
              return [prepareMintTestUsdc(account, parseAmount(mint, dec))];
            }} onDone={token.refresh} />
          </Advanced>
        </Card>
      </div>

      <Card title="3. Check and lock" className="wide">
        <KV rows={[
          ["Commitment id", "id" in preview ? <span className="mono small break" data-testid="commit-id">{preview.id}</span> : <span className="muted">{preview.error}</span>],
          ["Bound to", account ? <span className="mono">{short(account)} (you, the sponsor)</span> : <span className="muted">your address, once signed in</span>],
          ["Released by", f.source === "settlement" ? "the settlement with this key" : OUTCOMES[f.outcome].label.toLowerCase()],
        ]} />
        <p className="small muted">Commit before the event: a proof recorded before this commit can never release it.</p>
        <TxRunner label="lock the payout (approve, then commit)"
          plain={{ keyLabels: "key" in preview && f.keyMode === "label" && preview.key ? { [preview.key.toLowerCase()]: f.key.trim() } : undefined }}
          build={({ nowSeconds }) => prepareCommit(GATE, lockParams(f, { origins, account, minDelay, decimals: dec, nowSeconds }))}
          details={() => {
            let p: CommitParams | undefined;
            try { p = lockParams(f, { origins, account, minDelay, decimals: dec, nowSeconds: Math.floor(Date.now() / 1000) }); } catch { p = undefined; }
            return <StepExtras snippet={p ? commitSnippet(GATE, p) : undefined} rows={"id" in preview ? [["Commitment id", <span className="mono small break">{preview.id}</span>], ["requiredTopic0", <span className="mono small break">{preview.topic0}</span>], ["Origin", <span className="mono small">{origin?.emitter} on chain {String(origin?.chainId)}</span>]] : []} />;
          }}
          onDone={() => { if (account && "id" in preview && preview.id) { rememberId(account, preview.id); setLocked(preview.id); } token.refresh(); gateData.refresh(); }} />
        {locked && (
          <p className="yes" role="status">Locked. Now the origin event has to happen. <a href={href("release/mine")}>Follow it in My commitments</a>.</p>
        )}
      </Card>

      <details className="card wide advanced-card">
        <summary><h2 className="inline-h">Keep the watch running</h2> {d && <Badge status={d.severity} />}</summary>
        {d ? (
          <div className="grid-two">
            <div>
              <KV rows={[
                ["Events seen / callbacks requested", `${d.watch.counters.seen} / ${d.watch.counters.requested}`],
                ["Payouts released (gate)", String(d.gate?.releasedCount ?? 0n)],
                ["Minimum reclaim delay", d.gate ? fmtDuration(d.gate.minReclaimDelaySeconds) : "?"],
              ]} />
              <Findings findings={d.findings} />
              <GateTopUp />
            </div>
            <ReactiveFunding health={{ address: d.watch.watch, hasCode: d.watch.hasCode, balance: d.watch.balance, reserves: d.watch.reserves, debt: d.watch.debt, estimatedEventsRemaining: d.estimatedEventsRemaining }} role="watch" onDone={diag.refresh} />
          </div>
        ) : <p className="muted">{diag.error ? "Couldn't read the watch. We won't call it healthy." : "Reading…"}</p>}
      </details>
    </div>
  );
}

function GateTopUp() {
  const [eth, setEth] = useState("0.001");
  return (
    <div>
      <Field label="Fund the gate's callbacks (ETH on Base Sepolia)" value={eth} onChange={setEth} inputMode="decimal" hint="A gate that owes the callback proxy receives no proofs, with no error." />
      <TxRunner label="fund the gate" build={() => [prepareDepositToGate(GATE, parseNativeAmount(eth, "ETH", MAX_GATE_TOP_UP))]} />
    </div>
  );
}
