import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ChainKey, ComponentStatus, Finding } from "@wrackline/sdk";
import { addressUrl, short, txUrl } from "../lib/format";
import { Icon, StatusPill } from "./art";

export function Addr({ chain, address, full }: { chain: ChainKey; address: string; full?: boolean }) {
  return (
    <a className="mono" href={addressUrl(chain, address)} target="_blank" rel="noreferrer" title={address}>
      {full ? address : short(address)}
    </a>
  );
}

/**
 * An address in a sentence: short, linked to the explorer (full address in the title and the accessible name), with
 * an icon-only copy button next to it.
 */
export function AddrChip({ chain, address }: { chain: ChainKey; address: string }) {
  return (
    <span className="addr-chip">
      <a className="mono" href={addressUrl(chain, address)} target="_blank" rel="noreferrer" title={`${address}: open in the explorer`}>{short(address)}</a>
      <CopyIconButton text={address} label={`Copy address ${address}`} />
    </span>
  );
}

/** A small copy button with only the icon: says "Copied" to screen readers and in its tooltip. */
export function CopyIconButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState<"" | "ok" | "no">("");
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setDone("ok"); } catch { setDone("no"); }
    clearTimeout(t.current);
    t.current = setTimeout(() => setDone(""), 1600);
  };
  const said = done === "ok" ? "Copied" : done === "no" ? "Copy blocked by the browser" : label;
  return (
    <button type="button" className={`copy-icon${done === "ok" ? " done" : ""}`} onClick={() => void copy()} aria-label={said} title={said}>
      <Icon name={done === "ok" ? "check" : "copy"} size={13} />
    </button>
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

/** A component's status as a pill: shaped dot plus word. Unknown is "Unverified", never OK. */
export function Badge({ status }: { status: ComponentStatus }) {
  return <StatusPill status={status}>{STATUS_TEXT[status]}</StatusPill>;
}

export function Findings({ findings }: { findings: Finding[] }) {
  const shown = findings.filter((f) => f.severity !== "ok");
  if (!shown.length) return <p className="muted small">Nothing to report.</p>;
  return (
    <ul className="findings">
      {shown.map((f, i) => (
        <li key={`${f.code}-${i}`} className={`finding finding-${f.severity}`}>
          <StatusPill status={f.severity} /> <span>{f.message}</span>
          {f.fix && <div className="finding-fix">Fix: {f.fix}</div>}
        </li>
      ))}
    </ul>
  );
}

export function Card({ title, children, actions, className = "", id }: { title: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; id?: string }) {
  return (
    <section className={`card ${className}`} id={id}>
      <header className="card-head">
        <h2>{title}</h2>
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

export function Field(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: ReactNode; type?: string; inputMode?: "text" | "decimal" | "numeric"; error?: string }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const describedBy = [props.hint ? hintId : "", props.error ? errId : ""].filter(Boolean).join(" ") || undefined;
  // The label names the input; hints and errors describe it (aria-describedby), so the name stays short.
  return (
    <div className={`field${props.error ? " invalid" : ""}`}>
      <label className="field-label" htmlFor={id}>{props.label}</label>
      <input
        id={id} type={props.type ?? "text"} value={props.value} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)}
        spellCheck={false} autoComplete="off" inputMode={props.inputMode} aria-describedby={describedBy} aria-invalid={props.error ? true : undefined}
      />
      {props.hint && <span className="field-hint" id={hintId}>{props.hint}</span>}
      {props.error && <span className="field-error" id={errId}>{props.error}</span>}
    </div>
  );
}

export function Select<T extends string>(props: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{props.label}</label>
      <span className="select-wrap">
        <select id={id} value={props.value} onChange={(e) => props.onChange(e.target.value as T)} aria-describedby={props.hint ? `${id}-hint` : undefined}>
          {props.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </span>
      {props.hint && <span className="field-hint" id={`${id}-hint`}>{props.hint}</span>}
    </div>
  );
}

export function ReadState({ loading, error, updatedAt, onRefresh }: { loading: boolean; error?: string; updatedAt?: Date; onRefresh: () => void }) {
  return (
    <div className="readstate">
      <span aria-live="polite">
        {loading ? <span className="muted">Reading…</span> : updatedAt ? <span className="muted">Read {updatedAt.toLocaleTimeString()}</span> : null}
        {error && <span className="error"> Couldn't read: {error.slice(0, 160)}</span>}
      </span>
      <button className="btn btn-sm" onClick={onRefresh} disabled={loading}>Refresh</button>
    </div>
  );
}

export const yes = (b: boolean, t = "yes", f = "no") => <span className={b ? "yes" : "no"}>{b ? t : f}</span>;

/** Copies `text`. Says "Copied" for a moment; without clipboard access it says so instead of pretending. */
export function CopyButton({ text, label = "Copy", className = "" }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState<"" | "ok" | "no">("");
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone("ok");
    } catch {
      setDone("no");
    }
    clearTimeout(t.current);
    t.current = setTimeout(() => setDone(""), 1600);
  };
  return (
    <button type="button" className={`btn btn-sm copy-btn ${className}`} onClick={() => void copy()} aria-label={done === "ok" ? "Copied" : label}>
      <Icon name="copy" size={15} /> <span aria-live="polite">{done === "ok" ? "Copied" : done === "no" ? "Copy blocked" : label}</span>
    </button>
  );
}

/** A disclosure for developer details: closed by default, keyboard native (<details>). */
export function Advanced({ title = "Developer details", children }: { title?: string; children: ReactNode }) {
  return (
    <details className="advanced">
      <summary>{title}</summary>
      <div className="advanced-body">{children}</div>
    </details>
  );
}

/** A code card in the style of a terminal snippet: line numbers, a copy button. Text only, never HTML. */
export function CodeCard({ title, code, lang = "ts" }: { title: string; code: string; lang?: string }) {
  const lines = code.replace(/\n$/, "").split("\n");
  const id = useId();
  return (
    <figure className="code-card" aria-labelledby={`${id}-t`}>
      <div className="code-bar">
        <span id={`${id}-t`}>{title}</span>
        <span className="code-lang">{lang}</span>
        <CopyButton text={code} label="Copy" />
      </div>
      <pre tabIndex={0} aria-label={`${title}, code`}>
        <code>
          {lines.map((l, i) => (
            <span className="code-line" key={i}><span className="ln" aria-hidden="true">{i + 1}</span>{l || " "}{"\n"}</span>
          ))}
        </code>
      </pre>
    </figure>
  );
}
