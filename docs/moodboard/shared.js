// Code the landing page (landing/landing.js) and the moodboard (main.js) share, so the two copies can't drift apart
// (audit F-34). Drawings stay in art.js; this file holds data, behaviour and the components both pages render.
//
//   1. Chains, contracts and recorded runs: the one place to edit addresses
//   2. Small helpers: $, short(), h() (DOM built with textContent), arrows
//   3. Motion: Calm water + prefers-reduced-motion, followed live; Lenis
//   4. Nav pieces: the sliding highlight, the logo draw, the bead drop
//   5. Live reads: JSON-RPC batches keyed by name
//   6. The board: RANK/POSE, station and summary cards, the status announcer
//   7. The Run E story timeline
//   8. WebGL scenes: when to load them
import { C, CHAIN_MARK, STATUS, pip, statusPill } from "./art.js";

// ================================================================ 1. Chains, contracts and recorded runs
// EDIT HERE AFTER A REDEPLOY. Every contract address and chain constant on the landing page and the moodboard lives in
// this block. HTML never types an address: it carries [data-addr="<key>"], which fillAddresses() fills from ADDRESSES.
// If an RPC URL changes, also update connect-src in the Content-Security-Policy <meta> of landing/index.html.
export const CHAINS = {
  sepolia: { name: CHAIN_MARK.sepolia.name, short: "Sepolia", explorer: "https://sepolia.etherscan.io" },
  base: { name: CHAIN_MARK.base.name, short: "Base Sepolia", rpc: "https://sepolia.base.org", explorer: "https://sepolia.basescan.org" },
  lasna: { name: CHAIN_MARK.lasna.name, short: "Lasna", rpc: "https://lasna-rpc.rnk.dev/", explorer: "https://lasna.reactscan.net" },
};
export const txUrl = (chain, hash) => `${CHAINS[chain].explorer}/tx/${hash}`;
export const addressUrl = (chain, address) => `${CHAINS[chain].explorer}/address/${address}`;

/** Reactive's system contract on Lasna. debt(address) and reserves(address) are read from it. */
export const SYSTEM = "0x8888888888888888888888888888888888888888";
/** The four watchers the board reads (post-audit deployments, 2026-12-04). `addr` is the reactive contract on Lasna;
 *  `vault` is its guarded vault on Base Sepolia. The pre-audit contracts are retired (docs/EVIDENCE.md). */
export const WATCHERS = [
  { id: "live", name: "Wrackline (live)", addr: "0x5374c4dF49A5DfF4469e962Cd3b28867C5e528a2" },
  { id: "decision", name: "Breaker, decision", addr: "0x8de9729922bfd84A594CEb6f711e5B8b22053D43", vault: "0x5f5318f9957962A4B9e9bFaa9E1040CcE24CE757" },
  { id: "detection", name: "Breaker, detection", addr: "0x616e693b880B3b6Ae171E5D14daAcF7bf91fB145", vault: "0x797D12D1B14050a064451Ff784B2c1cFa713608e" },
  { id: "clearing", name: "Clearing engine", addr: "0xcD2dbDF36eb4f2Ae93592AFb0eDfdb63a8Aa3482" },
];
/** The decision breaker's scope (bytes32), shown in the moodboard's passage demo. */
export const BREAKER_SCOPE = "0x6206d45f95ee719ca25e78c05b4b767a25b3e8f069502e3fca2a1663248f9f40";
/** Keys for [data-addr]. "wallet" is an illustrative, already shortened wallet in the moodboard's nav preview, not a contract. */
export const ADDRESSES = { ...Object.fromEntries(WATCHERS.map((w) => [w.id, w.addr])), scope: BREAKER_SCOPE, wallet: "0x1d77…1239" };

/** Function selectors the board calls. */
export const SEL = { debt: "0x9b6c56ec", reserves: "0xd66bd524", latched: "0xc08824ae", frozen: "0x054f7d9c", epochsCleared: "0xd4ef13ba" };
/** About 0.02 REACT per event, rounded up from the 0.0188 measured live (limits.ts). */
export const REACT_PER_EVENT = 20000000000000000n;

// Recorded runs (docs/EVIDENCE.md). Historical transactions: a redeploy doesn't change them. All are on the post-audit
// contracts except Run E, which is kept from the pre-audit deployment (it shows Reactive Network behaviour, not a
// Wrackline bug). The hero's beads and pins, the receipts row, the carousel and the moodboard's passage read them here.
export const RUNS = [
  { id: "1", use: "Release", status: "ok", color: C.green, title: "A real Cleara settlement released a payout",
    detail: "1.50 test USDC paid on Base after Cleara's SettlementExecuted on Sepolia. The callback recorded the proof; the release was a separate transaction.",
    receipt: ["base", "0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9"],
    legs: [["Settlement", "sepolia", "0x2cb25e1b6d6a847d860c42d4eae4e0995beb713aca94e755007f0849289f1998"], ["react()", "lasna", "0x0b30e69db0651fb1300209a3b486de157e688d07957cdb285f552b41e530cb0f"], ["Proven", "base", "0xd487359920b4f0602f68f921ba2f1090037cece15a99faa3cd13c61f645813fb"], ["Wracklined", "base", "0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9"]] },
  { id: "2", use: "Release", status: "ok", color: C.green, title: "A real Talos recovery released only the recovery payout",
    detail: "1.00 test USDC paid after SagaRecovered. A second commitment that asked for a rollback was refused, then reclaimed.",
    receipt: ["base", "0xc9515bf02c046dd86e9c924b58c15664dc1ed6c7c4c03b47af2c6d7699d574be"],
    legs: [["SagaRecovered", "base", "0xb6fee351b80e0cf660eae1298f0316e881977a6e0097551d7460220a6fec2853"], ["react()", "lasna", "0xf890958f283e033a3de64e6bd932623510a3bf567a280e3988f94e2855ac3be3"], ["Proven", "base", "0xffda8ee055aaeb2496b61ad12c8c98e9cbdd3a2694c838f57d923d5b6eee36b8"], ["Wracklined", "base", "0xc9515bf02c046dd86e9c924b58c15664dc1ed6c7c4c03b47af2c6d7699d574be"]] },
  { id: "D", use: "Reclaim", status: "info", color: C.blue, title: "No event came, so the sponsor reclaimed",
    detail: "A commitment no event could match, returned after the timelock. The only remedy for absence.",
    receipt: ["base", "0x2b34e26108eced1faba853066e2b11fc6855beb230f3aa15655e1f450f4afa96"],
    legs: [["Funded", "base", "0x14930dac8b3c83a0c50c1020396c385cb231c6f2bd58a804f65a27a223970bc3"], ["Reclaimed", "base", "0x2b34e26108eced1faba853066e2b11fc6855beb230f3aa15655e1f450f4afa96"]] },
  { id: "E", use: "Silent failure", status: "warning", color: C.amber, title: "An unfunded watch went silent",
    detail: "Deployed with 0 REACT. It took one event, owed 0.0188 REACT, then missed the next. A 1 REACT top-up brought back new events only. (Pre-audit deployment.)",
    receipt: ["lasna", "0x6d1969f17dc32ccec86f8faec4c602e44ac63145f8a1bce18b8dbdf15edf13d3"],
    legs: [["Deployed, 0 REACT", "lasna", "0x0d4a049f812d0393d2184bd00c2c919bdf2da386ae67754fe8351fcdfb5b16d0"], ["Funded", "lasna", "0x6d1969f17dc32ccec86f8faec4c602e44ac63145f8a1bce18b8dbdf15edf13d3"], ["Stranded, reclaimed", "base", "0x90e08cbf0c06d0ad6c5092f74785cf1ceb7ea6ccbf7f842c0a3f852a693a6200"]] },
  { id: "F", use: "Write path", status: "info", color: C.blue, title: "A caller-signed release, sent through the API",
    detail: "The API prepared Run 1's release, the beneficiary signed it locally, and the API broadcast it. The API never saw a key.",
    receipt: ["base", "0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9"],
    legs: [["Broadcast", "base", "0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9"]] },
  { id: "G", use: "Freeze", status: "critical", color: C.red, title: "A decision on Sepolia froze a vault on Base",
    detail: "Frozen within 18 seconds. A local, timelocked unfreeze lifted it ten minutes later.",
    receipt: ["base", "0xa8ae3643e45bbed3bea53a168d7c7046082709f57bfd96cdf7eddf5728ef9481"],
    legs: [["trip()", "sepolia", "0x9d235eb858d8649d70123d7787556cb64408958d9f1e5fe73cfd01ec7ac58d2f"], ["Fan-out", "lasna", "0xc62ad5ef6b516c4271de6ae79b74d05dd431fde0923cd15bb726e2bcc15aca54"], ["Frozen", "base", "0xa8ae3643e45bbed3bea53a168d7c7046082709f57bfd96cdf7eddf5728ef9481"], ["Unfrozen", "base", "0x54a92bb318a24b048f3e50b0189ae7e34193a3c396de7d6115d0e6504db312f3"]] },
  { id: "H", use: "Freeze", status: "critical", color: C.red, title: "A detector froze a vault with no human in the loop",
    detail: "A 2.5 test USDC withdrawal on Sepolia, over the detector's 1 test USDC cap, tripped it on Lasna.",
    receipt: ["base", "0xf4972cebb1ee0cc82d386ea99d043a5433829f0f189841f7a60b3f17cf19dd3d"],
    legs: [["Metric event", "sepolia", "0xbfcf17a824e73c5da21dfc41f6be122d2b280e90f983a3db21cf61cb7e252d4f"], ["Auto-trip", "lasna", "0x25bbadffc70549d3329d4747e09e9993bd1dcfa71bbd57381217c2a516e73203"], ["Frozen", "base", "0xf4972cebb1ee0cc82d386ea99d043a5433829f0f189841f7a60b3f17cf19dd3d"]] },
  { id: "I", use: "Net", status: "net", color: C.teal, title: "240 owed. 40 moved.",
    detail: "A three-party ring netted on Lasna. Every debt was locked when it was registered; the vault settled only the difference.",
    receipt: ["base", "0x4336bf0215c3995f2e7acc56b9e567b01555ca26fc1b0e6289c1eb4fca451355"],
    legs: [["Close epoch", "base", "0x5203aba8cc2f1a049e178c0971cbefda76e5b8812e12e0f1cf409cace51bde6f"], ["Net", "lasna", "0xeb33da5bb1a178b437e1285c27c9daaa9d4f193decb32f6616df9463d3a12146"], ["Settled", "base", "0x4336bf0215c3995f2e7acc56b9e567b01555ca26fc1b0e6289c1eb4fca451355"]] },
];
export const run = (id) => RUNS.find((r) => r.id === id);

// ================================================================ 2. Helpers
export const $ = (s, r = document) => r.querySelector(s);
/** 0x4CAc41C3e79A…da77 → "0x4CAc41…da77". `head` is how many characters to keep in front, "0x" included. */
export const short = (h, head = 8) => (h.includes("…") ? h : `${h.slice(0, head)}…${h.slice(-4)}`);
/** Fill every [data-addr="<key>"] with the short form of ADDRESSES[key] ([data-head] sets the length, default 8). */
export function fillAddresses(root = document) {
  root.querySelectorAll("[data-addr]").forEach((el) => { const a = ADDRESSES[el.dataset.addr]; if (a) el.textContent = short(a, Number(el.dataset.head) || 8); });
}
export const ARROW = `<svg viewBox="0 0 16 10" width="14" height="9" aria-hidden="true"><path d="M1 5h13M10 1l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const paintArrows = (root = document) => root.querySelectorAll("[data-arrow]").forEach((el) => (el.innerHTML = ARROW));
/** The inside of an <svg> string, for drawing art.js art into an existing <g>. */
export const inner = (svg) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
/** Constant markup from art.js (status pills, Pip, chain marks) as a fragment. Never pass it data from a chain or a URL. */
export const art = (markup) => { const t = document.createElement("template"); t.innerHTML = markup; return t.content; };
/** A DOM element. Text children become text nodes, so values read from a chain can never become markup (audit F-14).
 *  `style` goes through the CSSOM, which a Content Security Policy allows. */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k === "dataset") Object.assign(el.dataset, v);
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

// ================================================================ 3. Motion
export const gsap = window.gsap, ST = window.ScrollTrigger;
if (gsap && ST) gsap.registerPlugin(ST);
const root = document.documentElement;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const listeners = new Set();
/** Calm water (the in-page toggle) or the OS reduced-motion setting, read live. Code that animates checks `motion.calm`
 *  when it runs, not once at load, and long-lived motion (Lenis, scenes, loops, the story) subscribes to changes. */
export const motion = {
  get calm() { return "calm" in root.dataset || reduce.matches; },
  /** fn(calm) runs whenever the effective setting flips, from the OS or from the toggle. */
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
let wasCalm = motion.calm;
function motionChanged() { const now = motion.calm; if (now === wasCalm) return; wasCalm = now; listeners.forEach((fn) => fn(now)); }
reduce.addEventListener("change", motionChanged);
/** The Calm water toggle. It applies at once (no reload) and is remembered in localStorage; if storage is blocked it
 *  still applies for this visit. aria-pressed shows the toggle's own state; the OS setting applies on top. */
export function calmToggle(btn) {
  const sync = () => btn.setAttribute("aria-pressed", String("calm" in root.dataset));
  sync();
  btn.addEventListener("click", () => {
    const on = !("calm" in root.dataset);
    if (on) root.dataset.calm = ""; else delete root.dataset.calm;
    try { localStorage.setItem("wl-calm", on ? "1" : "0"); } catch { /* blocked: this visit only */ }
    sync(); motionChanged();
  });
}
/** Clearance under the fixed nav, in px. styles.css uses the same value for scroll-padding-top. */
export const NAV_CLEARANCE = 96;
/** Lenis smooth scrolling, driven by GSAP's ticker. Off under Calm water or reduced motion, and torn down or restarted
 *  when that changes. lagSmoothing(0) is required (skill motion.md, "Implementation note"). */
export function smoothScroll() {
  let lenis = null;
  const raf = (t) => lenis?.raf(t * 1000);
  const start = () => {
    if (lenis || motion.calm || !window.Lenis || !gsap) return;
    lenis = new window.Lenis({ lerp: 0.1, anchors: { offset: -NAV_CLEARANCE } });
    if (ST) lenis.on("scroll", ST.update);
    gsap.ticker.add(raf); gsap.ticker.lagSmoothing(0);
  };
  const stop = () => { if (!lenis) return; gsap.ticker.remove(raf); lenis.destroy(); lenis = null; };
  start();
  motion.onChange((calm) => (calm ? stop() : start()));
}

// ================================================================ 4. Nav pieces
/** A highlight pill (.hl inside `container`) that slides under the hovered item, and, with followScroll, under the link
 *  whose section is in the middle of the screen. markCurrent also sets aria-current on that link. */
export function slidingHighlight(container, items = [...container.querySelectorAll("a")], { followScroll = false, markCurrent = false } = {}) {
  const hl = container.querySelector(".hl");
  let current = null;
  const moveTo = (a) => {
    const still = motion.calm;
    if (!a) { if (!gsap) hl.style.opacity = 0; else gsap.to(hl, { opacity: 0, duration: still ? 0 : 0.2 }); return; }
    const to = { x: a.offsetLeft, width: a.offsetWidth, opacity: 1 };
    if (!gsap) Object.assign(hl.style, { transform: `translateX(${to.x}px)`, width: `${to.width}px`, opacity: 1 });
    else if (still) gsap.set(hl, to);
    else gsap.to(hl, { ...to, duration: 0.35, ease: "power3.out" });
  };
  items.forEach((a) => a.addEventListener("mouseenter", () => moveTo(a)));
  container.addEventListener("mouseleave", () => moveTo(current));
  if (followScroll && ST) items.filter((a) => a.hash).forEach((a) => {
    const target = document.querySelector(a.hash);
    if (!target) return;
    ST.create({ trigger: target, start: "top 50%", end: "bottom 50%", onToggle: (s) => {
      if (!s.isActive) return;
      current = a; moveTo(a);
      if (markCurrent) { items.forEach((l) => l.removeAttribute("aria-current")); a.setAttribute("aria-current", "true"); }
    } });
  });
  return { set: (a) => { current = a; moveTo(a); } };
}
/** The logo draws itself once: the wave strokes in, the moon fades, the bead drops. */
export function drawLogo(svg, delay = 0) {
  if (!gsap || !svg || motion.calm) return;
  const wave = svg.querySelector(".mk-wave"), len = wave.getTotalLength();
  gsap.timeline({ delay })
    .fromTo(wave, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.6, ease: "power3.out" })
    .fromTo(svg.querySelector(".mk-moon"), { opacity: 0, y: 4 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, 0.25)
    .fromTo(svg.querySelector(".mk-bead"), { y: -26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.55, ease: "bounce.out" }, 0.5);
}
/** The nav's bead drops again when something is observed: a transaction confirms, or the first live read lands. */
export function dropBead() {
  if (!gsap || motion.calm) return;
  document.querySelectorAll(".nav .logo .mk-bead").forEach((b) => gsap.fromTo(b, { y: -14 }, { y: 0, duration: 0.6, ease: "bounce.out" }));
}

// ================================================================ 5. Live reads
export const ethCall = (key, to, data) => ({ key, method: "eth_call", params: [{ to, data }, "latest"] });
export const getBalance = (key, address) => ({ key, method: "eth_getBalance", params: [address, "latest"] });
export const pad = (a) => a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
/** One JSON-RPC batch to `url`. `calls` are { key, method, params }. Returns { [key]: BigInt | null }: results are read by
 *  name, never by position. A failed request, a missing reply or a value that isn't a number gives null for that key,
 *  and the board shows a null as Unverified. */
export async function rpcBatch(url, calls, { timeout = 12000 } = {}) {
  const none = Object.fromEntries(calls.map((c) => [c.key, null]));
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, signal: ctl.signal,
      body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: "2.0", id, method: c.method, params: c.params }))) });
    const out = await res.json();
    const byId = new Map((Array.isArray(out) ? out : []).map((r) => [r?.id, r]));
    return Object.fromEntries(calls.map((c, i) => {
      const r = byId.get(i);
      if (!r || typeof r.result !== "string") return [c.key, null];
      try { return [c.key, BigInt(r.result === "0x" ? 0 : r.result)]; } catch { return [c.key, null]; }
    }));
  } catch { return none; } finally { clearTimeout(t); }
}
/** How much of a batch came back: "all", "some" or "none". */
export const answered = (values) => { const v = Object.values(values); return v.every((x) => x !== null) ? "all" : v.some((x) => x !== null) ? "some" : "none"; };
/** Wei as REACT with up to 4 decimals: 581889000000000000n → "0.5819". */
export const fmtReact = (wei) => (Number(wei) / 1e18).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");

// ================================================================ 6. The board
/** Severity order, as in the SDK's monitorAll: ok < info < warning < unknown < critical. */
export const RANK = { ok: 0, info: 1, warning: 2, unknown: 3, critical: 4 };
/** Pip shows each station's state, asleep beside Critical included: that is the silent failure (skill decision A2). */
export const POSE = { ok: "one", info: "one", warning: "curious", unknown: "fog", critical: "sleep" };
/** The overall status is the worst one. Never OK because something was read (skill rule 4, decision A3). */
export const worst = (statuses) => statuses.reduce((a, s) => (RANK[s] > RANK[a] ? s : a), "ok");
export const healthyCount = (stations) => stations.filter((s) => RANK[s.status] < RANK.warning).length;
export const byWorst = (stations) => [...stations].sort((a, b) => RANK[b.status] - RANK[a.status]);
/** A board station card. Every value is set as text. `link` is { href, text }. */
export function stationCard({ id, name, status, head, level = 0, big, unit, link }) {
  return h("article", { class: `card station lift ${status}`, dataset: { id } },
    h("div", { class: "top" }, h("h3", {}, name), art(statusPill(status))),
    h("p", { class: "head" }, head),
    h("div", { class: "row" },
      h("div", { class: `bar${status === "unknown" ? " dashed" : ""}` }, h("div", { class: "fill", style: `--level:${Math.max(0, Math.min(100, Number(level) || 0))}%` }), h("div", { class: "mark" })),
      h("div", {}, h("div", { class: "num" }, big), h("div", { class: "num-cap", style: "font-size:12.5px;margin-top:2px" }, unit)),
      h("div", { class: "pipbox" }, art(pip(POSE[status], { hidden: true })))),
    link && h("a", { class: "small muted", style: "text-decoration:none", href: link.href, target: "_blank", rel: "noreferrer" }, link.text));
}
/** Fill the board's dark summary card: Overall (the worst status), n/total healthy, Pip in the overall pose, a note. */
export function fillSummary(el, { overall, healthy, total, caption, lead, note }) {
  el.replaceChildren(...[
    h("div", { style: "display:flex;justify-content:space-between;align-items:center" }, h("span", { class: "micro" }, "Overall"), art(statusPill(overall))),
    lead && h("p", { class: "lead", style: "margin:16px 0 18px;color:var(--on-dark)" }, lead),
    h("div", { style: "margin-top:auto;display:flex;align-items:end;justify-content:space-between;gap:10px" },
      h("div", {}, h("div", { class: "num" }, String(healthy), h("small", {}, `/${total}`)), h("div", { class: "num-cap", style: "color:var(--on-dark2)" }, caption)),
      h("div", { style: "width:64px" }, art(pip(POSE[overall], { dark: true, hidden: true })))),
    h("p", { class: "small", style: "color:var(--on-dark2);margin-top:14px" }, note)].filter(Boolean));
}
/** Cards glide from where they were to where they are now (FLIP). Motion's `layout` does this in the app. */
export function flip(container, before, { duration = 0.6 } = {}) {
  if (!gsap || motion.calm) return;
  [...container.children].forEach((c) => {
    const a = before.get(c.dataset.id), b = c.getBoundingClientRect();
    if (a && (a.left !== b.left || a.top !== b.top)) gsap.from(c, { x: a.left - b.left, y: a.top - b.top, duration, ease: "power3.out" });
  });
}
export const rects = (container) => new Map([...container.children].map((c) => [c.dataset.id, c.getBoundingClientRect()]));
/** The board's one polite live region. It speaks only when a station's status, or the overall status, differs from the
 *  previous read: never on the first read, and never on a re-read that changed nothing. */
export function statusAnnouncer(region) {
  let prev = null;
  return (stations, overall) => {
    if (prev) {
      const said = stations.filter((s) => prev.has(s.id) && prev.get(s.id) !== s.status).map((s) => `${s.name} is now ${STATUS[s.status].word}: ${s.head}`);
      if (prev.get("") !== overall) said.push(`Overall: ${STATUS[overall].word}.`);
      if (said.length) { region.textContent = ""; setTimeout(() => (region.textContent = said.join(" ")), 60); } // cleared first, so a repeat is re-read
    }
    prev = new Map([...stations.map((s) => [s.id, s.status]), ["", overall]]);
  };
}

// ================================================================ 7. The Run E story (a pinned, scrubbed timeline)
/** Builds the Run E story on `story` (a .story section holding art.js's storyStage()). Under Calm water, reduced motion or
 *  without GSAP it is a static stack showing the end state; it switches live when the motion setting changes. */
export function storyTimeline(story) {
  const q = (s) => story.querySelector(s), awake = q("#s-awake"), asleep = q("#s-asleep"), tube = q("#s-tube"), debt = q("#s-debt"), card = q("#s-card");
  const caps = [...story.querySelectorAll(".cap")], ev = [...story.querySelectorAll("#ev .e")];
  awake.innerHTML = inner(pip("one", { dark: true })); asleep.innerHTML = inner(pip("sleep", { dark: true }));
  let tl = null;
  const toStatic = (live) => {
    if (tl) { tl.progress(1); tl.scrollTrigger?.kill(); tl.kill(); tl = null; gsap.set(caps, { clearProps: "opacity,transform" }); }
    else { awake.style.opacity = 0; asleep.style.opacity = 1; debt.style.opacity = 1; card.style.opacity = 1; }
    story.classList.add("static");
    if (live) ST?.refresh();
  };
  const toScroll = (live) => {
    story.classList.remove("static");
    // Back to the opening frame, whatever state the static story left.
    gsap.set(caps, { clearProps: "opacity,transform" });
    gsap.set(awake, { opacity: 1 }); gsap.set(asleep, { opacity: 0 }); gsap.set([debt, card], { opacity: 0 });
    gsap.set(tube, { attr: { stroke: C.onDark } }); gsap.set(ev, { attr: { cx: -20, r: 7 }, fill: C.blue, opacity: 1 });
    tl = gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: story, start: "top top+=90", end: "bottom bottom", scrub: 0.6 } });
    const swap = (i, at) => tl.to(caps[i - 1], { opacity: 0, y: -12, duration: 0.3 }, at).fromTo(caps[i], { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, at + 0.15);
    tl.to({}, { duration: 1 }); swap(1, 1);
    // Run E's watch never had fuel: the tube starts empty, and its outline turns amber as the caption says so.
    tl.to(tube, { attr: { stroke: C.amber }, duration: 0.4 }, 1.2); swap(2, 3.2);
    tl.fromTo(ev[0], { attr: { cx: -20 } }, { attr: { cx: 274 }, duration: 1.1 }, 3.2).to(ev[0], { attr: { r: 4 }, fill: C.red, duration: 0.2 }, 4.3)
      .to(debt, { opacity: 1, duration: 0.3 }, 4.3).to(tube, { attr: { stroke: C.red }, duration: 0.2 }, 4.3);
    swap(3, 4.8);
    tl.to(awake, { opacity: 0, duration: 0.5 }, 5).to(asleep, { opacity: 1, duration: 0.5 }, 5).to(ev[0], { opacity: 0, duration: 0.3 }, 5);
    // One more event passes and is lost (Run E's event 2). It was never replayed.
    ev.slice(1).forEach((e, i) => tl.fromTo(e, { attr: { cx: -20 }, opacity: 1 }, { attr: { cx: 680 }, duration: 1.6 }, 5.6 + i * 0.55).to(e, { fill: C.ink2, duration: 0.2 }, 5.6 + i * 0.55 + 0.75));
    swap(4, 8.2);
    tl.fromTo(card, { opacity: 0, y: 60 }, { opacity: 1, y: 34, duration: 0.6, ease: "power3.out" }, 8.4).to({}, { duration: 1.2 });
    if (live) ST.refresh();
  };
  if (motion.calm || !gsap || !ST) toStatic(false); else toScroll(false);
  if (gsap && ST) motion.onChange((calm) => (calm ? toStatic(true) : toScroll(true)));
}

// ================================================================ 8. WebGL scenes
/** Whether to load a WebGL scene at all. Not with ?scene=0, Calm water or reduced motion, Save-Data, or no WebGL. */
export const sceneAllowed = () => new URLSearchParams(location.search).get("scene") !== "0" && !motion.calm
  && !navigator.connection?.saveData && Boolean(window.WebGL2RenderingContext || window.WebGLRenderingContext);
/** Resolves after the page has loaded, once `el` is on screen and the browser is idle: when a decorative scene may start
 *  loading without competing with first paint or the first live read. */
export function idleAndVisible(el) {
  const loaded = document.readyState === "complete" ? Promise.resolve() : new Promise((r) => addEventListener("load", r, { once: true }));
  return loaded.then(() => new Promise((resolve) => {
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      if ("requestIdleCallback" in window) requestIdleCallback(() => resolve(), { timeout: 2000 }); else setTimeout(resolve, 300);
    });
    io.observe(el);
  }));
}
