// Footer verification: landing (?scene=0 and WebGL), moodboard and every docs page at 1440 and 390 px. Errors, CSP,
// overflow, axe, the footer's links (crawled), the nav drop-down, and the tide drift under motion / reduced motion / Calm.
// Read-only: serves docs/moodboard locally.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { chromium } from "playwright-core";
import { serve } from "./serve.mjs";

const ROOT = process.env.SITE_ROOT ?? new URL("../../../../docs/moodboard", import.meta.url).pathname; // docs/moodboard of this repository
const AXE = readFileSync(process.env.AXE_CORE_PATH ?? "node_modules/axe-core/axe.min.js", "utf8"); // npm i axe-core, or point AXE_CORE_PATH at axe.min.js
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const docs = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (n === "content") continue; if (statSync(p).isDirectory()) walk(p); else if (n.endsWith(".html")) docs.push("docs/" + relative(join(ROOT, "docs"), p)); } })(join(ROOT, "docs"));
docs.sort();
const s = await serve(ROOT);
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const RPC = /lasna-rpc\.rnk\.dev|sepolia\.base\.org/;
const out = { loads: 0, errors: [], rpcErrors: 0, csp: [], overflow: [], axe: [], footerMissing: [], footerLinks: 0, broken: [], expected404: [] };
const footHrefs = new Map(); // url (no hash) -> Set(anchors)

async function open(ctx, url, wait = 250) {
  const p = await ctx.newPage();
  const errs = [];
  const push = (e) => (RPC.test(e) ? out.rpcErrors++ : errs.push(e));
  p.on("pageerror", (e) => errs.push(`pageerror ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error") push(`console ${m.text().slice(0, 200)} ${m.location()?.url ?? ""}`); });
  p.on("requestfailed", (r) => push(`requestfailed ${r.url()}`));
  p.on("response", (r) => { if (r.status() >= 400) push(`HTTP ${r.status()} ${r.url()}`); });
  await p.addInitScript(() => { window.__csp = []; addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
  await p.goto(url, { waitUntil: "networkidle" });
  await p.waitForTimeout(wait);
  return { p, errs };
}
async function axe(p) {
  await p.evaluate(AXE); // through the DevTools protocol, so the page's CSP stays on
  return p.evaluate(async (t) => (await window.axe.run(document, { runOnly: { type: "tag", values: t }, resultTypes: ["violations"] })).violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target}`), TAGS);
}
async function check(ctx, path, label, wait) {
  const { p, errs } = await open(ctx, `${s.url}/${path}`, wait);
  out.loads++;
  errs.forEach((e) => out.errors.push(`${label}: ${e}`));
  (await p.evaluate(() => window.__csp)).forEach((c) => out.csp.push(`${label}: ${c}`));
  await p.evaluate(() => document.querySelector("#site-foot")?.scrollIntoView());
  await p.waitForTimeout(150);
  const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (ov > 0) out.overflow.push(`${label}: ${ov}px`);
  const n = await p.evaluate(() => document.querySelectorAll("#site-foot").length);
  if (n !== 1) out.footerMissing.push(`${label}: ${n} footers`);
  (await axe(p)).forEach((v) => out.axe.push(`${label}: ${v}`));
  for (const href of await p.evaluate(() => [...document.querySelectorAll("#site-foot a[href]")].map((a) => a.href))) {
    out.footerLinks++;
    const u = new URL(href);
    if (u.origin !== s.url) continue;
    const key = u.origin + u.pathname;
    if (!footHrefs.has(key)) footHrefs.set(key, new Set());
    if (u.hash) footHrefs.get(key).add(decodeURIComponent(u.hash.slice(1)));
  }
  return p;
}

const nav = [];
for (const W of [1440, 390]) {
  const ctx = await b.newContext({ viewport: { width: W, height: W > 500 ? 900 : 844 } });
  for (const [path, label, wait] of [["landing/index.html?scene=0", "landing?scene=0", 2500], ["landing/index.html", "landing (WebGL)", 4000], ["index.html?scene=0", "moodboard", 1500]]) {
    const p = await check(ctx, path, `${label}@${W}`, wait);
    if (path.startsWith("landing") && W === 1440) {
      const gl = await p.evaluate(() => ({ noWebgl: document.querySelector(".hero-card").classList.contains("no-webgl"), on: document.querySelector(".hero-card").classList.contains("scene-on") }));
      await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
      await p.click('.trig[data-menu="dev"]'); await p.waitForTimeout(700);
      const o = await p.evaluate(() => ({ exp: document.querySelector('.trig[data-menu="dev"]').getAttribute("aria-expanded"), h: document.querySelector("#nav-panels").offsetHeight }));
      await p.keyboard.press("Escape"); await p.waitForTimeout(500);
      const c = await p.evaluate(() => ({ exp: document.querySelector('.trig[data-menu="dev"]').getAttribute("aria-expanded"), h: document.querySelector("#nav-panels").offsetHeight }));
      nav.push(`${label}@1440: scene ${gl.noWebgl ? "static (.no-webgl)" : gl.on ? "WebGL on (.scene-on)" : "not started"}; Developers menu click -> expanded ${o.exp}, panel ${o.h}px; Escape -> expanded ${c.exp}, panel ${c.h}px`);
      // Footer in-page link on the landing: #board scrolls there.
      if (path.includes("scene=0")) {
        await p.click('#site-foot a[href="#board"]'); await p.waitForTimeout(1600);
        nav.push(`landing footer "Board" (#board) -> board top at ${Math.round(await p.evaluate(() => document.querySelector("#board").getBoundingClientRect().top))}px, url hash ${new URL(p.url()).hash}`);
      }
    }
    if (path.startsWith("landing") && W === 390) {
      await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
      await p.click(".burger"); await p.waitForTimeout(700);
      const o = await p.evaluate(() => ({ exp: document.querySelector(".burger").getAttribute("aria-expanded"), h: document.querySelector("#nav-panels").offsetHeight }));
      nav.push(`${label}@390: burger -> expanded ${o.exp}, panel ${o.h}px`);
    }
    await p.close();
  }
  for (const pg of docs) {
    const p = await check(ctx, pg, `${pg}@${W}`, 250);
    if (pg === "docs/learn/release.html") {
      if (W === 1440) {
        await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
        await p.focus('.trig[data-menu="learn"]'); await p.keyboard.press("Enter"); await p.waitForTimeout(700);
        const k = await p.evaluate(() => ({ exp: document.querySelector('.trig[data-menu="learn"]').getAttribute("aria-expanded"), focus: document.activeElement.textContent.trim().slice(0, 24), h: document.querySelector("#nav-panels").offsetHeight }));
        await p.keyboard.press("Escape"); await p.waitForTimeout(500);
        const e = await p.evaluate(() => ({ exp: document.querySelector('.trig[data-menu="learn"]').getAttribute("aria-expanded"), back: document.activeElement.dataset.menu }));
        nav.push(`docs learn/release@1440: Learn by keyboard -> expanded ${k.exp}, panel ${k.h}px, focus "${k.focus}"; Escape -> expanded ${e.exp}, focus back on ${e.back}`);
      } else {
        await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
        await p.click(".burger"); await p.waitForTimeout(700);
        const o = await p.evaluate(() => ({ exp: document.querySelector(".burger").getAttribute("aria-expanded"), h: document.querySelector("#nav-panels").offsetHeight }));
        nav.push(`docs learn/release@390: burger -> expanded ${o.exp}, panel ${o.h}px`);
      }
    }
    await p.close();
  }
  await ctx.close();
}
// Crawl every internal footer target and anchor.
for (const [url, anchors] of footHrefs) {
  const r = await fetch(url);
  if (!r.ok) { (url.endsWith("/app/index.html") ? out.expected404 : out.broken).push(`${url.replace(s.url, "")} HTTP ${r.status}`); continue; }
  if (anchors.size) {
    const html = await r.text();
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    for (const a of anchors) if (!ids.has(a)) out.broken.push(`${url.replace(s.url, "")}#${a}`);
  }
}
out.footerTargets = footHrefs.size;

// Tide drift: runs with motion, none under reduced motion, stops live when Calm water is switched on, pauses off screen.
const motionRes = [];
for (const [label, opts] of [["motion", {}], ["reduced motion", { reducedMotion: "reduce" }]]) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  const { p } = await open(c, `${s.url}/docs/learn/net.html`);
  const top = await p.evaluate(() => ({ name: getComputedStyle(document.querySelector(".ft-tide")).animationName, state: getComputedStyle(document.querySelector(".ft-tide")).animationPlayState }));
  await p.evaluate(() => document.querySelector("#site-foot").scrollIntoView()); await p.waitForTimeout(400);
  const seen = await p.evaluate(() => ({ name: getComputedStyle(document.querySelector(".ft-tide")).animationName, state: getComputedStyle(document.querySelector(".ft-tide")).animationPlayState }));
  let calm = "";
  if (!opts.reducedMotion) {
    await p.click("#calm"); await p.waitForTimeout(100);
    calm = `; Calm water on -> ${await p.evaluate(() => getComputedStyle(document.querySelector(".ft-tide")).animationName)}`;
    await p.click("#calm");
  }
  motionRes.push(`${label}: off screen ${top.name}/${top.state}, on screen ${seen.name}/${seen.state}${calm}`);
  await c.close();
}
await b.close(); s.close();
console.log(JSON.stringify({ docsPages: docs.length, ...out }, null, 1));
console.log(nav.join("\n"));
console.log(motionRes.join("\n"));
