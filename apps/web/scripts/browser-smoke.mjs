// Real-browser smoke test of the built web app. Serves the build, opens every route in headless Chromium against the
// live testnets, and drives two writes through simulation with an injected FAKE wallet that refuses to send, so
// nothing is ever broadcast.
//
//   npx playwright-core install chromium-headless-shell     (once; downloads a browser)
//   npm run build -w @wrackline/web && npm run smoke -w @wrackline/web [-- <dist> <screenshot-dir>]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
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

const ACCOUNT = "0x1d771Ec828755949f4D3701647667F1F17051239";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 1600 } });
const errors = [];
page.on("response", (r) => { if (r.status() === 429) errors.push(`429 from ${new URL(r.url()).host}`); });
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/status of 429/.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`); });
// A fake EIP-1193 wallet. It never signs: eth_sendTransaction is recorded and refused, so nothing can be broadcast.
await page.addInitScript((acct) => {
  let chainId = "0x14a34";
  window.__sent = [];
  window.ethereum = {
    request: async ({ method, params }) => {
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [acct];
      if (method === "eth_chainId") return chainId;
      if (method === "wallet_switchEthereumChain") { chainId = params[0].chainId; return null; }
      if (method === "eth_sendTransaction") { window.__sent.push(params[0]); throw Object.assign(new Error("rejected"), { code: 4001 }); }
      throw new Error(`fake wallet: ${method}`);
    },
    on() {}, removeListener() {},
  };
}, ACCOUNT);

const shot = (path) => (SHOTS ? page.screenshot({ path, fullPage: true }) : Promise.resolve());
const results = [];
const check = async (name, fn) => {
  const t = Date.now();
  try { await fn(); results.push(`PASS ${name} (${Date.now() - t} ms)`); }
  catch (e) { results.push(`FAIL ${name}: ${e.message.split("\n")[0]}`); }
};

await check("monitor: five tiles and a banner", async () => {
  await page.goto(`${url}#/monitor`);
  await page.getByRole("status").waitFor({ timeout: 90_000 });
  const n = await page.locator(".tile").count();
  if (n !== 5) throw new Error(`expected 5 tiles, got ${n}`);
  await shot(`${SHOTS}/monitor.png`);
});
await check("release: watch origins", async () => {
  await page.goto(`${url}#/release`);
  await page.getByText("Origins it watches").waitFor({ timeout: 90_000 });
  await shot(`${SHOTS}/release.png`);
});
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
await check("freeze: a simulated-ok step reaches the wallet, and a rejection is explained", async () => {
  await page.locator("select[aria-label=stack]").selectOption("detection");
  const card = page.locator("section.card", { hasText: "Exercise the detector" });
  await card.waitFor({ timeout: 90_000 });
  await card.getByRole("button", { name: "Review: emit a metric event" }).click();
  await card.getByRole("checkbox").check();
  await card.getByRole("button", { name: /Simulate and send/ }).click();
  await card.getByText(/You rejected the request in your wallet/).waitFor({ timeout: 60_000 });
  const sent = await page.evaluate(() => window.__sent);
  if (sent.length !== 1 || sent[0].chainId !== "0xaa36a7") throw new Error(`unexpected wallet request ${JSON.stringify(sent)}`);
  results.push(`  -> wallet got ${JSON.stringify(sent[0]).slice(0, 160)}`);
});
await check("net: ledger and scratchpad", async () => {
  await page.goto(`${url}#/net`);
  await page.getByText("Ledger (Base Sepolia)").waitFor({ timeout: 90_000 });
  const moved = await page.locator("section.card", { hasText: "Netting scratchpad" }).innerText();
  if (!/Moved\s*40\b/.test(moved)) throw new Error(`scratchpad: ${moved.slice(0, 200)}`);
  await shot(`${SHOTS}/net.png`);
});

await browser.close();
server.close();
console.log(results.join("\n"));
console.log(errors.length ? `BROWSER ERRORS:\n${errors.join("\n")}` : "no browser errors");
process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
