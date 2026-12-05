import { useState, type ReactNode } from "react";
import { DEPLOYMENTS, diagnoseWatch, LIMITS, type ComponentReport, type ComponentStatus, type MonitorReport } from "@wrackline/sdk";
import { ExtMark, Icon, Pip, StatusPill, type PipPose } from "../components/art";
import { OverTimeChart } from "../components/Chart";
import { Addr, Badge, Findings, ReadState } from "../components/ui";
import { FAUCETS, MONITOR_INTERVAL_MS } from "../config";
import { deltaOf, noteRead } from "../lib/baseline";
import { useApp } from "../lib/context";
import { useGateData } from "../lib/data";
import { chainOfRole, fmtAmount } from "../lib/format";
import { hourlySeries, stateCounts, type CommitmentState } from "../lib/gateLog";
import { monitorWithRetry, retryOnce } from "../lib/monitor";
import { useAsync } from "../lib/useAsync";
import { href } from "../routes";
import { PageHead, Progress } from "./common";

export { MONITOR_INTERVAL_MS };

const WATCH = DEPLOYMENTS.live.lasna.watch;
const GATE = DEPLOYMENTS.live.baseSepolia.gate;

const ORDER: Record<ComponentStatus, number> = { ok: 0, info: 1, warning: 2, unknown: 3, critical: 4 };
const POSE: Record<ComponentStatus, PipPose> = { ok: "one", info: "one", warning: "curious", unknown: "fog", critical: "sleep" };

const OVERALL_TEXT: Record<MonitorReport["overall"], string> = {
  ok: "Every component read back healthy.",
  info: "Every component is healthy. Some have notes.",
  warning: "At least one component needs attention.",
  unknown: "At least one component couldn't be read. We won't call it healthy.",
  critical: "At least one component is broken or silent. Something will not be delivered.",
};

/**
 * The dashboard. Every number is a chain read through the SDK, or the gate's own events. A read that failed shows as
 * Unverified, never as a number. A delta pill appears only next to a real earlier read in this session.
 */
export function OverviewPage() {
  const { clients } = useApp();
  // One retry after a short pause for reads that fail: the public RPCs rate-limit bursts (lib/monitor.ts).
  const mon = useAsync((signal) => monitorWithRetry(clients, { signal }), [clients], { intervalMs: MONITOR_INTERVAL_MS });
  const watch = useAsync((signal) => retryOnce(() => diagnoseWatch(clients, WATCH, GATE), { signal }), [clients], { intervalMs: MONITOR_INTERVAL_MS });
  const report = mon.data;
  const live = report?.components.find((c) => c.id === "wrackline-live");
  const clr = report?.components.find((c) => c.id === "clearing");
  const ok = (c?: ComponentReport) => !!c && c.status !== "unknown";
  const big = (c: ComponentReport | undefined, k: string) => (ok(c) && c!.metrics[k] !== undefined ? BigInt(String(c!.metrics[k])) : undefined);

  const released = big(live, "released");
  const epochs = big(clr, "epochsCleared");
  const w = watch.data;
  const seen = w ? w.watch.counters.seen : undefined;
  const fuel = w ? w.watch.balance + w.watch.reserves : undefined;
  const monAt = mon.error ? undefined : mon.updatedAt?.getTime();
  const watchAt = watch.error ? undefined : watch.updatedAt?.getTime();
  if (monAt) noteRead({ released, epochs }, monAt);
  if (watchAt) noteRead({ seen, fuel }, watchAt);

  return (
    <div>
      <PageHead kicker="Overview" title="When it happens there, it happens here.">
        <ReadState loading={mon.loading} error={mon.error} updatedAt={mon.updatedAt} onRefresh={() => { mon.refresh(); watch.refresh(); }} />
      </PageHead>

      <div className="grid-top">
        <GetStarted />
        <div className="metrics-grid">
          <Metric label="Payouts released" value={released?.toString()} sub="by the live gate since the redeploy" unverified={!!report && !ok(live)}
            delta={deltaOf("released", released, monAt)} loading={!report && mon.loading} />
          <Metric label="REACT fuel left" value={fuel === undefined ? undefined : fmtAmount(fuel, 18, 4)} unit="REACT"
            sub={w ? (w.watch.debt > 0n ? `owes ${fmtAmount(w.watch.debt, 18, 4)} REACT: hears nothing until repaid` : `about ${w.estimatedEventsRemaining} events left on the live watch`) : "on the live watch"}
            unverified={!w && !!watch.error} tone={w && w.watch.debt > 0n ? "critical" : undefined} loading={!w && watch.loading}
            delta={deltaOf("fuel", fuel, watchAt)} format={(d) => `${d > 0n ? "+" : d < 0n ? "−" : "±"}${fmtAmount(d < 0n ? -d : d, 18, 4)}`} />
          <Metric label="Events seen by the watch" value={seen?.toString()} sub={w ? `${w.watch.counters.requested} callbacks requested` : "on Reactive Lasna"}
            unverified={!w && !!watch.error} delta={deltaOf("seen", seen, watchAt)} loading={!w && watch.loading} />
          <Metric label="Epochs cleared" value={epochs?.toString()} sub={ok(clr) ? `${String(clr!.metrics.epochsFailed)} failed` : "by the clearing engine"}
            unverified={!!report && !ok(clr)} delta={deltaOf("epochs", epochs, monAt)} loading={!report && mon.loading} />
        </div>
      </div>

      <OverTime />

      <div className="grid-two">
        <Watchers report={report} error={mon.error} loading={mon.loading} />
        <CommitmentStates />
      </div>

      <About />
    </div>
  );
}

function Metric(props: { label: string; value?: string; unit?: string; sub: string; unverified?: boolean; loading?: boolean; tone?: "critical"; delta?: { delta: bigint; since: number }; format?: (d: bigint) => string }) {
  const d = props.delta;
  const fmt = props.format ?? ((v: bigint) => `${v > 0n ? "+" : v < 0n ? "−" : "±"}${v < 0n ? -v : v}`);
  const since = d ? new Date(d.since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <section className={`card metric${props.unverified ? " unverified" : ""}`} aria-label={props.label}>
      <div className="metric-head">
        <h3 className="metric-label">{props.label}</h3>
        {props.unverified ? <StatusPill status="unknown" /> : d ? <span className={`delta${d.delta > 0n ? " up" : d.delta < 0n ? " down" : ""}`}>{fmt(d.delta)}</span> : null}
      </div>
      <p className={`num${props.tone ? ` num-${props.tone}` : ""}`}>
        {props.unverified ? "–" : props.value ?? (props.loading ? "…" : "–")}
        {props.unit && !props.unverified && props.value && <small> {props.unit}</small>}
      </p>
      <p className="metric-sub">{props.unverified ? "Couldn't read this. We won't show a number." : d ? `${fmt(d.delta)} since ${since} · ${props.sub}` : props.sub}</p>
    </section>
  );
}

/** "Get started": three steps that tick from real state (signed in, a Base Sepolia balance, a commitment). */
function GetStarted() {
  const { clients, account, auth, connect } = useApp();
  const gate = useGateData();
  const bal = useAsync(() => (account ? clients.baseSepolia.getBalance({ address: account }) : Promise.resolve(undefined)), [clients, account], { intervalMs: 60_000 });
  const hasCommit = !!account && gate.mine(account).some((c) => c.sponsor.toLowerCase() === account.toLowerCase());
  const steps: { done: boolean; title: string; body: ReactNode }[] = [
    {
      done: !!account,
      title: auth.signInWithGitHub ? "Sign in with GitHub" : "Connect a browser wallet",
      body: account ? (auth.github ? `Signed in as @${auth.github}.` : "Wallet connected.")
        : auth.signInWithGitHub ? <>You get your own test wallet. <button className="link" onClick={connect}>Sign in</button></>
        : <>{auth.note}. <button className="link" onClick={connect}>Use a browser wallet</button></>,
    },
    {
      done: !!bal.data && bal.data > 0n,
      title: "Get test ETH (Base Sepolia)",
      body: !account ? "Gas for your transactions, free from a faucet."
        : bal.data === undefined ? (bal.error ? "Couldn't read your balance." : "Reading your balance…")
        : bal.data > 0n ? `You have ${fmtAmount(bal.data, 18, 6)} ETH on Base Sepolia.`
        : <>Your wallet is empty. <a href={FAUCETS.baseSepolia.url} target="_blank" rel="noreferrer">Base Sepolia faucets <ExtMark /></a></>,
    },
    {
      done: hasCommit,
      title: "Lock a payout",
      body: hasCommit ? "You have a commitment on the gate." : <>Commit test USDC against an event on another chain. <a href={href("release/lock")}>Lock a payout</a></>,
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  return (
    <section className="card get-started" aria-labelledby="gs-h">
      <header className="card-head">
        <h2 id="gs-h">Get started</h2>
        <span className="chip">{doneCount} of 3 done</span>
      </header>
      <ol className="gs-steps">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? "done" : ""}>
            <span className="gs-check" aria-hidden="true">{s.done ? <Icon name="check" size={16} /> : i + 1}</span>
            <div>
              <h3>{s.title} <span className="sr-only">{s.done ? "(done)" : "(to do)"}</span></h3>
              <p>{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function OverTime() {
  const gate = useGateData();
  const idx = gate.index;
  const series = idx ? hourlySeries(idx) : undefined;
  const proven = idx?.events.filter((e) => e.kind === "Proven").length ?? 0;
  const releasedN = idx?.events.filter((e) => e.kind === "Wracklined").length ?? 0;
  return (
    <section className="card wide chart-card" aria-labelledby="ot-h">
      <header className="card-head">
        <div>
          <h2 id="ot-h">Proofs and payouts over time</h2>
          <p className="muted small">The live gate's Proven and Wracklined events per hour{idx ? `, from block ${idx.fromBlock} to ${idx.scannedTo}` : ""}.</p>
        </div>
        {idx && !idx.complete && <StatusPill status="unknown">Incomplete</StatusPill>}
      </header>
      {idx ? (
        <>
          <p className="num">{proven + releasedN}<small> events</small></p>
          <p className="metric-sub">{proven} proofs recorded, {releasedN} payouts released{idx.capped ? " (the look-back was capped: older blocks were not read)" : ""}.</p>
          {!idx.complete && idx.missing.length > 0 && <p className="warn small">{idx.missing.length} block windows couldn't be read, so some events may be missing. Refresh to try again.</p>}
          {series && series.unplaced > 0 && <p className="warn small">{series.unplaced} events are not on the chart: their block time couldn't be read.</p>}
          {series && series.buckets.length > 0 ? <OverTimeChart buckets={series.buckets} /> : <p className="muted">No hours to show yet.</p>}
        </>
      ) : gate.error ? (
        <p className="error">Couldn't read the gate's events: {gate.error}</p>
      ) : (
        <Progress progress={gate.progress} what="Reading the gate's events" />
      )}
    </section>
  );
}

function Watchers({ report, error, loading }: { report?: MonitorReport; error?: string; loading: boolean }) {
  const sorted = report ? [...report.components].sort((a, b) => ORDER[b.status] - ORDER[a.status]) : [];
  const answered = report?.components.filter((c) => c.status !== "unknown").length ?? 0;
  return (
    <section className="card watchers" aria-labelledby="w-h">
      <header className="card-head">
        <h2 id="w-h">Watchers</h2>
        {report ? <Badge status={report.overall} /> : error ? <Badge status="unknown" /> : null}
      </header>
      {report ? (
        <>
          <p className="banner" role="status">{OVERALL_TEXT[report.overall]} <span className="muted small">Read {new Date(report.checkedAt).toLocaleTimeString()}: {answered} of {report.components.length} answered. Again in 30 s.</span></p>
          <div className="stations">{sorted.map((c) => <Station key={c.id} c={c} />)}</div>
        </>
      ) : error ? (
        <p className="banner" role="status">Couldn't reach the chains. Nothing is shown as healthy.</p>
      ) : (
        <p className="muted">{loading ? "Reading every component from Sepolia, Base Sepolia and Reactive Lasna…" : ""}</p>
      )}
    </section>
  );
}

export function Station({ c }: { c: ComponentReport }) {
  const left = c.metrics.eventsRemaining;
  return (
    <article className={`station station-${c.status}`} data-testid={`tile-${c.id}`}>
      <header className="station-head">
        <h3>{c.name}</h3>
        <Badge status={c.status} />
      </header>
      <div className="station-body">
        <div>
          <p className="headline">{c.headline}</p>
          {left !== undefined && c.status !== "unknown" && <p className="station-num"><span className="num-sm">{String(left)}</span> <small>events of fuel left</small></p>}
        </div>
        <Pip pose={POSE[c.status]} size={56} />
      </div>
      <Findings findings={c.findings} />
      {c.error && <p className="error small">Read error: {c.error}</p>}
      <p className="addresses small">
        {Object.entries(c.addresses).map(([role, a]) => <span key={role}>{role} <Addr chain={chainOfRole(role)} address={a} /></span>)}
      </p>
    </article>
  );
}

const STATE_LABEL: Record<CommitmentState, string> = { funded: "Funded", proven: "Proven, not yet released", released: "Released", reclaimed: "Reclaimed" };
const STATES: CommitmentState[] = ["funded", "proven", "released", "reclaimed"];

/** Commitment states from the gate's Committed, Proven, Wracklined and Reclaimed events, for everyone or for me. */
function CommitmentStates() {
  const { account } = useApp();
  const gate = useGateData();
  const [tab, setTab] = useState<"all" | "mine">("all");
  const list = tab === "all" ? gate.commitments : gate.mine(account);
  const n = stateCounts(list);
  const total = list.length;
  const tabs = [{ id: "all", label: "All" }, { id: "mine", label: "Mine" }] as const;
  const onKey = (e: React.KeyboardEvent) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const next = tab === "all" ? "mine" : "all";
      setTab(next);
      document.getElementById(`cs-tab-${next}`)?.focus();
    }
  };
  return (
    <section className="card states" aria-labelledby="cs-h">
      <header className="card-head">
        <h2 id="cs-h">Commitment states</h2>
        {gate.index && !gate.index.complete && <StatusPill status="unknown">Incomplete</StatusPill>}
      </header>
      <div className="utabs" role="tablist" aria-label="Whose commitments" onKeyDown={onKey}>
        {tabs.map((t) => (
          <button key={t.id} id={`cs-tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="cs-panel" tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <div id="cs-panel" role="tabpanel" aria-labelledby={`cs-tab-${tab}`}>
        {!gate.index ? (
          gate.error ? <p className="error small">Couldn't read the gate's events.</p> : <Progress progress={gate.progress} what="Reading the gate's events" />
        ) : tab === "mine" && !account ? (
          <p className="muted">Sign in or connect a wallet to see your commitments.</p>
        ) : (
          <>
            <div className="segbar" role="img" aria-label={STATES.map((s) => `${STATE_LABEL[s]} ${n[s]}`).join(", ")}>
              {STATES.map((s) => n[s] > 0 && <span key={s} className={`seg seg-${s}`} style={{ flexGrow: n[s] }} />)}
              {total === 0 && <span className="seg seg-empty" />}
            </div>
            <ul className="stat-tiles">
              {STATES.map((s) => (
                <li key={s} className={`stat stat-${s}`}><span className="stat-label"><i className={`key key-${s}`} aria-hidden="true" /> {STATE_LABEL[s]}</span><span className="stat-num">{n[s]}</span><span className="stat-unit">commitment{n[s] === 1 ? "" : "s"}</span></li>
              ))}
            </ul>
            {total === 0 && <div className="empty"><Pip pose="alone" size={40} /><p className="muted small">{tab === "mine" ? "No commitments of yours yet." : "No commitments on the gate yet."}</p></div>}
          </>
        )}
      </div>
    </section>
  );
}

function About() {
  return (
    <section className="card wide about" aria-labelledby="about-h">
      <header className="card-head"><h2 id="about-h">About this app</h2></header>
      <div className="about-grid">
        <div>
          <h3>Who holds the keys</h3>
          <ul className="plain">
            <li>Wrackline holds no keys and signs nothing on a server. This is a static page: it reads public RPCs and asks your wallet to sign.</li>
            <li>Signed in with GitHub, your wallet is a Privy embedded wallet: Privy manages its key and describes it as self-custodial.</li>
            <li>With a browser wallet nothing changes: your extension holds the key and shows every transaction.</li>
            <li>Every write is simulated in your browser first, and you review it before your wallet sees it.</li>
          </ul>
        </div>
        <div>
          <h3>What this does not guarantee</h3>
          <ol className="limits">{LIMITS.map((l) => <li key={l.id}>{l.text}</li>)}</ol>
        </div>
      </div>
    </section>
  );
}
