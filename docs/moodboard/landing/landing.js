import { C, TILE_ART, alpha, chainLogo, dot, paint, pauseOffscreen, pip, statusPill } from "../art.js";
import { sandY, wrackZ } from "./scene.js";

const root = document.documentElement;
const calm = "calm" in root.dataset || matchMedia("(prefers-reduced-motion: reduce)").matches;
const gsap = window.gsap, ST = window.ScrollTrigger;
if (gsap && ST) gsap.registerPlugin(ST);
const $ = (s, r = document) => r.querySelector(s);
const ARROW = `<svg viewBox="0 0 16 10" width="14" height="9" aria-hidden="true"><path d="M1 5h13M10 1l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
document.querySelectorAll("[data-arrow]").forEach((el) => (el.innerHTML = ARROW));
paint();
pauseOffscreen();

// ---------------------------------------------------------------- Recorded runs (docs/EVIDENCE.md). The beads and the carousel share these.
const EXP = { sepolia: "https://sepolia.etherscan.io/tx/", base: "https://sepolia.basescan.org/tx/", lasna: "https://lasna.reactscan.net/tx/" };
const CHAIN = { sepolia: ["Sepolia", C.eth], base: ["Base Sepolia", C.blue], lasna: ["Lasna", C.ink] };
const RUNS = [
  { id: "1", use: "Release", status: "ok", color: C.green, title: "A real Cleara settlement released a payout",
    detail: "1.50 test USDC paid on Base after Cleara's SettlementExecuted on Sepolia.",
    receipt: ["base", "0x023c5f8ab3dd4377b285b623115456dad7fd07875863f7ad60ee1862817a627d"],
    legs: [["Settlement", "sepolia", "0x062988f8f391fef28c6cc570558d0acd328042d941575ec189edc9ab4b3fe846"], ["react()", "lasna", "0x16bfade2f68f097956593007c92285660daeb069675d0ad071dd70de7abc2b63"], ["Wracklined", "base", "0x023c5f8ab3dd4377b285b623115456dad7fd07875863f7ad60ee1862817a627d"]] },
  { id: "2", use: "Release", status: "ok", color: C.green, title: "A real Talos recovery released a payout",
    detail: "2.00 test USDC paid after Talos emitted SagaRecovered.",
    receipt: ["base", "0x73f2a27bec38d1fdf4231c9831e5c6fbe131cc62c6e5aa5f8bbf4fec056223e5"],
    legs: [["SagaRecovered", "base", "0xd2cb4b9c98ffd749fea8f86aa3f3a02e2fa277453826c960e271524c980671d2"], ["react()", "lasna", "0x9e0195572fb4a378f3b248401d3cdc11274bfa105bb31c21f8de0f98ccdd2845"], ["Wracklined", "base", "0x73f2a27bec38d1fdf4231c9831e5c6fbe131cc62c6e5aa5f8bbf4fec056223e5"]] },
  { id: "D", use: "Reclaim", status: "info", color: C.blue, title: "No event came, so the sponsor reclaimed",
    detail: "A commitment no event could match, returned after the timelock. The only remedy for absence.",
    receipt: ["base", "0xe050febe2aa2a0a5b955eaf5090e64f85d6516dd1c75ce39e5fb6275b337282c"],
    legs: [["Funded", "base", "0x96dee1901a3ce8bdc8c0c59ee92a94cbaad3b4bb9d478622fed8bd5124bf2711"], ["Reclaimed", "base", "0xe050febe2aa2a0a5b955eaf5090e64f85d6516dd1c75ce39e5fb6275b337282c"]] },
  { id: "E", use: "Silent failure", status: "warning", color: C.amber, title: "An unfunded watch went silent",
    detail: "Deployed with 0 REACT. It took one event, owed 0.0188 REACT, then missed the next. A 1 REACT top-up brought back new events only.",
    receipt: ["lasna", "0x6d1969f17dc32ccec86f8faec4c602e44ac63145f8a1bce18b8dbdf15edf13d3"],
    legs: [["Deployed, 0 REACT", "lasna", "0x0d4a049f812d0393d2184bd00c2c919bdf2da386ae67754fe8351fcdfb5b16d0"], ["Funded", "lasna", "0x6d1969f17dc32ccec86f8faec4c602e44ac63145f8a1bce18b8dbdf15edf13d3"], ["Stranded, reclaimed", "base", "0x90e08cbf0c06d0ad6c5092f74785cf1ceb7ea6ccbf7f842c0a3f852a693a6200"]] },
  { id: "F", use: "Write path", status: "info", color: C.blue, title: "A caller-signed transaction, sent through the API",
    detail: "Simulated, signed locally, broadcast by the API, then resent: same hash. The API never saw a key.",
    receipt: ["base", "0x1c69cec841125209964ec9d9591c437f9bc1e69aed7aa94078328c50176e7693"],
    legs: [["Broadcast", "base", "0x1c69cec841125209964ec9d9591c437f9bc1e69aed7aa94078328c50176e7693"]] },
  { id: "G", use: "Freeze", status: "critical", color: C.red, title: "A decision on Sepolia froze a vault on Base",
    detail: "Under 15 seconds. A local, timelocked unfreeze lifted it afterwards.",
    receipt: ["base", "0x31649a43e1daa9565713ed03adabd94bda86f920d6334d92ae50e97f07b480f9"],
    legs: [["trip()", "sepolia", "0x582bf71001ef327b180c94094e647854a563aaad4ad4060b22503c937d8b4113"], ["Fan-out", "lasna", "0x22c039dfd06576e30d790ced3d05d1444e4b5cd82bab0ec61b93449d8e758193"], ["Frozen", "base", "0x31649a43e1daa9565713ed03adabd94bda86f920d6334d92ae50e97f07b480f9"]] },
  { id: "H", use: "Freeze", status: "critical", color: C.red, title: "A detector froze a vault with no human in the loop",
    detail: "A 2 test USDC withdrawal on Sepolia, over the detector's 1 test USDC cap, tripped it on Lasna.",
    receipt: ["base", "0x2ce101d99c0ce71594530c2609fee158865627440bb10d2dc8b18f97e3a007a2"],
    legs: [["Metric event", "sepolia", "0x7c70d6131467511a78ffdb659f3fe6dceb8beec606f7ff00803981dac2a9c5fb"], ["Auto-trip", "lasna", "0x1b5c062722f96c80c8e25c4a87a15f427cd79824c3e432672e9b673587f109e8"], ["Frozen", "base", "0x2ce101d99c0ce71594530c2609fee158865627440bb10d2dc8b18f97e3a007a2"]] },
  { id: "I", use: "Net", status: "net", color: C.teal, title: "240 owed. 40 moved.",
    detail: "A three-party ring netted on Lasna. The vault settled only the difference.",
    receipt: ["base", "0xb60056c1d788d4a19b2f625335e744bc784e69ebb423a2baa1fd776fe82735dd"],
    legs: [["Close epoch", "base", "0x1741a400484c80f26ee5cde39ac7620834d8cf64cc6bade6870958710a53df1b"], ["Net", "lasna", "0xdc667663ff0e9f3dea518e7f83e7bfa14d4e5f986c05bd0744a24f0e102bbf99"], ["Settled", "base", "0xb60056c1d788d4a19b2f625335e744bc784e69ebb423a2baa1fd776fe82735dd"]] },
];
const short = (h) => `${h.slice(0, 8)}…${h.slice(-4)}`;

// ---------------------------------------------------------------- Calm, Lenis, nav
const calmBtn = $("#calm");
calmBtn.setAttribute("aria-pressed", String("calm" in root.dataset));
calmBtn.addEventListener("click", () => {
  try { localStorage.setItem("wl-calm", "calm" in root.dataset ? "0" : "1"); location.reload(); }
  catch { // storage blocked: stop the CSS loops for this visit at least
    if ("calm" in root.dataset) delete root.dataset.calm; else root.dataset.calm = "";
    calmBtn.setAttribute("aria-pressed", String("calm" in root.dataset));
  }
});
if (!calm && window.Lenis && gsap) {
  const lenis = new window.Lenis({ lerp: 0.1, anchors: { offset: -90 } });
  lenis.on("scroll", ST.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
function slidingHighlight(container, items, { followScroll = false } = {}) {
  const hl = container.querySelector(".hl");
  let current = null;
  const moveTo = (a) => {
    if (!a) { hl.style.opacity = 0; return; }
    if (!gsap || calm) { Object.assign(hl.style, { transform: `translateX(${a.offsetLeft}px)`, width: `${a.offsetWidth}px`, opacity: 1 }); return; }
    gsap.to(hl, { x: a.offsetLeft, width: a.offsetWidth, opacity: 1, duration: 0.35, ease: "power3.out" });
  };
  items.forEach((a) => a.addEventListener("mouseenter", () => moveTo(a)));
  container.addEventListener("mouseleave", () => moveTo(current));
  if (followScroll && ST) items.filter((a) => a.hash).forEach((a) => {
    const t = $(a.hash);
    if (t) ST.create({ trigger: t, start: "top 50%", end: "bottom 50%", onToggle: (s) => { if (s.isActive) { current = a; moveTo(a); } } });
  });
  return { set: (a) => { current = a; moveTo(a); } };
}
slidingHighlight($("#nav-links"), [...document.querySelectorAll("#nav-links a, #nav-links .trig")], { followScroll: true });
// ---------------------------------------------------------------- Drop-down nav (motion measured from the user's reference)
// One surface: the pill grows downward into the panel. A small state machine serialises the motion so switching menus
// closes, then reopens, exactly as in the reference, and fast hovering never leaves two panels half open.
// Keyboard and click contract (skill components.md, "Nav"): Enter, Space or ArrowDown opens a menu and focuses its first
// item; Tab walks the items and leaves after the last; Escape closes and returns focus. A click never closes a menu the
// pointer opened by hovering: it pins it instead, and the next click closes it.
(() => {
  const nav = $("#nav"), wrap = $("#nav-panels"), dim = $("#nav-dim"), row = nav.querySelector(".nav-row");
  const trigs = [...nav.querySelectorAll(".trig")];
  const panelOf = (id) => $(`#np-${id}`);
  const D = calm || !gsap ? 0 : 1;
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
    if (chev && gsap) gsap.to(chev, { rotate: on ? 180 : 0, transformOrigin: "50% 50%", duration: 0.26 * D, ease: "power3.out" });
  }
  // Lenis needs gsap.ticker.lagSmoothing(0). If no frame ran for a while (an idle or throttled tab), the ticker's clock
  // is stale and a new tween would jump to its end on the next frame. A tick first keeps every nav motion whole.
  const fresh = () => gsap?.ticker.tick();
  function openTl(id) {
    fresh();
    const p = panelOf(id);
    p.classList.add("on");
    const h = p.offsetHeight;
    setTrig(id, true); dim.classList.add("on");
    if (!gsap) { wrap.style.height = `${h}px`; dim.style.opacity = 0.32; return Promise.resolve(); }
    return new Promise((done) => gsap.timeline({ onComplete: done })
      .to(dim, { opacity: 0.32, duration: 0.36 * D, ease: "power2.out" }, 0)                // the page dims first
      .fromTo(wrap, { height: 0 }, { height: h, duration: 0.4 * D, ease: "power3.out" }, 0.033 * D) // then the bar grows
      .fromTo(itemsOf(p), { opacity: 0, y: -6, filter: "blur(2px)" },
        { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.2 * D, ease: "power1.out", stagger: 0.025 * D }, 0.11 * D));
  }
  function closeTl(id, { switching = false } = {}) {
    fresh();
    const p = panelOf(id);
    setTrig(id, false);
    if (!gsap) { wrap.style.height = "0px"; p.classList.remove("on"); if (!switching) { dim.style.opacity = 0; dim.classList.remove("on"); } return Promise.resolve(); }
    return new Promise((done) => gsap.timeline({ onComplete: () => { p.classList.remove("on"); if (!switching) dim.classList.remove("on"); done(); } })
      .to(itemsOf(p), { opacity: 0, duration: 0.06 * D, ease: "power1.in" }, 0)            // items go first
      .to(wrap, { height: 0, duration: 0.14 * D, ease: "none" }, 0.015 * D)                // measured: close to linear
      .to(dim, { opacity: switching ? 0.075 : 0, duration: (switching ? 0.17 : 0.26) * D, ease: "power1.out" }, 0.015 * D)); // the dim dips, not clears, between menus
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
})();

const navMark = $(".nav .logo .mark");
function drawLogo(svg) {
  if (!gsap || !svg || calm) return;
  const wave = svg.querySelector(".mk-wave"), len = wave.getTotalLength();
  gsap.timeline({ delay: 0.15 })
    .fromTo(wave, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.6, ease: "power3.out" })
    .fromTo(svg.querySelector(".mk-moon"), { opacity: 0 }, { opacity: 1, duration: 0.5 }, 0.25)
    .fromTo(svg.querySelector(".mk-bead"), { y: -26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.55, ease: "bounce.out" }, 0.5);
}
drawLogo(navMark);
const dropNavBead = () => gsap && !calm && gsap.fromTo(navMark.querySelector(".mk-bead"), { y: -14 }, { y: 0, duration: 0.6, ease: "bounce.out" });

// ---------------------------------------------------------------- Hero: the beach scene, its pins, Pip and the panel
const card = $(".hero-card"), canvas = $("#beach"), pinsEl = $("#pins"), tip = $("#tip"), heroPip = $("#hero-pip");
const mobile = () => card.clientWidth < 700;
// Where the beads sit across the frame: clear of the panel on the right.
const FRACS = () => RUNS.map((_, i) => (mobile() ? 0.1 + (0.8 * i) / (RUNS.length - 1) : 0.07 + (0.6 * i) / (RUNS.length - 1)));
const pins = RUNS.map((r) => {
  const a = document.createElement("a");
  a.className = "pin"; a.href = EXP[r.receipt[0]] + r.receipt[1]; a.target = "_blank"; a.rel = "noreferrer";
  a.setAttribute("aria-label", `Run ${r.id}: ${r.title}. Open the receipt in the explorer.`);
  a.innerHTML = `<span class="bub"><span><i style="background:${r.color};box-shadow:0 0 6px ${r.color}"></i>${r.id}</span></span><span class="stem"></span>`;
  pinsEl.appendChild(a);
  return a;
});
// Without WebGL (or with ?scene=0) the pins and Pip are removed and the same eight receipts show as a static row.
$("#receipts-list").innerHTML = RUNS.map((r) => `<li><a href="${EXP[r.receipt[0]] + r.receipt[1]}" target="_blank" rel="noreferrer"
  aria-label="Run ${r.id} · ${r.use}: ${r.title}. Opens the receipt in the explorer."><i style="background:${r.color}"></i>Run ${r.id} · ${r.use}</a></li>`).join("");
let scene = null, hotId = null;
function showTip(i, x, y) {
  const r = RUNS[i], [chain, hash] = r.receipt, [cname, ccol] = CHAIN[chain];
  tip.innerHTML = `${statusPill(r.status, `Run ${r.id} · ${r.use}`)}<div class="t">${r.title}</div><div class="d">${r.detail}</div>
    <div class="h">${chainLogo(chain, 16)}${cname} · <span class="mono">${short(hash)}</span></div>`;
  tip.classList.add("show");
  pins.forEach((p, j) => p.classList.toggle("on", j === i));
  hotId = r.id; scene?.setHot(r.id);
}
const hideTip = () => { tip.classList.remove("show"); pins.forEach((p) => p.classList.remove("on")); hotId = null; scene?.setHot(null); };
pins.forEach((p, i) => {
  p.addEventListener("mouseenter", () => showTip(i)); p.addEventListener("focus", () => showTip(i));
  p.addEventListener("mouseleave", hideTip); p.addEventListener("blur", hideTip);
  // On touch, the first tap explains the pin; the second opens the explorer.
  p.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse" && !p.classList.contains("on")) { p.dataset.peek = "1"; showTip(i); } });
  p.addEventListener("click", (e) => { if (p.dataset.peek) { e.preventDefault(); delete p.dataset.peek; } });
});

// Pip runs up the wrack line once, then stands beside the newest receipt.
const pipState = { x: null, standing: false };
heroPip.innerHTML = pip("run", { dark: true, hidden: true });
function placeOverlays({ project, beads }) {
  const W = canvas.clientWidth, H = canvas.clientHeight;
  beads.forEach((b, i) => {
    const s = project(b.pos), pin = pins[i];
    const intro = b.intro ?? 1;
    pin.style.transform = `translate(${(s.x - 17).toFixed(1)}px, ${(s.y - 66 - (1 - intro) * 30).toFixed(1)}px)`;
    const op = s.behind || s.x < -20 || s.x > W + 20 ? 0 : intro;
    pin.style.opacity = op;
    const tab = op > 0.05 ? 0 : -1; if (pin.tabIndex !== tab) pin.tabIndex = tab; // off-frame pins leave the tab order
    if (RUNS[i].id === hotId) { tip.style.left = `${Math.max(150, Math.min(W - 150, s.x))}px`; tip.style.top = `${s.y}px`; }
  });
  const last = beads[beads.length - 1];
  if (pipState.x === null) pipState.x = beads[0].pos.x - 0.6;
  const px = pipState.standing ? last.pos.x - 0.28 : pipState.x;
  const z = wrackZ(px) + 0.18, p = { x: px, y: sandY(px, z), z };
  const s = project(p), dist = Math.hypot(p.x - 0.2, p.y - 1.35, p.z - 6.2), k = Math.min(1.6, 5.2 / dist);
  heroPip.style.transform = `translate(${(s.x - 30).toFixed(1)}px, ${(s.y - 50).toFixed(1)}px) scale(${k.toFixed(3)})`;
  heroPip.style.opacity = s.behind ? 0 : 1;
  card.classList.add("scene-on"); // pins and Pip become visible only once they have a place
}
(async () => {
  // Bead positions: solve, on the wrack line, for the world x that lands at each screen fraction.
  // ?scene=0 skips the 3D beach (for tests on machines without a GPU, and for very low-power devices).
  if (new URLSearchParams(location.search).get("scene") === "0") { card.classList.add("no-webgl"); return; }
  const { startScene: start } = await import("./scene.js");
  scene = await start({
    canvas, calm,
    beads: RUNS.map((r) => ({ id: r.id, color: r.color, x: 0 })),
    placeAt: FRACS(),
    onFrame: placeOverlays,
  });
  if (!scene) { card.classList.add("no-webgl"); return; }
  root.dataset.webgl = "ok";
  if (gsap && !calm) {
    scene.beads.forEach((b) => (b.intro = 0));
    gsap.to(scene.beads, { intro: 1, duration: 0.8, ease: "back.out(2)", stagger: 0.1, delay: 0.4 });
    const last = scene.beads[scene.beads.length - 1];
    gsap.to(pipState, { x: last.pos.x - 0.28, duration: 3.4, ease: "power2.out", delay: 0.5, onComplete: () => { pipState.standing = true; heroPip.innerHTML = pip("one", { dark: true, hidden: true }); } });
  } else { pipState.standing = true; heroPip.innerHTML = pip("one", { dark: true, hidden: true }); }
})();

// The panel: pick a watcher, see what the chains say about it now.
const sel = $("#p-watcher");
let lastBoard = null;
function renderPanel() {
  if (!sel.options.length) WATCHERS.forEach((w) => sel.add(new Option(w.name, w.id)));
  const d = lastBoard, w = d?.watchers.find((x) => x.id === sel.value) ?? WATCHERS.find((x) => x.id === sel.value);
  const status = w?.status ?? "unknown";
  $("#p-dot").innerHTML = dot(status);
  $("#p-addr").textContent = `Lasna · ${short(w.addr)}`;
  $("#p-explorer").innerHTML = `<a href="https://lasna.reactscan.net/address/${w.addr}" target="_blank" rel="noreferrer">explorer</a>`;
  const chips = [statusPill(status)];
  if (w.events !== undefined && w.events !== null) chips.push(`<span class="chip">${w.events} events left</span>`);
  if (w.id === "detection" && w.latched) chips.push(`<span class="chip">Latched</span>`);
  if (w.vaultFrozen) chips.push(`<span class="chip">Vault frozen</span>`);
  if (!d) chips.push(`<span class="chip">Reading…</span>`);
  $("#p-chips").innerHTML = chips.join("");
  $("#p-fuel").textContent = w.fuel ?? "–";
  $("#p-debt").textContent = w.debt ?? "–";
  const alt = $("#p-alt");
  if (status === "critical") { alt.textContent = "See why on the board"; alt.href = "#board"; } else { alt.textContent = "See the receipts"; alt.href = "#evidence"; }
}
sel.addEventListener("change", () => { renderPanel(); if (gsap && !calm) gsap.fromTo("#p-chips, .boxes", { opacity: 0.3, y: 4 }, { opacity: 1, y: 0, duration: 0.3, ease: "power2.out", stagger: 0.05 }); });

// The tiles under the hero reuse the three uses' drawings (art.js TILE_ART).
document.querySelectorAll("[data-ill]").forEach((el) => (el.innerHTML = TILE_ART[el.dataset.ill]));

// ---------------------------------------------------------------- Live reads (public RPCs, straight from the browser)
const RPC = { lasna: "https://lasna-rpc.rnk.dev/", base: "https://sepolia.base.org" };
const SYS = "0x8888888888888888888888888888888888888888";
const SEL = { debt: "0x9b6c56ec", reserves: "0xd66bd524", latched: "0xc08824ae", frozen: "0x054f7d9c", epochsCleared: "0xd4ef13ba" };
const pad = (a) => a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
const WATCHERS = [
  { id: "live", name: "Wrackline (live)", addr: "0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271" },
  { id: "demo", name: "Wrackline (failure demo)", addr: "0xab242cDf96b5826A495fD648c03e66713F265D92" },
  { id: "decision", name: "Breaker, decision", addr: "0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77", vault: "0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8" },
  { id: "detection", name: "Breaker, detection", addr: "0x0197f535f1B2d03243e01F081D0C796223ad62Ee", vault: "0x116e9c780f25e59e2548778201e3551450aBe5B8" },
  { id: "clearing", name: "Clearing engine", addr: "0xa2509cd51B69da47837DfeF553231A3033efcB3B" },
];
const COST = 20000000000000000n; // ~0.02 REACT per event, measured live
renderPanel();

async function batch(url, calls) {
  const body = calls.map((c, id) => ({ jsonrpc: "2.0", id, method: c[0], params: c[1] }));
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
    const out = await res.json();
    const byId = new Map((Array.isArray(out) ? out : []).map((r) => [r.id, r]));
    return calls.map((_, i) => { const r = byId.get(i); return r && r.result !== undefined ? BigInt(r.result === "0x" ? 0 : r.result) : null; });
  } catch { return calls.map(() => null); } finally { clearTimeout(t); }
}
const call = (to, data) => ["eth_call", [{ to, data }, "latest"]];
const fmt = (wei) => { const s = (Number(wei) / 1e18).toFixed(4); return s.replace(/0+$/, "").replace(/\.$/, ""); };

const answered = (xs) => (xs.every((x) => x !== null) ? "all" : xs.some((x) => x !== null) ? "some" : "none");
async function readBoard() {
  // Each call carries its key, so results are read by name, never by position.
  const W = Object.fromEntries(WATCHERS.map((w) => [w.id, w]));
  const lasna = WATCHERS.flatMap((w) => [[`${w.id}.bal`, ["eth_getBalance", [w.addr, "latest"]]], [`${w.id}.debt`, call(SYS, SEL.debt + pad(w.addr))], [`${w.id}.res`, call(SYS, SEL.reserves + pad(w.addr))]]);
  lasna.push(["latched", call(W.detection.addr, SEL.latched)], ["epochs", call(W.clearing.addr, SEL.epochsCleared)]);
  const base = [["frozen.decision", call(W.decision.vault, SEL.frozen)], ["frozen.detection", call(W.detection.vault, SEL.frozen)]];
  const [L, B] = await Promise.all([batch(RPC.lasna, lasna.map((c) => c[1])), batch(RPC.base, base.map((c) => c[1]))]);
  const v = Object.fromEntries([...lasna.map((c, i) => [c[0], L[i]]), ...base.map((c, i) => [c[0], B[i]])]);
  const latched = v.latched, epochs = v.epochs, frozen = { decision: v["frozen.decision"], detection: v["frozen.detection"] };
  const out = WATCHERS.map((w) => {
    const [bal, debt, res] = [v[`${w.id}.bal`], v[`${w.id}.debt`], v[`${w.id}.res`]];
    const base = { ...w, events: null, level: 0 };
    if (bal === null || debt === null || res === null) return { ...base, status: "unknown", head: "Couldn't read this. We won't call it healthy." };
    const fuel = bal + res, events = debt > 0n ? 0n : fuel / COST;
    const r = { ...base, events: Number(events), level: Math.min(100, Number(events) / 1.5), fuel: fmt(fuel), debt: fmt(debt),
      latched: w.id === "detection" ? latched : undefined, vaultFrozen: w.vault ? frozen[w.id] : undefined };
    if (debt > 0n) return { ...r, status: "critical", head: `Owes ${fmt(debt)} REACT. It hears nothing, and nothing else will tell you.` };
    if (fuel === 0n) return { ...r, status: "critical", head: "No REACT. It may hear one event, then go silent." };
    if (w.vault && frozen[w.id] === null) return { ...r, status: "unknown", head: "Couldn't read the guarded vault on Base." };
    if (w.id === "detection" && latched === null) return { ...r, status: "unknown", head: "Couldn't read the detector." };
    if (w.id === "clearing" && epochs === null) return { ...r, status: "unknown", head: "Couldn't read the engine's epoch count." };
    if (w.id === "detection" && latched) return { ...r, status: "warning", head: `Tripped and latched${frozen.detection ? ", vault frozen" : ""}. Won't trip again until re-armed.` };
    if (w.id === "decision" && frozen.decision) return { ...r, status: "warning", head: "Vault frozen on Base. A local guardian can unfreeze it." };
    if (events < 5n) return { ...r, status: "warning", head: `Fuel for about ${events} more events.` };
    const ok = { live: "Watching Cleara and Talos. Funded.", demo: "Recovered from the Run E debt. Funded.", decision: "Armed. Vault open on Base.", clearing: `${epochs} epoch${epochs === 1n ? "" : "s"} cleared. Funded.` };
    return { ...r, status: "ok", head: ok[w.id] };
  });
  // Overall is the worst station, ranked as in the SDK's monitorAll: ok < info < warning < unknown < critical.
  const overall = out.reduce((a, w) => (RANK[w.status] > RANK[a] ? w.status : a), "ok");
  return { watchers: out, overall, chains: { lasna: answered(L), base: answered(B) }, at: new Date() };
}

const RANK = { ok: 0, info: 1, warning: 2, unknown: 3, critical: 4 };
// Pip shows each station's state, including asleep beside Critical: that is the silent failure (skill decision A2).
const POSE = { ok: "one", info: "one", warning: "curious", unknown: "fog", critical: "sleep" };
const CHAIN_NAME = { lasna: "Lasna", base: "Base Sepolia" };
const MISSING = {
  lasna: { none: "Lasna didn't answer, so every watcher shows as unverified.", some: "Lasna answered only in part; what it didn't return shows as unverified." },
  base: { none: "Base Sepolia didn't answer, so the breakers' vault checks show as unverified.", some: "Base Sepolia answered only in part; what it didn't return shows as unverified." },
};
/** Which chains answered, said plainly. Never "read from both" when one failed. */
function freshness(d, time) {
  const keys = Object.keys(d.chains), read = keys.filter((k) => d.chains[k] !== "none"), partial = keys.filter((k) => d.chains[k] !== "all");
  if (!read.length) return "Couldn't reach Lasna or Base Sepolia. Nothing is shown as healthy.";
  const from = `Read ${time} from ${read.map((k) => CHAIN_NAME[k]).join(" and ")}.`;
  return partial.length ? `${from} ${partial.map((k) => MISSING[k][d.chains[k]]).join(" ")}` : `${from} Again in 30 s.`;
}
const grid = $("#board-grid");
function renderLive(d, animate) {
  const anyRead = d.chains.lasna !== "none" || d.chains.base !== "none";
  const healthy = d.watchers.filter((w) => RANK[w.status] < RANK.warning).length, unread = d.watchers.filter((w) => w.status === "unknown").length;
  const time = d.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const fresh = freshness(d, time);
  $("#row-healthy").innerHTML = `${anyRead ? healthy : "–"}<small>/5</small>`;
  $("#row-cap").textContent = anyRead ? "Watchers healthy" : "Couldn't read the chains";
  $("#row-note").textContent = !anyRead ? "Nothing is shown as healthy." : unread ? `${unread} unverified, not counted as healthy` : `Read ${time}`;
  lastBoard = d; renderPanel();
  $("#p-read").textContent = fresh;
  const before = new Map([...grid.children].map((c) => [c.dataset.id, c.getBoundingClientRect()]));
  grid.innerHTML = "";
  [...d.watchers].sort((a, b) => RANK[b.status] - RANK[a.status]).forEach((w) => {
    const c = document.createElement("article");
    c.className = `card station lift ${w.status}`; c.dataset.id = w.id;
    c.innerHTML = `<div class="top"><h3>${w.name}</h3>${statusPill(w.status)}</div><p class="head">${w.head}</p>
      <div class="row"><div class="bar ${w.status === "unknown" ? "dashed" : ""}"><div class="fill" style="--level:${w.level}%"></div><div class="mark"></div></div>
        <div><div class="num">${w.events ?? "–"}</div><div class="num-cap" style="font-size:12.5px;margin-top:2px">${w.events === null ? "not read" : "events of fuel left"}</div></div>
        <div class="pipbox">${pip(POSE[w.status], { hidden: true })}</div></div>
      <a class="small muted" style="text-decoration:none" href="https://lasna.reactscan.net/address/${w.addr}" target="_blank" rel="noreferrer">${short(w.addr)} on Lasna</a>`;
    grid.appendChild(c);
  });
  const summary = document.createElement("article");
  summary.className = "card dark"; summary.dataset.id = "summary";
  summary.style.cssText = "display:flex;flex-direction:column;min-height:200px";
  summary.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="micro">Overall</span>${statusPill(d.overall)}</div>
    <div style="margin-top:auto;display:flex;align-items:end;justify-content:space-between;gap:10px"><div><div class="num">${anyRead ? healthy : "–"}<small>/5</small></div><div class="num-cap" style="color:var(--on-dark2)">healthy right now</div></div>
    <div style="width:64px">${pip(POSE[d.overall], { dark: true, hidden: true })}</div></div>
    <p class="small" style="color:var(--on-dark2);margin-top:14px">${fresh} Worst first.</p>`;
  grid.appendChild(summary);
  if (animate && gsap && !calm) [...grid.children].forEach((c) => {
    const a = before.get(c.dataset.id), b = c.getBoundingClientRect();
    if (a && (a.left !== b.left || a.top !== b.top)) gsap.from(c, { x: a.left - b.left, y: a.top - b.top, duration: 0.6, ease: "power3.out" });
  });
}
let first = true, lastPoll = 0;
async function poll() { lastPoll = Date.now(); const d = await readBoard(); renderLive(d, !first); if (first) { first = false; dropNavBead(); } }
// Every 30 s while the tab is visible; a hidden tab doesn't poll, and catches up when it is shown again.
poll(); setInterval(() => { if (!document.hidden) poll(); }, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastPoll > 30000) poll(); });

// ---------------------------------------------------------------- Three uses: each illustration plays once as it comes into view
function onView(sel, fn) { const t = $(sel); if (!t) return; if (!gsap || !ST || calm) return fn(true); ST.create({ trigger: t, start: "top 75%", once: true, onEnter: () => fn(false) }); }
onView('#uses [data-use="release"]', (instant) => {
  const d = instant ? 0 : 1, s = '#uses [data-use="release"] ';
  gsap?.timeline().to(s + ".gate-l", { x: -34, duration: 0.8 * d, ease: "power3.inOut" }).to(s + ".gate-r", { x: 34, duration: 0.8 * d, ease: "power3.inOut" }, "<")
    .fromTo(s + ".coin", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.5 * d, ease: "back.out(2)" }, "-=.2");
});
onView('#uses [data-use="freeze"]', (instant) => {
  const d = instant ? 0 : 1, s = '#uses [data-use="freeze"] ';
  gsap?.timeline().to(s + ".gate", { y: 58, duration: 0.9 * d, ease: "bounce.out" }).to(s + ".wl", { attr: { y: 52, height: 68 }, duration: 1.2 * d, ease: "power2.out" }, "<.2");
});
onView('#uses [data-use="net"]', (instant) => {
  const d = instant ? 0 : 1, s = '#uses [data-use="net"] ';
  gsap?.timeline().to(s + ".gross", { opacity: 0.15, duration: 0.6 * d }).set(s + ".netl", { opacity: 1 })
    .fromTo(s + ".netl path", { strokeDasharray: 200, strokeDashoffset: 200 }, { strokeDashoffset: 0, duration: 0.9 * d, stagger: 0.15 * d, ease: "power2.out" });
});

// ---------------------------------------------------------------- Run E story
const story = $("#story"), awake = $("#s-awake"), asleep = $("#s-asleep");
const inner = (h) => h.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
awake.innerHTML = inner(pip("one", { dark: true })); asleep.innerHTML = inner(pip("sleep", { dark: true }));
if (calm || !gsap || !ST) {
  story.classList.add("static");
  gsap?.set(asleep, { opacity: 1 }); gsap?.set(awake, { opacity: 0 }); gsap?.set("#s-debt, #s-card", { opacity: 1 });
} else {
  const caps = [...story.querySelectorAll(".cap")], ev = [...story.querySelectorAll("#ev .e")];
  const tl = gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: story, start: "top top+=90", end: "bottom bottom", scrub: 0.6 } });
  const swap = (i, at) => tl.to(caps[i - 1], { opacity: 0, y: -12, duration: 0.3 }, at).fromTo(caps[i], { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, at + 0.15);
  tl.to({}, { duration: 1 }); swap(1, 1);
  // Run E's watch never had fuel: the tube starts empty, and its outline turns amber as the caption says so.
  tl.to("#s-tube", { attr: { stroke: C.amber }, duration: 0.4 }, 1.2); swap(2, 3.2);
  tl.fromTo(ev[0], { attr: { cx: -20 } }, { attr: { cx: 274 }, duration: 1.1 }, 3.2).to(ev[0], { attr: { r: 4 }, fill: C.red, duration: 0.2 }, 4.3)
    .to("#s-debt", { opacity: 1, duration: 0.3 }, 4.3).to("#s-tube", { attr: { stroke: C.red }, duration: 0.2 }, 4.3);
  swap(3, 4.8);
  tl.to(awake, { opacity: 0, duration: 0.5 }, 5).to(asleep, { opacity: 1, duration: 0.5 }, 5).to(ev[0], { opacity: 0, duration: 0.3 }, 5);
  // One more event passes and is lost (Run E's event 2). It was never replayed.
  ev.slice(1).forEach((e, i) => tl.fromTo(e, { attr: { cx: -20 }, opacity: 1 }, { attr: { cx: 680 }, duration: 1.6 }, 5.6 + i * 0.55).to(e, { fill: C.ink2, duration: 0.2 }, 5.6 + i * 0.55 + 0.75));
  swap(4, 8.2);
  tl.fromTo("#s-card", { opacity: 0, y: 60 }, { opacity: 1, y: 34, duration: 0.6, ease: "power3.out" }, 8.4).to({}, { duration: 1.2 });
}

// ---------------------------------------------------------------- Evidence carousel: scroll-snap, arrows, keyboard, mouse drag
const track = $("#track");
// All slides are light: the status pill carries critical, and the section keeps one dark card at most (skill decision A1).
track.innerHTML = RUNS.map((r, i) => `<article class="card run" aria-roledescription="slide" aria-label="Run ${r.id}, ${i + 1} of ${RUNS.length}">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">${statusPill(r.status, r.use)}<span class="micro muted">Run ${r.id}</span></div>
  <h3>${r.title}</h3><p>${r.detail}</p>
  <div class="legs">${r.legs.map(([what, ch, h]) => `<a href="${EXP[ch] + h}" target="_blank" rel="noreferrer">${chainLogo(ch, 18, { label: true })}<span class="what">${what}</span><span class="mono">${short(h)}</span>${ARROW}</a>`).join("")}</div>
</article>`).join("");
const cards = [...track.children], count = $("#car-count"), prev = $("#car-prev"), next = $("#car-next");
const step = () => cards[0].getBoundingClientRect().width + 14;
const index = () => Math.round(track.scrollLeft / step());
let shown = -1; // the live region is rewritten only when the slide changes, not on every scroll frame
const sync = () => {
  const i = Math.min(index(), RUNS.length - 1);
  if (i !== shown) { shown = i; count.textContent = `Run ${RUNS[i].id} · ${i + 1} of ${RUNS.length}`; }
  prev.disabled = i <= 0; next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
};
const go = (dir) => track.scrollBy({ left: dir * step(), behavior: calm ? "auto" : "smooth" });
prev.addEventListener("click", () => go(-1)); next.addEventListener("click", () => go(1));
track.addEventListener("scroll", () => requestAnimationFrame(sync), { passive: true });
track.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); } });
let drag = null;
track.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse" || e.button !== 0) return; drag = { x: e.clientX, left: track.scrollLeft, moved: false }; });
addEventListener("pointermove", (e) => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 4) { drag.moved = true; track.classList.add("dragging"); } track.scrollLeft = drag.left - dx; });
addEventListener("pointerup", () => { if (!drag) return; const moved = drag.moved; drag = null; track.classList.remove("dragging"); if (moved) track.scrollTo({ left: index() * step(), behavior: calm ? "auto" : "smooth" }); });
sync();

// ---------------------------------------------------------------- Builders: tabs with a sliding white pill
const SNIP = {
  sdk: `<span class="c">// From the repo for now (packages/sdk). On npm after the audit.</span>
<span class="k">import</span> { createClients, monitorAll, breaker, DEPLOYMENTS } <span class="k">from</span> <span class="s">"@wrackline/sdk"</span>;

<span class="k">const</span> clients = createClients();
<span class="k">const</span> report = <span class="k">await</span> monitorAll(clients);   <span class="c">// ok | warning | unknown | critical</span>

<span class="c">// Prepared, never signed. Your wallet signs it.</span>
<span class="k">const</span> tx = breaker.prepareTrip(
  DEPLOYMENTS.breaker.sepolia.controller, DEPLOYMENTS.breaker.scope, <span class="s">"suspected exploit"</span>);`,
  mcp: `<span class="c">// Any MCP client. 30 read and prepare tools; the write tool is hidden unless enabled.</span>
{
  <span class="s">"mcpServers"</span>: {
    <span class="s">"wrackline"</span>: { <span class="s">"command"</span>: <span class="s">"node"</span>, <span class="s">"args"</span>: [<span class="s">"packages/mcp/dist/cli.js"</span>] }
  }
}
<span class="c">// wrackline_monitor · breaker_diagnose · breaker_prepare_trip · clearing_preview · …</span>`,
  api: `<span class="c"># Loopback by default. Writes are off unless WRACKLINE_ENABLE_WRITE=1.</span>
curl -s localhost:8787/v1/monitor | jq <span class="s">'.result.overall'</span>

curl -s -X POST localhost:8787/v1/breaker/prepare/trip \\
  -H <span class="s">'content-type: application/json'</span> -d <span class="s">'{"reason":"suspected exploit"}'</span>
<span class="c"># Returns an unsigned transaction. Sign it yourself, then POST /v1/transactions/send.</span>`,
};
const tabs = [...document.querySelectorAll("#tabs button")], code = $("#code");
const tabHl = slidingHighlight($("#tabs"), []);
/** Roving tabindex: only the selected tab is a Tab stop. Arrows, Home and End move and select. */
function rove(list, e, select) {
  const i = list.findIndex((t) => t.getAttribute("aria-selected") === "true");
  const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key];
  if (j === undefined) return;
  e.preventDefault();
  const n = list[(j + list.length) % list.length]; n.focus(); select(n);
}
function selectTab(list, b, panel) {
  list.forEach((t) => { const on = t === b; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; });
  panel.setAttribute("aria-labelledby", b.id);
}
function setTab(b) {
  selectTab(tabs, b, code);
  tabHl.set(b);
  const swap = () => (code.innerHTML = SNIP[b.dataset.tab]);
  if (gsap && !calm) gsap.timeline().to(code, { opacity: 0, y: 4, duration: 0.12, onComplete: swap }).to(code, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" });
  else swap();
}
tabs.forEach((b) => b.addEventListener("click", () => setTab(b)));
$("#tabs").addEventListener("keydown", (e) => rove(tabs, e, setTab));
code.innerHTML = SNIP.sdk;
document.fonts?.ready.then(() => { tabHl.set(tabs[0]); ST?.refresh(); });

// ---------------------------------------------------------------- How it works: one diagram, three uses
(() => {
  const HOW = {
    release: { run: "Recorded as Run 1. Run 2 did the same from a Talos recovery on Base Sepolia", a: "sepolia", c: "base",
      aTitle: "A settlement executes", aBody: "Cleara's adapter emits SettlementExecuted for an obligation a sponsor already committed a payout to.", aCode: "SettlementExecuted(obligationId, …)",
      bTitle: "The watch hears it", bBody: "WracklineWatch's react() checks the origin and the minimum amount, then asks Reactive Network for a callback to the gate.", bCode: "WracklineWatch.react() · Seen, Requested",
      cTitle: "The payout is released", cBody: "The gate checks the callback came from the proxy and the right watch, pays the beneficiary, and leaves the receipt.", cCode: "WracklineGate · Wracklined" },
    freeze: { run: "Recorded as Runs G and H", a: "sepolia", c: "base",
      aTitle: "A guardian trips, or a rule breaks", aBody: "A guardian calls trip() on the controller, or a withdrawal over the cap is emitted on the watched contract.", aCode: "BreakerTripped · Withdrawal(…)",
      bTitle: "The breaker fans out", bBody: "BreakerWatch (a decision) or DetectionWatch (a rule breach) requests a freeze on every destination chain at once.", bCode: "react() · FreezeRequested",
      cTitle: "Guarded contracts freeze", cBody: "The receiver records the freeze. In a contract that inherits Guardable, every function marked whenNotFrozen refuses to run until a local, timelocked unfreeze.", cCode: "BreakerReceiver · Frozen" },
    net: { run: "Recorded as Run I", a: "base", c: "base",
      aTitle: "An epoch is closed", aBody: "Debtors registered what they owe on the ledger. The clearer closes the epoch and announces how many there are.", aCode: "ObligationRegistered ×3 · ClearingRequested",
      bTitle: "The engine nets it", bBody: "ClearingEngine waits until it has seen every obligation, in any order, then works out the net payments.", bCode: "react() · EpochCleared(0, 3, 2)",
      cTitle: "Only the net moves", cBody: "The settlement vault moves the net: 240 owed, 40 paid. A payer short of funds leaves a recorded shortfall, not a revert.", cCode: "SettlementVault · Settled" },
  };
  const CN = { sepolia: "Ethereum Sepolia", base: "Base Sepolia" };
  const flow = $("#how-flow"), tabsEl = $("#how-tabs"), tabsB = [...tabsEl.querySelectorAll("button")];
  const hl = slidingHighlight(tabsEl, []);
  const fill = (u) => {
    const d = HOW[u];
    flow.querySelectorAll("[data-k]").forEach((el) => (el.textContent = d[el.dataset.k]));
    flow.querySelector("[data-chain-a]").innerHTML = `${chainLogo(d.a, 22)}${CN[d.a]}`;
    flow.querySelector("[data-chain-c]").innerHTML = `${chainLogo(d.c, 22)}${CN[d.c]}`;
    $("#how-run").textContent = d.run;
  };
  const set = (b) => {
    selectTab(tabsB, b, flow);
    hl.set(b);
    const texts = flow.querySelectorAll("[data-k], [data-chain-a], [data-chain-c]");
    if (gsap && !calm) gsap.timeline().to(texts, { opacity: 0, y: -4, duration: 0.12, ease: "power1.in" })
      .add(() => fill(b.dataset.use)).to(texts, { opacity: 1, y: 0, duration: 0.28, ease: "power3.out", stagger: 0.015 });
    else fill(b.dataset.use);
  };
  tabsB.forEach((b) => b.addEventListener("click", () => set(b)));
  tabsEl.addEventListener("keydown", (e) => rove(tabsB, e, set));
  fill("release");
  document.fonts?.ready.then(() => hl.set(tabsB[0]));

  // The event travels: solid to Reactive, dashed to the destination, and the receipt lights only once it "lands".
  if (!gsap || calm) { flow.querySelectorAll(".receipt i").forEach((i) => Object.assign(i.style, { opacity: 1, transform: "none" })); return; }
  const [c1, c2] = flow.querySelectorAll(".conn"), p1 = c1.querySelector(".pulse"), p2 = c2.querySelector(".pulse");
  const rec = flow.querySelector(".receipt i"), bStage = flow.querySelector('[data-stage="b"]');
  const vertical = () => matchMedia("(max-width: 960px)").matches;
  const along = (conn) => (vertical() ? { top: conn.clientHeight - 12 } : { left: conn.clientWidth - 12 });
  const start = () => (vertical() ? { top: 0, left: -5 } : { left: 0, top: -5 });
  const loop = gsap.timeline({ repeat: -1, repeatDelay: 0.6, paused: true })
    .set([p1, p2], { opacity: 0 }).set(rec, { opacity: 0.25, scale: 0.7 })
    .add(() => { gsap.set(p1, start()); gsap.set(p2, start()); })
    .to(p1, { opacity: 1, duration: 0.12 })
    .to(p1, { ...along(c1), duration: 0.7, ease: "power2.inOut" })
    .to(p1, { opacity: 0, duration: 0.12 })
    .fromTo(bStage, { boxShadow: `0 0 0 0 ${alpha(C.teal, 0)}` }, { boxShadow: `0 0 0 6px ${alpha(C.teal, 0.35)}`, duration: 0.25, yoyo: true, repeat: 1, ease: "power1.inOut" }, "<")
    .to(p2, { opacity: 1, duration: 0.12 })
    .to(p2, { ...along(c2), duration: 0.9, ease: "power1.inOut" })
    .to(p2, { opacity: 0, duration: 0.12 })
    .to(rec, { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(3)" }, "<")
    .to({}, { duration: 1.4 });
  if (ST) ST.create({ trigger: flow, start: "top 80%", end: "bottom 10%", onToggle: (s) => (s.isActive ? loop.play() : loop.pause()) });
  else loop.play();
})();

// ---------------------------------------------------------------- FAQ: opens like the nav panel (same timings)
(() => {
  const D = calm || !gsap ? 0 : 1;
  document.querySelectorAll("#faq-list .qa").forEach((qa) => {
    const btn = qa.querySelector("button"), ans = qa.querySelector(".ans"), inner = ans.firstElementChild, chev = btn.querySelector(".chev");
    // Closed answers are `hidden`, so screen readers in browse mode skip them. hidden comes off before the open tween
    // and goes back on after the close tween.
    btn.addEventListener("click", () => {
      const open = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", String(open)); qa.classList.toggle("open", open);
      if (open) ans.hidden = false;
      if (!gsap) { ans.style.height = open ? "auto" : "0px"; ans.hidden = !open; return; }
      gsap.ticker.tick();
      gsap.to(chev, { rotate: open ? 180 : 0, transformOrigin: "50% 50%", duration: 0.26 * D, ease: "power3.out" });
      if (open) {
        gsap.timeline().fromTo(ans, { height: 0 }, { height: inner.offsetHeight, duration: 0.4 * D, ease: "power3.out", onComplete: () => (ans.style.height = "auto") })
          .fromTo(inner, { opacity: 0, y: -6, filter: "blur(2px)" }, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.2 * D, ease: "power1.out" }, 0.08 * D);
      } else {
        gsap.timeline({ onComplete: () => { if (btn.getAttribute("aria-expanded") !== "true") ans.hidden = true; } })
          .to(inner, { opacity: 0, duration: 0.06 * D }).fromTo(ans, { height: ans.offsetHeight }, { height: 0, duration: 0.14 * D, ease: "none" }, 0.015 * D);
      }
    });
  });
})();
