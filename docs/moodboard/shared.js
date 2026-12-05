// Code the landing page (landing/landing.js) and the moodboard (main.js) share, so the two copies can't drift apart
// (audit F-34). Drawings stay in art.js; this file holds data, behaviour and the components both pages render.
//
//   1. Chains, contracts and recorded runs: the one place to edit addresses
//   2. Small helpers: $, short(), h() (DOM built with textContent), arrows
//   3. Motion: Calm water + prefers-reduced-motion, followed live; Lenis. The theme switch
//   4. Nav pieces: the drop-down nav, the sliding highlight, the logo draw, the bead drop
//   5. Live reads: JSON-RPC batches keyed by name
//   6. The board: RANK/POSE, station and summary cards, the status announcer
//   7. The Run E story timeline
//   8. WebGL scenes: when to load them
//   9. The site footer: footer({ base }), a pure string, also used by the docs build in Node
//
// The docs build (docs/build.mjs) imports this file in Node for footer(), so nothing at the top level may touch the DOM
// unguarded: browser globals are read through `W`, which is null in Node.
import { C, CHAIN_MARK, STATUS, chainImgs, mark, pip, statusPill } from "./art.js";
const W = typeof window === "undefined" ? null : window;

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
/** The four watchers the board reads (native deployment, 2026-12-05). `addr` is the reactive contract on Lasna;
 *  `vault` is its guarded vault on Base Sepolia. Earlier deployments are retired (docs/EVIDENCE.md). */
export const WATCHERS = [
  { id: "live", name: "Wrackline (live)", addr: "0x1D784B10677e87E3E934a3aa688E86fB536c382d" },
  { id: "decision", name: "Breaker, decision", addr: "0xA5548e66c29Bc0A900fbb2EaAe6d18B5124cEdd6", vault: "0xBB546d8626549c93977a046543596835fe311e31" },
  { id: "detection", name: "Breaker, detection", addr: "0xe5327f254394a0BDC40C3E29490387b3549A1Fc4", vault: "0x290f531E4094Df1E888d2dC996dAcabB69DaEb6d" },
  { id: "clearing", name: "Clearing engine", addr: "0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8" },
];
/** The decision breaker's scope (bytes32), shown in the moodboard's passage demo. */
export const BREAKER_SCOPE = "0x6206d45f95ee719ca25e78c05b4b767a25b3e8f069502e3fca2a1663248f9f40";
/** Keys for [data-addr]. "wallet" is an illustrative, already shortened wallet in the moodboard's nav preview, not a contract. */
export const ADDRESSES = { ...Object.fromEntries(WATCHERS.map((w) => [w.id, w.addr])), scope: BREAKER_SCOPE, wallet: "0x1d77…1239" };

/** Function selectors the board calls. */
export const SEL = { debt: "0x9b6c56ec", reserves: "0xd66bd524", latched: "0xc08824ae", frozen: "0x054f7d9c", epochsCleared: "0xd4ef13ba" };
/** About 0.02 REACT per event, rounded up from the 0.0188 measured live (limits.ts). */
export const REACT_PER_EVENT = 20000000000000000n;

// Recorded runs (docs/EVIDENCE.md, docs/evidence/native/SUMMARY.md). Historical transactions: a redeploy doesn't change
// them. All are on the native deployment of 2026-12-05 except Run E (pre-audit; it shows Reactive Network behaviour, not
// a Wrackline bug) and Run F (2026-12-04). The hero's beads and pins, the receipts row, the carousel and the moodboard's
// passage read them here.
export const RUNS = [
  { id: "1", use: "Release", status: "ok", color: C.green, title: "A settlement on Sepolia released a payout on Base",
    detail: "1.00 tUSD paid on Base Sepolia after SettlementDesk's SettlementExecuted on Ethereum Sepolia. Proof 2 s after the origin block; the release was a separate transaction, and a second release reverted.",
    receipt: ["base", "0x99fa93176eba204254cc86449c95738c7f433614ab47cb873d28a93f920ccfa0"],
    legs: [["Settlement", "sepolia", "0xd3fa5341edc6487b556b748073c578f3fffa425003ed176c3c234f42deb5622d"], ["react()", "lasna", "0xcf67a3b43a51fc1a4727b5043d8a28cc196fe58f02100f54820e974ac61a0ffc"], ["Proven", "base", "0x7d1e09da0b69332fbd826a1753ebc90dbfd13ae84c9b61bd051185e8fdf209c6"], ["Wracklined", "base", "0x99fa93176eba204254cc86449c95738c7f433614ab47cb873d28a93f920ccfa0"]] },
  { id: "2", use: "Release", status: "ok", color: C.green, title: "A saga recovery released only the recovery payout",
    detail: "1.00 tUSD paid after SagaDesk's SagaRecovered. The commitment that asked for a rollback was sent a release anyway, and it reverted with WrongOutcome.",
    receipt: ["base", "0x2ad2a301fbe1b186f7ddd7b3c85e86cbd659ffc513bd8281d9f74b87cec8d8de"],
    legs: [["SagaRecovered", "base", "0xe1e1e36ab85ee2b0618339c9892e24925507880e09409a1f80ab49c9ee9d6614"], ["react()", "lasna", "0x1a5743d3aa17fab02c3a2608e6773b25948b169ee23c9161cb23ddfc487fb135"], ["Proven", "base", "0x16d797e173fac772491ffabf335b16c571ff48d0fcf66cd0d4cf4e52f4647fcc"], ["Wracklined", "base", "0x2ad2a301fbe1b186f7ddd7b3c85e86cbd659ffc513bd8281d9f74b87cec8d8de"]] },
  { id: "D", use: "Reclaim", status: "info", color: C.blue, title: "No event came, so the sponsor reclaimed",
    detail: "A commitment whose settlement was never sent, returned to its sponsor after the timelock. The only remedy for absence.",
    receipt: ["base", "0x39f2afdc9d8c4abaca30e665acafacece1c581935863b164e7dce104ca0fb604"],
    legs: [["Funded", "base", "0x4de638c52be7faf805c788c3605406274f6096ce8f0c17394588e7f189951150"], ["Reclaimed", "base", "0x39f2afdc9d8c4abaca30e665acafacece1c581935863b164e7dce104ca0fb604"]] },
  { id: "E", use: "Silent failure", status: "warning", color: C.amber, title: "An unfunded watch went silent",
    detail: "Deployed with 0 REACT. It took one event, owed 0.0188 REACT, then missed the next. A 1 REACT top-up brought back new events only. (Pre-audit deployment.)",
    receipt: ["lasna", "0x6d1969f17dc32ccec86f8faec4c602e44ac63145f8a1bce18b8dbdf15edf13d3"],
    legs: [["Deployed, 0 REACT", "lasna", "0x0d4a049f812d0393d2184bd00c2c919bdf2da386ae67754fe8351fcdfb5b16d0"], ["Funded", "lasna", "0x6d1969f17dc32ccec86f8faec4c602e44ac63145f8a1bce18b8dbdf15edf13d3"], ["Stranded, reclaimed", "base", "0x90e08cbf0c06d0ad6c5092f74785cf1ceb7ea6ccbf7f842c0a3f852a693a6200"]] },
  { id: "F", use: "Write path", status: "info", color: C.blue, title: "A caller-signed release, sent through the API",
    detail: "The API prepared a release, the beneficiary signed it locally, and the API broadcast it. The API never saw a key. (2026-12-04 deployment.)",
    receipt: ["base", "0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9"],
    legs: [["Broadcast", "base", "0xa71c1af75a8ce9aae3077d7c78755165d8a657a5c8854d638b4ea31bb1dc0fd9"]] },
  { id: "G", use: "Freeze", status: "critical", color: C.red, title: "A decision on Sepolia froze a vault on Base",
    detail: "Frozen 1 s after the trip's block. A withdrawal sent while frozen reverted. The timelocked unfreeze lifted it after its 600 s delay.",
    receipt: ["base", "0x34493d38d5b77c9d4cbc6eb86c8f3146ee5383b62d8f3b75ffdb78a2c82ebfb0"],
    legs: [["trip()", "sepolia", "0x492f54f9f2d2f3427297257bebd6aca4ecf05d98de86e2e15f7bce14a09c882c"], ["Fan-out", "lasna", "0x432695889b65b00197db40ea53559c635f59f109433e44dda4eef0d014c923f5"], ["Frozen", "base", "0x34493d38d5b77c9d4cbc6eb86c8f3146ee5383b62d8f3b75ffdb78a2c82ebfb0"], ["Unfrozen", "base", "0x3cb0022eecfb964d3b5370a9e8075ef6cff24ae5484efbbbcb22ba220c30dad4"]] },
  { id: "H", use: "Freeze", status: "critical", color: C.red, title: "A detector froze a vault with no human in the loop",
    detail: "A 3 tUSD withdrawal metric on Sepolia, over the detector's 1 tUSD cap, tripped it on Lasna and froze the vault 2 s after the origin block. A 0.5 tUSD metric sent just before froze nothing.",
    receipt: ["base", "0xb65107ee6b0e27d38b144d6463d0afc984e3a7be0d5ee6c40f1b27e2802e25eb"],
    legs: [["Under cap", "sepolia", "0x3eacfa0c6a1e7dd9d7641bc36f3d7b6649cfff20a5520319dbab5d89a2f24647"], ["Metric event", "sepolia", "0xb3b32fca61586e705134c0d0875c788f2236242184eb70eba610f50f8b0dcdb5"], ["Auto-trip", "lasna", "0x7634b9ab729b4c0e7ab7302648876a10d1918ad3c701728d7c7f40e7ec5e069f"], ["Frozen", "base", "0xb65107ee6b0e27d38b144d6463d0afc984e3a7be0d5ee6c40f1b27e2802e25eb"]] },
  { id: "I", use: "Net", status: "net", color: C.teal, title: "240 owed. 40 moved.",
    detail: "A three-party ring netted on Lasna. Every debt was locked when it was registered; the vault settled only the difference.",
    receipt: ["base", "0x6f0b0b525985546f0cfcb1147fcaeda7dcf560984bf800ad0cd82d139e76eab1"],
    legs: [["Close epoch", "base", "0x9b9d99160ba91e4e071c98285b2df2d9ae16b7949f998e6bc9a515a6ce790773"], ["Net", "lasna", "0x8ecb966afd801b4f78eff16425ad34ae70c791d9eabb9eca0c8659ed5fd5ec91"], ["Settled", "base", "0x6f0b0b525985546f0cfcb1147fcaeda7dcf560984bf800ad0cd82d139e76eab1"]] },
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
export const gsap = W?.gsap, ST = W?.ScrollTrigger;
if (gsap && ST) gsap.registerPlugin(ST);
const root = W?.document.documentElement;
const reduce = W?.matchMedia("(prefers-reduced-motion: reduce)");
const listeners = new Set();
/** Calm water (the in-page toggle) or the OS reduced-motion setting, read live. Code that animates checks `motion.calm`
 *  when it runs, not once at load, and long-lived motion (Lenis, scenes, loops, the story) subscribes to changes. */
export const motion = {
  get calm() { return "calm" in root.dataset || reduce.matches; },
  /** fn(calm) runs whenever the effective setting flips, from the OS or from the toggle. */
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
let wasCalm = W ? motion.calm : true;
function motionChanged() { const now = motion.calm; if (now === wasCalm) return; wasCalm = now; listeners.forEach((fn) => fn(now)); }
reduce?.addEventListener("change", motionChanged);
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
/** The theme: <html data-theme="dark|light">, dark by default, the visitor's choice stored as "wl-theme". boot.js applies the
 *  stored choice before first paint; the app uses the same attribute and key, so one choice holds on every page. */
export const THEME_KEY = "wl-theme";
/** The switch's two icons: a sun shows in the dark theme (a click gives light), a moon in the light one (styles.css). */
export const THEME_ICONS = `<svg class="th-sun" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3.4"/><path d="M10 2.2v1.9M10 15.9v1.9M2.2 10h1.9M15.9 10h1.9M4.5 4.5l1.35 1.35M14.15 14.15l1.35 1.35M4.5 15.5l1.35-1.35M14.15 5.85l1.35-1.35"/></svg><svg class="th-moon" viewBox="0 0 20 20" aria-hidden="true"><path d="M16.2 12.4A6.8 6.8 0 0 1 7.6 3.8a6.8 6.8 0 1 0 8.6 8.6z"/></svg>`;
/** The nav's theme switch, as markup: the docs build writes it in; the landing page and the moodboard carry the same button. */
export const themeButton = () => `<button type="button" class="theme" id="theme" aria-pressed="false" aria-label="Light theme" title="Switch to the light theme">${THEME_ICONS}</button>`;
/** Wire the theme switch. A toggle button (aria-pressed = light theme on) with a fixed name. It applies at once, is remembered
 *  in localStorage (this visit only if storage is blocked), and follows a change made in another tab. */
export function themeToggle(btn) {
  if (!btn || !W) return;
  if (!btn.firstElementChild) btn.innerHTML = THEME_ICONS;
  const sync = () => {
    const light = root.dataset.theme === "light";
    btn.setAttribute("aria-pressed", String(light));
    btn.title = light ? "Switch to the dark theme" : "Switch to the light theme";
  };
  const set = (t) => { root.dataset.theme = t === "light" ? "light" : "dark"; sync(); };
  sync();
  btn.addEventListener("click", () => {
    const next = root.dataset.theme === "light" ? "dark" : "light";
    set(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* blocked: this visit only */ }
  });
  W.addEventListener("storage", (e) => { if (e.key === THEME_KEY) set(e.newValue); });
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
/**
 * The drop-down nav (motion measured from the user's reference). The landing page and the docs call it once; the markup is
 * #nav, #nav-panels, #nav-dim and one .np#np-<id> panel per .trig[data-menu=<id>].
 *
 * One surface: the pill grows downward into the panel. A small state machine serialises the motion so switching menus
 * closes, then reopens, exactly as in the reference, and fast hovering never leaves two panels half open.
 * Keyboard and click contract (skill components.md, "Nav"): Enter, Space or ArrowDown opens a menu and focuses its first
 * item; Tab walks the items and leaves after the last; Escape closes and returns focus. A click never closes a menu the
 * pointer opened by hovering: it pins it instead, and the next click closes it.
 */
export function dropNav() {
  const nav = $("#nav"), wrap = $("#nav-panels"), dim = $("#nav-dim"), row = nav.querySelector(".nav-row");
  const trigs = [...nav.querySelectorAll(".trig")];
  const panelOf = (id) => $(`#np-${id}`);
  const D = () => (motion.calm || !gsap ? 0 : 1); // read per motion, so a live switch to Calm water applies at once
  // via: how the open menu was opened. "hover" menus close when the pointer leaves; "click" and "key" menus stay.
  const M = { open: null, busy: false, want: undefined, via: null, focusFirst: false };
  const itemsOf = (p) => p.querySelectorAll(".mi, .np-foot, .np-feat");
  const linksOf = (id) => [...panelOf(id).querySelectorAll("a[href]")];
  const trigOf = (id) => trigs.find((t) => t.dataset.menu === id);
  const focusFirst = (id) => linksOf(id)[0]?.focus({ preventScroll: true });
  const nextAfter = (t) => { const f = [...row.querySelectorAll("a[href], button")].filter((el) => el.offsetParent !== null); return f[f.indexOf(t) + 1]; };

  function setTrig(id, on) {
    const t = trigOf(id); if (!t) return;
    t.setAttribute("aria-expanded", String(on));
    const chev = t.querySelector(".chev");
    if (chev && gsap) gsap.to(chev, { rotate: on ? 180 : 0, transformOrigin: "50% 50%", duration: 0.26 * D(), ease: "power3.out" });
  }
  // Lenis needs gsap.ticker.lagSmoothing(0). If no frame ran for a while (an idle or throttled tab), the ticker's clock
  // is stale and a new tween would jump to its end on the next frame. A tick first keeps every nav motion whole.
  const fresh = () => gsap?.ticker.tick();
  function openTl(id) {
    fresh();
    const p = panelOf(id), d = D();
    p.classList.add("on");
    const ht = p.offsetHeight;
    setTrig(id, true); dim.classList.add("on");
    if (!gsap) { wrap.style.height = `${ht}px`; dim.style.opacity = 0.32; return Promise.resolve(); }
    return new Promise((done) => gsap.timeline({ onComplete: done })
      .to(dim, { opacity: 0.32, duration: 0.36 * d, ease: "power2.out" }, 0)                // the page dims first
      .fromTo(wrap, { height: 0 }, { height: ht, duration: 0.4 * d, ease: "power3.out" }, 0.033 * d) // then the bar grows
      .fromTo(itemsOf(p), { opacity: 0, y: -6, filter: "blur(2px)" },
        { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.2 * d, ease: "power1.out", stagger: 0.025 * d }, 0.11 * d));
  }
  function closeTl(id, { switching = false } = {}) {
    fresh();
    const p = panelOf(id), d = D();
    setTrig(id, false);
    if (!gsap) { wrap.style.height = "0px"; p.classList.remove("on"); if (!switching) { dim.style.opacity = 0; dim.classList.remove("on"); } return Promise.resolve(); }
    return new Promise((done) => gsap.timeline({ onComplete: () => { p.classList.remove("on"); if (!switching) dim.classList.remove("on"); done(); } })
      .to(itemsOf(p), { opacity: 0, duration: 0.06 * d, ease: "power1.in" }, 0)            // items go first
      .to(wrap, { height: 0, duration: 0.14 * d, ease: "none" }, 0.015 * d)                // measured: close to linear
      .to(dim, { opacity: switching ? 0.075 : 0, duration: (switching ? 0.17 : 0.26) * d, ease: "power1.out" }, 0.015 * d)); // the dim dips, not clears, between menus
  }
  async function run() {
    if (M.busy) return;
    while (M.want !== undefined && M.want !== M.open) {
      const next = M.want; M.busy = true;
      if (M.open) { const cur = M.open; M.open = null; await closeTl(cur, { switching: next !== null }); }
      if (next && M.want === next) {
        M.open = next;
        const opening = openTl(next);
        if (M.focusFirst) { M.focusFirst = false; focusFirst(next); } // the panel is display:block from here on
        await opening;
      }
      M.busy = false;
    }
    M.want = undefined;
  }
  const request = (id, via = null) => { if (id) M.via = via; else M.focusFirst = false; M.want = id; run(); };
  const mine = (id) => M.open === id || M.want === id;

  // Hover intent: open after 80 ms on a trigger, close 140 ms after leaving the whole nav (so a diagonal move into the
  // panel never closes it). Hovering a plain link while a hover-opened menu is open closes the menu.
  let openT, closeT;
  const hover = matchMedia("(hover: hover)").matches;
  const closeIfHovered = () => { if (M.via === "hover") request(null); };
  trigs.forEach((t) => {
    const id = t.dataset.menu;
    if (hover && id !== "all") t.addEventListener("mouseenter", () => { clearTimeout(closeT); clearTimeout(openT); openT = setTimeout(() => { if (!mine(id)) request(id, "hover"); }, 80); });
    t.addEventListener("click", (e) => {
      clearTimeout(openT);
      const key = e.detail === 0; // Enter and Space fire a click with no pointer detail
      if (mine(id) && M.via === "hover") { M.via = key ? "key" : "click"; if (key) focusFirst(id); return; } // pin, don't close
      if (mine(id)) { request(null); return; }
      M.focusFirst = key; request(id, key ? "key" : "click");
    });
    t.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); if (M.open === id) focusFirst(id); else { M.focusFirst = true; request(id, "key"); } }
      // The panels sit after the CTA in the DOM. Tab from an open menu's trigger goes into its panel, not to the next link.
      if (e.key === "Tab" && !e.shiftKey && M.open === id) { e.preventDefault(); focusFirst(id); }
    });
  });
  wrap.addEventListener("keydown", (e) => {
    if (!M.open) return;
    const links = linksOf(M.open), i = links.indexOf(document.activeElement);
    if (i < 0) return;
    const go = (j) => { e.preventDefault(); links[(j + links.length) % links.length].focus({ preventScroll: true }); };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(links.length - 1);
    else if (e.key === "Tab" && e.shiftKey && i === 0) { e.preventDefault(); trigOf(M.open)?.focus(); }
    else if (e.key === "Tab" && !e.shiftKey && i === links.length - 1) {
      const n = nextAfter(trigOf(M.open)); if (!n) return;
      e.preventDefault(); request(null); n.focus();
    }
  });
  nav.querySelectorAll("[data-nav], .cta, .gh, .logo").forEach((a) => a.addEventListener("mouseenter", () => { clearTimeout(openT); if (M.open && M.via === "hover") { clearTimeout(closeT); closeT = setTimeout(closeIfHovered, 140); } }));
  nav.addEventListener("mouseleave", () => { clearTimeout(openT); closeT = setTimeout(closeIfHovered, 140); });
  nav.addEventListener("mouseenter", () => clearTimeout(closeT));
  wrap.addEventListener("click", (e) => { if (e.target.closest("a")) request(null); });
  dim.addEventListener("click", () => request(null));
  addEventListener("keydown", (e) => { if (e.key === "Escape" && M.open) { const t = trigOf(M.open); request(null); t?.focus(); } });
  nav.addEventListener("focusout", (e) => { if (!nav.contains(e.relatedTarget)) request(null); });
  addEventListener("scroll", () => { if (M.open && !M.busy) request(null); }, { passive: true });
}
/** Tabs with a roving tabindex (landing tabs, docs code tabs): only the selected tab is a Tab stop. ArrowLeft and
 *  ArrowRight (wrapping), Home and End move the focus and call select(tab). */
export function rove(list, e, select) {
  const i = list.findIndex((t) => t.getAttribute("aria-selected") === "true");
  const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key];
  if (j === undefined) return;
  e.preventDefault();
  const n = list[(j + list.length) % list.length]; n.focus(); select(n);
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
  // The step rail under the captions follows the scrub: the step whose caption is showing is "on", earlier ones "done".
  const steps = [...story.querySelectorAll(".story-steps li")], AT = [0, 1.15, 3.35, 4.95, 8.35];
  const mark = (t) => { const i = AT.reduce((n, at, k) => (t >= at ? k : n), 0); steps.forEach((li, k) => { li.classList.toggle("on", k === i); li.classList.toggle("done", k < i); }); };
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
    tl = gsap.timeline({ defaults: { ease: "none" }, onUpdate: () => mark(tl.time()), scrollTrigger: { trigger: story, start: "top top+=90", end: "bottom bottom", scrub: 0.6 } });
    mark(0);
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

// ================================================================ 9. The site footer
// One footer for the landing page, the moodboard and every docs page (skill components.md, "Footer"). footer() returns a
// string and touches no DOM, so docs/build.mjs writes it into each page at build time and the browser pages insert it with
// mountFooter(). It holds constant markup only: never pass it data from a chain or a URL. No style="" attributes: the
// docs' CSP has no 'unsafe-inline' for styles (decision A22), so sizes come from classes in styles.css.
export const REPO_URL = "https://github.com/Jaydearcadian/Wrackline";
/** Docs that live only on GitHub point at devtools-webapp until PR #2 merges, then main (decision A4). */
const DEV_BLOB = `${REPO_URL}/blob/devtools-webapp/`;
const EXT = `<svg class="ft-ext" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 7.5l5-5M3.6 2.5h3.9v3.9"/></svg>`;

/** The footer's background: faint tide lines, the marks a falling tide leaves on the sand. Seeded, so the docs build
 *  writes the same bytes on every run. Drawn in a 1440×1200 box that the panel crops from the top (xMidYMin slice). */
export function tideLines({ w = 1440, h = 1200, gap = 42, seed = 20261204 } = {}) {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const r = (v) => Math.round(v);
  const out = [];
  for (let y0 = 36; y0 < h; y0 += gap * (0.55 + rnd() * 0.9)) {
    const a1 = 8 + rnd() * 20, l1 = 900 + rnd() * 900, p1 = rnd() * 6.283, a2 = 2 + rnd() * 6, l2 = 520 + rnd() * 260, p2 = rnd() * 6.283;
    const y = (x) => y0 + a1 * Math.sin((x / l1) * 6.283 + p1) + a2 * Math.sin((x / l2) * 6.283 + p2);
    const step = 160, pts = [];
    for (let x = -step; x <= w + step; x += step) pts.push([x, r(y(x))]);
    // Catmull-Rom through the points, written as relative cubic Béziers.
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0p] = pts[i - 1] ?? pts[i], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], [x3, y3] = pts[i + 2] ?? pts[i + 1];
      d += `c${r((x2 - x0) / 6)} ${r((y2 - y0p) / 6)} ${r(x2 - x1 - (x3 - x1) / 6)} ${r(y2 - y1 - (y3 - y1) / 6)} ${x2 - x1} ${y2 - y1}`;
    }
    out.push(`<path${rnd() < 0.14 ? ' class="hi"' : ""} d="${d}"/>`);
  }
  return `<svg class="ft-tide" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMin slice" aria-hidden="true" focusable="false">${out.join("")}</svg>`;
}

/**
 * The site footer as a string. `base` is the path from the page to docs/moodboard/ ("../" from landing/, "./" from the
 * moodboard, "../../" from docs/learn/…), so every link resolves from wherever it is written. `landing: true` turns links
 * to landing sections into in-page anchors. `note` is extra constant markup for the bottom line (the page's own facts).
 */
export function footer({ base = "../", landing = false, note = "" } = {}) {
  const docs = (p) => `${base}docs/${p}.html`;
  const land = (id) => (landing ? `#${id}` : `${base}landing/index.html#${id}`);
  const ext = (href, text) => `<a href="${href}">${text}${EXT}</a>`;
  const li = (a) => `<li>${a}</li>`;
  const chain = (key, name, href) => {
    const px = Math.round(28 * CHAIN_MARK[key].scale);
    return li(`<a class="ft-chain" href="${href}"><span class="cmark">${chainImgs(key, px, { src: (f) => `${base}assets/logos/${f}` })}</span>${name}${EXT}</a>`);
  };
  const quick = [["Release", docs("learn/release")], ["Freeze", docs("learn/freeze")], ["Net", docs("learn/net")], ["App", `${base}app/index.html#/home`], ["Board", land("board")],
    ["SDK", docs("build/sdk")], ["MCP", docs("build/mcp")], ["API", docs("build/api")], ["Limits", docs("learn/limits")]];
  return `<footer class="ft" id="site-foot">
<div class="ft-panel">
  ${tideLines()}
  <div class="ft-brand">
    <span class="ft-mark">${mark({ size: 120, ink: C.onDark })}</span>
    <p class="ft-name"><span class="g">Wrack</span>line</p>
    <p class="ft-tag">When it happens there, it happens here.</p>
  </div>
  <div class="ft-grid">
    <div class="ft-side">
      <div class="ft-col"><h2 class="ft-h">Project</h2><ul>${[ext(REPO_URL, "GitHub repo"), `<a href="${docs("index")}">Docs</a>`,
        `<a href="${docs("evidence/native")}">Evidence</a>`, `<a href="${docs("get-started/try-it")}">Guide</a>`, ext(`${DEV_BLOB}docs/AUDIT.md`, "Audit")].map(li).join("")}</ul></div>
      <div class="ft-col"><h2 class="ft-h">Built on</h2><ul class="ft-chains">${chain("lasna", "Reactive Network", "https://reactive.network")}${chain("base", "Base", "https://base.org")}${chain("sepolia", "Ethereum", "https://ethereum.org")}</ul></div>
    </div>
    <div class="ft-ctas">
      <a class="btn ft-go" href="${base}app/index.html">Open the app <span class="ic">${ARROW}</span></a>
      <a class="btn ft-docs" href="${docs("index")}">Read the docs <span class="ic">${ARROW}</span></a>
    </div>
    <div class="ft-col ft-quick"><h2 class="ft-h">Quick links</h2><ul>${quick.map(([t, href]) => li(`<a href="${href}">${t}</a>`)).join("")}</ul></div>
  </div>
  <div class="ft-base">
    <p class="ft-note">No cookies. The theme and Calm water are remembered in this browser.${note ? ` ${note}` : ""}</p>
    <ul class="ft-chips">
      <li><span class="ft-chip">Testnet only</span></li>
      <li><a class="ft-chip" href="${docs("learn/security")}">Security review</a></li>
      <li><span class="ft-chip">© 2026 Wrackline</span></li>
    </ul>
  </div>
</div>
</footer>`;
}
/** Put the footer in place of `el` (the browser pages; the docs have it written in at build time). */
export function mountFooter(el, opts) {
  if (!el) return null;
  el.outerHTML = footer(opts);
  return document.querySelector("#site-foot");
}
