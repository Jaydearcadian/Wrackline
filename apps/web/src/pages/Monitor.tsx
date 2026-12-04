import { useState } from "react";
import { monitorAll, type ComponentReport, type MonitorReport } from "@wrackline/sdk";
import { Addr, Badge, Findings, ReadState } from "../components/ui";
import { useApp } from "../lib/context";
import { chainOfRole } from "../lib/format";
import { useAsync } from "../lib/useAsync";

export const MONITOR_INTERVAL_MS = 30_000;

const OVERALL_TEXT: Record<MonitorReport["overall"], string> = {
  ok: "Every component read back healthy.",
  info: "Every component is healthy. Some have notes.",
  warning: "At least one component needs attention.",
  unknown: "At least one component could not be read. Unread is not healthy: check it.",
  critical: "At least one component is broken or silent. Something will not be delivered.",
};

/**
 * The monitoring board. Every reactive contract here can go silent with no error (an indebted watch receives nothing,
 * docs/EVIDENCE.md Run E), and nothing on-chain announces it, so this page looks for it: each component is read
 * directly from the chains every 30 seconds. A component whose reads fail shows as Unverified, never as OK.
 */
export function MonitorPage() {
  const { clients } = useApp();
  const [auto, setAuto] = useState(true);
  const r = useAsync(() => monitorAll(clients), [clients], { intervalMs: auto ? MONITOR_INTERVAL_MS : undefined });
  const report = r.data;

  return (
    <div>
      <div className="page-head">
        <h2>Monitoring board</h2>
        <div className="row">
          <label className="small">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> refresh every 30 s
          </label>
          <ReadState loading={r.loading} error={r.error} updatedAt={r.updatedAt} onRefresh={r.refresh} />
        </div>
      </div>
      {report ? (
        <>
          <div className={`banner banner-${report.overall}`} role="status">
            <Badge status={report.overall} /> {OVERALL_TEXT[report.overall]}
            <span className="muted small"> Checked {new Date(report.checkedAt).toLocaleTimeString()} · {report.network}</span>
          </div>
          <div className="tiles">
            {report.components.map((c) => <Tile key={c.id} c={c} />)}
          </div>
        </>
      ) : r.error ? (
        <div className="banner banner-unknown" role="status"><Badge status="unknown" /> The board could not read the chains. Nothing is known to be healthy.</div>
      ) : (
        <p className="muted">Reading every component from Sepolia, Base Sepolia and Reactive Lasna…</p>
      )}
    </div>
  );
}

export function Tile({ c }: { c: ComponentReport }) {
  return (
    <article className={`tile tile-${c.status}`} data-testid={`tile-${c.id}`}>
      <header className="tile-head">
        <h3>{c.name}</h3>
        <Badge status={c.status} />
      </header>
      <p className="headline">{c.headline}</p>
      {Object.keys(c.metrics).length > 0 && (
        <dl className="metrics">
          {Object.entries(c.metrics).map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd className="mono">{String(v)}</dd></div>
          ))}
        </dl>
      )}
      <Findings findings={c.findings} />
      {c.error && <p className="error small">Read error: {c.error}</p>}
      <div className="addresses small">
        {Object.entries(c.addresses).map(([role, a]) => (
          <span key={role}>{role} <Addr chain={chainOfRole(role)} address={a} /></span>
        ))}
      </div>
    </article>
  );
}
