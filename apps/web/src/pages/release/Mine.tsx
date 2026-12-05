import { useMemo, useState } from "react";
import type { Hex } from "viem";
import { Pip, StatusPill } from "../../components/art";
import { useApp } from "../../lib/context";
import { useGateData } from "../../lib/data";
import { href } from "../../routes";
import { PageHead, Progress } from "../common";
import { CommitmentCard } from "./CommitmentCard";
import { rememberedIds } from "./shared";

/**
 * The signed-in account's commitments: every Committed event on the gate with the account as sponsor or beneficiary,
 * plus the ids this browser committed (so they show even while the log walk runs). Each card reads its live state from
 * the gate and offers the next action.
 */
export function MinePage() {
  const { account, connect } = useApp();
  const gate = useGateData();
  const [filter, setFilter] = useState<"open" | "all">("open");
  const indexed = gate.mine(account);
  const ids = useMemo(() => {
    const fromLogs = indexed.map((c) => c.id.toLowerCase() as Hex);
    const extra = rememberedIds(account).filter((id) => !fromLogs.includes(id.toLowerCase() as Hex));
    return [...extra, ...[...indexed].sort((a, b) => (a.block > b.block ? -1 : 1)).map((c) => c.id)];
  }, [indexed, account]);
  const shown = filter === "all" ? ids : ids.filter((id) => {
    const c = indexed.find((x) => x.id === id);
    return !c || c.state === "funded" || c.state === "proven" || (c.state === "released" && c.delivered === false);
  });

  return (
    <div>
      <PageHead kicker="Release" title="My commitments" lede="Payouts you locked, and payouts locked for you. Each one shows where it is and what you can do next." />
      {!account ? (
        <section className="card wide empty-card">
          <p>Sign in or connect a wallet to see your commitments.</p>
          <button className="btn btn-primary" onClick={connect}>Sign in</button>
        </section>
      ) : (
        <>
          <div className="row between">
            <div className="utabs" role="tablist" aria-label="Which commitments">
              {(["open", "all"] as const).map((t) => (
                <button key={t} role="tab" aria-selected={filter === t} tabIndex={filter === t ? 0 : -1} onClick={() => setFilter(t)}
                  onKeyDown={(e) => { if (["ArrowLeft", "ArrowRight"].includes(e.key)) { const n = t === "open" ? "all" : "open"; setFilter(n); (e.currentTarget.parentElement?.querySelector(`[data-t=${n}]`) as HTMLElement | null)?.focus(); } }}
                  data-t={t}>{t === "open" ? "Needs attention" : "All"}</button>
              ))}
            </div>
            {gate.index && !gate.index.complete ? <StatusPill status="unknown">Log walk incomplete</StatusPill> : gate.index ? <span className="chip">From the gate's events up to block {String(gate.index.scannedTo)}</span> : null}
          </div>
          {!gate.index && !gate.error && <Progress progress={gate.progress} what="Reading the gate's events" />}
          {gate.error && <p className="error">Couldn't read the gate's events: {gate.error}. Commitments made in this browser are still listed.</p>}
          {gate.index && !gate.index.complete && <p className="warn small">Some block windows couldn't be read, so a commitment may be missing here. Find it by id on <a href={href("release/find")}>Find a proof</a>.</p>}
          <div className="commitments" role="list">
            {shown.map((id) => <div role="listitem" key={id}><CommitmentCard id={id} indexed={indexed.find((c) => c.id === id)} /></div>)}
          </div>
          {gate.index && shown.length === 0 && (
            <section className="card wide empty-card">
              {ids.length > 0 && <Pip pose="alone" size={48} />}
              <p>{ids.length ? "Nothing needs your attention. Calm water." : "No commitments yet."}</p>
              {!ids.length && <a className="btn btn-primary" href={href("release/lock")}>Lock a payout</a>}
            </section>
          )}
        </>
      )}
    </div>
  );
}
