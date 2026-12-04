import { C, TILE_ART, alpha, chainLogo, dot, paint, pauseOffscreen, pip, statusPill } from "../art.js";
import {
  $, ARROW, CHAINS, RUNS, SEL, SYSTEM, WATCHERS, REACT_PER_EVENT, ST, addressUrl, answered, art, byWorst, calmToggle, dropBead, drawLogo, ethCall,
  fillSummary, flip, fmtReact, getBalance, gsap, h, healthyCount, idleAndVisible, motion, pad, paintArrows, rects, rpcBatch, sceneAllowed, short,
  slidingHighlight, smoothScroll, stationCard, statusAnnouncer, storyTimeline, txUrl, worst,
} from "../shared.js";
import { sandY, wrackZ } from "./scene.js";

const root = document.documentElement;
paintArrows();
paint();
pauseOffscreen();

// ---------------------------------------------------------------- Calm, Lenis, nav
calmToggle($("#calm"));
smoothScroll();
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
})();

drawLogo($(".nav .logo .mark"), 0.15);

// ---------------------------------------------------------------- Hero: the beach scene, its pins, Pip and the panel
const card = $(".hero-card"), canvas = $("#beach"), pinsEl = $("#pins"), tip = $("#tip"), heroPip = $("#hero-pip");
const mobile = () => card.clientWidth < 700;
// Where the beads sit across the frame: clear of the panel on the right.
const FRACS = () => RUNS.map((_, i) => (mobile() ? 0.1 + (0.8 * i) / (RUNS.length - 1) : 0.07 + (0.6 * i) / (RUNS.length - 1)));
const receiptUrl = (r) => txUrl(r.receipt[0], r.receipt[1]);
const pins = RUNS.map((r) => {
  const a = document.createElement("a");
  a.className = "pin"; a.href = receiptUrl(r); a.target = "_blank"; a.rel = "noreferrer";
  a.setAttribute("aria-label", `Run ${r.id}: ${r.title}. Open the receipt in the explorer.`);
  a.innerHTML = `<span class="bub"><span><i style="background:${r.color};box-shadow:0 0 6px ${r.color}"></i>${r.id}</span></span><span class="stem"></span>`;
  pinsEl.appendChild(a);
  return a;
});
// The static hero (no WebGL, ?scene=0, Calm water or reduced motion) shows the same eight receipts as a row of links.
$("#receipts-list").innerHTML = RUNS.map((r) => `<li><a href="${receiptUrl(r)}" target="_blank" rel="noreferrer"
  aria-label="Run ${r.id} · ${r.use}: ${r.title}. Opens the receipt in the explorer."><i style="background:${r.color}"></i>Run ${r.id} · ${r.use}</a></li>`).join("");
let scene = null, hotId = null;
function showTip(i) {
  const r = RUNS[i], [chain, hash] = r.receipt;
  tip.innerHTML = `${statusPill(r.status, `Run ${r.id} · ${r.use}`)}<div class="t">${r.title}</div><div class="d">${r.detail}</div>
    <div class="h">${chainLogo(chain, 16)}${CHAINS[chain].short} · <span class="mono">${short(hash)}</span></div>`;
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
const standPip = () => { pipState.standing = true; heroPip.innerHTML = pip("one", { dark: true, hidden: true }); };
function placeOverlays({ project, beads }) {
  const W = canvas.clientWidth;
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
  card.classList.add("scene-on"); // pins, Pip and the canvas become visible only once they have a place
}
// The scene loads lazily (audit F-17): after the page's load event, once the hero is on screen and the browser is idle.
// Until then, and for good when it isn't allowed (sceneAllowed() in shared.js), the card shows the static hero.
let sceneState = "idle"; // idle → waiting → loading → on | failed
async function startHeroScene() {
  if (sceneState !== "idle") return;
  sceneState = "waiting";
  card.classList.remove("no-webgl");
  await idleAndVisible(card);
  if (!sceneAllowed()) { sceneState = "idle"; card.classList.add("no-webgl"); return; } // the setting changed while waiting
  sceneState = "loading";
  const { startScene } = await import("./scene.js");
  scene = await startScene({ canvas, beads: RUNS.map((r) => ({ id: r.id, color: r.color, x: 0 })), placeAt: FRACS(), onFrame: placeOverlays });
  if (!scene) { sceneState = "failed"; card.classList.add("no-webgl"); return; }
  sceneState = "on"; root.dataset.webgl = "ok";
  if (motion.calm) { standPip(); scene.pause(); return; }
  if (gsap) {
    scene.beads.forEach((b) => (b.intro = 0));
    gsap.to(scene.beads, { intro: 1, duration: 0.8, ease: "back.out(2)", stagger: 0.1, delay: 0.4 });
    const last = scene.beads[scene.beads.length - 1];
    gsap.to(pipState, { x: last.pos.x - 0.28, duration: 3.4, ease: "power2.out", delay: 0.5, onComplete: standPip });
  } else standPip();
  scene.play();
}
if (sceneAllowed()) startHeroScene(); else card.classList.add("no-webgl");
motion.onChange((calm) => {
  if (sceneState === "on") { if (calm) scene.pause(); else scene.play(); }
  else if (!calm && sceneState === "idle" && sceneAllowed()) startHeroScene();
});

// The panel: pick a watcher, see what the chains say about it now. Values from the chains are set as text (audit F-14).
const sel = $("#p-watcher");
WATCHERS.forEach((w) => sel.add(new Option(w.name, w.id)));
let lastBoard = null;
function renderPanel() {
  const d = lastBoard, w = d?.watchers.find((x) => x.id === sel.value) ?? WATCHERS.find((x) => x.id === sel.value);
  const status = w?.status ?? "unknown";
  $("#p-dot").replaceChildren(art(dot(status)));
  $("#p-addr").textContent = `${CHAINS.lasna.short} · ${short(w.addr)}`;
  $("#p-explorer").replaceChildren(h("a", { href: addressUrl("lasna", w.addr), target: "_blank", rel: "noreferrer" }, "explorer"));
  const chip = (text) => h("span", { class: "chip" }, text);
  $("#p-chips").replaceChildren(...[art(statusPill(status)),
    w.events !== undefined && w.events !== null && chip(`${w.events} events left`),
    w.id === "detection" && w.latched && chip("Latched"),
    w.vaultFrozen && chip("Vault frozen"),
    !d && chip("Reading…")].filter((x) => x instanceof Node));
  $("#p-fuel").textContent = w.fuel ?? "–";
  $("#p-debt").textContent = w.debt ?? "–";
  const alt = $("#p-alt");
  if (status === "critical") { alt.textContent = "See why on the board"; alt.href = "#board"; } else { alt.textContent = "See the receipts"; alt.href = "#evidence"; }
}
sel.addEventListener("change", () => { renderPanel(); if (gsap && !motion.calm) gsap.fromTo("#p-chips, .boxes", { opacity: 0.3, y: 4 }, { opacity: 1, y: 0, duration: 0.3, ease: "power2.out", stagger: 0.05 }); });
renderPanel();

// The tiles under the hero reuse the three uses' drawings (art.js TILE_ART).
document.querySelectorAll("[data-ill]").forEach((el) => (el.innerHTML = TILE_ART[el.dataset.ill]));

// ---------------------------------------------------------------- Live reads (public RPCs, straight from the browser)
async function readBoard() {
  // Every call carries its key, so results are read by name, never by position (audit F-34).
  const W = Object.fromEntries(WATCHERS.map((w) => [w.id, w]));
  const lasna = [
    ...WATCHERS.flatMap((w) => [getBalance(`${w.id}.bal`, w.addr), ethCall(`${w.id}.debt`, SYSTEM, SEL.debt + pad(w.addr)), ethCall(`${w.id}.res`, SYSTEM, SEL.reserves + pad(w.addr))]),
    ethCall("latched", W.detection.addr, SEL.latched), ethCall("epochs", W.clearing.addr, SEL.epochsCleared),
  ];
  const base = [ethCall("frozen.decision", W.decision.vault, SEL.frozen), ethCall("frozen.detection", W.detection.vault, SEL.frozen)];
  const [L, B] = await Promise.all([rpcBatch(CHAINS.lasna.rpc, lasna), rpcBatch(CHAINS.base.rpc, base)]);
  const v = { ...L, ...B }, { latched, epochs } = v, frozen = { decision: v["frozen.decision"], detection: v["frozen.detection"] };
  const out = WATCHERS.map((w) => {
    const [bal, debt, res] = [v[`${w.id}.bal`], v[`${w.id}.debt`], v[`${w.id}.res`]];
    const base = { ...w, events: null, level: 0 };
    if (bal === null || debt === null || res === null) return { ...base, status: "unknown", head: "Couldn't read this. We won't call it healthy." };
    const fuel = bal + res, events = debt > 0n ? 0n : fuel / REACT_PER_EVENT;
    const r = { ...base, events: Number(events), level: Math.min(100, Number(events) / 1.5), fuel: fmtReact(fuel), debt: fmtReact(debt),
      latched: w.id === "detection" ? latched : undefined, vaultFrozen: w.vault ? frozen[w.id] : undefined };
    if (debt > 0n) return { ...r, status: "critical", head: `Owes ${fmtReact(debt)} REACT. It hears nothing, and nothing else will tell you.` };
    if (fuel === 0n) return { ...r, status: "critical", head: "No REACT. It may hear one event, then go silent." };
    if (w.vault && frozen[w.id] === null) return { ...r, status: "unknown", head: "Couldn't read the guarded vault on Base." };
    if (w.id === "detection" && latched === null) return { ...r, status: "unknown", head: "Couldn't read the detector." };
    if (w.id === "clearing" && epochs === null) return { ...r, status: "unknown", head: "Couldn't read the engine's epoch count." };
    if (w.id === "detection" && latched) return { ...r, status: "warning", head: `Tripped and latched${frozen.detection ? ", vault frozen" : ""}. Won't trip again until re-armed.` };
    if (w.id === "decision" && frozen.decision) return { ...r, status: "warning", head: "Vault frozen on Base. A local guardian can unfreeze it." };
    if (events < 5n) return { ...r, status: "warning", head: `Fuel for about ${events} more events.` };
    const ok = { live: "Watching Cleara and Talos. Funded.", decision: "Armed. Vault open on Base.", clearing: `${epochs} epoch${epochs === 1n ? "" : "s"} cleared. Funded.` };
    return { ...r, status: "ok", head: ok[w.id] };
  });
  // Overall is the worst station, ranked as in the SDK's monitorAll: ok < info < warning < unknown < critical.
  return { watchers: out, overall: worst(out.map((w) => w.status)), chains: { lasna: answered(L), base: answered(B) }, at: new Date() };
}

const MISSING = {
  lasna: { none: "Lasna didn't answer, so every watcher shows as unverified.", some: "Lasna answered only in part; what it didn't return shows as unverified." },
  base: { none: "Base Sepolia didn't answer, so the breakers' vault checks show as unverified.", some: "Base Sepolia answered only in part; what it didn't return shows as unverified." },
};
/** Which chains answered, said plainly. Never "read from both" when one failed. */
function freshness(d, time) {
  const keys = Object.keys(d.chains), read = keys.filter((k) => d.chains[k] !== "none"), partial = keys.filter((k) => d.chains[k] !== "all");
  if (!read.length) return "Couldn't reach Lasna or Base Sepolia. Nothing is shown as healthy.";
  const from = `Read ${time} from ${read.map((k) => CHAINS[k].short).join(" and ")}.`;
  return partial.length ? `${from} ${partial.map((k) => MISSING[k][d.chains[k]]).join(" ")}` : `${from} Again in 30 s.`;
}
const grid = $("#board-grid");
const announce = statusAnnouncer($("#board-live")); // one polite region; it speaks only when a status changes (audit F-25)
function renderLive(d, animate) {
  const anyRead = d.chains.lasna !== "none" || d.chains.base !== "none";
  const healthy = healthyCount(d.watchers), unread = d.watchers.filter((w) => w.status === "unknown").length;
  const time = d.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const fresh = freshness(d, time);
  $("#row-healthy").replaceChildren(anyRead ? String(healthy) : "–", h("small", {}, `/${WATCHERS.length}`));
  $("#row-cap").textContent = anyRead ? "Watchers healthy" : "Couldn't read the chains";
  $("#row-note").textContent = !anyRead ? "Nothing is shown as healthy." : unread ? `${unread} unverified, not counted as healthy` : `Read ${time}`;
  lastBoard = d; renderPanel();
  $("#p-read").textContent = fresh;
  const before = rects(grid);
  const summary = h("article", { class: "card dark", dataset: { id: "summary" }, style: "display:flex;flex-direction:column;min-height:200px" });
  fillSummary(summary, { overall: d.overall, healthy: anyRead ? healthy : "–", total: WATCHERS.length, caption: "healthy right now", note: `${fresh} Worst first.` });
  grid.replaceChildren(...byWorst(d.watchers).map((w) => stationCard({ ...w, big: w.events ?? "–", unit: w.events === null ? "not read" : "events of fuel left",
    link: { href: addressUrl("lasna", w.addr), text: `${short(w.addr)} on Lasna` } })), summary);
  if (animate) flip(grid, before);
  announce(d.watchers, d.overall);
}
let first = true, lastPoll = 0;
async function poll() { lastPoll = Date.now(); const d = await readBoard(); renderLive(d, !first); if (first) { first = false; dropBead(); } }
// Every 30 s while the tab is visible; a hidden tab doesn't poll, and catches up when it is shown again.
poll(); setInterval(() => { if (!document.hidden) poll(); }, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - lastPoll > 30000) poll(); });

// ---------------------------------------------------------------- Three uses: each illustration plays once as it comes into view
function onView(sel, fn) { const t = $(sel); if (!t) return; if (!gsap || !ST || motion.calm) return fn(true); ST.create({ trigger: t, start: "top 75%", once: true, onEnter: () => fn(motion.calm) }); }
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

// ---------------------------------------------------------------- Run E story (shared with the moodboard)
storyTimeline($("#story"));

// ---------------------------------------------------------------- Evidence carousel: scroll-snap, arrows, keyboard, mouse drag
const track = $("#track");
// All slides are light: the status pill carries critical, and the section keeps one dark card at most (skill decision A1).
track.innerHTML = RUNS.map((r, i) => `<article class="card run" aria-roledescription="slide" aria-label="Run ${r.id}, ${i + 1} of ${RUNS.length}">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">${statusPill(r.status, r.use)}<span class="micro muted">Run ${r.id}</span></div>
  <h3>${r.title}</h3><p>${r.detail}</p>
  <div class="legs">${r.legs.map(([what, ch, hash]) => `<a href="${txUrl(ch, hash)}" target="_blank" rel="noreferrer">${chainLogo(ch, 18, { label: true })}<span class="what">${what}</span><span class="mono">${short(hash)}</span>${ARROW}</a>`).join("")}</div>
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
const behavior = () => (motion.calm ? "auto" : "smooth");
const go = (dir) => track.scrollBy({ left: dir * step(), behavior: behavior() });
prev.addEventListener("click", () => go(-1)); next.addEventListener("click", () => go(1));
track.addEventListener("scroll", () => requestAnimationFrame(sync), { passive: true });
track.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); } });
let drag = null;
track.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse" || e.button !== 0) return; drag = { x: e.clientX, left: track.scrollLeft, moved: false }; });
addEventListener("pointermove", (e) => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 4) { drag.moved = true; track.classList.add("dragging"); } track.scrollLeft = drag.left - dx; });
addEventListener("pointerup", () => { if (!drag) return; const moved = drag.moved; drag = null; track.classList.remove("dragging"); if (moved) track.scrollTo({ left: index() * step(), behavior: behavior() }); });
sync();

// ---------------------------------------------------------------- Builders: tabs with a sliding white pill
const SNIP = {
  sdk: `<span class="c">// from the repo until npm (packages/sdk; npm after the audit)</span>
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
  if (gsap && !motion.calm) gsap.timeline().to(code, { opacity: 0, y: 4, duration: 0.12, onComplete: swap }).to(code, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" });
  else swap();
}
tabs.forEach((b) => b.addEventListener("click", () => setTab(b)));
$("#tabs").addEventListener("keydown", (e) => rove(tabs, e, setTab));
code.innerHTML = SNIP.sdk;
document.fonts?.ready.then(() => { tabHl.set(tabs[0]); ST?.refresh(); });

// ---------------------------------------------------------------- How it works: one diagram, three uses
(() => {
  const HOW = {
    release: { run: "Drawn from Run 1 (Cleara on Sepolia). Run 2 did the same from a Talos recovery on Base Sepolia", a: "sepolia", c: "base",
      aTitle: "A settlement executes", aBody: "Cleara's adapter emits SettlementExecuted for an obligation a sponsor already committed a payout to.", aCode: "SettlementExecuted(obligationId, …)",
      bTitle: "The watch hears it", bBody: "WracklineWatch's react() checks the origin and the minimum amount, then asks Reactive Network for a callback to the gate.", bCode: "WracklineWatch.react() · Seen, Requested",
      cTitle: "Proven, then released", cBody: "The gate checks the callback came from the proxy and the right watch and records the proof. Then anyone sends release(), which can only pay the commitment's beneficiary, and the receipt is left.", cCode: "WracklineGate · Proven, then Wracklined" },
    freeze: { run: "Recorded as Runs G and H", a: "sepolia", c: "base",
      aTitle: "A guardian trips, or a rule breaks", aBody: "A guardian calls trip() on the controller, or a withdrawal over the cap is emitted on the watched contract.", aCode: "BreakerTripped · Withdrawal(…)",
      bTitle: "The breaker fans out", bBody: "BreakerWatch (a decision) or DetectionWatch (a rule breach) requests a freeze on every destination chain at once.", bCode: "react() · FreezeRequested",
      cTitle: "Guarded contracts freeze", cBody: "The receiver records the freeze. In a contract that inherits Guardable, every function marked whenNotFrozen refuses to run until a local, timelocked unfreeze.", cCode: "BreakerReceiver · Frozen" },
    net: { run: "Recorded as Run I", a: "base", c: "base",
      aTitle: "An epoch is closed", aBody: "Debtors deposited first, then registered what they owe; the vault locked each amount. The clearer closes the epoch and announces how many there are.", aCode: "ObligationRegistered ×3 · ClearingRequested",
      bTitle: "The engine nets it", bBody: "ClearingEngine waits until it has seen every obligation, in any order, then works out the net payments.", bCode: "react() · EpochCleared(0, 3, 2)",
      cTitle: "Only the net moves", cBody: "The settlement vault pays the net out of the locks, then returns what is left: 240 owed, 40 paid. A payer can't come up short, because every debt was locked when it was registered.", cCode: "SettlementVault · Settled" },
  };
  const flow = $("#how-flow"), tabsEl = $("#how-tabs"), tabsB = [...tabsEl.querySelectorAll("button")];
  const hl = slidingHighlight(tabsEl, []);
  const fill = (u) => {
    const d = HOW[u];
    flow.querySelectorAll("[data-k]").forEach((el) => (el.textContent = d[el.dataset.k]));
    flow.querySelector("[data-chain-a]").innerHTML = `${chainLogo(d.a, 22)}${CHAINS[d.a].name}`;
    flow.querySelector("[data-chain-c]").innerHTML = `${chainLogo(d.c, 22)}${CHAINS[d.c].name}`;
    $("#how-run").textContent = d.run;
  };
  const set = (b) => {
    selectTab(tabsB, b, flow);
    hl.set(b);
    const texts = flow.querySelectorAll("[data-k], [data-chain-a], [data-chain-c]");
    if (gsap && !motion.calm) gsap.timeline().to(texts, { opacity: 0, y: -4, duration: 0.12, ease: "power1.in" })
      .add(() => fill(b.dataset.use)).to(texts, { opacity: 1, y: 0, duration: 0.28, ease: "power3.out", stagger: 0.015 });
    else fill(b.dataset.use);
  };
  tabsB.forEach((b) => b.addEventListener("click", () => set(b)));
  tabsEl.addEventListener("keydown", (e) => rove(tabsB, e, set));
  fill("release");
  document.fonts?.ready.then(() => hl.set(tabsB[0]));

  // The event travels: solid to Reactive, dashed to the destination, and the receipt lights only once it "lands".
  // The loop runs only while the diagram is in view and motion is on; with Calm water the receipt is shown lit.
  const rec = flow.querySelector(".receipt i");
  const lit = () => Object.assign(rec.style, { opacity: 1, transform: "none" });
  if (!gsap) { lit(); return; }
  const [c1, c2] = flow.querySelectorAll(".conn"), p1 = c1.querySelector(".pulse"), p2 = c2.querySelector(".pulse");
  const bStage = flow.querySelector('[data-stage="b"]');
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
  let inView = !ST;
  const update = () => {
    if (inView && !motion.calm) { loop.play(); return; }
    loop.pause();
    if (motion.calm) { loop.progress(0).pause(); gsap.set([p1, p2], { opacity: 0 }); gsap.set(rec, { opacity: 1, scale: 1 }); }
  };
  if (ST) ST.create({ trigger: flow, start: "top 80%", end: "bottom 10%", onToggle: (s) => { inView = s.isActive; update(); } });
  motion.onChange(update);
  update();
})();

// ---------------------------------------------------------------- FAQ: opens like the nav panel (same timings)
document.querySelectorAll("#faq-list .qa").forEach((qa) => {
  const btn = qa.querySelector("button"), ans = qa.querySelector(".ans"), inner = ans.firstElementChild, chev = btn.querySelector(".chev");
  // Closed answers are `hidden`, so screen readers in browse mode skip them. hidden comes off before the open tween
  // and goes back on after the close tween.
  btn.addEventListener("click", () => {
    const open = btn.getAttribute("aria-expanded") !== "true", D = motion.calm ? 0 : 1;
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
