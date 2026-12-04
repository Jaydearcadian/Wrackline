import { useId, type ReactNode } from "react";
import type { ChainKey, ComponentStatus, Finding } from "@wrackline/sdk";
import { addressUrl, short, txUrl } from "../lib/format";

export function Addr({ chain, address, full }: { chain: ChainKey; address: string; full?: boolean }) {
  return (
    <a className="mono" href={addressUrl(chain, address)} target="_blank" rel="noreferrer" title={address}>
      {full ? address : short(address)}
    </a>
  );
}

export function TxLink({ chain, hash }: { chain: ChainKey; hash: string }) {
  return (
    <a className="mono" href={txUrl(chain, hash)} target="_blank" rel="noreferrer" title={hash}>
      {short(hash)}
    </a>
  );
}

const STATUS_TEXT: Record<ComponentStatus, string> = { ok: "OK", info: "OK (note)", warning: "Warning", unknown: "Unverified", critical: "Critical" };

export function Badge({ status }: { status: ComponentStatus }) {
  return <span className={`badge badge-${status}`}>{STATUS_TEXT[status]}</span>;
}

export function Findings({ findings }: { findings: Finding[] }) {
  const shown = findings.filter((f) => f.severity !== "ok");
  if (!shown.length) return <p className="muted">No findings.</p>;
  return (
    <ul className="findings">
      {shown.map((f, i) => (
        <li key={`${f.code}-${i}`} className={`finding finding-${f.severity}`}>
          <span className="finding-sev">{f.severity}</span> {f.message}
          {f.fix && <div className="finding-fix">Fix: {f.fix}</div>}
        </li>
      ))}
    </ul>
  );
}

export function Card({ title, children, actions }: { title: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      <header className="card-head">
        <h3>{title}</h3>
        {actions}
      </header>
      {children}
    </section>
  );
}

export function KV({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="kv">
      {rows.map(([k, v], i) => (
        <div key={i} className="kv-row">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Field(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; type?: string; inputMode?: "text" | "decimal" | "numeric" }) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <label className="field">
      <span className="field-label">{props.label}</span>
      <input
        type={props.type ?? "text"} value={props.value} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)}
        spellCheck={false} autoComplete="off" inputMode={props.inputMode} aria-describedby={props.hint ? hintId : undefined}
      />
      {props.hint && <span className="field-hint" id={hintId}>{props.hint}</span>}
    </label>
  );
}

export function ReadState({ loading, error, updatedAt, onRefresh }: { loading: boolean; error?: string; updatedAt?: Date; onRefresh: () => void }) {
  return (
    <div className="readstate">
      <span aria-live="polite">
        {loading ? <span className="muted">Reading…</span> : updatedAt ? <span className="muted">Read {updatedAt.toLocaleTimeString()}</span> : null}
        {error && <span className="error"> Could not read: {error.slice(0, 160)}</span>}
      </span>
      <button className="link" onClick={onRefresh} disabled={loading}>
        Refresh
      </button>
    </div>
  );
}

export const yes = (b: boolean, t = "yes", f = "no") => <span className={b ? "yes" : "no"}>{b ? t : f}</span>;
