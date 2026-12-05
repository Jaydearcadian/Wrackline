import { dot, paint, pauseOffscreen, pip, statusPill } from "./art.js";
import {
  $, ADDRESSES, BREAKER_SCOPE, ST, art, byWorst, calmToggle, themeToggle, dropBead, drawLogo, fillAddresses, fillSummary, flip, gsap, healthyCount, idleAndVisible,
  motion, mountFooter, paintArrows, rects, run, sceneAllowed, short, slidingHighlight, smoothScroll, stationCard, storyTimeline, worst,
} from "./shared.js";

const root = document.documentElement;
// The site footer (footer() in shared.js), the same one as the landing page and the docs.
mountFooter($("#site-foot"), { base: "./",
  note: 'Moodboard draft v2. <a href="v1/index.html">See draft v1</a>. Fonts and scripts are vendored in vendor/ with their licences.' });
paintArrows();
paint();
fillAddresses();
pauseOffscreen();
pauseOffscreen(".ft");

// ---------------------------------------------------------------- Calm water, Lenis
calmToggle($("#calm"));
themeToggle($("#theme"));
smoothScroll();

// ---------------------------------------------------------------- Nav: a highlight pill that slides under the hovered or current link
slidingHighlight($("#nav-links"), undefined, { followScroll: true, markCurrent: true });
document.querySelectorAll(".demo-links").forEach((c) => slidingHighlight(c));

// ---------------------------------------------------------------- Logo draw: wave strokes in, moon fades, bead drops
drawLogo($(".nav .logo .mark"), 0.15);
const logoSvg = $("#logo-anim .mark");
$("#logo-replay").addEventListener("click", () => drawLogo(logoSvg));
if (ST && !motion.calm) ST.create({ trigger: "#logo-anim", start: "top 80%", once: true, onEnter: () => drawLogo(logoSvg) });

// ---------------------------------------------------------------- Hero
// Pip runs in along the top of the dark card, then stands watching.
const heroPip = $("#hero-pip");
const standPip = () => (heroPip.innerHTML = pip("one", { dark: true, label: "Pip watching" }));
if (gsap && !motion.calm) gsap.fromTo(heroPip, { x: -260, opacity: 0 }, { x: 0, opacity: 1, duration: 2.2, ease: "power2.out", delay: 0.5, onComplete: standPip });
else standPip();
// The big numbers count in.
if (gsap && !motion.calm) {
  document.querySelectorAll(".hero .num").forEach((n, i) => {
    const t = n.firstChild;
    if (!t || t.nodeType !== 3) return;
    const m = t.textContent.match(/\d+/);
    if (!m) return;
    const target = Number(m[0]), pre = t.textContent.slice(0, m.index), o = { v: 0 };
    gsap.to(o, { v: target, duration: 1.4, delay: 0.3 + i * 0.12, ease: "power3.out", onUpdate: () => (t.textContent = pre + Math.round(o.v)) });
  });
  const hn = $("#hero-net"), o = { v: 240 };
  gsap.to(o, { v: 40, duration: 1.8, delay: 0.6, ease: "power3.out", onUpdate: () => (hn.textContent = Math.round(o.v)) });
}

// Water in the dark card: faint moving contour lines (three.js, the vendored minimal build). It loads lazily, like the
// landing's beach: after the load event, once the card is on screen and the browser is idle, and never with ?scene=0,
// Calm water, reduced motion, Save-Data or no WebGL. Without it the card stays plain dark.
let water = null, waterState = "idle";
async function startWater() {
  if (waterState !== "idle") return;
  const canvas = $("#water");
  waterState = "waiting";
  await idleAndVisible(canvas);
  if (!sceneAllowed()) { waterState = "idle"; return; }
  waterState = "loading";
  let THREE, renderer;
  try { THREE = await import("./vendor/three/three.min.js"); renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "default" }); }
  catch { waterState = "failed"; return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia("(max-width: 860px)").matches ? 1 : 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 3.4, 8.5);
  camera.lookAt(0, 0, -2.5);
  const uniforms = { uTime: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    transparent: true, uniforms,
    vertexShader: `uniform float uTime; varying float vH; varying float vZ; varying vec2 vUv;
      void main() { vec3 p = position;
        float h = sin(p.x * .55 + uTime * .45) * .22 + sin(p.y * .8 - uTime * .32) * .18 + sin((p.x + p.y) * 1.3 + uTime * .7) * .06;
        p.z += h; vH = h; vUv = uv; vec4 mv = modelViewMatrix * vec4(p, 1.); vZ = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vH; varying float vZ; varying vec2 vUv;
      void main() {
        float k = vH * 7.; float f = abs(fract(k + .5) - .5); float fw = fwidth(k);
        float line = 1. - smoothstep(fw * .6, fw * 1.6, f);
        float hi = smoothstep(.25, .42, vH);
        vec3 c = mix(vec3(1.), vec3(.07, .76, .81), hi);   // the highest contours glow teal: the pop
        float fade = smoothstep(17., 6., vZ) * smoothstep(0., .25, vUv.y);
        gl_FragColor = vec4(c, line * fade * mix(.16, .55, hi)); }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(30, 18, 220, 140), mat);
  mesh.rotation.x = -Math.PI / 2; mesh.position.z = -3; scene.add(mesh);
  const resize = () => { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  resize();
  let visible = true, playing = false;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  const t0 = performance.now();
  const frame = () => { uniforms.uTime.value = (performance.now() - t0) / 1000; renderer.render(scene, camera); };
  addEventListener("resize", () => { resize(); if (!playing) frame(); });
  water = {
    play() { if (playing) return; playing = true; renderer.setAnimationLoop(() => visible && frame()); },
    pause() { playing = false; renderer.setAnimationLoop(null); frame(); }, // Calm water switched on: a still frame
  };
  waterState = "on"; root.dataset.webgl = "ok";
  if (motion.calm) water.pause(); else water.play();
}
if (sceneAllowed()) startWater();
motion.onChange((calm) => {
  if (waterState === "on") { if (calm) water.pause(); else water.play(); }
  else if (!calm && waterState === "idle" && sceneAllowed()) startWater();
});

// ---------------------------------------------------------------- Board: worst first, dark summary card (demo data)
const stations = [
  { id: "live", name: "Wrackline (live)", status: "ok", head: "Watching 3 origin events. 2 payouts released.", level: 74, big: "145", unit: "events left" },
  { id: "demo", name: "Wrackline (failure demo)", status: "ok", head: "Recovered from the Run E debt. 2 released.", level: 40, big: "48", unit: "events left" },
  { id: "detect", name: "Breaker, detection", status: "warning", head: "Tripped and latched. Won't trip again until re-armed.", level: 46, big: "24", unit: "events left" },
  { id: "decision", name: "Breaker, decision", status: "ok", head: "Armed. Vault open. 1 decision seen.", level: 58, big: "29", unit: "events left" },
  { id: "clearing", name: "Clearing", status: "unknown", head: "Couldn't read this. We won't call it healthy.", level: 0, big: "—", unit: "not read" },
];
const board = $("#board"), summary = $("#summary");
const LEAD = { ok: "Every watcher read back healthy.", info: "Every watcher read back; one has a note.", warning: "One needs attention.", unknown: "One couldn't be read. Unread is not healthy." };
function renderSummary() {
  const overall = worst(stations.map((s) => s.status));
  const lead = overall === "critical" ? `${byWorst(stations)[0].name} has gone silent.` : LEAD[overall];
  fillSummary(summary, { overall, healthy: healthyCount(stations), total: stations.length, caption: "watchers healthy", lead,
    note: "Demo data. In the app, re-read every 30 s from Lasna and Base Sepolia." });
}
function renderBoard(animate) {
  const before = rects(board);
  board.querySelectorAll(".station").forEach((c) => c.remove());
  byWorst(stations).forEach((s) => board.appendChild(stationCard(s)));
  renderSummary();
  if (!animate) return;
  // FLIP. In the app this is Motion's `layout` prop: cards glide to their new place, worst first.
  flip(board, before, { duration: 0.65 });
  if (gsap && !motion.calm) gsap.fromTo(summary, { scale: 0.98 }, { scale: 1, duration: 0.5, ease: "back.out(2)" });
}
renderBoard(false);
const live = stations[0];
$("#drain").addEventListener("click", async () => {
  if (live.status === "critical") return;
  board.querySelector('[data-id="live"] .bar .fill').style.setProperty("--level", "0%");
  await new Promise((r) => setTimeout(r, motion.calm ? 0 : 900));
  Object.assign(live, { status: "critical", level: 0, big: "0", unit: "owes 0.0188 REACT", head: "Stopped hearing events. Nothing else will tell you." });
  renderBoard(true);
  toast("critical", "Wrackline (live) went critical and moved to the front.");
});
$("#refill").addEventListener("click", () => {
  Object.assign(live, { status: "ok", level: 74, big: "145", unit: "events left", head: "Watching 3 origin events. 2 payouts released." });
  renderBoard(true);
  toast("ok", "Topped up. New events will be heard; missed ones are not replayed.");
});

// ---------------------------------------------------------------- Toasts
const toasts = $("#toasts");
function toast(status, text) {
  const t = document.createElement("div");
  t.className = "toast";
  t.append(art(dot(status)), text);
  toasts.prepend(t);
  while (toasts.children.length > 3) toasts.lastChild.remove();
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 220); }, 3400);
}
$("#copy").addEventListener("click", () => toast("ok", `Copied ${short(ADDRESSES.decision, 10)}`));

// ---------------------------------------------------------------- Input validation
const amt = $("#amt"), amtI = $("#amt-i");
amtI.addEventListener("input", () => {
  const v = amtI.value.trim();
  let msg = "";
  if (!/^\d+(\.\d+)?$/.test(v)) msg = "Enter a positive number.";
  else if ((v.split(".")[1] ?? "").length > 6) msg = "Test USDC has 6 decimal places.";
  else if (Number(v) === 0) msg = "Must be more than zero.";
  amt.classList.toggle("invalid", !!msg);
  amt.querySelector(".msg").textContent = msg;
});

// ---------------------------------------------------------------- Passage + barrier (a state machine: each step waits for its fact)
const wps = Object.fromEntries([...document.querySelectorAll("#route .wp")].map((w) => [w.dataset.wp, w]));
const legs = [...document.querySelectorAll("#route .leg")];
const line = $("#status-line");
const gate = $("#b-gate"), wl = $("#b-water-l"), bstate = $("#barrier-state"), bpill = $("#barrier-pill");
const sleep = (ms) => new Promise((r) => setTimeout(r, motion.calm ? Math.min(ms, 60) : ms));
// Run G is the recorded freeze this demo replays: its trip on Sepolia and its freeze on Base.
const G = run("G"), TRIP_TX = G.legs[0][2], FROZEN_TX = G.legs[2][2];
const mono = (text) => Object.assign(document.createElement("span"), { className: "mono small", textContent: text });
let running = false;
function setBarrier(closed, instant) {
  const d = instant || motion.calm || !gsap ? 0 : 1;
  if (gsap) {
    gsap.to(gate, { y: closed ? 64 : 0, duration: d * 0.9, ease: closed ? "bounce.out" : "power2.inOut" });
    gsap.to(wl, { attr: { y: closed ? 62 : 88, height: closed ? 78 : 52 }, duration: d * 1.4, ease: "power2.out" });
  }
  bstate.textContent = closed ? "Frozen" : "Open";
  bpill.innerHTML = closed ? statusPill("critical", "Withdrawals blocked") : statusPill("ok", "Withdrawals open");
}
function resetPassage() {
  Object.values(wps).forEach((w) => w.classList.remove("done", "now", "fail"));
  legs.forEach((l) => { l.classList.remove("waiting"); l.querySelector(".fill").style.transform = "scaleX(0)"; });
  setBarrier(false, true);
}
function fillLeg(i, ms = 380) {
  const f = legs[i].querySelector(".fill");
  if (gsap && !motion.calm) gsap.fromTo(f, { scaleX: 0 }, { scaleX: 1, duration: ms / 1000, ease: "power2.inOut" });
  else f.style.transform = "scaleX(1)";
}
const step = (name, state) => { wps[name].classList.remove("now", "done", "fail"); wps[name].classList.add(state); };
async function playFreeze({ slow = false } = {}) {
  if (running) return; running = true; resetPassage();
  step("review", "done"); line.textContent = `Reviewed: trip scope ${short(BREAKER_SCOPE, 6)} on every destination.`; fillLeg(0); await sleep(700);
  step("sim", "now"); line.textContent = "Simulating as your account…"; await sleep(900);
  step("sim", "done"); fillLeg(1); step("wallet", "now"); line.textContent = "Confirm in your wallet…"; await sleep(1100);
  step("wallet", "done"); fillLeg(2); step("mined", "now"); line.replaceChildren("Sent. Waiting for Sepolia… ", mono(short(TRIP_TX, 10))); await sleep(1500);
  step("mined", "done"); step("seen", "now"); legs[3].classList.add("waiting");
  line.textContent = "Mined on Sepolia. Watching Base for the freeze…";
  await sleep(2600);
  if (slow) { line.textContent = "Not seen on Base yet. Reactive Network doesn't confirm delivery, so we keep checking. (After 2 minutes in the app.)"; running = false; return; }
  legs[3].classList.remove("waiting"); fillLeg(3, 600); step("seen", "done"); setBarrier(true);
  line.replaceChildren("Frozen on Base. Withdrawals are blocked until a guardian unfreezes it here. ", mono(short(FROZEN_TX, 10)));
  dropBead(); toast("critical", "Freeze read back on Base Sepolia.");
  running = false;
}
async function playFail() {
  if (running) return; running = true; resetPassage();
  step("review", "done"); fillLeg(0); line.textContent = "Reviewed: withdraw 1 tUSDC."; await sleep(600);
  step("sim", "now"); line.textContent = "Simulating as your account…"; await sleep(900);
  step("sim", "fail"); line.innerHTML = "This would fail: <b>InsufficientBalance</b>. Nothing was sent. Your wallet was never asked to sign.";
  running = false;
}
setBarrier(false, true);
$("#play-fail").addEventListener("click", playFail);
$("#play-slow").addEventListener("click", () => playFreeze({ slow: true }));
// Hold to confirm. The 1.2 s hold is timed on its own clock (setTimeout), never by the fill animation, so it still takes
// 1.2 s with Calm water on, under reduced motion and without GSAP (audit F-10). The fill is only feedback.
const HOLD_MS = 1200;
const trip = $("#trip"), tripLabel = trip.querySelector("span"), TRIP_TEXT = tripLabel.textContent;
let holdTimer = null, holdTween = null;
const resetHold = (animate) => {
  holdTween?.kill(); holdTween = null; tripLabel.textContent = TRIP_TEXT;
  if (gsap && animate && !motion.calm) gsap.to(trip, { "--p": 0, duration: 0.2 }); else trip.style.setProperty("--p", 0);
};
const startHold = (e) => {
  e.preventDefault();
  if (running || holdTimer) return;
  holdTimer = setTimeout(() => { holdTimer = null; resetHold(false); playFreeze(); }, HOLD_MS);
  tripLabel.textContent = "Keep holding… 1.2 s"; // the cue that works without motion
  if (gsap && !motion.calm) holdTween = gsap.fromTo(trip, { "--p": 0 }, { "--p": 1, duration: HOLD_MS / 1000, ease: "none" });
};
const endHold = () => { if (!holdTimer) return; clearTimeout(holdTimer); holdTimer = null; resetHold(true); };
trip.addEventListener("pointerdown", startHold);
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => trip.addEventListener(ev, endHold));
trip.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) startHold(e); });
trip.addEventListener("keyup", (e) => { if (e.key === "Enter" || e.key === " ") endHold(); });

// ---------------------------------------------------------------- Net: currents cancel, only the net moves
const netCount = $("#net-count");
const counter = { v: 240 };
const showCount = () => { netCount.innerHTML = `${Math.round(counter.v)}<small>${counter.v > 40.5 ? "owed" : "moved"}</small>`; netCount.style.color = counter.v <= 40.5 ? "var(--teal-ink)" : ""; };
$("#net-go").addEventListener("click", () => {
  if (!gsap) return;
  const d = motion.calm ? 0 : 1;
  gsap.timeline()
    .to("#gross", { opacity: 0.12, duration: 0.6 * d }).to("#gross-l", { opacity: 0, duration: 0.4 * d }, "<")
    .set("#net, #net-l", { opacity: 1 })
    .fromTo("#net path", { strokeDasharray: 200, strokeDashoffset: 200 }, { strokeDashoffset: 0, duration: 0.9 * d, stagger: 0.15 * d, ease: "power2.out" }, "<")
    .fromTo("#net-l", { opacity: 0 }, { opacity: 1, duration: 0.4 * d })
    .to(counter, { v: 40, duration: 1.1 * d, ease: "power3.out", onUpdate: showCount }, 0.2 * d);
});
$("#net-reset").addEventListener("click", () => {
  if (!gsap) return;
  gsap.set("#gross, #gross-l", { opacity: 1 }); gsap.set("#net, #net-l", { opacity: 0 });
  counter.v = 240; showCount();
});

// ---------------------------------------------------------------- Run E scroll story (shared with the landing page)
storyTimeline($("#story"));

document.fonts?.ready.then(() => ST?.refresh());
