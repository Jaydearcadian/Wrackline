import { useEffect, useId, useRef, useState } from "react";
import type { HourBucket } from "../lib/gateLog";

const H = 230, PAD_L = 30, PAD_R = 10, PAD_T = 14, PAD_B = 30;
const FALLBACK_W = 720;

/** The viewer's own time zone, as the browser abbreviates it ("UTC", "GMT+1", "PST"). */
export function zoneName(atSeconds: number, locale?: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { timeZoneName: "short" }).formatToParts(new Date(atSeconds * 1000)).find((p) => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}
export const hourLabel = (s: number, locale?: string) => new Date(s * 1000).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
export const dayLabel = (s: number, locale?: string) => new Date(s * 1000).toLocaleDateString(locale, { month: "short", day: "numeric" });
/** "Dec 4, 17:00 to 18:00 UTC": one bucket, in the viewer's local time with the zone. */
export const bucketLabel = (s: number, locale?: string) => `${dayLabel(s, locale)}, ${hourLabel(s, locale)} to ${hourLabel(s + 3600, locale)} ${zoneName(s, locale)}`.trim();

/** The plot's width in CSS pixels, so the SVG is drawn 1:1 (no stretched text or bars). jsdom has no ResizeObserver. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(FALLBACK_W);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => { const cw = Math.round(e!.contentRect.width); if (cw > 0) setW(cw); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * Proven and Wracklined events per hour, as columns: two bars per hour (Proven blue, Released green), so an hour with
 * events reads as that hour and nothing is drawn between hours (a line would suggest values in between). Hover or the
 * arrow keys select an hour: a dashed guide, a tooltip that flips to the left in the right part of the plot so it never
 * leaves the card, and the hour in a white pill on the axis. Times are the viewer's local time, and the zone is named.
 * The same numbers are in a table under the chart.
 */
export function OverTimeChart({ buckets }: { buckets: HourBucket[] }) {
  const id = useId();
  const [hover, setHover] = useState<number>();
  const [plotRef, W] = useWidth<HTMLDivElement>();
  const n = buckets.length;
  const max = Math.max(1, ...buckets.map((b) => Math.max(b.proven, b.released)));
  const plotW = Math.max(1, W - PAD_L - PAD_R);
  const slot = n ? plotW / n : plotW;
  const cx = (i: number) => PAD_L + slot * (i + 0.5);
  const y = (v: number) => PAD_T + (H - PAD_T - PAD_B) * (1 - v / max);
  const bw = Math.max(2, Math.min(14, slot * 0.3));
  const ticks = [0, max / 2, max].filter((v, i, a) => Number.isInteger(v) && a.indexOf(v) === i);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 76))));
  const zone = n ? zoneName(buckets[0]!.start) : "";

  const onMove = (e: React.PointerEvent) => {
    const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    if (!box.width || !n) return;
    const px = ((e.clientX - box.left) / box.width) * W;
    setHover(Math.min(n - 1, Math.max(0, Math.floor((px - PAD_L) / slot))));
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!n) return;
    const cur = hover ?? n - 1;
    if (e.key === "ArrowRight") { e.preventDefault(); setHover(Math.min(n - 1, cur + 1)); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); setHover(Math.max(0, cur - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setHover(0); }
    else if (e.key === "End") { e.preventDefault(); setHover(n - 1); }
    else if (e.key === "Escape") setHover(undefined);
  };
  const hb = hover === undefined ? undefined : buckets[hover];
  const hx = hover === undefined ? 0 : cx(hover);
  // Right of the guide in the left 55% of the plot, left of it beyond: the tooltip stays inside the plot.
  const tipStyle = hx > W * 0.55 ? { right: `${Math.max(4, W - hx + 10)}px` } : { left: `${hx + 10}px` };
  const pillLeft = Math.min(W - 34, Math.max(34, hx));

  return (
    <div className="chart">
      <div className="chart-plot" ref={plotRef}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" tabIndex={0}
          aria-label={`Proven and released events per hour, ${n} hours, times in ${zone || "your time zone"}. Use the arrow keys to read each hour.`} aria-describedby={`${id}-live`}
          onPointerMove={onMove} onPointerLeave={() => setHover(undefined)} onKeyDown={onKey} onBlur={() => setHover(undefined)}>
          {ticks.map((t) => (
            <g key={t} className="grid">
              <line x1={PAD_L} x2={W - PAD_R} y1={y(t)} y2={y(t)} />
              <text x={PAD_L - 8} y={y(t) + 4} textAnchor="end">{t}</text>
            </g>
          ))}
          {hb && hover !== undefined && <rect className="hover-band" x={PAD_L + slot * hover} y={PAD_T} width={slot} height={H - PAD_T - PAD_B} rx="4" />}
          {buckets.map((b, i) => (
            <g key={b.start}>
              {b.proven > 0 && <rect className="bar-blue" x={cx(i) - bw - 1} y={y(b.proven)} width={bw} height={y(0) - y(b.proven)} rx="2" />}
              {b.released > 0 && <rect className="bar-green" x={cx(i) + 1} y={y(b.released)} width={bw} height={y(0) - y(b.released)} rx="2" />}
            </g>
          ))}
          {buckets.map((b, i) => (i % labelEvery === 0 && (hover === undefined || Math.abs(cx(i) - hx) > 44) ? (
            <text key={`l${b.start}`} className="xlabel" x={cx(i)} y={H - 9} textAnchor={i === 0 && cx(i) < 40 ? "start" : "middle"}>{hourLabel(b.start)}</text>
          ) : null))}
          {hb && hover !== undefined && <line className="guide" x1={hx} x2={hx} y1={PAD_T} y2={H - PAD_B} />}
        </svg>
        {hb && hover !== undefined && (
          <>
            <div className="chart-tip" style={tipStyle} aria-hidden="true">
              <strong>{bucketLabel(hb.start)}</strong>
              <span><i className="key key-blue" /> Proven {hb.proven}</span>
              <span><i className="key key-green" /> Released {hb.released}</span>
            </div>
            <div className="chart-datepill" style={{ left: `${pillLeft}px` }} aria-hidden="true">{hourLabel(hb.start)}</div>
          </>
        )}
      </div>
      <p className="sr-only" id={`${id}-live`} aria-live="polite">{hb ? `${bucketLabel(hb.start)}: ${hb.proven} proven, ${hb.released} released.` : ""}</p>
      <div className="chart-legend">
        <span aria-hidden="true"><i className="key key-blue" /> Proven (proof recorded)</span>
        <span aria-hidden="true"><i className="key key-green" /> Released (payout receipt)</span>
        <span className="chart-zone">Hours in your time zone{zone ? ` (${zone})` : ""}</span>
      </div>
      <details className="advanced">
        <summary>Show as a table</summary>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Events per hour, table">
          <table className="table">
            <thead><tr><th scope="col">Hour ({zone || "local time"})</th><th scope="col">Proven</th><th scope="col">Released</th></tr></thead>
            <tbody>{buckets.map((b) => <tr key={b.start}><td>{dayLabel(b.start)} {hourLabel(b.start)}</td><td>{b.proven}</td><td>{b.released}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
