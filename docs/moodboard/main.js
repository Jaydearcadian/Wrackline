import { C, dot, mark, paint, pauseOffscreen, pip, statusPill } from "./art.js";

const root = document.documentElement;
const calm = "calm" in root.dataset || matchMedia("(prefers-reduced-motion: reduce)").matches;
const gsap = window.gsap;
const ST = window.ScrollTrigger;
if (gsap && ST) gsap.registerPlugin(ST);

const ARROW = `<svg viewBox="0 0 16 10" width="14" height="9" aria-hidden="true"><path d="M1 5h13M10 1l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
document.querySelectorAll("[data-arrow]").forEach((el) => (el.innerHTML = ARROW));
paint();
pauseOffscreen();

// ---------------------------------------------------------------- Calm water
const calmBtn = document.getElementById("calm");
calmBtn.setAttribute("aria-pressed", String("calm" in root.dataset));
calmBtn.addEventListener("click", () => {
  try { localStorage.setItem("wl-calm", "calm" in root.dataset ? "0" : "1"); location.reload(); }
  catch { // storage blocked: stop the CSS loops for this visit at least
    if ("calm" in root.dataset) delete root.dataset.calm; else root.dataset.calm = "";
    calmBtn.setAttribute("aria-pressed", String("calm" in root.dataset));
  }
});

// ---------------------------------------------------------------- Lenis, driven by GSAP's ticker
if (!calm && window.Lenis && gsap) {
  const lenis = new window.Lenis({ lerp: 0.1, anchors: { offset: -90 } });
  lenis.on("scroll", ST.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

// ---------------------------------------------------------------- Nav: a highlight pill that slides under the hovered or current link
function slidingHighlight(container, { followScroll = false } = {}) {
  const hl = container.querySelector(".hl");
  const links = [...container.querySelectorAll("a")];
  let current = null;
  const moveTo = (a, instant) => {
    if (!a) { gsap?.to(hl, { opacity: 0, duration: 0.2 }); return; }
    const x = a.offsetLeft, w = a.offsetWidth;
    if (!gsap || calm || instant) { Object.assign(hl.style, { transform: `translateX(${x}px)`, width: `${w}px`, opacity: 1 }); return; }
    gsap.to(hl, { x, width: w, opacity: 1, duration: 0.35, ease: "power3.out" });
  };
  links.forEach((a) => a.addEventListener("mouseenter", () => moveTo(a)));
  container.addEventListener("mouseleave", () => moveTo(current));
  if (followScroll && ST) {
    links.forEach((a) => {
      const target = document.querySelector(a.getAttribute("href"));
      if (!target) return;
      ST.create({ trigger: target, start: "top 50%", end: "bottom 50%", onToggle: (self) => {
        if (self.isActive) { current = a; links.forEach((l) => l.removeAttribute("aria-current")); a.setAttribute("aria-current", "true"); moveTo(a); }
      } });
    });
  }
}
slidingHighlight(document.getElementById("nav-links"), { followScroll: true });
document.querySelectorAll(".demo-links").forEach((c) => slidingHighlight(c));

// ---------------------------------------------------------------- Logo draw: wave strokes in, moon fades, bead drops
function drawLogo(svg, delay = 0) {
  if (!gsap || !svg || calm) return;
  const wave = svg.querySelector(".mk-wave"), moon = svg.querySelector(".mk-moon"), bead = svg.querySelector(".mk-bead");
  const len = wave.getTotalLength();
  gsap.timeline({ delay })
    .fromTo(wave, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.6, ease: "power3.out" })
    .fromTo(moon, { opacity: 0, y: 4 }, { opacity: 1, y: 0, duration: 0.5, ease: "power2.out" }, 0.25)
    .fromTo(bead, { y: -26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.55, ease: "bounce.out" }, 0.5);
}
function dropBead() {
  if (!gsap || calm) return;
  document.querySelectorAll(".nav .logo .mk-bead").forEach((b) => gsap.fromTo(b, { y: -14 }, { y: 0, duration: 0.6, ease: "bounce.out" }));
}
drawLogo(document.querySelector(".nav .logo .mark"), 0.15);
const logoSvg = document.querySelector("#logo-anim .mark");
document.getElementById("logo-replay").addEventListener("click", () => drawLogo(logoSvg));
if (ST && !calm) ST.create({ trigger: "#logo-anim", start: "top 80%", once: true, onEnter: () => drawLogo(logoSvg) });

// ---------------------------------------------------------------- Hero
// Pip runs in along the top of the dark card, then stands watching.
const heroPip = document.getElementById("hero-pip");
const standPip = () => (heroPip.innerHTML = pip("one", { dark: true, label: "Pip watching" }));
if (gsap && !calm) gsap.fromTo(heroPip, { x: -260, opacity: 0 }, { x: 0, opacity: 1, duration: 2.2, ease: "power2.out", delay: 0.5, onComplete: standPip });
else standPip();
// The big numbers count in.
if (gsap && !calm) {
  document.querySelectorAll(".hero .num").forEach((n, i) => {
    const t = n.firstChild;
    if (!t || t.nodeType !== 3) return;
    const m = t.textContent.match(/\d+/);
    if (!m) return;
    const target = Number(m[0]), pre = t.textContent.slice(0, m.index), o = { v: 0 };
    gsap.to(o, { v: target, duration: 1.4, delay: 0.3 + i * 0.12, ease: "power3.out", onUpdate: () => (t.textContent = pre + Math.round(o.v)) });
  });
  const hn = document.getElementById("hero-net"), o = { v: 240 };
  gsap.to(o, { v: 40, duration: 1.8, delay: 0.6, ease: "power3.out", onUpdate: () => (hn.textContent = Math.round(o.v)) });
}

// Water in the dark card: faint moving contour lines (three.js). Falls back to the plain dark card.
async function startWater() {
  const canvas = document.getElementById("water");
  let THREE, renderer;
  try { THREE = await import("https://cdn.jsdelivr.net/npm/three@0.187.0/+esm"); } catch { return; }
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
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
  resize(); addEventListener("resize", resize);
  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  const t0 = performance.now();
  const frame = () => { uniforms.uTime.value = (performance.now() - t0) / 1000; renderer.render(scene, camera); };
  if (calm) { frame(); return; }
  renderer.setAnimationLoop(() => visible && frame());
  root.dataset.webgl = "ok";
}
startWater();

// ---------------------------------------------------------------- Board: worst first, dark summary card
const RANK = { ok: 0, info: 1, warning: 2, unknown: 3, critical: 4 };
const POSE = { ok: "one", info: "one", warning: "curious", unknown: "fog", critical: "sleep" };
const stations = [
  { id: "live", name: "Wrackline (live)", status: "ok", head: "Watching 3 origin events. 2 payouts released.", level: 74, big: "145", unit: "events left" },
  { id: "demo", name: "Wrackline (failure demo)", status: "ok", head: "Recovered from the Run E debt. 2 released.", level: 40, big: "48", unit: "events left" },
  { id: "detect", name: "Breaker, detection", status: "warning", head: "Tripped and latched. Won't trip again until re-armed.", level: 46, big: "24", unit: "events left" },
  { id: "decision", name: "Breaker, decision", status: "ok", head: "Armed. Vault open. 1 decision seen.", level: 58, big: "29", unit: "events left" },
  { id: "clearing", name: "Clearing", status: "unknown", head: "Couldn't read this. We won't call it healthy.", level: 0, big: "—", unit: "not read" },
];
const board = document.getElementById("board"), summary = document.getElementById("summary");
function stationEl(s) {
  const el = document.createElement("article");
  el.className = `card station lift ${s.status}`;
  el.dataset.id = s.id;
  el.innerHTML = `<div class="top"><h3>${s.name}</h3>${statusPill(s.status)}</div>
    <p class="head">${s.head}</p>
    <div class="row"><div class="bar ${s.status === "unknown" ? "dashed" : ""}"><div class="fill" style="--level:${s.level}%"></div><div class="mark"></div></div>
      <div><div class="num">${s.big}</div><div class="num-cap" style="font-size:12.5px;margin-top:2px">${s.unit}</div></div>
      <div class="pipbox">${pip(POSE[s.status], { hidden: true })}</div></div>`;
  return el;
}
function renderSummary() {
  const healthy = stations.filter((s) => RANK[s.status] < RANK.warning).length;
  const worst = [...stations].sort((a, b) => RANK[b.status] - RANK[a.status])[0];
  const overall = worst.status === "ok" || worst.status === "info" ? "ok" : worst.status;
  const text = { ok: "Every watcher read back healthy.", warning: "One needs attention.", unknown: "One couldn't be read. Unread is not healthy.", critical: `${worst.name} has gone silent.` }[overall];
  summary.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="micro">Overall</span>${statusPill(overall)}</div>
    <p class="lead" style="margin:16px 0 18px;color:var(--on-dark)">${text}</p>
    <div style="margin-top:auto;display:flex;align-items:end;justify-content:space-between">
      <div><div class="num">${healthy}<small>/${stations.length}</small></div><div class="num-cap" style="color:var(--on-dark2)">watchers healthy</div></div>
      <div style="width:64px">${pip(POSE[overall], { dark: true, hidden: true })}</div></div>
    <p class="small" style="color:var(--on-dark2);margin-top:14px">Demo data. In the app, re-read every 30 s from Lasna and Base Sepolia.</p>`;
}
function renderBoard(animate) {
  const before = new Map([...board.querySelectorAll(".station")].map((c) => [c.dataset.id, c.getBoundingClientRect()]));
  board.querySelectorAll(".station").forEach((c) => c.remove());
  [...stations].sort((a, b) => RANK[b.status] - RANK[a.status]).forEach((s) => board.appendChild(stationEl(s)));
  renderSummary();
  if (!animate || !gsap || calm) return;
  // FLIP. In the app this is Motion's `layout` prop: cards glide to their new place, worst first.
  board.querySelectorAll(".station").forEach((c) => {
    const a = before.get(c.dataset.id), b = c.getBoundingClientRect();
    if (a) gsap.from(c, { x: a.left - b.left, y: a.top - b.top, duration: 0.65, ease: "power3.out" });
  });
  gsap.fromTo(summary, { scale: 0.98 }, { scale: 1, duration: 0.5, ease: "back.out(2)" });
}
renderBoard(false);
const live = stations[0];
document.getElementById("drain").addEventListener("click", async () => {
  if (live.status === "critical") return;
  board.querySelector('[data-id="live"] .bar .fill').style.setProperty("--level", "0%");
  await new Promise((r) => setTimeout(r, calm ? 0 : 900));
  Object.assign(live, { status: "critical", level: 0, big: "0", unit: "owes 0.0188 REACT", head: "Stopped hearing events. Nothing else will tell you." });
  renderBoard(true);
  toast("critical", "Wrackline (live) went critical and moved to the front.");
});
document.getElementById("refill").addEventListener("click", () => {
  Object.assign(live, { status: "ok", level: 74, big: "145", unit: "events left", head: "Watching 3 origin events. 2 payouts released." });
  renderBoard(true);
  toast("ok", "Topped up. New events will be heard; missed ones are not replayed.");
});

// ---------------------------------------------------------------- Toasts
const toasts = document.getElementById("toasts");
function toast(status, text) {
  const t = document.createElement("div");
  t.className = "toast";
  t.innerHTML = `${dot(status)}${text}`;
  toasts.prepend(t);
  while (toasts.children.length > 3) toasts.lastChild.remove();
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 220); }, 3400);
}
document.getElementById("copy").addEventListener("click", () => toast("ok", "Copied 0x4CAc41C3…da77"));

// ---------------------------------------------------------------- Input validation
const amt = document.getElementById("amt"), amtI = document.getElementById("amt-i");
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
const line = document.getElementById("status-line");
const gate = document.getElementById("b-gate"), wl = document.getElementById("b-water-l"), bstate = document.getElementById("barrier-state"), bpill = document.getElementById("barrier-pill");
const sleep = (ms) => new Promise((r) => setTimeout(r, calm ? Math.min(ms, 60) : ms));
let running = false;
function setBarrier(closed, instant) {
  const d = instant || calm || !gsap ? 0 : 1;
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
  if (gsap && !calm) gsap.fromTo(f, { scaleX: 0 }, { scaleX: 1, duration: ms / 1000, ease: "power2.inOut" });
  else f.style.transform = "scaleX(1)";
}
const step = (name, state) => { wps[name].classList.remove("now", "done", "fail"); wps[name].classList.add(state); };
async function playFreeze({ slow = false } = {}) {
  if (running) return; running = true; resetPassage();
  step("review", "done"); line.textContent = "Reviewed: trip scope 0xd6df…65ae on every destination."; fillLeg(0); await sleep(700);
  step("sim", "now"); line.textContent = "Simulating as your account…"; await sleep(900);
  step("sim", "done"); fillLeg(1); step("wallet", "now"); line.textContent = "Confirm in your wallet…"; await sleep(1100);
  step("wallet", "done"); fillLeg(2); step("mined", "now"); line.innerHTML = 'Sent. Waiting for Sepolia… <span class="mono small">0x582bf710…4113</span>'; await sleep(1500);
  step("mined", "done"); step("seen", "now"); legs[3].classList.add("waiting");
  line.textContent = "Mined on Sepolia. Watching Base for the freeze…";
  await sleep(2600);
  if (slow) { line.textContent = "Not seen on Base yet. Reactive Network doesn't confirm delivery, so we keep checking. (After 2 minutes in the app.)"; running = false; return; }
  legs[3].classList.remove("waiting"); fillLeg(3, 600); step("seen", "done"); setBarrier(true);
  line.innerHTML = 'Frozen on Base. Withdrawals are blocked until a guardian unfreezes it here. <span class="mono small">0x31649a43…80f9</span>';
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
document.getElementById("play-fail").addEventListener("click", playFail);
document.getElementById("play-slow").addEventListener("click", () => playFreeze({ slow: true }));
// Hold to confirm. The 1.2 s hold is timed on its own clock (setTimeout), never by the fill animation, so it still takes
// 1.2 s with Calm water on, under reduced motion and without GSAP (audit F-10). The fill is only feedback.
const HOLD_MS = 1200;
const trip = document.getElementById("trip"), tripLabel = trip.querySelector("span"), TRIP_TEXT = tripLabel.textContent;
let holdTimer = null, holdTween = null;
const resetHold = (animate) => {
  holdTween?.kill(); holdTween = null; tripLabel.textContent = TRIP_TEXT;
  if (gsap && animate && !calm) gsap.to(trip, { "--p": 0, duration: 0.2 }); else trip.style.setProperty("--p", 0);
};
const startHold = (e) => {
  e.preventDefault();
  if (running || holdTimer) return;
  holdTimer = setTimeout(() => { holdTimer = null; resetHold(false); playFreeze(); }, HOLD_MS);
  tripLabel.textContent = "Keep holding… 1.2 s"; // the cue that works without motion
  if (gsap && !calm) holdTween = gsap.fromTo(trip, { "--p": 0 }, { "--p": 1, duration: HOLD_MS / 1000, ease: "none" });
};
const endHold = () => { if (!holdTimer) return; clearTimeout(holdTimer); holdTimer = null; resetHold(true); };
trip.addEventListener("pointerdown", startHold);
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => trip.addEventListener(ev, endHold));
trip.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) startHold(e); });
trip.addEventListener("keyup", (e) => { if (e.key === "Enter" || e.key === " ") endHold(); });

// ---------------------------------------------------------------- Net: currents cancel, only the net moves
const netCount = document.getElementById("net-count");
const counter = { v: 240 };
const showCount = () => { netCount.innerHTML = `${Math.round(counter.v)}<small>${counter.v > 40.5 ? "owed" : "moved"}</small>`; netCount.style.color = counter.v <= 40.5 ? "var(--teal-ink)" : ""; };
document.getElementById("net-go").addEventListener("click", () => {
  if (!gsap) return;
  const d = calm ? 0 : 1;
  gsap.timeline()
    .to("#gross", { opacity: 0.12, duration: 0.6 * d }).to("#gross-l", { opacity: 0, duration: 0.4 * d }, "<")
    .set("#net, #net-l", { opacity: 1 })
    .fromTo("#net path", { strokeDasharray: 200, strokeDashoffset: 200 }, { strokeDashoffset: 0, duration: 0.9 * d, stagger: 0.15 * d, ease: "power2.out" }, "<")
    .fromTo("#net-l", { opacity: 0 }, { opacity: 1, duration: 0.4 * d })
    .to(counter, { v: 40, duration: 1.1 * d, ease: "power3.out", onUpdate: showCount }, 0.2 * d);
});
document.getElementById("net-reset").addEventListener("click", () => {
  if (!gsap) return;
  gsap.set("#gross, #gross-l", { opacity: 1 }); gsap.set("#net, #net-l", { opacity: 0 });
  counter.v = 240; showCount();
});

// ---------------------------------------------------------------- Run E scroll story
const story = document.getElementById("story");
const awake = document.getElementById("s-awake"), asleep = document.getElementById("s-asleep");
const inner = (html) => html.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
awake.innerHTML = inner(pip("one", { dark: true }));
asleep.innerHTML = inner(pip("sleep", { dark: true }));
if (calm || !gsap || !ST) {
  story.classList.add("static");
  gsap?.set(asleep, { opacity: 1 }); gsap?.set(awake, { opacity: 0 });
  gsap?.set("#s-debt, #s-card", { opacity: 1 });
} else {
  const caps = [...story.querySelectorAll(".cap")];
  const ev = [...story.querySelectorAll("#ev .e")];
  const tl = gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: story, start: "top top+=90", end: "bottom bottom", scrub: 0.6 } });
  const capSwap = (i, at) => tl.to(caps[i - 1], { opacity: 0, y: -12, duration: 0.3 }, at).fromTo(caps[i], { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, at + 0.15);
  tl.to({}, { duration: 1 });
  capSwap(1, 1);
  // Run E's watch never had fuel: the tube starts empty, and its outline turns amber as the caption says so.
  tl.to("#s-tube", { attr: { stroke: C.amber }, duration: 0.4 }, 1.2);
  capSwap(2, 3.2);
  tl.fromTo(ev[0], { attr: { cx: -20 } }, { attr: { cx: 274 }, duration: 1.1 }, 3.2)
    .to(ev[0], { attr: { r: 4 }, fill: C.red, duration: 0.2 }, 4.3)
    .to("#s-debt", { opacity: 1, duration: 0.3 }, 4.3)
    .to("#s-tube", { attr: { stroke: C.red }, duration: 0.2 }, 4.3);
  capSwap(3, 4.8);
  tl.to(awake, { opacity: 0, duration: 0.5 }, 5).to(asleep, { opacity: 1, duration: 0.5 }, 5).to(ev[0], { opacity: 0, duration: 0.3 }, 5);
  ev.slice(1).forEach((e, i) => {
    tl.fromTo(e, { attr: { cx: -20 }, opacity: 1 }, { attr: { cx: 680 }, duration: 1.6 }, 5.6 + i * 0.55).to(e, { fill: C.ink2, duration: 0.2 }, 5.6 + i * 0.55 + 0.75); // lost, never replayed
  });
  capSwap(4, 8.2);
  tl.fromTo("#s-card", { opacity: 0, y: 60 }, { opacity: 1, y: 34, duration: 0.6, ease: "power3.out" }, 8.4).to({}, { duration: 1.2 });
}

document.fonts?.ready.then(() => ST?.refresh());
