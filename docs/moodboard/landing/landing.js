import { C, mark, paint, pip, statusPill } from "../art.js";

const root = document.documentElement;
const calm = "calm" in root.dataset || matchMedia("(prefers-reduced-motion: reduce)").matches;
const gsap = window.gsap, ST = window.ScrollTrigger;
if (gsap && ST) gsap.registerPlugin(ST);
const $ = (s, r = document) => r.querySelector(s);
const ARROW = `<svg viewBox="0 0 16 10" width="14" height="9" aria-hidden="true"><path d="M1 5h13M10 1l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
document.querySelectorAll("[data-arrow]").forEach((el) => (el.innerHTML = ARROW));
paint();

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
    detail: "It took one event, owed 0.0188 REACT, then heard nothing. Funding fixed new events only.",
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
    detail: "A withdrawal over the 1,000,000 cap on Sepolia tripped the detector on Lasna.",
    receipt: ["base", "0x2ce101d99c0ce71594530c2609fee158865627440bb10d2dc8b18f97e3a007a2"],
    legs: [["Metric event", "sepolia", "0x7c70d6131467511a78ffdb659f3fe6dceb8beec606f7ff00803981dac2a9c5fb"], ["Auto-trip", "lasna", "0x1b5c062722f96c80c8e25c4a87a15f427cd79824c3e432672e9b673587f109e8"], ["Frozen", "base", "0x2ce101d99c0ce71594530c2609fee158865627440bb10d2dc8b18f97e3a007a2"]] },
  { id: "I", use: "Net", status: "net", color: C.teal, title: "240 owed. 40 moved.",
    detail: "A three-party ring netted on Lasna. The vault settled only the difference.",
    receipt: ["base", "0xb60056c1d788d4a19b2f625335e744bc784e69ebb423a2baa1fd776fe82735dd"],
    legs: [["Close epoch", "base", "0x1741a400484c80f26ee5cde39ac7620834d8cf64cc6bade6870958710a53df1b"], ["Net", "lasna", "0xdc667663ff0e9f3dea518e7f83e7bfa14d4e5f986c05bd0744a24f0e102bbf99"], ["Settled", "base", "0xb60056c1d788d4a19b2f625335e744bc784e69ebb423a2baa1fd776fe82735dd"]] },
];
const short = (h) => `${h.slice(0, 8)}…${h.slice(-4)}`;
const dotHtml = (c) => `<span class="chain-dot" style="background:${c}"></span>`;

// ---------------------------------------------------------------- Calm, Lenis, nav
const calmBtn = $("#calm");
calmBtn.setAttribute("aria-pressed", String("calm" in root.dataset));
calmBtn.addEventListener("click", () => { localStorage.setItem("wl-calm", "calm" in root.dataset ? "0" : "1"); location.reload(); });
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
  if (followScroll && ST) items.forEach((a) => {
    const t = $(a.getAttribute("href"));
    if (t) ST.create({ trigger: t, start: "top 50%", end: "bottom 50%", onToggle: (s) => { if (s.isActive) { current = a; moveTo(a); } } });
  });
  return { set: (a) => { current = a; moveTo(a); } };
}
slidingHighlight($("#nav-links"), [...document.querySelectorAll("#nav-links a")], { followScroll: true });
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

// ---------------------------------------------------------------- Hero: the tide line, its beads, and Pip
const hero = $("#top"), zone = $("#tide-zone"), svg = $("#tide"), tip = $("#tip"), heroPip = $("#hero-pip");
const NS = "http://www.w3.org/2000/svg";
const el = (n, a = {}) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
const line = el("path", { class: "line" }), line2 = el("path", { class: "line2" });
svg.append(line2, line);
const beads = RUNS.map((r, i) => {
  const a = el("a", { href: EXP[r.receipt[0]] + r.receipt[1], target: "_blank", rel: "noreferrer", "aria-label": `Run ${r.id}: ${r.title}. Open the receipt in the explorer.` });
  const halo = el("circle", { class: "halo", r: 15 });
  const c = el("circle", { class: "bead", r: 8, fill: r.color, style: `--glow:${r.color}` });
  a.append(halo, c);
  if (i === RUNS.length - 1) a.prepend(el("circle", { class: "new", r: 9, stroke: r.color }));
  svg.append(a);
  return { r, a, frac: 0.1 + (0.8 * i) / (RUNS.length - 1), drop: calm ? 0 : -60, opacity: calm ? 1 : 0, x: 0, y: 0 };
});
const geo = { w: 0, cy: 0, phase: 0, A: 11, lambda: 520 };
const waveY = (x, dy = 0) => geo.cy + dy + geo.A * Math.sin((2 * Math.PI * x) / geo.lambda + geo.phase) + geo.A * 0.45 * Math.sin((2 * Math.PI * x) / (geo.lambda * 0.43) - geo.phase * 1.6);
function layout() {
  const h = hero.getBoundingClientRect(), z = zone.getBoundingClientRect();
  geo.w = h.width; geo.cy = z.top - h.top + z.height * 0.42; geo.lambda = Math.max(360, h.width / 2.6);
  svg.setAttribute("viewBox", `0 0 ${h.width} ${h.height}`);
}
function pathD(dy) {
  let d = "";
  for (let i = 0; i <= 160; i++) { const x = -20 + ((geo.w + 40) * i) / 160; d += `${i ? "L" : "M"}${x.toFixed(1)} ${waveY(x, dy).toFixed(1)}`; }
  return d;
}
const pipState = { x: -120, standing: false };
function render() {
  line.setAttribute("d", pathD(0));
  line2.setAttribute("d", pathD(26));
  for (const b of beads) {
    b.x = geo.w * b.frac; b.y = waveY(b.x);
    b.a.setAttribute("transform", `translate(${b.x.toFixed(1)} ${(b.y + b.drop).toFixed(1)})`);
    b.a.style.opacity = b.opacity;
  }
  const px = pipState.x, py = waveY(px);
  heroPip.style.transform = `translate(${(px - 37).toFixed(1)}px, ${(py - 60).toFixed(1)}px)`;
}
layout(); render();
addEventListener("resize", () => { layout(); render(); });
heroPip.innerHTML = pip("run", { label: "" });
const last = beads[beads.length - 1];
const pipTarget = () => last.x - 58;
if (gsap && !calm) {
  const len = line.getTotalLength();
  gsap.timeline({ delay: 0.3 })
    .fromTo(line, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 1.4, ease: "power2.inOut", onComplete: () => line.removeAttribute("stroke-dasharray") })
    .to(beads, { drop: 0, opacity: 1, duration: 0.7, ease: "bounce.out", stagger: 0.12 }, 0.7)
    .to(pipState, { x: () => pipTarget(), duration: 3, ease: "power2.out", onComplete: () => { pipState.standing = true; heroPip.innerHTML = pip("one", { label: "" }); } }, 0.9);
  // The tide keeps moving, slowly. Beads and Pip ride the same curve.
  gsap.ticker.add(() => { geo.phase += 0.004; if (pipState.standing) pipState.x = pipTarget(); render(); });
} else { pipState.x = pipTarget(); heroPip.innerHTML = pip("one", { label: "" }); render(); }

function showTip(b) {
  const [chain, hash] = b.r.receipt, [cname, ccol] = CHAIN[chain];
  tip.innerHTML = `${statusPill(b.r.status, `Run ${b.r.id} · ${b.r.use}`)}<div class="t">${b.r.title}</div><div class="d">${b.r.detail}</div>
    <div class="h">${dotHtml(chain === "lasna" ? "#F2F2F2" : ccol)}${cname} · <span class="mono">${short(hash)}</span></div>`;
  let x = b.x; x = Math.max(156, Math.min(geo.w - 156, x));
  tip.style.left = `${x}px`; tip.style.top = `${b.y - 6}px`;
  tip.classList.add("show");
  beads.forEach((o) => o.a.classList.toggle("on", o === b));
}
const hideTip = () => { tip.classList.remove("show"); beads.forEach((o) => o.a.classList.remove("on")); };
beads.forEach((b) => {
  b.a.addEventListener("mouseenter", () => showTip(b));
  b.a.addEventListener("focus", () => showTip(b));
  b.a.addEventListener("mouseleave", hideTip);
  b.a.addEventListener("blur", hideTip);
  // On touch, the first tap shows what the bead is; the second opens the explorer.
  b.a.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse" && !b.a.classList.contains("on")) { b.a.dataset.peek = "1"; showTip(b); } });
  b.a.addEventListener("click", (e) => { if (b.a.dataset.peek) { e.preventDefault(); delete b.a.dataset.peek; } });
});

// Water: faint chart contours behind the tide line (three.js). If WebGL is missing, the hero is still complete.
async function startWater() {
  const canvas = $("#water");
  let THREE, renderer;
  try { THREE = await import("https://cdn.jsdelivr.net/npm/three@0.187.0/+esm"); } catch { return; }
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  camera.position.set(0, 3.2, 9); camera.lookAt(0, 0, -2);
  const uniforms = { uTime: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    transparent: true, uniforms,
    vertexShader: `uniform float uTime; varying float vH; varying float vZ; varying vec2 vUv;
      void main() { vec3 p = position;
        float h = sin(p.x * .5 + uTime * .4) * .22 + sin(p.y * .75 - uTime * .3) * .18 + sin((p.x + p.y) * 1.25 + uTime * .65) * .06;
        p.z += h; vH = h; vUv = uv; vec4 mv = modelViewMatrix * vec4(p, 1.); vZ = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vH; varying float vZ; varying vec2 vUv;
      void main() {
        float k = vH * 7.; float f = abs(fract(k + .5) - .5); float fw = fwidth(k);
        float line = 1. - smoothstep(fw * .6, fw * 1.6, f);
        float hi = smoothstep(.26, .42, vH);
        vec3 c = mix(vec3(.08), vec3(.07, .76, .81), hi);
        float fade = smoothstep(18., 6., vZ) * smoothstep(0., .2, vUv.y);
        gl_FragColor = vec4(c, line * fade * mix(.22, .6, hi)); }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(34, 18, 240, 140), mat);
  mesh.rotation.x = -Math.PI / 2; mesh.position.z = -3; scene.add(mesh);
  const resize = () => { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  resize(); addEventListener("resize", resize);
  let visible = true; new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  const t0 = performance.now();
  const frame = () => { uniforms.uTime.value = (performance.now() - t0) / 1000; renderer.render(scene, camera); };
  if (calm) { frame(); return; }
  renderer.setAnimationLoop(() => visible && frame());
  root.dataset.webgl = "ok";
}
startWater();

// ---------------------------------------------------------------- Live reads (public RPCs, straight from the browser)
const RPC = { lasna: "https://lasna-rpc.rnk.dev/", base: "https://sepolia.base.org" };
const SYS = "0x8888888888888888888888888888888888888888";
const SEL = { debt: "0x9b6c56ec", reserves: "0xd66bd524", latched: "0xc08824ae", frozen: "0x054f7d9c", releasedCount: "0x4b1d00ee", epochsCleared: "0xd4ef13ba" };
const pad = (a) => a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
const WATCHERS = [
  { id: "live", name: "Wrackline (live)", addr: "0x798f07d29C8913266d2aB58f8BCCa2E58Bc4a271" },
  { id: "demo", name: "Wrackline (failure demo)", addr: "0xab242cDf96b5826A495fD648c03e66713F265D92" },
  { id: "decision", name: "Breaker, decision", addr: "0x4CAc41C3e79A9c03fB24D9828e6028c9DCE7da77", vault: "0x85f3f2c7eE15C61ACe26489796553A44Fa3d0Fc8" },
  { id: "detection", name: "Breaker, detection", addr: "0x0197f535f1B2d03243e01F081D0C796223ad62Ee", vault: "0x116e9c780f25e59e2548778201e3551450aBe5B8" },
  { id: "clearing", name: "Clearing engine", addr: "0xa2509cd51B69da47837DfeF553231A3033efcB3B" },
];
const GATES = ["0xab242cDf96b5826A495fD648c03e66713F265D92", "0x0119A8A24870Ce3C671233dC347458B10325340C"];
const COST = 20000000000000000n; // ~0.02 REACT per event, measured live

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

async function readBoard() {
  const lasnaCalls = [];
  WATCHERS.forEach((w) => lasnaCalls.push(["eth_getBalance", [w.addr, "latest"]], call(SYS, SEL.debt + pad(w.addr)), call(SYS, SEL.reserves + pad(w.addr))));
  lasnaCalls.push(call(WATCHERS[3].addr, SEL.latched), call(WATCHERS[4].addr, SEL.epochsCleared));
  const baseCalls = [call(WATCHERS[2].vault, SEL.frozen), call(WATCHERS[3].vault, SEL.frozen), ...GATES.map((g) => call(g, SEL.releasedCount))];
  const [L, B] = await Promise.all([batch(RPC.lasna, lasnaCalls), batch(RPC.base, baseCalls)]);
  const latched = L[15], epochs = L[16], frozen = { decision: B[0], detection: B[1] };
  const released = B[2] !== null && B[3] !== null ? B[2] + B[3] : null;
  const out = WATCHERS.map((w, i) => {
    const [bal, debt, res] = [L[i * 3], L[i * 3 + 1], L[i * 3 + 2]];
    const base = { ...w, events: null, level: 0 };
    if (bal === null || debt === null || res === null) return { ...base, status: "unknown", head: "Couldn't read this. We won't call it healthy." };
    const fuel = bal + res, events = debt > 0n ? 0n : fuel / COST;
    const r = { ...base, events: Number(events), level: Math.min(100, Number(events) / 1.5) };
    if (debt > 0n) return { ...r, status: "critical", head: `Owes ${fmt(debt)} REACT. It hears nothing, and nothing else will tell you.` };
    if (fuel === 0n) return { ...r, status: "critical", head: "No REACT. It may hear one event, then go silent." };
    if (w.vault && frozen[w.id] === null) return { ...r, status: "unknown", head: "Couldn't read the guarded vault on Base." };
    if (w.id === "detection" && latched === null) return { ...r, status: "unknown", head: "Couldn't read the detector." };
    if (w.id === "detection" && latched) return { ...r, status: "warning", head: `Tripped and latched${frozen.detection ? ", vault frozen" : ""}. Won't trip again until re-armed.` };
    if (w.id === "decision" && frozen.decision) return { ...r, status: "warning", head: "Vault frozen on Base. A local guardian can unfreeze it." };
    if (events < 5n) return { ...r, status: "warning", head: `Fuel for about ${events} more events.` };
    const ok = { live: "Watching Cleara and Talos. Funded.", demo: "Recovered from the Run E debt. Funded.", decision: "Armed. Vault open on Base.", clearing: `${epochs ?? "?"} epoch${epochs === 1n ? "" : "s"} cleared. Funded.` };
    return { ...r, status: "ok", head: ok[w.id] };
  });
  return { watchers: out, released, at: new Date(), anyRead: L.some((x) => x !== null) || B.some((x) => x !== null) };
}

const RANK = { ok: 0, info: 1, warning: 2, unknown: 3, critical: 4 };
const POSE = { ok: "one", info: "one", warning: "curious", unknown: "fog", critical: "sleep" };
const grid = $("#board-grid");
function renderLive(d, animate) {
  const healthy = d.watchers.filter((w) => w.status === "ok").length;
  const time = d.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  $("#live-pill").innerHTML = d.anyRead ? statusPill("ok", `Live · ${time}`) : statusPill("unknown", "Couldn't read");
  $("#live-healthy").innerHTML = `${d.anyRead ? healthy : "–"}<small>/5</small>`;
  $("#live-released").textContent = d.released === null ? "–" : String(d.released);
  const before = new Map([...grid.children].map((c) => [c.dataset.id, c.getBoundingClientRect()]));
  grid.innerHTML = "";
  [...d.watchers].sort((a, b) => RANK[b.status] - RANK[a.status]).forEach((w) => {
    const c = document.createElement("article");
    c.className = `card station lift ${w.status}`; c.dataset.id = w.id;
    c.innerHTML = `<div class="top"><h4>${w.name}</h4>${statusPill(w.status)}</div><p class="head">${w.head}</p>
      <div class="row"><div class="bar ${w.status === "unknown" ? "dashed" : ""}"><div class="fill" style="--level:${w.level}%"></div><div class="mark"></div></div>
        <div><div class="num">${w.events ?? "–"}</div><div class="num-cap" style="font-size:12.5px;margin-top:2px">${w.events === null ? "not read" : "events of fuel left"}</div></div>
        <div class="pipbox">${pip(POSE[w.status], { label: `Pip, ${w.status}` })}</div></div>
      <a class="small muted" style="text-decoration:none" href="https://lasna.reactscan.net/address/${w.addr}" target="_blank" rel="noreferrer">${short(w.addr)} on Lasna</a>`;
    grid.appendChild(c);
  });
  const summary = document.createElement("article");
  summary.className = "card dark"; summary.dataset.id = "summary";
  summary.style.cssText = "display:flex;flex-direction:column;min-height:200px";
  summary.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="micro">Overall</span>${d.anyRead ? statusPill("ok", `Read ${time}`) : statusPill("unknown", "Couldn't read")}</div>
    <div style="margin-top:auto;display:flex;align-items:end;justify-content:space-between;gap:10px"><div><div class="num">${d.anyRead ? healthy : "–"}<small>/5</small></div><div class="num-cap" style="color:var(--on-dark2)">healthy right now</div></div>
    <div style="width:64px">${pip(healthy === 5 ? "one" : "curious", { dark: true })}</div></div>
    <p class="small" style="color:var(--on-dark2);margin-top:14px">Re-read every 30 seconds. Worst first.</p>`;
  grid.appendChild(summary);
  if (animate && gsap && !calm) [...grid.children].forEach((c) => {
    const a = before.get(c.dataset.id), b = c.getBoundingClientRect();
    if (a && (a.left !== b.left || a.top !== b.top)) gsap.from(c, { x: a.left - b.left, y: a.top - b.top, duration: 0.6, ease: "power3.out" });
  });
}
let first = true;
async function poll() { const d = await readBoard(); renderLive(d, !first); if (first) { first = false; dropNavBead(); } }
poll(); setInterval(poll, 30000);

// ---------------------------------------------------------------- Three uses: each illustration plays once as it comes into view
function onView(sel, fn) { const t = $(sel); if (!t) return; if (!gsap || !ST || calm) return fn(true); ST.create({ trigger: t, start: "top 75%", once: true, onEnter: () => fn(false) }); }
onView('[data-use="release"]', (instant) => {
  const d = instant ? 0 : 1, s = '[data-use="release"] ';
  gsap?.timeline().to(s + ".gate-l", { x: -34, duration: 0.8 * d, ease: "power3.inOut" }).to(s + ".gate-r", { x: 34, duration: 0.8 * d, ease: "power3.inOut" }, "<")
    .fromTo(s + ".coin", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.5 * d, ease: "back.out(2)" }, "-=.2");
});
onView('[data-use="freeze"]', (instant) => {
  const d = instant ? 0 : 1, s = '[data-use="freeze"] ';
  gsap?.timeline().to(s + ".gate", { y: 58, duration: 0.9 * d, ease: "bounce.out" }).to(s + ".wl", { attr: { y: 52, height: 68 }, duration: 1.2 * d, ease: "power2.out" }, "<.2");
});
onView('[data-use="net"]', (instant) => {
  const d = instant ? 0 : 1, s = '[data-use="net"] ';
  gsap?.timeline().to(s + ".gross", { opacity: 0.15, duration: 0.6 * d }).set(s + ".netl", { opacity: 1 })
    .fromTo(s + ".netl path", { strokeDasharray: 200, strokeDashoffset: 200 }, { strokeDashoffset: 0, duration: 0.9 * d, stagger: 0.15 * d, ease: "power2.out" });
});

// ---------------------------------------------------------------- Run E story
const story = $("#story"), awake = $("#s-awake"), asleep = $("#s-asleep");
const inner = (h) => h.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
awake.innerHTML = inner(pip("one", { dark: true })); asleep.innerHTML = inner(pip("sleep", { dark: true }));
if (calm || !gsap || !ST) {
  story.classList.add("static");
  gsap?.set(asleep, { opacity: 1 }); gsap?.set(awake, { opacity: 0 }); gsap?.set("#s-fuel", { attr: { y: 170, height: 0 } }); gsap?.set("#s-debt, #s-card", { opacity: 1 });
} else {
  const caps = [...story.querySelectorAll(".cap")], ev = [...story.querySelectorAll("#ev .e")];
  const tl = gsap.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: story, start: "top top+=90", end: "bottom bottom", scrub: 0.6 } });
  const swap = (i, at) => tl.to(caps[i - 1], { opacity: 0, y: -12, duration: 0.3 }, at).fromTo(caps[i], { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, at + 0.15);
  tl.to({}, { duration: 1 }); swap(1, 1);
  tl.to("#s-fuel", { attr: { y: 170, height: 0 }, duration: 2 }, 1.2); swap(2, 3.2);
  tl.fromTo(ev[0], { attr: { cx: -20 } }, { attr: { cx: 274 }, duration: 1.1 }, 3.2).to(ev[0], { attr: { r: 4 }, fill: C.red, duration: 0.2 }, 4.3)
    .to("#s-debt", { opacity: 1, duration: 0.3 }, 4.3).to("#s-tube", { attr: { stroke: C.red }, duration: 0.2 }, 4.3);
  swap(3, 4.8);
  tl.to(awake, { opacity: 0, duration: 0.5 }, 5).to(asleep, { opacity: 1, duration: 0.5 }, 5).to(ev[0], { opacity: 0, duration: 0.3 }, 5);
  ev.slice(1).forEach((e, i) => tl.fromTo(e, { attr: { cx: -20 }, opacity: 1 }, { attr: { cx: 680 }, duration: 1.6 }, 5.6 + i * 0.55).to(e, { fill: "#5C5C5C", duration: 0.2 }, 5.6 + i * 0.55 + 0.75));
  swap(4, 8.2);
  tl.fromTo("#s-card", { opacity: 0, y: 60 }, { opacity: 1, y: 34, duration: 0.6, ease: "power3.out" }, 8.4).to({}, { duration: 1.2 });
}

// ---------------------------------------------------------------- Evidence carousel: scroll-snap, arrows, keyboard, mouse drag
const track = $("#track");
track.innerHTML = RUNS.map((r, i) => `<article class="card run ${r.status === "critical" ? "dark" : ""}" aria-roledescription="slide" aria-label="Run ${r.id}, ${i + 1} of ${RUNS.length}">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">${statusPill(r.status, r.use)}<span class="micro ${r.status === "critical" ? "" : "muted"}">Run ${r.id}</span></div>
  <h4>${r.title}</h4><p>${r.detail}</p>
  <div class="legs">${r.legs.map(([what, ch, h]) => `<a href="${EXP[ch] + h}" target="_blank" rel="noreferrer">${dotHtml(ch === "lasna" && r.status === "critical" ? "#F2F2F2" : CHAIN[ch][1])}<span class="what">${what}</span><span class="mono">${short(h)}</span>${ARROW}</a>`).join("")}</div>
</article>`).join("");
const cards = [...track.children], count = $("#car-count"), prev = $("#car-prev"), next = $("#car-next");
const step = () => cards[0].getBoundingClientRect().width + 14;
const index = () => Math.round(track.scrollLeft / step());
const sync = () => { const i = index(); count.textContent = `Run ${RUNS[Math.min(i, RUNS.length - 1)].id} · ${Math.min(i + 1, RUNS.length)} of ${RUNS.length}`; prev.disabled = i <= 0; next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4; };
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
  sdk: `<span class="k">import</span> { createClients, monitorAll, breaker, DEPLOYMENTS } <span class="k">from</span> <span class="s">"@wrackline/sdk"</span>;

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
<span class="c"># → an unsigned transaction. Sign it yourself, then POST /v1/transactions/send.</span>`,
};
const tabs = [...document.querySelectorAll("#tabs button")], code = $("#code");
const tabHl = slidingHighlight($("#tabs"), []);
function setTab(b) {
  tabs.forEach((t) => t.setAttribute("aria-selected", String(t === b)));
  tabHl.set(b);
  const swap = () => (code.innerHTML = SNIP[b.dataset.tab]);
  if (gsap && !calm) gsap.timeline().to(code, { opacity: 0, y: 4, duration: 0.12, onComplete: swap }).to(code, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" });
  else swap();
}
tabs.forEach((b) => b.addEventListener("click", () => setTab(b)));
$("#tabs").addEventListener("keydown", (e) => {
  const i = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") { const n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); setTab(n); }
});
code.innerHTML = SNIP.sdk;
document.fonts?.ready.then(() => { tabHl.set(tabs[0]); layout(); render(); ST?.refresh(); });
