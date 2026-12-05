import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright-core";
const DIST = process.argv[2], OUT = process.argv[3], ROUTES = (process.argv[4] ?? "home,payouts/new,freeze,net,help").split(",");
const W = Number(process.argv[5] ?? 1440);
const T = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const srv = createServer(async (req, res) => { const p = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^\/+/, "") || "index.html"; try { const b = await readFile(join(DIST, p)); res.writeHead(200, { "content-type": T[extname(p)] ?? "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); } });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
await mkdir(OUT, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: W, height: 900 } });
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
for (const r of ROUTES) {
  await p.goto(`http://127.0.0.1:${srv.address().port}/#/${r}`);
  await p.waitForTimeout(9000);
  await p.screenshot({ path: `${OUT}/${r.replace(/\//g, "-")}-${W}.png`, fullPage: true });
  const over = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  console.log(r, "overflow:", over);
}
console.log("errors:", errs.slice(0, 5));
await b.close(); srv.close();
