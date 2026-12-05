import baseLogo from "../assets/logos/base.svg";
import ethereumLogo from "../assets/logos/ethereum.svg";
import reactiveLogo from "../assets/logos/reactive.svg";
import { BUILT_ON, LINKS, REPO_URL } from "../config";
import { useApp } from "../lib/context";
import { Arrow, ExtMark, MarkSvg } from "./art";

/**
 * The site footer, ported from the landing and docs footer (`footer()` in docs/moodboard/shared.js and the `.ft` block
 * of its styles.css; the skill's components.md, "Footer"). Same anatomy and class names; the app's differences:
 *  - "Open the app" becomes "Open the landing page" (the app is published at docs/moodboard/app/, so ../landing/).
 *  - The base-row note describes what the app keeps in the browser (it has no Calm water toggle).
 *  - The chain marks are vendored into the app (src/assets/logos/, the moodboard's files, unmodified).
 * Links to the landing and the docs are relative (config.ts); GitHub and the chains' sites are absolute. All open in
 * the same tab, as in the site footer (decision A27).
 */

/** The tide lines behind the panel: shared.js `tideLines()` with its seed, so the app draws the same lines. */
function tidePaths(w = 1440, h = 1200, gap = 42, seed = 20261204): { d: string; hi: boolean }[] {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const r = Math.round;
  const out: { d: string; hi: boolean }[] = [];
  for (let y0 = 36; y0 < h; y0 += gap * (0.55 + rnd() * 0.9)) {
    const a1 = 8 + rnd() * 20, l1 = 900 + rnd() * 900, p1 = rnd() * 6.283, a2 = 2 + rnd() * 6, l2 = 520 + rnd() * 260, p2 = rnd() * 6.283;
    const y = (x: number) => y0 + a1 * Math.sin((x / l1) * 6.283 + p1) + a2 * Math.sin((x / l2) * 6.283 + p2);
    const step = 160;
    const pts: [number, number][] = [];
    for (let x = -step; x <= w + step; x += step) pts.push([x, r(y(x))]);
    let d = `M${pts[0]![0]} ${pts[0]![1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0p] = pts[i - 1] ?? pts[i]!, [x1, y1] = pts[i]!, [x2, y2] = pts[i + 1]!, [x3, y3] = pts[i + 2] ?? pts[i + 1]!;
      d += `c${r((x2 - x0) / 6)} ${r((y2 - y0p) / 6)} ${r(x2 - x1 - (x3 - x1) / 6)} ${r(y2 - y1 - (y3 - y1) / 6)} ${x2 - x1} ${y2 - y1}`;
    }
    out.push({ d, hi: rnd() < 0.14 });
  }
  return out;
}
const TIDE = tidePaths();

function TideLines() {
  return (
    <svg className="ft-tide" viewBox="0 0 1440 1200" preserveAspectRatio="xMidYMin slice" aria-hidden="true" focusable="false">
      {TIDE.map((p, i) => <path key={i} className={p.hi ? "hi" : undefined} d={p.d} />)}
    </svg>
  );
}

const LOGO: Record<(typeof BUILT_ON)[number]["key"], { src: string; scale: number }> = {
  // The moodboard's CHAIN_MARK scales (art.js): they balance the marks optically on the 28 px disc.
  sepolia: { src: ethereumLogo, scale: 0.64 },
  base: { src: baseLogo, scale: 0.44 },
  lasna: { src: reactiveLogo, scale: 0.7 },
};

const QUICK: [string, string][] = [
  ["Release", LINKS.release], ["Freeze", LINKS.freeze], ["Net", LINKS.net], ["Board", LINKS.board],
  ["SDK", LINKS.sdk], ["MCP", LINKS.mcp], ["API", LINKS.api], ["Limits", LINKS.limits],
];

export function Footer() {
  const { auth } = useApp();
  return (
    <footer className="ft" id="site-foot">
      <div className="ft-panel">
        <TideLines />
        <div className="ft-brand">
          <span className="ft-mark"><MarkSvg size={120} /></span>
          <p className="ft-name"><span className="g">Wrack</span>line</p>
          <p className="ft-tag">When it happens there, it happens here.</p>
        </div>
        <div className="ft-grid">
          <div className="ft-side">
            <div className="ft-col">
              <h2 className="ft-h">Project</h2>
              <ul>
                <li><a href={REPO_URL}>GitHub repo<ExtMark className="ft-ext" /></a></li>
                <li><a href={LINKS.docs}>Docs</a></li>
                <li><a href={LINKS.evidence}>Evidence</a></li>
                <li><a href={LINKS.audit}>Audit<ExtMark className="ft-ext" /></a></li>
              </ul>
            </div>
            <div className="ft-col">
              <h2 className="ft-h">Built on</h2>
              <ul className="ft-chains">
                {BUILT_ON.map((c) => {
                  const px = Math.round(28 * LOGO[c.key].scale);
                  return (
                    <li key={c.key}>
                      <a className="ft-chain" href={c.url}>
                        <span className="cmark"><img src={LOGO[c.key].src} alt="" width={px} height={px} loading="lazy" decoding="async" /></span>
                        {c.name}<ExtMark className="ft-ext" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          <div className="ft-ctas">
            <a className="ft-btn ft-go" href={LINKS.landing}>Open the landing page <span className="ic"><Arrow /></span></a>
            <a className="ft-btn ft-docs" href={LINKS.docs}>Read the docs <span className="ic"><Arrow /></span></a>
          </div>
          <div className="ft-col ft-quick">
            <h2 className="ft-h">Quick links</h2>
            <ul>{QUICK.map(([t, to]) => <li key={t}><a href={to}>{t}</a></li>)}</ul>
          </div>
        </div>
        <div className="ft-base">
          <p className="ft-note">
            {auth.mode === "privy"
              ? "Settings and a cache of the gate's events stay in this browser. Signing in with GitHub keeps a Privy session here."
              : "No cookies. Settings and a cache of the gate's events stay in this browser."}
          </p>
          <ul className="ft-chips">
            <li><span className="ft-chip">Testnet only</span></li>
            <li><a className="ft-chip" href={LINKS.security}>Not independently audited</a></li>
            <li><span className="ft-chip">© 2026 Wrackline</span></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
