import { mark, paint, pip, flag } from "./art.js";

const root = document.documentElement;
const calm = "calm" in root.dataset || matchMedia("(prefers-reduced-motion: reduce)").matches;
const gsap = window.gsap;
if (gsap && window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);

paint();

// ---------------------------------------------------------------- Calm water toggle
const calmBtn = document.getElementById("calm");
calmBtn.setAttribute("aria-pressed", String("calm" in root.dataset));
calmBtn.addEventListener("click", () => {
  localStorage.setItem("wl-calm", "calm" in root.dataset ? "0" : "1");
  location.reload();
});

// ---------------------------------------------------------------- Smooth scroll (Lenis, driven by GSAP's ticker)
let lenis;
if (!calm && window.Lenis && gsap) {
  lenis = new window.Lenis({ lerp: 0.1, anchors: { offset: -60 } });
  lenis.on("scroll", window.ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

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
export function dropBead() {
  if (!gsap || calm) return;
  document.querySelectorAll(".bar .mk-bead").forEach((b) => gsap.fromTo(b, { y: -14 }, { y: 0, duration: 0.6, ease: "bounce.out" }));
}
drawLogo(document.querySelector(".bar .mark"), 0.1);
drawLogo(document.querySelector(".hero-moon .mark"), 0.3);
const logoSvg = document.querySelector("#logo-anim .mark");
document.getElementById("logo-replay").addEventListener("click", () => drawLogo(logoSvg));
if (window.ScrollTrigger && !calm) window.ScrollTrigger.create({ trigger: "#logo-anim", start: "top 80%", once: true, onEnter: () => drawLogo(logoSvg) });

// ---------------------------------------------------------------- Hero: Pip runs in, then stands watching
const heroPip = document.getElementById("hero-pip");
if (gsap && !calm) {
  gsap.fromTo(heroPip, { x: -window.innerWidth * 0.7 }, {
    x: 0, duration: 2.6, ease: "power2.out", delay: 0.6,
    onComplete: () => { heroPip.innerHTML = pip("one", { label: "Pip watching" }); },
  });
} else heroPip.innerHTML = pip("one", { label: "Pip watching" });

// ---------------------------------------------------------------- Hero water: chart contours that move (three.js)
async function startWater() {
  const canvas = document.getElementById("water");
  let THREE;
  try {
    THREE = await import("https://cdn.jsdelivr.net/npm/three@0.187.0/+esm");
  } catch { return; }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch { return; } // no WebGL: the CSS gradient and SVG contours remain
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 3.1, 9.5);
  camera.lookAt(0, 0, -3);
  const uniforms = { uTime: { value: 0 }, uTide: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uTide; varying float vH; varying float vZ; varying vec2 vUv;
      void main() {
        vec3 p = position;
        float h = sin(p.x * .55 + uTime * .5) * .22 + sin(p.y * .8 - uTime * .35) * .18 + sin((p.x + p.y) * 1.3 + uTime * .8) * .06;
        p.z += h + uTide;
        vH = h; vUv = uv;
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        vZ = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vH; varying float vZ; varying vec2 vUv;
      void main() {
        vec3 shoal = vec3(.839, .902, .933), foam = vec3(.93, .955, .96), tide = vec3(.184, .396, .451);
        // Light water, drawn like a chart: pale fill, contour lines at equal heights. Ink text stays legible on it.
        float t = smoothstep(-.45, .45, vH);
        vec3 c = mix(shoal * .96, foam, t);
        float k = vH * 7.;
        float f = abs(fract(k + .5) - .5);
        float fw = fwidth(k);
        float line = 1. - smoothstep(fw * .6, fw * 1.6, f);
        c = mix(c, tide, line * .38);
        float fade = smoothstep(19., 8., vZ);           // fade into the sand towards the horizon
        float near = smoothstep(.0, .12, vUv.y);
        gl_FragColor = vec4(c, fade * near * .92);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(30, 18, 220, 140), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.z = -3;
  scene.add(mesh);
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  addEventListener("resize", resize);
  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  // The tide rises as you scroll the hero away.
  const onScroll = () => { uniforms.uTide.value = Math.min(scrollY / innerHeight, 1) * 0.9; };
  addEventListener("scroll", onScroll, { passive: true });
  const t0 = performance.now();
  const frame = () => {
    uniforms.uTime.value = (performance.now() - t0) / 1000;
    renderer.render(scene, camera);
  };
  if (calm) { frame(); return; }
  renderer.setAnimationLoop(() => { if (visible) frame(); });
  document.documentElement.dataset.webgl = "ok";
}
startWater();

// ---------------------------------------------------------------- Board: tide stations, re-sorted by severity
const RANK = { ok: 0, info: 1, warning: 2, unknown: 3, critical: 4 };
const WORD = { ok: "OK", info: "Note", warning: "Warning", unknown: "Unverified", critical: "Critical" };
const COLOR = { ok: "#2F6B4F", info: "#2F6573", warning: "#8F5408", unknown: "#5C626D", critical: "#B8322A" };
const POSE = { ok: "one", info: "one", warning: "curious", unknown: "fog", critical: "sleep" };
const stations = [
  { id: "live", name: "Wrackline (live)", status: "ok", head: "Watching 3 origin events. 2 payouts released.", level: 74, kv: [["REACT", "2.90"], ["events left", "145"], ["seen", "5"], ["released", "2"]] },
  { id: "detect", name: "Breaker, detection", status: "warning", head: "The detector tripped and is latched. It won't trip again until re-armed.", level: 46, kv: [["REACT", "0.48"], ["events left", "24"], ["trips", "1"], ["vault", "frozen"]] },
  { id: "decision", name: "Breaker, decision", status: "ok", head: "Armed. Vault open. 1 decision seen.", level: 58, kv: [["REACT", "0.58"], ["events left", "29"], ["freezes", "1"], ["vault", "open"]] },
  { id: "clearing", name: "Clearing", status: "unknown", head: "Couldn't read this. We won't call it healthy.", level: 0, kv: [["REACT", "—"], ["epochs", "—"], ["open", "—"], ["debt", "—"]] },
];
const grid = document.getElementById("stations");
function card(s) {
  const el = document.createElement("article");
  el.className = `station ${s.status}`;
  el.dataset.id = s.id;
  el.innerHTML = `<div class="top"><div><h4>${s.name}</h4><span class="state-word" style="color:${COLOR[s.status]}">${WORD[s.status]}</span></div>${flag(s.status, 40)}</div>
    <p class="head">${s.head}</p>
    <div class="body"><div class="tube ${s.debt ? "debt" : ""}" ${s.status === "unknown" ? 'style="border-style:dashed;border-color:#5C626D"' : ""}><div class="water" style="--level:${s.level}%"></div><div class="mark"></div></div>
      <div class="kv">${s.kv.map(([k, v]) => `<span>${k}</span><span ${v === "frozen" ? 'style="color:#B8322A"' : ""}>${v}</span>`).join("")}</div>
      <div>${pip(POSE[s.status], { label: `Pip, ${WORD[s.status]}` })}</div></div>`;
  return el;
}
function renderBoard(animate) {
  const before = new Map([...grid.children].map((c) => [c.dataset.id, c.getBoundingClientRect()]));
  grid.innerHTML = "";
  [...stations].sort((a, b) => RANK[b.status] - RANK[a.status]).forEach((s) => grid.appendChild(card(s)));
  if (!animate || !gsap || calm) return;
  // FLIP: in the app this is Motion's `layout` prop. Cards glide to their new place, worst first.
  [...grid.children].forEach((c) => {
    const a = before.get(c.dataset.id), b = c.getBoundingClientRect();
    if (a) gsap.from(c, { x: a.left - b.left, y: a.top - b.top, duration: 0.6, ease: "power3.out" });
  });
}
renderBoard(false);
const live = stations[0];
document.getElementById("drain").addEventListener("click", async () => {
  if (live.status === "critical") return;
  const tube = grid.querySelector('[data-id="live"] .water');
  tube.style.setProperty("--level", "0%");
  await new Promise((r) => setTimeout(r, calm ? 0 : 900));
  Object.assign(live, { status: "critical", debt: true, level: 0, head: "This watch owes 0.0188 REACT. It has stopped hearing events, and nothing else will tell you.",
    kv: [["REACT", "−0.0188"], ["events left", "0"], ["seen", "5"], ["released", "2"]] });
  renderBoard(true);
  toast("Board: Wrackline (live) is now critical. It moved to the front.");
});
document.getElementById("refill").addEventListener("click", () => {
  Object.assign(live, { status: "ok", debt: false, level: 74, head: "Watching 3 origin events. 2 payouts released.", kv: [["REACT", "2.90"], ["events left", "145"], ["seen", "5"], ["released", "2"]] });
  renderBoard(true);
});

// ---------------------------------------------------------------- Toasts
const toasts = document.getElementById("toasts");
function toast(text) {
  const t = document.createElement("div");
  t.className = "toast";
  t.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#FBFAF6" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 13.5c3-3 6 3 9.5 0s6.5 3 9.5 0"/><circle cx="12" cy="13.5" r="2.2" fill="#B8322A" stroke="none"/></svg>${text}`;
  toasts.prepend(t);
  while (toasts.children.length > 3) toasts.lastChild.remove();
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 220); }, 3200);
}
document.getElementById("copy").addEventListener("click", () => toast("Copied 0x4CAc41C3…da77"));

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

// ---------------------------------------------------------------- Passage + barrier
const wps = Object.fromEntries([...document.querySelectorAll("#route .wp")].map((w) => [w.dataset.wp, w]));
const legs = [...document.querySelectorAll("#route .leg")];
const line = document.getElementById("status-line");
const gate = document.getElementById("b-gate"), wl = document.getElementById("b-water-l"), bstate = document.getElementById("barrier-state");
const sleep = (ms) => new Promise((r) => setTimeout(r, calm ? Math.min(ms, 60) : ms));
let running = false;
function resetPassage() {
  Object.values(wps).forEach((w) => w.classList.remove("done", "now", "fail"));
  legs.forEach((l) => { l.classList.remove("waiting"); l.querySelector(".fill").style.transform = "scaleX(0)"; });
  setBarrier(false, true);
}
function fillLeg(i, ms = 380) {
  const f = legs[i].querySelector(".fill");
  if (gsap && !calm) gsap.to(f, { scaleX: 1, duration: ms / 1000, ease: "power2.inOut" });
  else f.style.transform = "scaleX(1)";
}
function step(name, state) { wps[name].classList.remove("now", "done", "fail"); wps[name].classList.add(state); }
function setBarrier(closed, instant) {
  const d = instant || calm || !gsap ? 0 : 1;
  if (gsap) {
    gsap.to(gate, { y: closed ? 70 : 0, duration: d * 0.9, ease: closed ? "bounce.out" : "power2.inOut" });
    gsap.to(wl, { attr: { y: closed ? 70 : 96, height: closed ? 80 : 54 }, duration: d * 1.4, ease: "power2.out" });
  }
  bstate.textContent = closed ? "Frozen" : "Open";
  bstate.style.color = closed ? "#B8322A" : "#0F1B2D";
}
async function playFreeze({ slow = false } = {}) {
  if (running) return; running = true; resetPassage();
  step("review", "done"); line.textContent = "Reviewed: trip scope 0xd6df…65ae on every destination."; fillLeg(0); await sleep(700);
  step("sim", "now"); line.textContent = "Simulating as your account…"; await sleep(900);
  step("sim", "done"); fillLeg(1); step("wallet", "now"); line.textContent = "Confirm in your wallet…"; await sleep(1100);
  step("wallet", "done"); fillLeg(2); step("mined", "now"); line.innerHTML = 'Sent. Waiting for Sepolia… <span class="mono">0x582bf710…4113</span>'; await sleep(1500);
  step("mined", "done"); step("seen", "now"); legs[3].classList.add("waiting");
  line.innerHTML = "Mined on Sepolia. Watching Base for the freeze…";
  if (slow) {
    await sleep(2600);
    line.innerHTML = "Not seen on Base yet. Reactive Network doesn't confirm delivery, so we keep checking. <span class='muted small'>(After 2 minutes in the app.)</span>";
    running = false; return;
  }
  await sleep(2600);
  legs[3].classList.remove("waiting"); fillLeg(3, 600); step("seen", "done");
  setBarrier(true);
  line.innerHTML = "Frozen on Base. Withdrawals are blocked until a guardian unfreezes it here. <span class='mono'>0x31649a43…80f9</span>";
  dropBead(); toast("Freeze read back on Base Sepolia.");
  running = false;
}
async function playFail() {
  if (running) return; running = true; resetPassage();
  step("review", "done"); fillLeg(0); line.textContent = "Reviewed: withdraw 1 tUSDC."; await sleep(600);
  step("sim", "now"); line.textContent = "Simulating as your account…"; await sleep(900);
  step("sim", "fail"); line.innerHTML = "This would fail: <b>InsufficientBalance</b>. Nothing was sent. Your wallet was never asked to sign.";
  running = false;
}
document.getElementById("play-fail").addEventListener("click", playFail);
document.getElementById("play-slow").addEventListener("click", () => playFreeze({ slow: true }));

// Hold-to-confirm: 1.2 s of intent for an irreversible action.
const trip = document.getElementById("trip");
let holdTween;
const startHold = (e) => {
  e.preventDefault();
  if (running) return;
  if (!gsap || calm) { playFreeze(); return; }
  holdTween = gsap.to(trip, { "--p": 1, duration: 1.2, ease: "none", onComplete: () => { gsap.set(trip, { "--p": 0 }); playFreeze(); } });
};
const endHold = () => { if (holdTween && holdTween.progress() < 1) { holdTween.kill(); gsap.to(trip, { "--p": 0, duration: 0.2 }); } };
trip.addEventListener("pointerdown", startHold);
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => trip.addEventListener(ev, endHold));
trip.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { if (!e.repeat) startHold(e); } });
trip.addEventListener("keyup", (e) => { if (e.key === "Enter" || e.key === " ") endHold(); });

// ---------------------------------------------------------------- Net: currents cancel, only the net moves
const netCount = document.getElementById("net-count");
const counter = { v: 240 };
const showCount = () => { netCount.innerHTML = `${Math.round(counter.v)}<small>${counter.v < 241 && counter.v > 40.5 ? "netting…" : counter.v <= 40.5 ? "moved, net" : "owed, gross"}</small>`; };
document.getElementById("net-go").addEventListener("click", () => {
  if (!gsap) return;
  const d = calm ? 0 : 1;
  const tl = gsap.timeline();
  tl.to("#gross", { opacity: 0.12, duration: 0.6 * d }).to("#gross-l", { opacity: 0, duration: 0.4 * d }, "<")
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

// ---------------------------------------------------------------- Run E scroll story (GSAP ScrollTrigger + Lenis)
const story = document.getElementById("story");
const awake = document.getElementById("s-awake"), asleep = document.getElementById("s-asleep");
const inner = (html) => html.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
awake.innerHTML = inner(pip("one"));
asleep.innerHTML = inner(pip("sleep"));
if (calm || !gsap || !window.ScrollTrigger) {
  story.classList.add("static");
  gsap?.set(asleep, { opacity: 1 }); gsap?.set(awake, { opacity: 0.25 });
  gsap?.set("#s-fuel", { attr: { y: 170, height: 0 } }); gsap?.set("#s-debt, #s-flag, #s-card", { opacity: 1 });
} else {
  const caps = [...story.querySelectorAll(".cap")];
  const ev = [...story.querySelectorAll("#ev .e")];
  const tl = gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: story, start: "top top", end: "bottom bottom", scrub: 0.6 } });
  const capSwap = (i, at) => tl.to(caps[i - 1], { opacity: 0, y: -12, duration: 0.3 }, at).fromTo(caps[i], { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, at + 0.15);
  tl.to({}, { duration: 1 });
  capSwap(1, 1);
  tl.to("#s-fuel", { attr: { y: 170, height: 0 }, duration: 2 }, 1.2);
  capSwap(2, 3.2);
  tl.fromTo(ev[0], { attr: { cx: -20 } }, { attr: { cx: 274 }, duration: 1.1 }, 3.2)
    .to(ev[0], { attr: { r: 4 }, fill: "#B8322A", duration: 0.2 }, 4.3)
    .to("#s-debt", { opacity: 1, duration: 0.3 }, 4.3)
    .to("#s-tube", { attr: { stroke: "#B8322A" }, duration: 0.2 }, 4.3);
  capSwap(3, 4.8);
  tl.to(awake, { opacity: 0, duration: 0.5 }, 5).to(asleep, { opacity: 1, duration: 0.5 }, 5).to(ev[0], { opacity: 0, duration: 0.3 }, 5);
  ev.slice(1).forEach((e, i) => {
    tl.fromTo(e, { attr: { cx: -20 }, opacity: 1 }, { attr: { cx: 680 }, duration: 1.6 }, 5.6 + i * 0.55)
      .to(e, { fill: "#5C626D", duration: 0.2 }, 5.6 + i * 0.55 + 0.75);
  });
  capSwap(4, 8.2);
  tl.fromTo("#s-flag", { opacity: 0, scaleY: 0, transformOrigin: "0% 100%" }, { opacity: 1, scaleY: 1, duration: 0.6, ease: "back.out(2)" }, 8.3)
    .fromTo("#s-card", { opacity: 0, y: 50 }, { opacity: 1, y: 40, duration: 0.6, ease: "power3.out" }, 8.6)
    .to({}, { duration: 1.2 });
}

// Recompute after fonts change layout.
document.fonts?.ready.then(() => window.ScrollTrigger?.refresh());
