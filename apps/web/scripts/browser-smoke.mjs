// Real-browser smoke test of the built web app. Serves the build, opens every route in headless Chromium against the
// live testnets, and drives two writes through simulation with an injected FAKE wallet that refuses to send, so
// nothing is ever broadcast. It also checks the build's Content-Security-Policy (W-09: the meta tag is present and the
// page triggers no violation), EIP-6963 wallet discovery (W-12) and runs axe-core on every page (W-11): any violation
// fails the run.
//
//   npx playwright-core install chromium-headless-shell     (once; downloads a browser)
//   npm run build -w @wrackline/web && npm run smoke -w @wrackline/web [-- <dist> <screenshot-dir>]
//
// axe-core is resolved from this script's node_modules, or from AXE_CORE_PATH (path to axe.min.js). It is not a
// dependency of @wrackline/web yet; without it the accessibility checks FAIL rather than pass silently.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright-core";

const DIST = process.argv[2] ?? "dist";
const SHOTS = process.argv[3];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".map": "application/json" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0])).replace(/^\/+/, "") || "index.html";
  try {
    const body = await readFile(join(DIST, path));
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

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

const ACCOUNT = "0x1d771Ec828755949f4D3701647667F1F17051239";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 1600 } });
const errors = [];
page.on("response", (r) => { if (r.status() === 429) errors.push(`429 from ${new URL(r.url()).host}`); });
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/status of 429/.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`); });
// A fake EIP-1193 wallet. It never signs: eth_sendTransaction is recorded and refused, so nothing can be broadcast.
// It is announced through EIP-6963 next to a second fake that refuses everything, and is also window.ethereum.
await page.addInitScript((acct) => {
  let chainId = "0x14a34";
  window.__sent = [];
  window.__csp = [];
  document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  const fake = {
    request: async ({ method, params }) => {
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [acct];
      if (method === "eth_chainId") return chainId;
      if (method === "wallet_switchEthereumChain") { chainId = params[0].chainId; return null; }
      if (method === "eth_sendTransaction") { window.__sent.push(params[0]); throw Object.assign(new Error("rejected"), { code: 4001 }); }
      throw new Error(`fake wallet: ${method}`);
    },
    on() {}, removeListener() {},
  };
  const other = { request: async () => { throw Object.assign(new Error("other fake: refused"), { code: 4001 }); }, on() {}, removeListener() {} };
  window.ethereum = fake;
  const announce = () => {
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "11111111-1111-4111-8111-111111111111", name: "Fake wallet (refuses to sign)", rdns: "dev.wrackline.fake", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>" }, provider: fake }) }));
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "22222222-2222-4222-8222-222222222222", name: "Second fake wallet", rdns: "dev.wrackline.other", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>" }, provider: other }) }));
  };
  window.addEventListener("eip6963:requestProvider", announce);
}, ACCOUNT);

const shot = (path) => (SHOTS ? page.screenshot({ path, fullPage: true }) : Promise.resolve());
const results = [];
const check = async (name, fn) => {
  const t = Date.now();
  try { await fn(); results.push(`PASS ${name} (${Date.now() - t} ms)`); }
  catch (e) { results.push(`FAIL ${name}: ${e.message.split("\n")[0]}`); }
};

/** Run axe-core (WCAG 2.0/2.1 A and AA, plus best practices) on the current page. Throws on any violation. */
let axeRuns = 0;
async function axe(where) {
  if (!AXE) throw new Error("axe-core not found: install it next to this script or set AXE_CORE_PATH to axe.min.js");
  // evaluate, not addScriptTag: the page's CSP (correctly) refuses inline scripts.
  if (!(await page.evaluate(() => typeof window.axe === "object"))) await page.evaluate(AXE);
  const r = await page.evaluate(() => window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] } }));
  axeRuns++;
  if (r.violations.length) {
    const lines = r.violations.map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x): ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
    throw new Error(`axe on ${where}: ${r.violations.length} violation(s): ${lines.join("; ")}`);
  }
  results.push(`  -> axe ${where}: 0 violations, ${r.passes.length} rules passed`);
}

await check("monitor: four tiles and a banner", async () => {
  await page.goto(`${url}#/monitor`);
  await page.getByRole("status").first().waitFor({ timeout: 90_000 });
  const n = await page.locator(".tile").count();
  if (n !== 4) throw new Error(`expected 4 tiles, got ${n}`);
  await shot(`${SHOTS}/monitor.png`);
});
await check("csp: the build carries a meta policy and the page triggers no violation", async () => {
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  if (!csp || !/default-src 'none'/.test(csp) || !/connect-src https:\/\/ethereum-sepolia-rpc\.publicnode\.com https:\/\/sepolia\.base\.org https:\/\/lasna-rpc\.rnk\.dev/.test(csp)) throw new Error(`policy: ${csp}`);
  const ref = await page.locator('meta[name="referrer"]').getAttribute("content");
  if (ref !== "no-referrer") throw new Error(`referrer policy: ${ref}`);
  results.push(`  -> ${csp.slice(0, 120)}…`);
});
await check("wallets: EIP-6963 discovery lists both announced wallets and uses the first", async () => {
  const picker = page.getByRole("combobox", { name: "wallet" });
  await picker.waitFor({ timeout: 10_000 });
  const names = await picker.locator("option").allInnerTexts();
  if (names.join("|") !== "Fake wallet (refuses to sign)|Second fake wallet") throw new Error(`picker: ${names.join("|")}`);
  await page.getByText(/0x1d77…1239/).waitFor({ timeout: 10_000 });
});
await check("monitor: accessibility", () => axe("monitor"));
await check("release: watch origins", async () => {
  await page.goto(`${url}#/release`);
  await page.getByText("Origins it watches").waitFor({ timeout: 90_000 });
  await shot(`${SHOTS}/release.png`);
});
await check("release: the commit form has the 'only this outcome' selector and the lookup offers release", async () => {
  const form = page.locator("section.card", { hasText: "Commit a payout" });
  const options = await form.getByLabel("Only this outcome").locator("option").allInnerTexts();
  const want = ["Any watched event for the key", "Only Talos SagaRecovered", "Only Talos SagaRolledBack"];
  if (JSON.stringify(options) !== JSON.stringify(want)) throw new Error(`outcome options: ${JSON.stringify(options)}`);
  await page.locator("section.card", { hasText: "Look up, release or reclaim a commitment" }).waitFor({ timeout: 10_000 });
});
await check("release: accessibility", () => axe("release"));
await check("freeze: scope card", async () => {
  await page.goto(`${url}#/freeze`);
  await page.getByText("Scope on Base Sepolia").waitFor({ timeout: 90_000 });
  await shot(`${SHOTS}/freeze.png`);
});
await check("freeze: withdraw simulates in-browser, decodes the revert and sends nothing", async () => {
  const card = page.locator("section.card", { hasText: "Guarded vault" });
  await card.getByRole("button", { name: "Review: withdraw" }).click();
  await card.getByRole("button", { name: /Simulate and send/ }).click();
  await card.getByText(/Would revert: .*Nothing was sent\./).waitFor({ timeout: 60_000 });
  const text = await card.locator(".step-status").last().innerText();
  const sent = await page.evaluate(() => window.__sent.length);
  if (sent !== 0) throw new Error(`wallet was asked to send ${sent} tx`);
  results.push(`  -> ${text}`);
});
await check("freeze: accessibility, with a reviewed and failed step on screen", () => axe("freeze (after a run)"));
await check("freeze: the two-step handover card shows both handovers", async () => {
  const card = page.locator("section.card", { hasText: "Handover (two steps" });
  await card.getByText("Guardian controller ownership (Sepolia)").waitFor({ timeout: 10_000 });
  await card.getByText("Receiver guardian (Base Sepolia)").waitFor({ timeout: 10_000 });
});
// The approve step of a guarded-vault deposit simulates ok for any account (unlike the owner-only metric emit since
// audit C-09), so it is the step used to reach the wallet.
await check("freeze: a simulated-ok step reaches the wallet, and a rejection is explained", async () => {
  const card = page.locator("section.card", { hasText: "Guarded vault" });
  await card.getByRole("button", { name: /Review: deposit/ }).click();
  // The withdraw step from the previous check is still on screen; the deposit runner is approve + deposit.
  await card.getByRole("button", { name: /Simulate and send 2 transactions/ }).click();
  await card.getByText(/You rejected the request in your wallet/).waitFor({ timeout: 60_000 }).catch(async (e) => {
    throw new Error(`${e.message.split("\n")[0]} | card: ${(await card.innerText()).replace(/\s+/g, " ").slice(-700)}`);
  });
  const sent = await page.evaluate(() => window.__sent);
  if (sent.length !== 1 || sent[0].chainId !== "0x14a34") throw new Error(`unexpected wallet request ${JSON.stringify(sent)}`);
  results.push(`  -> wallet got ${JSON.stringify(sent[0]).slice(0, 160)}`);
});
await check("freeze: the detection page says the metric emitter is owner-only", async () => {
  await page.locator("select[aria-label=stack]").selectOption("detection");
  const card = page.locator("section.card", { hasText: "Exercise the detector" });
  await card.waitFor({ timeout: 90_000 });
  await card.getByText(/Only the metric emitter's owner .* can emit/).waitFor({ timeout: 10_000 });
});
await check("net: ledger and scratchpad", async () => {
  await page.goto(`${url}#/net`);
  await page.getByText("Ledger (Base Sepolia)").waitFor({ timeout: 90_000 });
  const moved = await page.locator("section.card", { hasText: "Netting scratchpad" }).innerText();
  if (!/Moved\s*40\b/.test(moved)) throw new Error(`scratchpad: ${moved.slice(0, 200)}`);
  await shot(`${SHOTS}/net.png`);
});
await check("net: free and locked collateral, and the deposit-before-register guidance", async () => {
  await page.locator("section.card", { hasText: "Settlement vault: your collateral" }).getByText("Free (withdrawable, used by register)").waitFor({ timeout: 60_000 });
  await page.locator("section.card", { hasText: "Register and close" }).getByText(/so deposit first/).waitFor({ timeout: 10_000 });
});
await check("net: accessibility", () => axe("net"));
await check("csp: no violation reported on any page", async () => {
  const v = await page.evaluate(() => window.__csp);
  if (v.length) throw new Error(`violations: ${v.join("; ")}`);
});

await browser.close();
server.close();
console.log(results.join("\n"));
console.log(`axe runs: ${axeRuns}`);
console.log(errors.length ? `BROWSER ERRORS:\n${errors.join("\n")}` : "no browser errors");
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
