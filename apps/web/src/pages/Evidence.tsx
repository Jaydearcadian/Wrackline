import { ExtMark, StatusPill } from "../components/art";
import { TxLink } from "../components/ui";
import { LINKS } from "../config";
import { RUNS } from "../lib/evidence";
import { CHAIN_LABEL } from "../lib/format";
import { PageHead } from "./common";

const USE: Record<string, { status: "ok" | "critical" | "net"; word: string }> = {
  release: { status: "ok", word: "Release" },
  freeze: { status: "critical", word: "Freeze" },
  net: { status: "net", word: "Net" },
};

/** The recorded runs on the current (post-audit) contracts, each leg linked to its explorer. */
export function EvidencePage() {
  return (
    <div>
      <PageHead kicker="Evidence" title="The recorded runs"
        lede={<>Every run below happened on the current contracts on 2026-12-04, and each transaction is on its chain's explorer. The origins are Wrackline's own SettlementDesk and SagaDesk, run by the same operator, not independent parties. The full record, with what the runs do and do not show, is in the docs.</>} />
      <div className="runs">
        {RUNS.map((r) => (
          <article key={r.id} className="card run">
            <header className="card-head">
              <h2 className="run-title">Run {r.id}</h2>
              <StatusPill status={USE[r.use]!.status}>{USE[r.use]!.word}</StatusPill>
            </header>
            <p>{r.title}</p>
            <ol className="legs">
              {r.legs.map((l) => <li key={l.tx}><span className="leg-label">{l.label}</span> <span className="muted small">{CHAIN_LABEL[l.chain]}</span> <TxLink chain={l.chain} hash={l.tx} /></li>)}
            </ol>
          </article>
        ))}
      </div>
      <p className="row wrap">
        <a className="btn" href={LINKS.evidence} target="_blank" rel="noreferrer">Evidence in the docs <ExtMark /></a>
        <a className="btn" href={LINKS.evidenceMd} target="_blank" rel="noreferrer">docs/EVIDENCE.md on GitHub <ExtMark /></a>
      </p>
    </div>
  );
}
