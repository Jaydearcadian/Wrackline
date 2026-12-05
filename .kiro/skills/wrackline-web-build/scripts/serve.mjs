// A static server for docs/moodboard, like board.mjs. No headers beyond the content type: githack sends none of ours.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const T = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8" };
export async function serve(dir) {
  const hits = [];
  const srv = createServer(async (req, res) => {
    const p = normalize(decodeURIComponent(req.url.split("?")[0].split("#")[0])).replace(/^\/+/, "") || "index.html";
    hits.push(p);
    try { const b = await readFile(join(dir, p)); res.writeHead(200, { "content-type": T[extname(p)] ?? "application/octet-stream" }); res.end(b); }
    catch { res.writeHead(404); res.end("not found"); }
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close(), hits };
}
