import { useMemo, useState } from "react";
import type { Hex } from "viem";
import { Pip, StatusPill } from "../../components/art";
import { Card, Field } from "../../components/ui";
import { useApp } from "../../lib/context";
import { useGateData } from "../../lib/data";
import { parseBytes32 } from "../../lib/format";
import { href } from "../../routes";
import { PageHead, Progress } from "../common";
import { CommitmentCard } from "../release/CommitmentCard";
import { rememberedIds } from "../release/shared";
import { payoutRecords } from "./model";
import { PayoutLive } from "./PayoutLive";

/**
 * Every payout that involves the connected account: the ones this browser created (with their whole story and "Make
 * it happen"), and every other one the gate's events show with the account as sponsor or recipient. Proofs are found
 * automatically; a search box opens any payout by its id.
 */
export function MyPayoutsPage() {
  const { account, connect } = useApp();
  const gate = useGateData();
  const [filter, setFilter] = useState<"open" | "all">("open");
  const [q, setQ] = useState("");
  const [opened, setOpened] = useState<Hex>();
  const [qErr, setQErr] = useState<string>();
  const records = payoutRecords(account);
  const indexed = gate.mine(account);
  const recIds = new Set(records.map((r) => r.id.toLowerCase()));
  const others = useMemo(() => {
    const fromLogs = [...indexed].sort((a, b) => (a.block > b.block ? -1 : 1)).map((c) => c.id);
    const extra = rememberedIds(account).filter((id) => !fromLogs.some((x) => x.toLowerCase() === id.toLowerCase()));
    return [...extra, ...fromLogs].filter((id) => !recIds.has(id.toLowerCase()));
  }, [indexed, account, records.length]);
  const open = (id: Hex) => {
    const c = indexed.find((x) => x.id.toLowerCase() === id.toLowerCase());
    return !c || c.state === "funded" || c.state === "proven" || (c.state === "released" && c.delivered === false);
  };
  const shownRecords = filter === "all" ? records : records.filter((r) => open(r.id));
  const shownOthers = filter === "all" ? others : others.filter(open);

  const search = () => {
    setQErr(undefined);
    try { setOpened(parseBytes32(q, "payout id")); } catch (e) { setQErr(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div>
      <PageHead kicker="Payouts" title="My payouts" lede="Payouts you locked, and payouts locked for you. Each shows where it is and the one thing you can do next." />
      <Card title="Open a payout by its id" className="wide">
        <form className="row" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <Field label="Payout id" value={q} onChange={setQ} placeholder="0x… (64 hex characters)" error={qErr} />
          <button className="btn" type="submit">Open</button>
        </form>
        {opened && <CommitmentCard id={opened} />}
      </Card>
      {!account ? (
        <section className="card wide empty-card">
          <p>Connect a wallet to see your payouts.</p>
          <button className="btn btn-primary" onClick={connect}>Connect wallet</button>
        </section>
      ) : (
        <>
          <div className="row between">
            <div className="utabs" role="tablist" aria-label="Which payouts">
              {(["open", "all"] as const).map((t) => (
                <button key={t} role="tab" aria-selected={filter === t} tabIndex={filter === t ? 0 : -1} onClick={() => setFilter(t)} data-t={t}
                  onKeyDown={(e) => { if (["ArrowLeft", "ArrowRight"].includes(e.key)) { const n = t === "open" ? "all" : "open"; setFilter(n); (e.currentTarget.parentElement?.querySelector(`[data-t=${n}]`) as HTMLElement | null)?.focus(); } }}>
                  {t === "open" ? "Needs attention" : "All"}
                </button>
              ))}
            </div>
            {gate.index && !gate.index.complete ? <StatusPill status="unknown">Some events unread</StatusPill> : null}
          </div>
          {!gate.index && !gate.error && <Progress progress={gate.progress} what="Reading the gate's events" />}
          {gate.error && <p className="error">Couldn't read the gate's events: {gate.error}. Payouts made in this browser are still listed.</p>}
          <div className="commitments" role="list">
            {shownRecords.map((r) => <div role="listitem" key={r.id}><PayoutLive rec={r} compact /></div>)}
            {shownOthers.map((id) => <div role="listitem" key={id}><CommitmentCard id={id} indexed={indexed.find((c) => c.id === id)} /></div>)}
          </div>
          {gate.index && shownRecords.length + shownOthers.length === 0 && (
            <section className="card wide empty-card">
              {records.length + others.length > 0 && <Pip pose="alone" size={48} />}
              <p>{records.length + others.length ? "Nothing needs your attention. Calm water." : "No payouts yet."}</p>
              {!(records.length + others.length) && <a className="btn btn-primary" href={href("payouts/new")}>Create a payout</a>}
            </section>
          )}
        </>
      )}
    </div>
  );
}
