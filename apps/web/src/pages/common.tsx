import type { ReactNode } from "react";
import type { IndexProgress } from "../lib/gateLog";

/** A page's two-tone headline: the grey kicker line (the section), then the title. `id="page-title"` labels <main>. */
export function PageHead({ kicker, title, lede, children }: { kicker: string; title: string; lede?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1 id="page-title" className="h1"><span className="g">{kicker}</span> <span className="t">{title}</span></h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {children && <div className="page-tools">{children}</div>}
    </header>
  );
}

export function Progress({ progress, what }: { progress?: IndexProgress; what: string }) {
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <div className="progress" role="status" aria-live="polite">
      <span className="muted small">{what}{progress ? `: ${progress.done} of ${progress.total} block windows` : "…"}</span>
      <span className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
    </div>
  );
}
