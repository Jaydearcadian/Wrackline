// Real-browser smoke test of the built web app. Serves the build from a SUBPATH (/docs/moodboard/app/, as it will be
// published), opens every route in headless Chromium against the live testnets, and drives writes through simulation
// with an injected FAKE wallet that refuses to sign, so nothing is ever broadcast. It checks the Content-Security-Policy
// (the meta tag, and no violation on any page), wagmi's EIP-6963 wallet discovery, the command palette and the sidebar,
// and runs axe-core on every route at 1440 and 390 px: any violation fails the run.
//
//   npx playwright-core install chromium-headless-shell     (once; downloads a browser)
//   npm run build -w @wrackline/web && npm run smoke -w @wrackline/web [-- <dist> <screenshot-dir>]
//   SMOKE_MODE=privy node scripts/browser-smoke.mjs <dist built with VITE_PRIVY_APP_ID> <dir>   (the Privy build checks)
//   SMOKE_ROOT=<tmp> node scripts/browser-smoke.mjs <tmp>/docs/moodboard/app <dir>   (serve the whole <tmp> tree as a static
//     site, with a copy of the build at docs/moodboard/app/ and the landing and docs next to it, and check that the
//     app's relative links to ../landing/ and ../docs/ resolve and every asset loads)
//
// axe-core is resolved from this script's node_modules, or from AXE_CORE_PATH (path to axe.min.js). Without it the
// accessibility checks FAIL rather than pass silently.
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright-core";

const DIST = process.argv[2] ?? "dist";
const SHOTS = process.argv[3];
const MODE = process.env.SMOKE_MODE === "privy" ? "privy" : "plain";
const BASE = "/docs/moodboard/app/";
const TYPES = { ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".md": "text/plain", ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".map": "application/json", ".woff2": "font/woff2", ".txt": "text/plain", ".wasm": "application/wasm" };
const ROOT = process.env.SMOKE_ROOT; // a whole static tree: <ROOT>/docs/moodboard/{app,landing,docs}
const served = [];
const missing = [];
const server = createServer(async (req, res) => {
  const raw = decodeURIComponent((req.url ?? "/").split("?")[0]);
  const clean = (p) => normalize(p).replace(/^(\.\.[/\\])+/, "");
  let file;
  if (ROOT) file = join(ROOT, clean(raw.endsWith("/") ? `${raw}index.html` : raw));
  else if (raw.startsWith(BASE)) file = join(DIST, clean(raw.slice(BASE.length)) || "index.html");
  if (!file) { missing.push(raw); res.writeHead(404); res.end(); return; }
  try {
    const body = await readFile(file);
    if (raw.startsWith(BASE)) served.push({ path: raw.slice(BASE.length), bytes: body.length });
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch { missing.push(raw); res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}${BASE}index.html`;
if (SHOTS) await mkdir(SHOTS, { recursive: true });

async function axeSource() {
  const candidates = [process.env.AXE_CORE_PATH];
  try { candidates.push(createRequire(import.meta.url).resolve("axe-core/axe.min.js")); } catch { /* not installed here */ }
  try { candidates.push(createRequire(join(process.cwd(), "noop.js")).resolve("axe-core/axe.min.js")); } catch { /* nor here */ }
  for (const c of candidates.filter(Boolean)) {
    try { return await readFile(c, "utf8"); } catch { /* try the next */ }
  }
  return undefined;
}
const AXE = await axeSource();

const ACCOUNT = "0x1d771Ec828755949f4D3701647667F1F17051239"; // a visitor: has test ETH and tUSD on Base Sepolia
const OPERATOR = "0xE2959B9FE3a896545e0e19b254fd42C4f63AbF6e"; // sent the recorded commitments; the fake still never signs
const EMPTY = "0x00000000000000000000000000000000000Fa110"; // no ETH: must meet "Get test ETH"
const browser = await chromium.launch();
const errors = [];
const results = [];
const check = async (name, fn) => {
  const t = Date.now();
  try { await fn(); results.push(`PASS ${name} (${Date.now() - t} ms)`); }
  catch (e) { results.push(`FAIL ${name}: ${String(e.message).split("\n")[0]}`); }
};

/** A fake EIP-1193 wallet that never signs: eth_sendTransaction is recorded (with a timestamp) and refused (4001). */
function fakeWalletScript([acct]) {
  let chainId = "0x14a34";
  window.__sent = [];
  window.__csp = [];
  document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  const fake = {
    request: async ({ method, params }) => {
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [acct];
      if (method === "eth_chainId") return chainId;
      if (method === "wallet_switchEthereumChain") { chainId = params[0].chainId; return null; }
      if (method === "eth_sendTransaction") { window.__sent.push({ ...params[0], at: performance.now() }); throw Object.assign(new Error("rejected"), { code: 4001 }); }
      throw Object.assign(new Error(`fake wallet: ${method}`), { code: 4200 });
    },
    on() {}, removeListener() {},
  };
  const other = { request: async () => { throw Object.assign(new Error("other fake: refused"), { code: 4001 }); }, on() {}, removeListener() {} };
  window.ethereum = fake;
  const icon = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>";
  const announce = () => {
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "11111111-1111-4111-8111-111111111111", name: "Fake wallet (refuses to sign)", rdns: "dev.wrackline.fake", icon }, provider: fake }) }));
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "22222222-2222-4222-8222-222222222222", name: "Second fake wallet", rdns: "dev.wrackline.other", icon }, provider: other }) }));
  };
  window.addEventListener("eip6963:requestProvider", announce);
}

async function newPage(account, viewport = { width: 1440, height: 900 }, { inject = true } = {}) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/status of 429|Failed to load resource/.test(m.text())) errors.push(`console: ${m.text().slice(0, 220)}`); });
  page.__rpc = [];
  page.on("request", (r) => {
    if (r.method() !== "POST") return;
    const body = r.postData() ?? "";
    if (/eth_call|eth_estimateGas/.test(body)) page.__rpc.push({ at: Date.now(), host: new URL(r.url()).host, body: body.slice(0, 400) });
  });
  if (inject) await page.addInitScript(fakeWalletScript, [account]);
  else await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
  return page;
}

const go = async (page, route) => {
  await page.goto(`${url}#/${route}`);
  await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 30_000 });
};
const shot = async (page, name, opts = {}) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, ...opts }); };

/** axe-core (WCAG 2.0/2.1/2.2 A and AA, plus best practices) on the current page. Throws on any violation. */
let axeRuns = 0;
async function axe(page, where) {
  if (!AXE) throw new Error("axe-core not found: install it next to this script or set AXE_CORE_PATH to axe.min.js");
  // evaluate, not addScriptTag: the page's CSP (correctly) refuses inline scripts.
  if (!(await page.evaluate(() => typeof window.axe === "object"))) await page.evaluate(AXE);
  const r = await page.evaluate(() => window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] } }));
  axeRuns++;
  if (r.violations.length) {
    const lines = r.violations.map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x): ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
    throw new Error(`axe on ${where}: ${r.violations.length} violation(s): ${lines.join("; ")}`);
  }
  results.push(`  -> axe ${where}: 0 violations, ${r.passes.length} rules passed, ${r.incomplete.length} need review`);
}
const noOverflow = async (page, where) => {
  const o = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  if (o[0] > o[1] + 1) throw new Error(`${where}: horizontal overflow ${o[0]} > ${o[1]}`);
};

const ROUTES = ["home", "guide", "payouts/new", "payouts", "freeze", "net", "evidence", "help"];

if (MODE === "plain") {
  const page = await newPage(ACCOUNT);

  await check("home: four watchers, four metrics, served from a subpath", async () => {
    await go(page, "home");
    await page.getByTestId("tile-wrackline-live").waitFor({ timeout: 90_000 });
    const n = await page.locator("[data-testid^=tile-]").count();
    if (n !== 4) throw new Error(`expected 4 station tiles, got ${n}`);
    for (const m of ["Payouts released", "REACT fuel left", "Events seen by the watch", "Epochs cleared"]) await page.getByRole("region", { name: m }).waitFor();
    await page.getByRole("region", { name: "Events seen by the watch" }).getByText(/^\d+$/).waitFor({ timeout: 60_000 });
    // Problem 3: a rate-limited first read is retried once, so the engine's epochsCleared() (1 on Lasna) shows.
    const epochs = page.getByRole("region", { name: "Epochs cleared" });
    await epochs.getByText(/^\d+$/).waitFor({ timeout: 60_000 }).catch(() => undefined);
    results.push(`  -> Epochs cleared: ${(await epochs.locator(".num").innerText()).trim()} (${(await epochs.locator(".metric-sub").innerText()).trim()})`);
    if (!/^\d+$/.test((await epochs.locator(".num").innerText()).trim())) throw new Error("Epochs cleared stayed Unverified after the retry");
    const step1 = await page.getByRole("region", { name: "Get set up" }).getByRole("heading", { level: 3 }).first().innerText();
    if (!/^Connect a wallet/.test(step1)) throw new Error(`Get set up step 1: ${step1}`);
    for (const u of ["Payouts", "Freeze", "Net"]) await page.getByRole("region", { name: "What you can do" }).getByRole("heading", { name: u }).waitFor();
  });
  await check("sidebar: the tagline is one line, the search field shows the platform shortcut as text or SVG", async () => {
    const tag = page.locator(".brand-tag").first();
    const box = await tag.boundingBox();
    const lh = await tag.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    if (!box || box.height > lh * 1.5) throw new Error(`tagline wraps: ${box?.height}px for a ${lh}px line`);
    const truncated = await tag.evaluate((el) => el.scrollWidth > el.clientWidth);
    const kbd = await page.locator(".search-field kbd").innerText();
    if (kbd.replace(/\s+/g, " ").trim() !== "Ctrl K") throw new Error(`shortcut on Linux: "${kbd}"`);
    results.push(`  -> tagline ${Math.round(box.width)}x${Math.round(box.height)} px${truncated ? ", ends in an ellipsis" : ", not truncated"}; shortcut "${kbd.replace(/\s+/g, " ")}"`);
  });
  await check("csp: the build carries the strict meta policy", async () => {
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    if (!csp || !/default-src 'none'/.test(csp) || !/connect-src 'self' https:\/\/ethereum-sepolia-rpc\.publicnode\.com https:\/\/base-sepolia-rpc\.publicnode\.com https:\/\/sepolia\.base\.org https:\/\/lasna-rpc\.rnk\.dev;/.test(csp)) throw new Error(`policy: ${csp}`);
    if (/privy|walletconnect|unsafe-inline/.test(csp)) throw new Error(`unexpected origins or unsafe-inline: ${csp}`);
    const ref = await page.locator('meta[name="referrer"]').getAttribute("content");
    if (ref !== "no-referrer") throw new Error(`referrer policy: ${ref}`);
    results.push(`  -> ${csp}`);
  });
  await check("wallet widget: top right, connected to the injected wallet, account menu works", async () => {
    const widget = page.locator(".wallet-widget");
    await widget.getByText("0x1d77…1239").waitFor({ timeout: 30_000 });
    const box = await widget.boundingBox();
    if (!box || box.y > 90 || box.x + box.width < 1440 - 120) throw new Error(`widget not at the top right: ${JSON.stringify(box)}`);
    if (await page.getByRole("complementary", { name: "Sidebar" }).locator(".account-chip, .account-card").count()) throw new Error("an account card is still in the sidebar");
    await widget.locator(".account-chip").click();
    const menu = page.getByRole("menu", { name: "Account" });
    for (const t of ["Copy address", "View on explorer", "Get test ETH", "Disconnect"]) await menu.getByRole("menuitem", { name: new RegExp(t) }).waitFor();
    await page.keyboard.press("Escape");
    results.push(`  -> widget at x=${Math.round(box.x)}..${Math.round(box.x + box.width)}, y=${Math.round(box.y)}`);
  });
  await check("get set up: steps tick from real state (wallet connected, balances on both chains)", async () => {
    const gs = page.getByRole("region", { name: "Get set up" });
    await gs.getByText(/You have [\d.]+ ETH\./).first().waitFor({ timeout: 30_000 });
    await gs.getByText(/You have [\d.,]+ tUSD\./).first().waitFor({ timeout: 30_000 });
    const done = await gs.locator("li.done").count();
    if (done < 2) throw new Error(`expected at least 2 done steps, got ${done}`);
  });
  await check("chart: the gate's events load into the over-time card", async () => {
    const card = page.getByRole("region", { name: "Proofs and payouts over time" });
    await card.locator(".chart svg").waitFor({ timeout: 240_000 });
    const svg = card.locator(".chart svg");
    await svg.focus();
    await page.keyboard.press("End");
    await card.locator(".chart-datepill").waitFor({ timeout: 5_000 });
    // Problem 4: the focus ring is inset on the plot (never over the number or the labels), the tooltip stays inside.
    const ring = await card.locator(".chart-plot").evaluate((el) => getComputedStyle(el, "::after").boxShadow);
    const outline = await svg.evaluate((el) => getComputedStyle(el).outlineStyle);
    if (!/inset/.test(ring) || outline !== "none") throw new Error(`focus style: ring ${ring}, outline ${outline}`);
    const inside = async () => card.locator(".chart-plot").evaluate((plot) => {
      const p = plot.getBoundingClientRect(), t = plot.querySelector(".chart-tip").getBoundingClientRect();
      return t.left >= p.left - 0.5 && t.right <= p.right + 0.5;
    });
    if (!(await inside())) throw new Error("tooltip leaves the plot at the right edge");
    await page.keyboard.press("Home");
    if (!(await inside())) throw new Error("tooltip leaves the plot at the left edge");
    results.push(`  -> chart: ${await card.locator(".chart svg rect.bar-blue, .chart svg rect.bar-green").count()} bars; zone: ${await card.locator(".chart-zone").innerText()}; tooltip at Home: ${(await card.locator(".chart-tip strong").innerText())}`);
    await page.keyboard.press("End");
    results.push(`  -> ${(await card.locator(".metric-sub").first().innerText()).slice(0, 120)}`);
    await shot(page, "overview-1440", { fullPage: false });
  });
  await check("home: accessibility at 1440", () => axe(page, "home @1440"));
  await check("palette: Ctrl+K, type, Enter navigates; Escape closes", async () => {
    await page.keyboard.press("Control+k");
    const input = page.getByRole("combobox", { name: "Search pages and actions" });
    await input.waitFor();
    await input.fill("create");
    await shot(page, "palette-1440", { fullPage: false });
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => location.hash === "#/payouts/new");
    await page.keyboard.press("/");
    await input.waitFor();
    await page.keyboard.press("Escape");
    if (await page.getByRole("dialog").count()) throw new Error("palette still open after Escape");
  });
  await check("lock: a write reaches the fake wallet only after simulation and review, and is refused", async () => {
    await go(page, "payouts/new");
    await page.getByText("When a payment is made").waitFor({ timeout: 60_000 });
    await page.getByLabel("Payment name", { exact: true }).fill(`smoke-${Date.now()}`);
    await page.getByTestId("commit-id").waitFor({ state: "attached" });
    await page.getByText(/You have [\d.,]+ tUSD on Base Sepolia/).waitFor({ timeout: 30_000 });
    const before = await page.evaluate(() => window.__sent.length);
    if (before !== 0) throw new Error("the wallet was asked before review");
    await page.getByRole("button", { name: /Review: lock the payout/ }).click();
    const steps = page.getByRole("list", { name: /Steps to lock the payout/ });
    await steps.waitFor();
    if ((await page.evaluate(() => window.__sent.length)) !== 0) throw new Error("the wallet was asked at review");
    // Problem 2: plain sentences in the review, the SDK's developer text only inside Developer details.
    const plain = (await steps.locator(".step-plain").allTextContents()).map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => !/^Mint /.test(t));
    if (!/^Allow the Wrackline gate to take 1\.00 tUSD/.test(plain[0] ?? "") || !/^Lock 1\.00 tUSD for 0x1d77…1239 \(you\)\. Pays out when obligation 'smoke-\d+' is settled on Ethereum Sepolia\. You can take it back after .+ if nothing happens\.$/.test(plain[1] ?? "")) throw new Error(`plain review: ${plain.join(" | ")}`);
    if (await steps.getByText(/COMMIT BEFORE THE EVENT|base units/).count()) throw new Error("developer text outside Developer details");
    results.push(`  -> review: ${plain.join(" | ")}`);
    await steps.scrollIntoViewIfNeeded();
    await page.locator(".txrunner").filter({ has: steps }).evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot(page, "lock-review-1440", { fullPage: false });
    const tStart = Date.now();
    await page.getByRole("button", { name: /Simulate and send [23] transactions/ }).click();
    await page.getByText(/You rejected the request in your wallet\. Nothing was sent\./).waitFor({ timeout: 90_000 });
    const sent = await page.evaluate(() => window.__sent);
    if (sent.length !== 1 || sent[0].chainId !== "0x14a34" || sent[0].to.toLowerCase() !== "0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38") throw new Error(`unexpected wallet request ${JSON.stringify(sent)}`);
    const sims = page.__rpc.filter((r) => r.at >= tStart && /0x0cdbe0eaaafa57eb60fb3f1a3a5ef82b080bcf38/i.test(r.body));
    if (!sims.length) throw new Error("no eth_call/eth_estimateGas for the approve before the wallet prompt");
    results.push(`  -> ${sims.length} simulation request(s) for the approve before the prompt; wallet got ${JSON.stringify({ ...sent[0], at: undefined }).slice(0, 180)}`);
    await shot(page, "lock-1440", { fullPage: false });
  });
  await check("lock: accessibility, with a reviewed and refused step on screen", () => axe(page, "payouts/new @1440 (after a run)"));
  await check("freeze: read-only for a visitor; the demo vault's withdraw simulates, decodes the revert and sends nothing", async () => {
    await go(page, "freeze");
    await page.locator("details.operator > summary").click(); // the live breakers are operator tools, folded away by default
    const who = page.locator("section.card", { hasText: "Who can act" });
    await who.getByText("Watching").waitFor({ timeout: 90_000 });
    await page.waitForTimeout(800);
    await shot(page, "freeze-1440", { fullPage: false });
    if (await page.getByText("Trip (the decision)").count()) throw new Error("a visitor sees the trip form");
    await page.locator("details.advanced-card", { hasText: "Try the guarded vault" }).locator("summary").click();
    const vault = page.locator("details.advanced-card", { hasText: "Try the guarded vault" });
    await vault.getByRole("button", { name: "Review: withdraw" }).click();
    const sentBefore = await page.evaluate(() => window.__sent.length);
    await vault.getByRole("button", { name: /Simulate and send/ }).click();
    await vault.getByText(/This would fail: .*Nothing was sent\./).waitFor({ timeout: 60_000 });
    if ((await page.evaluate(() => window.__sent.length)) !== sentBefore) throw new Error("the wallet was asked to send a reverting step");
    results.push(`  -> ${(await vault.locator(".step-status").last().innerText()).slice(0, 160)}`);
  });
  await check("net: read-only ledger and the netting scratchpad", async () => {
    await go(page, "net");
    const ledger = page.getByText("Ledger (Base Sepolia)");
    // Public RPCs rate-limit; a failed read says so ("Couldn't read the clearing stack") and Refresh reads again.
    for (let i = 0; i < 3 && !(await ledger.isVisible()); i++) {
      await Promise.race([ledger.waitFor({ timeout: 45_000 }), page.getByText(/Couldn't read the clearing stack/).waitFor({ timeout: 45_000 })]).catch(() => undefined);
      if (!(await ledger.isVisible())) { results.push("  -> net read failed (rate limit?), refreshing"); await page.getByRole("button", { name: "Refresh" }).click(); }
    }
    await ledger.waitFor({ timeout: 60_000 });
    const moved = await page.locator("section.card", { hasText: "Netting scratchpad" }).innerText();
    if (!/Moved\s*40\b/.test(moved)) throw new Error(`scratchpad: ${moved.slice(0, 200)}`);
    if (await page.getByRole("button", { name: /^Review:/ }).count()) throw new Error("Net has a write button");
  });
  const op = await newPage(OPERATOR);
  await check("my payouts: lists the operator's recorded payouts from the gate's events, each with its state", async () => {
    await go(op, "payouts");
    await op.locator(".commitments").waitFor({ state: "attached", timeout: 240_000 });
    await op.waitForFunction(() => !document.querySelector(".progress"), undefined, { timeout: 240_000 });
    await op.getByRole("tab", { name: "All" }).click();
    await op.locator("article.commitment .stepper").first().waitFor({ timeout: 90_000 });
    const n = await op.locator("article.commitment").count();
    if (n < 1) throw new Error(`expected the recorded payouts on the auto gate (run auto-n1), got ${n}`);
    results.push(`  -> ${n} commitment card(s); first: ${(await op.locator("article.commitment").first().locator(".flow-note").innerText()).slice(0, 120)}`);
    await op.waitForTimeout(1500);
    await shot(op, "mine-1440", { fullPage: false });
    await axe(op, "payouts with commitments @1440");
  });
  for (const r of ROUTES) await check(`${r}: accessibility at 1440`, async () => { await go(page, r); await page.waitForTimeout(r === "home" ? 3000 : 1500); await axe(page, `${r} @1440`); });
  await check("sidebar: collapses to an icon rail, persists across a reload, expands", async () => {
    await go(page, "home");
    const tb = await page.getByRole("button", { name: "Collapse sidebar" }).boundingBox();
    if (!tb || tb.y > 80) throw new Error(`collapse toggle is not at the top: y=${tb?.y}`);
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await page.getByRole("button", { name: "Expand sidebar" }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Expand sidebar" }).waitFor({ timeout: 20_000 });
    await page.getByTestId("tile-wrackline-live").waitFor({ timeout: 90_000 });
    const epochs = page.getByRole("region", { name: "Epochs cleared" });
    await epochs.getByText(/^\d+$/).waitFor({ timeout: 30_000 }).catch(() => undefined);
    results.push(`  -> after the reload, Epochs cleared reads "${(await epochs.locator(".num").innerText()).trim()}"`);
    const eb = await page.getByRole("button", { name: "Expand sidebar" }).boundingBox();
    if (!eb || eb.y > 80) throw new Error(`expand toggle is not at the top of the rail: y=${eb?.y}`);
    await shot(page, "collapsed-1440", { fullPage: false });
    await axe(page, "home, collapsed rail @1440");
    await page.getByRole("button", { name: "Expand sidebar" }).click();
  });
  await check("no footer in the app; the theme toggle switches and persists", async () => {
    await go(page, "home");
    if (await page.locator("footer, [role=contentinfo], #site-foot").count()) throw new Error("the app still has a footer");
    const before = await page.evaluate(() => document.documentElement.dataset.theme);
    if (before !== "dark") throw new Error(`default theme: ${before}`);
    await page.getByRole("button", { name: /light theme/i }).click();
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "light") throw new Error("toggle did not switch to light");
    await page.reload();
    await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 30_000 });
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "light") throw new Error("light theme not remembered");
    await page.getByTestId("tile-wrackline-live").waitFor({ timeout: 90_000 });
    await page.waitForTimeout(1500);
    await shot(page, "overview-light-1440", { fullPage: false });
    await axe(page, "home, light theme @1440");
    await page.getByRole("button", { name: /dark theme/i }).click();
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== "dark") throw new Error("toggle did not switch back");
  });

  const phone = await newPage(ACCOUNT, { width: 390, height: 844 });
  for (const r of ROUTES) {
    await check(`${r}: accessibility and no overflow at 390`, async () => {
      await go(phone, r);
      await phone.waitForTimeout(r === "home" ? 4000 : 2000);
      await noOverflow(phone, r);
      await axe(phone, `${r} @390`);
      if (r === "home") await shot(phone, "overview-390", { fullPage: false });
      if (r === "payouts/new") await shot(phone, "lock-390", { fullPage: false });
      if (r === "payouts") await shot(phone, "mine-390", { fullPage: false });
      if (r === "freeze") {
        await phone.locator("section.card", { hasText: "Who can act" }).getByText("Watching").waitFor({ timeout: 90_000 }).catch(() => undefined);
        await shot(phone, "freeze-390", { fullPage: false });
      }
    });
  }
  await check("phone: the lock review reads well at 390, with no overflow", async () => {
    await go(phone, "payouts/new");
    await phone.getByText("When a payment is made").waitFor({ timeout: 60_000 });
    await phone.getByLabel("Payment name", { exact: true }).fill("audit-3");
    await phone.getByRole("button", { name: /Review: lock the payout/ }).click();
    const steps = phone.getByRole("list", { name: /Steps to lock the payout/ });
    await steps.waitFor();
    await phone.locator(".txrunner").filter({ has: steps }).evaluate((el) => el.scrollIntoView({ block: "start" }));
    await noOverflow(phone, "lock review");
    await shot(phone, "lock-review-390", { fullPage: false });
    await axe(phone, "payouts/new review @390");
    if (await phone.evaluate(() => window.__sent.length)) throw new Error("the wallet was asked at review");
  });
  await check("phone: the command palette at 390", async () => {
    await go(phone, "home");
    await phone.getByRole("button", { name: "Search and actions" }).first().click();
    await phone.getByRole("combobox", { name: "Search pages and actions" }).waitFor();
    await noOverflow(phone, "palette");
    await shot(phone, "palette-390", { fullPage: false });
    await axe(phone, "palette open @390");
    await phone.keyboard.press("Escape");
  });
  await check("phone: the menu opens the sidebar as a drawer and Escape closes it", async () => {
    await go(phone, "home");
    await phone.getByRole("button", { name: "Open the menu" }).click();
    await phone.getByRole("complementary", { name: "Sidebar" }).getByRole("link", { name: "Create a payout" }).waitFor();
    await shot(phone, "sidebar-390", { fullPage: false });
    await axe(phone, "home, menu open @390");
    await phone.keyboard.press("Escape");
    await phone.getByRole("button", { name: "Open the menu" }).waitFor();
  });

  const empty = await newPage(EMPTY);
  await check("an empty account gets 'Get test ETH' and the wallet is never asked", async () => {
    await go(empty, "payouts/new");
    await empty.getByText("When a payment is made").waitFor({ timeout: 60_000 });
    await empty.getByLabel("Payment name", { exact: true }).fill("smoke-empty");
    await empty.getByText(/You have [\d.,]+ tUSD on Base Sepolia/).waitFor({ timeout: 30_000 }); // the review is built from the balance: wait for it, or it is stale and Send stays disabled
    await empty.getByRole("button", { name: /Review: lock the payout/ }).click();
    await empty.getByRole("button", { name: /Simulate and send/ }).click();
    await empty.getByText(/Nothing was sent\./).first().waitFor({ timeout: 90_000 });
    const status = await empty.locator(".step-status").first().innerText();
    const sent = await empty.evaluate(() => window.__sent.length);
    if (sent !== 0) throw new Error(`the wallet was asked ${sent} time(s)`);
    results.push(`  -> ${status.slice(0, 200)}`);
    if (/Not enough ETH/.test(status)) await empty.getByRole("note", { name: /Get test gas for Base Sepolia/ }).getByRole("link").waitFor();
  });

  const bare = await newPage(ACCOUNT, undefined, { inject: false });
  await check("no wallet installed: no fake wallet exists outside the test harness", async () => {
    await go(bare, "home");
    await bare.locator(".wallet-widget").getByRole("button", { name: /Connect wallet/ }).click();
    const modal = bare.getByRole("dialog");
    await modal.getByText("Coinbase Smart Wallet").waitFor({ timeout: 15_000 });
    // RainbowKit fades the modal in; axe on a half-faded frame reports false contrast failures.
    await bare.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
    await shot(bare, "connect-modal-1440", { fullPage: false });
    await axe(bare, "connect modal open @1440");
    if (await bare.getByText(/fake/i).count()) throw new Error("a 'fake' wallet is shown without the harness");
    const js = served.filter((x) => x.path.endsWith(".js")).map((x) => x.path);
    for (const f of js) {
      const body = await readFile(join(ROOT ? join(ROOT, BASE) : DIST, f), "utf8");
      if (/Fake wallet|refuses to sign/i.test(body)) throw new Error(`${f} contains the harness wallet's name`);
    }
    results.push(`  -> ${js.length} served JS file(s) checked: no harness wallet in the build`);
  });

  await check("assets: every app file the browser asked for was served (base './', from the subpath)", async () => {
    const appMissing = missing.filter((m) => m.startsWith(BASE));
    if (appMissing.length) throw new Error(`404s under ${BASE}: ${[...new Set(appMissing)].join(", ")}`);
    results.push(`  -> ${served.length} requests under ${BASE}; ${missing.length ? `404s elsewhere: ${[...new Set(missing)].slice(0, 5).join(", ")}` : "no 404s"}`);
  });

  await check("csp: no violation reported on any page", async () => {
    const v = [...(await page.evaluate(() => window.__csp)), ...(await op.evaluate(() => window.__csp)), ...(await phone.evaluate(() => window.__csp)), ...(await empty.evaluate(() => window.__csp)), ...(await bare.evaluate(() => window.__csp))];
    if (v.length) throw new Error(`violations: ${[...new Set(v)].join("; ")}`);
  });
} else {
  // The Privy build, with a dummy app id: Privy cannot start for real. The app must still render and read, the sign-in
  // button must open Privy's modal or fail calmly, and every CSP violation is recorded so the policy can be tuned.
  const page = await newPage(ACCOUNT);
  await check("privy build: the policy carries Privy's documented origins", async () => {
    await go(page, "home");
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    for (const o of ["https://auth.privy.io", "wss://relay.walletconnect.com", "https://*.rpc.privy.systems", "frame-src https://auth.privy.io"]) if (!csp.includes(o)) throw new Error(`missing ${o}: ${csp}`);
    results.push(`  -> ${csp}`);
  });
  await check("privy build: the app renders and reads with a dummy app id", async () => {
    await page.getByTestId("tile-wrackline-live").waitFor({ timeout: 90_000 });
    results.push(`  -> chunks loaded: ${served.filter((s) => s.path.endsWith(".js")).map((s) => `${s.path.replace("assets/", "")} ${Math.round(s.bytes / 1024)} kB`).join(", ").slice(0, 600)}`);
  });
  await check("privy build: Sign in with GitHub opens Privy's modal or fails without a crash", async () => {
    const side = page.getByRole("complementary", { name: "Sidebar" });
    const btn = side.getByRole("button", { name: "Sign in with GitHub" });
    const note = side.locator(".account-note");
    const state = await Promise.race([
      btn.waitFor({ timeout: 30_000 }).then(() => "button"),
      side.getByText(/0x1d77…1239/).waitFor({ timeout: 30_000 }).then(() => "connected"),
    ]).catch(() => "none");
    results.push(`  -> account area: ${state}; note: ${(await note.count()) ? await note.innerText() : "-"}; ready: ${state === "button" ? !(await btn.isDisabled()) : "n/a"}`);
    if (state === "button" && !(await btn.isDisabled())) {
      await btn.click();
      await page.waitForTimeout(6000);
      const iframes = await page.locator("iframe").evaluateAll((fs) => fs.map((f) => f.src || "(no src)"));
      const modal = await page.locator("#privy-modal-content, [id^=privy], [class*=privy]").count();
      results.push(`  -> after click: ${modal} Privy element(s), iframes: ${iframes.join(", ") || "none"}`);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/privy-dummy-1440.png` });
    await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 5_000 });
  });
  await check("privy build: record CSP violations (for tuning the policy)", async () => {
    const v = [...new Set(await page.evaluate(() => window.__csp))];
    results.push(`  -> ${v.length ? v.join("; ") : "no CSP violations"}`);
  });
}

await browser.close();
server.close();
console.log(results.join("\n"));
console.log(`axe runs: ${axeRuns}`);
console.log(errors.length ? `BROWSER ERRORS:\n${[...new Set(errors)].join("\n")}` : "no browser errors");
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
