/**
 * Drawn assets, ported from the design system's art.js (mark, icons, status dots, Pip) as React components. Colours
 * come from CSS (tokens.css through styles.css classes), never from literals here.
 */
import { useId, type ReactNode } from "react";
import type { ComponentStatus } from "@wrackline/sdk";

const WAVE = "M6 40 C 12 34, 18 34, 24 40 S 36 46, 42 40 S 52 35, 58 38";

/** The mark: the wave (the tide), the red bead (the receipt), a crescent moon (Reactive Network). */
export function MarkSvg({ size = 32, moon = true, className = "" }: { size?: number; moon?: boolean; className?: string }) {
  const id = `mk${useId().replace(/:/g, "")}`;
  return (
    <svg className={`mark ${className}`} viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
      <defs>
        <mask id={id}><rect width="64" height="64" fill="white" /><circle cx="47.6" cy="13.6" r="6.6" fill="black" /></mask>
      </defs>
      {moon && <circle className="mk-moon" cx="44" cy="17" r="7.2" mask={`url(#${id})`} />}
      <path className="mk-wave" d={WAVE} fill="none" strokeWidth="3.6" strokeLinecap="round" />
      <circle className="mk-bead" cx="42" cy="40" r="4.6" />
    </svg>
  );
}

/** The mark in a white circle (the logo button). */
export function Badge({ size = 36 }: { size?: number }) {
  return <span className="badge-mark" style={{ width: size, height: size }}><MarkSvg size={Math.round(size * 0.72)} /></span>;
}

// ------------------------------------------------------------------ Icons: 24 grid, 1.6 stroke, round caps
const ICONS: Record<string, ReactNode> = {
  overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="4.5" rx="2" /><rect x="13.5" y="11" width="7" height="9.5" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /></>,
  release: <><path d="M4 21V7M20 21V7M3 7h18" /><path d="M7 11h10v6H7z" /><path d="M12 11v6" /><path d="M2.5 21h19" /></>,
  freeze: <><path d="M5 21V4M19 21V4" /><path d="M5 9h14v5H5z" /><path d="M9 9v5M13 9v5" /><path d="M2 18c2.5-1.6 4.5 1.6 7 0s4.5 1.6 7 0 3.5 1.2 6 0" /></>,
  net: <><path d="M3 9h14" /><path d="M14 6l3 3-3 3" /><path d="M21 15H7" /><path d="M10 12l-3 3 3 3" /></>,
  evidence: <><path d="M5 4.5h11a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11" /><path d="M9 8.5h6" /></>,
  wallet: <><path d="M12 3v3.5" /><path d="M8 11a4 4 0 0 1 8 0v2.5H8z" /><path d="M6.5 13.5h11L16 17.5H8z" /><path d="M2.5 21c2.4-1.6 4.6 1.6 7 0s4.6 1.6 7 0 3.6 1.2 5 0" /></>,
  docs: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5" /><path d="M8.5 7.5h7" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /><path d="M12 14.5v2" /></>,
  list: <><path d="M9 6.5h11M9 12h11M9 17.5h11" /><circle cx="4.75" cy="6.5" r="1" /><circle cx="4.75" cy="12" r="1" /><circle cx="4.75" cy="17.5" r="1" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  receipt: <><path d="M2.5 13.5c3-3 6 3 9.5 0s6.5 3 9.5 0" /><circle cx="12" cy="13.5" r="2.4" className="ic-bead" /></>,
  chevron: <path d="M9 6l6 6-6 6" />,
  collapse: <><rect x="3.5" y="4" width="17" height="16" rx="3" /><path d="M9.5 4v16" /><path d="M15.5 10l-2 2 2 2" /></>,
  expand: <><rect x="3.5" y="4" width="17" height="16" rx="3" /><path d="M9.5 4v16" /><path d="M13.5 10l2 2-2 2" /></>,
  copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="2.5" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></>,
  external: <><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4.5" /></>,
  signout: <><path d="M14.5 4.5H18a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-3.5" /><path d="M10 8l-4 4 4 4" /><path d="M6 12h10" /></>,
  more: <><circle cx="12" cy="5.5" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="12" cy="18.5" r="1.3" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  github: <path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />,
  fuel: <><rect x="9" y="3" width="6" height="18" rx="3" /><path d="M9 14h6" /><path d="M5.5 8h2M5.5 12h2M5.5 16h2" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
};
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, className = "" }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={`icon ${className}`} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ICONS[name]}
    </svg>
  );
}

/**
 * The "opens elsewhere" mark, drawn: U+2197 is not in the vendored Geist subsets (nor are U+2192, U+2318 and U+2713:
 * checked against the fonts' cmap tables), so the app never prints those glyphs. The same 10×10 path as the site
 * footer's `.ft-ext` (shared.js). Decorative.
 */
export const ExtMark = ({ className = "ext" }: { className?: string }) => (
  <svg className={className} viewBox="0 0 10 10" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M2.5 7.5l5-5M3.6 2.5h3.9v3.9" />
  </svg>
);

/** The landing's button arrow (shared.js `ARROW`, a 16×10 right arrow), for the arrow discs on pills. Decorative. */
export const Arrow = () => (
  <svg className="arrow" viewBox="0 0 16 10" width="14" height="9" aria-hidden="true" focusable="false">
    <path d="M1 5h13M10 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The Command key (U+2318), drawn on a 24 grid because Geist's subsets lack it. Decorative. */
export const CmdGlyph = ({ size = 11 }: { size?: number }) => (
  <svg className="cmd-glyph" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" />
  </svg>
);

// ------------------------------------------------------------------ Status: a pill with a shaped dot and a word
export type PillStatus = ComponentStatus | "net" | "pending";
const STATUS_WORD: Record<PillStatus, string> = { ok: "OK", info: "Note", warning: "Warning", critical: "Critical", unknown: "Unverified", net: "Net", pending: "Pending" };

/** Shape carries the meaning without colour: circle ok, diamond info/net/pending, triangle warning, square critical, dashed ring unknown. */
export function StatusDot({ status, size = 10 }: { status: PillStatus; size?: number }) {
  const g = `g${useId().replace(/:/g, "")}`;
  const h = size / 2;
  const shape = (() => {
    switch (status) {
      case "ok": return <circle className="dot-fill" cx={h} cy={h} r={h} />;
      case "info": case "net": case "pending": return <rect className="dot-fill" x={h * 0.3} y={h * 0.3} width={size * 0.7} height={size * 0.7} transform={`rotate(45 ${h} ${h})`} />;
      case "warning": return <path className="dot-fill" d={`M${h} 0 L${size} ${size} L0 ${size} Z`} />;
      case "critical": return <rect className="dot-fill blink" width={size} height={size} rx="1.5" />;
      default: return <circle className="dot-ring" cx={h} cy={h} r={h - 1} fill="none" strokeWidth="1.6" strokeDasharray="2 1.6" />;
    }
  })();
  // A static radial halo, not a CSS filter. Unknown gets no glow: a failed read must never look calm.
  return (
    <svg className={`sdot sdot-${status}`} viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true" focusable="false">
      {status !== "unknown" && (
        <>
          <defs><radialGradient id={g}><stop className="halo-stop" offset=".35" stopOpacity=".5" /><stop className="halo-stop" offset="1" stopOpacity="0" /></radialGradient></defs>
          <circle cx={h} cy={h} r={size} fill={`url(#${g})`} />
        </>
      )}
      {shape}
    </svg>
  );
}

export function StatusPill({ status, children }: { status: PillStatus; children?: ReactNode }) {
  return <span className={`st st-${status}`}><StatusDot status={status} /><span>{children ?? STATUS_WORD[status]}</span></span>;
}

// ------------------------------------------------------------------ Pip, the sanderling (decorative, never next to an action)
const BODY = "M24 46 C 26 58, 42 66, 58 63 C 69 61, 78 55, 87 48 C 77 46.5, 66 42.5, 54 40.5 C 44 39, 33 38.5, 24 46 Z";
const Wing = () => <><path d="M44 49 C 55 46, 69 47, 83 49" fill="none" /><path d="M58 55.5 C 66 54, 75 52, 85.5 49" fill="none" /></>;
const Head = ({ tilt }: { tilt?: boolean }) => (
  <g className="head" transform={tilt ? "rotate(-14 32 46)" : undefined}>
    <circle className="pip-fill" cx="31" cy="38" r="10" /><path d="M22 40.6 L6.5 46" strokeWidth="2.6" /><circle className="pip-eye" cx="28" cy="35.8" r="1.9" stroke="none" />
  </g>
);
const Band = ({ d }: { d: string }) => <path className="pip-band" d={d} strokeWidth="3.8" strokeLinecap="butt" />;
const LegsOne = () => <><path d="M49 63 L48 79 M48 79 L43 80.5 M48 79 L52.5 80.5 M57 62 L61 66.5 L57.5 69" fill="none" /><Band d="M48.6 68.3 L48.35 72.6" /></>;
const LegsTwo = () => <><path d="M49 63 L48 79 M48 79 L43 80.5 M48 79 L52.5 80.5 M57 62 L59 79 M59 79 L55 80.5 M59 79 L63.5 80.5" fill="none" /><Band d="M48.6 68.3 L48.35 72.6" /></>;
const Bird = ({ legs, tilt }: { legs: ReactNode; tilt?: boolean }) => <><g className="bob"><path className="pip-fill breathe" d={BODY} /><Wing /><Head tilt={tilt} /></g>{legs}</>;

export type PipPose = "one" | "curious" | "sleep" | "fog" | "alone";
/** Pip shows a watcher's state (A2): one = ok, curious = warning, sleep = in debt / critical, fog = unknown. Decorative. */
export function Pip({ pose, size = 64 }: { pose: PipPose; size?: number }) {
  if (pose === "alone") {
    return (
      <svg className="pip" viewBox="0 0 300 90" width={size * 3} aria-hidden="true" focusable="false">
        <path d="M0 80 C 60 74, 120 84, 180 79 S 260 74, 300 78" fill="none" strokeWidth="1.6" />
        <g transform="translate(206 49) scale(.36)" strokeWidth="5.4" strokeLinecap="round" strokeLinejoin="round"><Bird legs={<LegsOne />} /></g>
      </svg>
    );
  }
  return (
    <svg className={`pip pip-${pose}`} viewBox="0 0 100 90" width={size} aria-hidden="true" focusable="false">
      <g strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        {pose === "one" && <Bird legs={<LegsOne />} />}
        {pose === "curious" && <Bird legs={<LegsTwo />} tilt />}
        {pose === "fog" && (
          <>
            <g opacity=".38"><Bird legs={<LegsTwo />} /></g>
            <g className="fogband" strokeWidth="3" opacity=".8" fill="none">
              <path d="M-4 44 q 10 -6 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0" /><path d="M-8 58 q 10 -6 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0" />
            </g>
          </>
        )}
        {pose === "sleep" && (
          <>
            <g transform="translate(0 8)">
              <path className="pip-fill breathe" d={BODY} /><Wing />
              <circle className="pip-fill" cx="37" cy="44.5" r="9.6" /><path d="M31.5 44 q 2.6 2.2 5.2 0" fill="none" strokeWidth="1.8" />
              <path d="M44 41.5 C 48 40, 52 40.5, 55 42" fill="none" />
            </g>
            <path d="M50 71 L49.5 79 M58 70 L58.6 79" fill="none" /><Band d="M49.8 72.2 L49.65 75.6" />
            <g className="pip-z" stroke="none" fontWeight="600"><text x="54" y="34" fontSize="9">z</text><text x="61" y="26" fontSize="11">z</text><text x="69" y="17" fontSize="13">z</text></g>
          </>
        )}
      </g>
    </svg>
  );
}

/** A round avatar drawn from an address: two pops from the palette, no network image (the CSP has no remote img-src). */
export function Avatar({ seed, size = 34, label }: { seed?: string; size?: number; label?: string }) {
  const n = seed ? parseInt(seed.slice(2, 10), 16) || 0 : 0;
  const pairs = ["a", "b", "c", "d", "e"];
  return <span className={`avatar av-${pairs[n % pairs.length]}`} style={{ width: size, height: size }} aria-hidden={label ? undefined : true} aria-label={label} role={label ? "img" : undefined} />;
}
