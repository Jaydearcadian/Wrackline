// Theme verification: landing (?scene=0 and WebGL), moodboard and every docs page, in the dark and the light theme, at
// 1440 and 390 px. Errors, CSP, overflow, axe (WCAG 2.2 AA tags), the theme at the first rendering opportunity (no flash),
// persistence across pages, the nav drop-down, and the nav row's fit between 861 and 1100 px. Read-only.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { chromium } from "playwright-core";
import { serve } from "./serve.mjs";

const ROOT = process.env.SITE_ROOT ?? new URL("../../../../docs/moodboard", import.meta.url).pathname; // docs/moodboard of this repository
const AXE = readFileSync(process.env.AXE_CORE_PATH ?? "node_modules/axe-core/axe.min.js", "utf8"); // npm i axe-core, or point AXE_CORE_PATH at axe.min.js
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const ONLY = process.argv[2]; // optional substring filter on the page path
const docs = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); if (n === "content") continue; if (statSync(p).isDirectory()) walk(p); else if (n.endsWith(".html")) docs.push("docs/" + relative(join(ROOT, "docs"), p)); } })(join(ROOT, "docs"));
docs.sort();
const PAGES = [["landing/index.html?scene=0", 2500], ["landing/index.html", 4500], ["index.html?scene=0", 1500], ...docs.map((d) => [d, 250])].filter(([p]) => !ONLY || p.includes(ONLY));
const CANVAS = { dark: "rgb(10, 10, 11)", light: "rgb(233, 233, 231)" };
const s = await serve(ROOT);
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const RPC = /lasna-rpc\.rnk\.dev|sepolia\.base\.org/;
const out = { loads: 0, errors: [], rpcErrors: 0, csp: [], overflow: [], axe: [], flash: [], firstFrame: { dark: 0, light: 0 } };
const notes = [];

// Records the theme and the page colour at the first animation frame: rendering is blocked until the stylesheets load,
// so this is what the first paint shows.
const FIRST = () => {
  window.__csp = [];
  addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  requestAnimationFrame(() => {
    const h = document.documentElement;
    window.__first = { theme: h.dataset.theme ?? "(none)", bg: getComputedStyle(h).backgroundColor, body: document.body ? getComputedStyle(document.body).color : "" };
  });
};
async function open(ctx, url, wait) {
  const p = await ctx.newPage();
  const errs = [];
  const push = (e) => (RPC.test(e) ? out.rpcErrors++ : errs.push(e));
  p.on("pageerror", (e) => errs.push(`pageerror ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error") push(`console ${m.text().slice(0, 200)} ${m.location()?.url ?? ""}`); });
  p.on("requestfailed", (r) => push(`requestfailed ${r.url()}`));
  p.on("response", (r) => { if (r.status() >= 400 && !r.url().endsWith("/app/index.html")) push(`HTTP ${r.status()} ${r.url()}`); });
  await p.goto(url, { waitUntil: "networkidle" });
  await p.waitForTimeout(wait);
  return { p, errs };
}
const axe = async (p) => {
  await p.evaluate(AXE); // through the DevTools protocol, so the page's CSP stays on
  return p.evaluate(async (t) => (await window.axe.run(document, { runOnly: { type: "tag", values: t }, resultTypes: ["violations"] })).violations
    .map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ") + (n.any[0]?.data?.contrastRatio ? ` ${n.any[0].data.contrastRatio}:1 ${n.any[0].data.fgColor}/${n.any[0].data.bgColor}` : "")).join(" | ")}`), TAGS);
};

for (const theme of ["dark", "light"]) {
  for (const W of [1440, 390]) {
    const ctx = await b.newContext({ viewport: { width: W, height: W > 500 ? 900 : 844 } });
    await ctx.addInitScript(FIRST);
    // The visitor's stored choice. Dark is also checked with nothing stored: that is the default.
    if (theme === "light") await ctx.addInitScript(() => { try { localStorage.setItem("wl-theme", "light"); } catch {} });
    for (const [path, wait] of PAGES) {
      const label = `${theme} ${path}@${W}`;
      const { p, errs } = await open(ctx, `${s.url}/${path}`, wait);
      out.loads++;
      errs.forEach((e) => out.errors.push(`${label}: ${e}`));
      const first = await p.evaluate(() => window.__first);
      if (!first || first.theme !== theme || first.bg !== CANVAS[theme]) out.flash.push(`${label}: first frame ${JSON.stringify(first)}`);
      else out.firstFrame[theme]++;
      (await p.evaluate(() => window.__csp)).forEach((c) => out.csp.push(`${label}: ${c}`));
      await p.evaluate(() => document.querySelector("#site-foot")?.scrollIntoView());
      // The Run E story is scrubbed with 0.6 s of smoothing: let it settle, or axe reads a caption mid-fade.
      await p.waitForTimeout(900);
      const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (ov > 0) out.overflow.push(`${label}: ${ov}px`);
      (await axe(p)).forEach((v) => out.axe.push(`${label}: ${v}`));
      if (path.startsWith("landing/index.html") && !path.includes("scene=0") && W === 1440) {
        const gl = await p.evaluate(() => ({ noWebgl: document.querySelector(".hero-card").classList.contains("no-webgl"), on: document.querySelector(".hero-card").classList.contains("scene-on") }));
        notes.push(`${theme} landing (WebGL)@1440: ${gl.noWebgl ? "static (.no-webgl)" : gl.on ? "WebGL on (.scene-on)" : "not started"}`);
      }
      // The nav drop-down, by pointer on the landing page and by keyboard on a docs page, and the phone menu.
      if (path === "landing/index.html?scene=0" || path === "docs/learn/release.html" || path === "index.html?scene=0") {
        await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
        if (path.startsWith("index")) { notes.push(`${theme} moodboard@${W}: theme switch ${await p.locator("#theme").isVisible() ? "visible" : "HIDDEN"}`); }
        else if (W === 1440) {
          const trig = path.startsWith("landing") ? '.trig[data-menu="dev"]' : '.trig[data-menu="learn"]';
          if (path.startsWith("landing")) await p.click(trig); else { await p.focus(trig); await p.keyboard.press("Enter"); }
          await p.waitForTimeout(700);
          const o = await p.evaluate((t) => ({ exp: document.querySelector(t).getAttribute("aria-expanded"), h: document.querySelector("#nav-panels").offsetHeight }), trig);
          await p.keyboard.press("Escape"); await p.waitForTimeout(500);
          const c = await p.evaluate((t) => ({ exp: document.querySelector(t).getAttribute("aria-expanded"), h: document.querySelector("#nav-panels").offsetHeight }), trig);
          notes.push(`${theme} ${path}@1440: ${trig} ${path.startsWith("landing") ? "click" : "Enter"} -> expanded ${o.exp}, panel ${o.h}px; Escape -> expanded ${c.exp}, panel ${c.h}px`);
        } else {
          await p.click(".burger"); await p.waitForTimeout(700);
          const o = await p.evaluate(() => ({ exp: document.querySelector(".burger").getAttribute("aria-expanded"), h: document.querySelector("#nav-panels").offsetHeight }));
          notes.push(`${theme} ${path}@390: burger -> expanded ${o.exp}, panel ${o.h}px; theme switch ${await p.locator("#theme").isVisible() ? "visible" : "HIDDEN"}`);
        }
      }
      await p.close();
    }
    await ctx.close();
  }
}

// Persistence: a fresh visitor gets dark; switching on the landing page carries to the docs and the moodboard, and back.
const per = [];
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(FIRST);
  const p = await ctx.newPage();
  const st = async (where) => {
    const r = await p.evaluate(() => ({ first: window.__first?.theme, now: document.documentElement.dataset.theme, pressed: document.querySelector("#theme")?.getAttribute("aria-pressed"), name: document.querySelector("#theme")?.getAttribute("aria-label"), stored: localStorage.getItem("wl-theme") }));
    per.push(`${where}: first frame ${r.first}, now ${r.now}, switch "${r.name}" aria-pressed=${r.pressed}, stored ${r.stored}`);
  };
  await p.goto(`${s.url}/landing/index.html?scene=0`, { waitUntil: "networkidle" }); await st("landing, fresh visitor");
  await p.click("#theme"); await p.waitForTimeout(100); await st("landing, after a click");
  await p.goto(`${s.url}/docs/learn/release.html`, { waitUntil: "networkidle" }); await st("docs learn/release");
  await p.goto(`${s.url}/index.html?scene=0`, { waitUntil: "networkidle" }); await st("moodboard");
  await p.focus("#theme"); await p.keyboard.press("Space"); await p.waitForTimeout(100); await st("moodboard, Space on the switch");
  await p.goto(`${s.url}/docs/reference/errors.html`, { waitUntil: "networkidle" }); await st("docs reference/errors");
  await p.focus("#theme"); await p.keyboard.press("Enter"); await p.waitForTimeout(100); await st("docs, Enter on the switch");
  await p.goto(`${s.url}/landing/index.html?scene=0`, { waitUntil: "networkidle" }); await st("landing again");
  // Another tab follows a change made here.
  const q = await ctx.newPage(); await q.goto(`${s.url}/docs/index.html`, { waitUntil: "networkidle" });
  await p.click("#theme"); await q.waitForTimeout(300);
  per.push(`second tab after a switch in the first: ${await q.evaluate(() => document.documentElement.dataset.theme)}`);
  // Storage blocked: the page still loads dark and the switch works for the visit.
  const c2 = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await c2.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } }); });
  const r = await c2.newPage(); const re = []; r.on("pageerror", (e) => re.push(e.message));
  await r.goto(`${s.url}/docs/index.html`, { waitUntil: "networkidle" });
  const t0 = await r.evaluate(() => document.documentElement.dataset.theme); await r.click("#theme");
  per.push(`storage blocked: loads ${t0}, after a click ${await r.evaluate(() => document.documentElement.dataset.theme)}, page errors ${re.length}`);
  await c2.close(); await ctx.close();
}

// The nav row's fit between the phone breakpoint and desktop (the docs row has search, GitHub and the switch).
const fit = [];
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  for (const path of ["landing/index.html?scene=0", "docs/learn/release.html", "index.html?scene=0"]) {
    await p.goto(`${s.url}/${path}`, { waitUntil: "networkidle" });
    const bad = [];
    for (const w of [861, 880, 900, 960, 1000, 1100, 860, 390, 320]) {
      await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(120);
      const r = await p.evaluate(() => { const n = document.querySelector(".nav"), row = n.querySelector(".nav-row") ?? n, t = document.querySelector("#theme").getBoundingClientRect(); const nb = n.getBoundingClientRect();
        return { left: Math.round(nb.left), right: Math.round(nb.right), rowH: Math.round(row.getBoundingClientRect().height), themeIn: t.width > 0 && t.left >= nb.left && t.right <= nb.right }; });
      if (r.left < 0 || r.right > w || r.rowH > 60 || !r.themeIn) bad.push(`${w}px ${JSON.stringify(r)}`);
    }
    fit.push(`${path}: ${bad.length ? bad.join("; ") : "fits at 861, 880, 900, 960, 1000, 1100, 860, 390, 320 px"}`);
  }
  await ctx.close();
}
await b.close(); s.close();
console.log(JSON.stringify({ pages: PAGES.length, docsPages: docs.length, ...out }, null, 1));
console.log(notes.join("\n"));
console.log(per.join("\n"));
console.log(fit.join("\n"));
