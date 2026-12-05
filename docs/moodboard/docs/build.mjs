#!/usr/bin/env node
// Builds the Wrackline docs: a static site that githack (or any static host) serves as-is. Nothing builds on the server.
//
//   node docs/moodboard/docs/build.mjs            (from anywhere; it finds its own folder)
//
// Inputs
//   content/**/*.md   authored pages. Front matter: title, description, kicker (the grey first line of the headline),
//                     h1 (the ink line, default: title), nav (a shorter sidebar label), sources (comma-separated paths).
//   SOURCE.commit     the developer branch the generated pages are built from, read with `git show <commit>:<path>` from
//                     this repository's object store. If it is missing: git fetch origin devtools-webapp.
//
// Outputs (next to this file)
//   <section>/<page>.html and a Markdown twin <section>/<page>.md, search-index.json, llms.txt, llms-full.txt.
//
// Markdown extensions (all resolved here, so the output has plain relative links)
//   [text](page:learn/release#anchor)   another docs page; the build fails if the page or the anchor does not exist
//   [text](src:docs/SPEC.md)            a file on GitHub at SOURCE_BASE; the build fails if the file is not in SOURCE.commit
//   [](tx:base:0x…) [](addr:lasna:0x…)  an explorer link (chains: sepolia, base, lasna); empty text shows the short hash
//   [[chain:base]]                      the chain's official mark and name (HTML only; the Markdown twin gets the name)
//   :::note / :::warning / :::critical  a callout with a status pill;  :::tabs with "@tab Label" lines;  :::steps
//   <!-- gen:name args -->              a generated section (limits, abi, mcp-tools, …);  {{key}} a value derived from code
//   ## Heading {#id}                    an explicit anchor
//
// Deterministic: no clock, no network, sorted output. A second run writes the same bytes. The design rules it follows
// (tokens, CSP, nav, one dark card per section) are in .kiro/skills/wrackline-design-system.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked, Renderer } from "../vendor/marked/marked.esm.mjs";
import { chainImgs, icon, mark, pip, statusPill } from "../art.js";
import { footer, themeButton } from "../shared.js"; // the site footer and the theme switch, shared with the landing page and the moodboard

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTENT = join(HERE, "content");
const MOODBOARD = dirname(HERE);
const REPO = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: HERE, encoding: "utf8" }).trim();

// ================================================================ Sources
/** The developer branch the generated pages come from. Change `commit` to rebuild against a newer one. */
const SOURCE = { repo: "Jaydearcadian/Wrackline", branch: "devtools-webapp", commit: "623e692ad4aafb62aadfead41bb7ac7e9f67974a" };
/** Every "source" link points here. On devtools-webapp until PR #2 merges, then main (skill decision A4). */
export const SOURCE_BASE = `https://github.com/${SOURCE.repo}/blob/${SOURCE.branch}/`;
const COMMIT_URL = `https://github.com/${SOURCE.repo}/tree/${SOURCE.commit}`;
const SHORT_COMMIT = SOURCE.commit.slice(0, 7);
/** Authored pages are edited on the design-moodboard branch, where this site lives. */
const EDIT_BASE = `https://github.com/${SOURCE.repo}/blob/design-moodboard/docs/moodboard/docs/content/`;
const GITHUB = `https://github.com/${SOURCE.repo}`;

const git = (...args) => execFileSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
try { git("cat-file", "-e", `${SOURCE.commit}^{commit}`); } catch {
  console.error(`Source commit ${SOURCE.commit} is not in this repository. Run: git fetch origin ${SOURCE.branch}`);
  process.exit(2);
}
const TREE = new Set(git("ls-tree", "-r", "--name-only", SOURCE.commit).split("\n").filter(Boolean));
const read = (path) => { if (!TREE.has(path)) throw new Error(`not in ${SHORT_COMMIT}: ${path}`); return git("show", `${SOURCE.commit}:${path}`); };
const SOURCE_DATE = git("show", "-s", "--format=%cI", SOURCE.commit).trim().slice(0, 10);

// Explorer URLs come from shared.js, the one home for chain constants (skill decision A13).
const sharedJs = readFileSync(join(MOODBOARD, "shared.js"), "utf8");
const EXPLORER = {};
for (const m of sharedJs.matchAll(/^\s+(sepolia|base|lasna): \{[^\n]*?explorer: "([^"]+)"/gm)) EXPLORER[m[1]] = m[2];
if (Object.keys(EXPLORER).length !== 3) throw new Error("could not read the three explorer URLs from shared.js CHAINS");
const CHAIN_NAME = { sepolia: "Ethereum Sepolia", base: "Base Sepolia", lasna: "Reactive Lasna" };
const CHAIN_LOGO = { sepolia: ["sepolia", 0.64], base: ["base", 0.44], lasna: ["lasna", 0.7] }; // [art.js CHAIN_MARK key, scale]; chainImgs() adds the on-dark variant
const SDK_CHAIN = { sepolia: "sepolia", baseSepolia: "base", lasna: "lasna" };

// ================================================================ Small helpers
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const shortHash = (h) => `${h.slice(0, 10)}…${h.slice(-4)}`;
const slugify = (s) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/g, "").replace(/[`*_()[\]{}.,:;!?'"/\\|+=<>@#$%^&~]/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-");
const stripTags = (html) => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const depthOf = (slug) => slug.split("/").length - 1;
const up = (slug) => "../".repeat(depthOf(slug));
/** Relative link from page `from` to page `to` (slugs), with an extension. */
const rel = (from, to, ext = ".html") => {
  const r = posix.relative(posix.dirname(from), to);
  // "" means `to` is the folder `from` sits in (reference/sdk from reference/sdk/release): its page is one level up.
  return (r || `../${posix.basename(to)}`) + ext;
};
const fail = (msg) => { throw new Error(msg); };
/** `md` with every fenced code block and inline code span blanked out, so rewrites never touch code. */
function outsideCode(md, fn) {
  // Code is swapped for numbered tokens while `fn` runs, so a link like [`name`](page:…) is still one piece of text.
  const kept = [];
  const masked = md.replace(/^```[^\n]*\n[\s\S]*?^```[ \t]*$|`[^`\n]*`/gm, (m) => `\u0000${kept.push(m) - 1}\u0000`);
  return fn(masked).replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n]);
}

// ================================================================ Data read from the developer branch
const LIMITS = [...read("packages/sdk/src/limits.ts").matchAll(/id: "([^"]+)",\s*text: ("(?:[^"\\]|\\.)*")/g)].map((m) => ({ id: m[1], text: JSON.parse(m[2]) }));
if (LIMITS.length < 9) fail(`expected the limits from limits.ts, got ${LIMITS.length}`);

const OPENAPI = JSON.parse(read("packages/api/openapi.json"));
const OPS = Object.entries(OPENAPI.paths).flatMap(([path, v]) => Object.entries(v).map(([method, op]) => ({ method: method.toUpperCase(), path, ...op })));

const toolsTs = read("packages/mcp/src/tools.ts");
const TOOLS = [];
for (const m of toolsTs.matchAll(/^ {4}name: "([a-z_]+)",\s*title: ("(?:[^"\\]|\\.)*"),\s*kind: "(read|prepare|write)",\s*description:\s*("(?:[^"\\]|\\.)*")/gm)) {
  TOOLS.push({ name: m[1], title: JSON.parse(m[2]), kind: m[3], description: JSON.parse(m[4]) });
}
const toolNames = [...toolsTs.matchAll(/^ {4}name: "([a-z_]+)"/gm)].map((m) => m[1]);
if (TOOLS.length !== toolNames.length) fail(`parsed ${TOOLS.length} of ${toolNames.length} MCP tool definitions`);

const ABIS = {};
{
  const src = read("packages/sdk/src/abis.ts");
  for (const m of src.matchAll(/^export const (\w+Abi) = (\[[\s\S]*?^\]) as const;/gm)) ABIS[m[1]] = JSON.parse(m[2]);
  if (Object.keys(ABIS).length < 13) fail("could not read the ABIs from abis.ts");
}

/** DEPLOYMENTS and RETIRED_DEPLOYMENTS, evaluated from the TypeScript source (the address strings are kept verbatim). */
function loadDeployments() {
  const src = read("packages/sdk/src/deployments.ts");
  const grab = (re) => { const m = src.match(re); if (!m) fail("deployments.ts layout changed"); return m[1]; };
  const toJs = (s) => s.replace(/ as const/g, "").replace(/\/\/[^\n]*/g, "");
  const evalObj = (s) => new Function("a", "deepFreeze", `return (${toJs(s)});`)((x) => x, (x) => x);
  const comments = {};
  // Trailing comments on address lines ("// 18 decimals") are notes for the table.
  for (const m of src.matchAll(/(\w+): a\("(0x[0-9a-fA-F]{40})"\),?\s*\/\/\s*([^\n]+)/g)) comments[m[2]] = m[3].trim();
  return {
    current: evalObj(grab(/export const DEPLOYMENTS = (\{[\s\S]*?\n\}) as const;/)),
    retired: evalObj(grab(/export const RETIRED_DEPLOYMENTS = deepFreeze\((\{[\s\S]*?\n\})\s*as const\);/)),
    comments,
    literals: [...src.matchAll(/a\("(0x[0-9a-fA-F]{40})"\)/g)].map((m) => m[1]),
  };
}
const DEP = loadDeployments();

const COUNTS = {
  "mcp.total": TOOLS.length,
  "mcp.readPrepare": TOOLS.filter((t) => t.kind !== "write").length,
  "mcp.read": TOOLS.filter((t) => t.kind === "read").length,
  "mcp.prepare": TOOLS.filter((t) => t.kind === "prepare").length,
  "mcp.write": TOOLS.filter((t) => t.kind === "write").length,
  "api.operations": OPS.length,
  "limits.count": LIMITS.length,
  "abis.count": Object.keys(ABIS).length,
  "source.commit": SHORT_COMMIT,
  "source.date": SOURCE_DATE,
};

// ================================================================ The SDK's TSDoc, from the TypeScript source
// A small scanner, not a compiler: it finds each top-level `export` with the TSDoc comment right before it and cuts the
// declaration's signature (functions end at their body, everything else at its `;` or closing brace).
function lex(src) {
  // Marks every index inside a string, template literal or comment, so the scanners below can skip them.
  const skip = new Uint8Array(src.length);
  let prev = "", word = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    let j = -1;
    if (c === "/" && n === "/") j = src.indexOf("\n", i);
    else if (c === "/" && n === "*") j = src.indexOf("*/", i + 2) + 1;
    else if (c === '"' || c === "'" || c === "`") { j = i + 1; while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1; }
    else if (c === "/" && (prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev) || /^(return|typeof|case)$/.test(word))) {
      // A regular expression literal: to the closing "/" outside a character class, then its flags.
      let cls = false;
      for (j = i + 1; j < src.length && src[j] !== "\n"; j++) {
        if (src[j] === "\\") { j++; continue; }
        if (src[j] === "[") cls = true; else if (src[j] === "]") cls = false; else if (src[j] === "/" && !cls) break;
      }
      while (/[a-z]/.test(src[j + 1] ?? "")) j++;
    }
    if (j >= i) { if (j < 0 || j >= src.length) j = src.length - 1; skip.fill(1, i, j + 1); i = j; prev = "x"; word = ""; continue; }
    if (!/\s/.test(c)) { prev = c; word = /[\w$]/.test(c) ? word + c : ""; }
  }
  return skip;
}
/** End of a function-like signature: the body's "{" or an overload's ";". Tracks () [] {} <> and skips "=>". */
function signatureEnd(src, skip, from) {
  let depth = 0, params = false, prev = "";
  for (let i = from; i < src.length; i++) {
    if (skip[i]) continue;
    const c = src[i];
    if (c === "=" && src[i + 1] === ">") { i++; prev = ">"; continue; }
    if ("([{<".includes(c)) {
      if (c === "{" && depth === 0 && params && !/[:|&<,(=]/.test(prev)) return { end: i, body: true };
      depth++;
    } else if (")]}>".includes(c)) { depth--; if (c === ")" && depth === 0) params = true; }
    else if (c === ";" && depth === 0 && params) return { end: i, body: false };
    if (!/\s/.test(c)) prev = c;
  }
  return { end: src.length, body: false };
}
/** End of a statement: ";" (or a closing brace for blocks) at depth 0 of () [] {}. */
function statementEnd(src, skip, from, { block = false } = {}) {
  let depth = 0;
  for (let i = from; i < src.length; i++) {
    if (skip[i]) continue;
    const c = src[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { depth--; if (block && c === "}" && depth === 0) return i + 1; }
    else if (c === ";" && depth === 0 && !block) return i;
    else if (c === "\n" && depth === 0 && !block && /^\s*(export|\/\*\*|\/\/|$)/.test(src.slice(i + 1, i + 40)) && /[^,=|&(]\s*$/.test(src.slice(from, i))) return i;
  }
  return src.length;
}
function docBefore(src, at) {
  const before = src.slice(0, at).replace(/\s+$/, "");
  if (!before.endsWith("*/")) return null;
  const start = before.lastIndexOf("/**");
  if (start < 0) return null;
  const body = before.slice(start + 3, -2);
  if (body.includes("*/")) return null;
  return body.split("\n").map((l) => l.replace(/^\s*\* ?/, "")).join("\n").trim();
}
function members(body) {
  // Members of an interface or class body: [{ sig, doc }]. Method bodies are cut off; private members are left out.
  const skip = lex(body), out = [];
  let i = 0, doc = null;
  while (i < body.length) {
    if (/\s/.test(body[i])) { i++; continue; }
    if (body.startsWith("/**", i)) { const e = body.indexOf("*/", i) + 2; doc = docBefore(body.slice(0, e), e); i = e; continue; }
    if (skip[i]) { i++; continue; } // a line comment
    const isMethod = /^(?:(?:public|static|readonly|async|get|set)\s+)*[\w$]+\??\s*(<[^>]*>)?\s*\(/.test(body.slice(i, i + 200));
    let end, sig;
    if (isMethod) { const s = signatureEnd(body, skip, i); sig = body.slice(i, s.end); end = s.body ? statementEnd(body, skip, s.end, { block: true }) : s.end + 1; }
    else { end = statementEnd(body, skip, i) + 1; sig = body.slice(i, end); }
    out.push({ sig: sig.trim().replace(/;$/, "").trim(), doc });
    doc = null; i = end;
  }
  return out.filter((m) => m.sig && !/^(private|protected)\b/.test(m.sig) && !m.sig.startsWith("#"));
}
function parseModule(file) {
  const src = read(`packages/sdk/src/${file}`), skip = lex(src), out = [];
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    if (skip[i]) continue;
    const c = src[i];
    if ("([{".includes(c)) { depth++; continue; }
    if (")]}".includes(c)) { depth--; continue; }
    if (depth !== 0 || c !== "e" || (i > 0 && src[i - 1] !== "\n") || !src.startsWith("export ", i)) continue;
    const head = src.slice(i, i + 200), line = src.slice(0, i).split("\n").length;
    const doc = docBefore(src, i);
    let m, sym = null;
    if ((m = head.match(/^export\s+(?:async\s+)?function\s*\*?\s*([\w$]+)/))) {
      const s = signatureEnd(src, skip, i);
      sym = { name: m[1], kind: "function", sig: src.slice(i, s.end).replace(/^export\s+/, "").trim().replace(/;$/, "") };
      i = s.body ? statementEnd(src, skip, s.end, { block: true }) - 1 : s.end;
    } else if ((m = head.match(/^export\s+const\s+([\w$]+)\s*(:)?/))) {
      const end = statementEnd(src, skip, i), text = src.slice(i, end).replace(/^export\s+/, "");
      const eq = text.indexOf("=", text.indexOf(m[1]) + m[1].length);
      let sig = text.slice(0, eq).trim();
      const init = text.slice(eq + 1).replace(/\/\*\s*@__PURE__\s*\*\/\s*/g, "").trim();
      if (!m[2]) {
        const arrow = init.match(/^(?:async\s*)?(\([^]*?\))\s*(?::\s*([^=]+?))?\s*=>/);
        if (arrow) sig += ` = ${arrow[1]}${arrow[2] ? `: ${arrow[2].trim()}` : ""} => …`;
        else if (!init.includes("\n") && init.length <= 110) sig += ` = ${init}`;
        else sig += init.startsWith("{") ? " = { … }" : init.startsWith("[") ? " = [ … ]" : " = …";
      }
      sym = { name: m[1], kind: "const", sig: sig.replace(/\s+as const$/, "") };
      i = end;
    } else if ((m = head.match(/^export\s+type\s+([\w$]+)/))) {
      const end = statementEnd(src, skip, i);
      sym = { name: m[1], kind: "type", sig: src.slice(i, end).replace(/^export\s+/, "").trim() };
      i = end;
    } else if ((m = head.match(/^export\s+(interface|(?:abstract\s+)?class)\s+([\w$]+)/))) {
      const open = (() => { for (let k = i; k < src.length; k++) if (!skip[k] && src[k] === "{") return k; return -1; })();
      const close = statementEnd(src, skip, open, { block: true });
      const kind = m[1].startsWith("interface") ? "interface" : "class";
      sym = { name: m[2], kind, sig: src.slice(i, open).replace(/^export\s+/, "").trim(), members: members(src.slice(open + 1, close - 1)) };
      i = close - 1;
    } else continue;
    out.push({ ...sym, doc, line, file });
  }
  const moduleDoc = (() => { const m = src.match(/^\s*\/\*\*([\s\S]*?)\*\//); if (!m) return null; const d = m[1].split("\n").map((l) => l.replace(/^\s*\* ?/, "")).join("\n").trim(); return d; })();
  return { file, symbols: out, moduleDoc };
}

const SDK_PAGES = [
  { slug: "reference/sdk/release", title: "Release", files: ["wrackline.ts"], use: "Exported at the root (`import { prepareCommit } from \"@wrackline/sdk\"`) and as the `wrackline` namespace." },
  { slug: "reference/sdk/evidence", title: "Evidence and receipts", files: ["evidence.ts"], use: "Exported at the root." },
  { slug: "reference/sdk/relay", title: "Simulate and send", files: ["relay.ts"], use: "Exported at the root." },
  { slug: "reference/sdk/monitor", title: "Monitoring and funding", files: ["monitor.ts", "reactive.ts"], use: "Exported at the root." },
  { slug: "reference/sdk/breaker", title: "Breaker", files: ["breaker.ts"], use: "The `breaker` namespace (`import { breaker } from \"@wrackline/sdk\"`, then `breaker.diagnoseBreaker`), or the subpath `@wrackline/sdk/breaker`." },
  { slug: "reference/sdk/clearing", title: "Clearing", files: ["clearing.ts"], use: "The `clearing` namespace, or the subpath `@wrackline/sdk/clearing`." },
  { slug: "reference/sdk/origins", title: "Origins and TestUSD", files: ["settlement.ts", "saga.ts", "testusd.ts"], use: "The `settlement` and `saga` namespaces, or the subpaths `@wrackline/sdk/settlement` and `@wrackline/sdk/saga`. The TestUSD faucet and balance helpers are exported at the root." },
  { slug: "reference/sdk/clients-chains", title: "Clients and chains", files: ["clients.ts", "chains.ts"], use: "Exported at the root." },
  { slug: "reference/sdk/deployments-config", title: "Deployments and configuration", files: ["deployments.ts", "config.ts", "targets.ts"], use: "Exported at the root." },
  { slug: "reference/sdk/events-ids", title: "Events and ids", files: ["events.ts", "ids.ts"], use: "Exported at the root." },
  { slug: "reference/sdk/types-errors", title: "Types, errors and limits", files: ["types.ts", "prepared.ts", "errors.ts", "limits.ts"], use: "Exported at the root. The errors are also the subpath `@wrackline/sdk/errors`." },
];
const SDK = SDK_PAGES.map((p) => ({ ...p, modules: p.files.map(parseModule) }));
const SYMBOL_PAGE = new Map();
for (const p of SDK) for (const mod of p.modules) for (const s of mod.symbols) if (!SYMBOL_PAGE.has(s.name)) SYMBOL_PAGE.set(s.name, p.slug);
COUNTS["sdk.symbols"] = [...SYMBOL_PAGE.keys()].length;

// ================================================================ Generators: Markdown built from the sources
const srcNote = (paths) => `Generated from ${paths.map((p) => `[\`${p}\`](src:${p})`).join(", ")} at [\`${SHORT_COMMIT}\`](${COMMIT_URL}) (${SOURCE.branch}, ${SOURCE_DATE}).`;
const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\n+/g, " ");
/** TSDoc to Markdown: {@link X} becomes a link to X's entry, "<" outside code is escaped, tags become labelled lines. */
function tsdoc(doc) {
  if (!doc) return "";
  const linked = doc.replace(/\{@link\s+([\w$.]+)(?:\s*\|\s*([^}]+)|\s+([^}]+))?\}/g, (_, name, a, b) => {
    const label = (a || b || name).trim(), page = SYMBOL_PAGE.get(name.split(".")[0]);
    return page ? `[\`${label}\`](page:${page}#${name.split(".")[0]})` : `\`${label}\``;
  });
  const out = [], tags = linked.split(/\n(?=@\w)/);
  const text = (t) => outsideCode(t, (s) => s.replace(/</g, "&lt;").replace(/>/g, "&gt;"));
  out.push(text(tags[0].startsWith("@") ? "" : tags.shift()));
  const params = [];
  for (const t of tags) {
    const m = t.match(/^@(\w+)\s*([\s\S]*)$/);
    if (!m) continue;
    const [, tag, rest] = m;
    if (tag === "param") { const p = rest.match(/^([\w$.]+)\s*-?\s*([\s\S]*)$/); if (p) params.push(`- \`${p[1]}\`: ${text(p[2]).replace(/\n/g, " ")}`); }
    else if (tag === "returns") out.push(`**Returns:** ${text(rest)}`);
    else if (tag === "throws") out.push(`**Throws:** ${text(rest)}`);
    else if (tag === "example") out.push(`**Example**\n\n${rest.trim()}`);
    else if (tag === "remarks" || tag === "see" || tag === "deprecated") out.push(`**${tag[0].toUpperCase() + tag.slice(1)}:** ${text(rest)}`);
  }
  if (params.length) out.splice(1, 0, `**Parameters**\n\n${params.join("\n")}`);
  return out.filter(Boolean).join("\n\n");
}
function genSdkPage(p) {
  const total = p.modules.reduce((n, m) => n + m.symbols.length, 0);
  const lines = [p.use, "", `${total} documented exports. ${srcNote(p.files.map((f) => `packages/sdk/src/${f}`))}`, ""];
  for (const mod of p.modules) {
    lines.push(`## ${mod.file} {#${mod.file.replace(".ts", "")}}`, "");
    if (mod.moduleDoc && !mod.moduleDoc.includes("@packageDocumentation")) lines.push(tsdoc(mod.moduleDoc), "");
    for (const s of mod.symbols) {
      lines.push(`### ${s.name} {#${s.name}}`, "", `\`${s.kind}\` · [Source](src:packages/sdk/src/${mod.file}#L${s.line})`, "");
      lines.push("```ts", s.sig.length > 4000 ? `${s.sig.slice(0, 4000)}\n// … (truncated; see the source)` : s.sig, "```", "");
      if (s.doc) lines.push(tsdoc(s.doc), "");
      else lines.push("No TSDoc comment.", "");
      if (s.members?.length) {
        lines.push("| Member | Description |", "|---|---|");
        for (const m of s.members) lines.push(`| \`${cell(m.sig.replace(/\s+/g, " "))}\` | ${cell(tsdoc(m.doc).replace(/\n\n/g, " ")) || " "} |`);
        lines.push("");
      }
    }
  }
  return lines.join("\n");
}
function genSdkIndex() {
  const idx = parseModule("index.ts");
  const rows = SDK.map((p) => `| [${p.title}](page:${p.slug}) | ${p.files.map((f) => `\`${f}\``).join(", ")} | ${p.modules.reduce((n, m) => n + m.symbols.length, 0)} |`);
  return [
    tsdoc(idx.moduleDoc?.replace("@packageDocumentation", "").trim()),
    "",
    srcNote(["packages/sdk/src/index.ts", "packages/sdk/package.json"]),
    "",
    "## Entry points",
    "",
    "| Import | What |",
    "|---|---|",
    "| `@wrackline/sdk` | Everything below. A bundler drops what you do not import (`sideEffects: false`). |",
    "| `@wrackline/sdk/breaker`, `/clearing`, `/settlement`, `/saga` | One slice each, for smaller imports. The same functions as the namespaces. |",
    "| `@wrackline/sdk/errors` | `WracklineError`, `isWracklineError`, `describeError` and the JSON helpers. |",
    "| `@wrackline/sdk/abis` | The generated contract ABIs (also the `abis` namespace). They follow the contracts and can change in any 0.x release. |",
    "",
    "## Modules",
    "",
    "| Page | Source files | Exports |",
    "|---|---|---|",
    ...rows,
    "",
    `The \`abis\` namespace holds ${Object.keys(ABIS).length} ABIs: ${Object.keys(ABIS).map((k) => `\`${k}\``).join(", ")}. Their functions, events and errors are listed per contract under [Contracts](page:reference/contracts).`,
    "",
  ].join("\n");
}

// Contract ABIs as tables.
const typeOf = (p) => (p.type.startsWith("tuple") ? (p.internalType?.replace(/^struct\s+(\w+\.)?/, "") ?? p.type) : p.type);
const params = (ps, { indexed = false } = {}) => ps.map((p) => `${typeOf(p)}${indexed && p.indexed ? " indexed" : ""}${p.name ? ` ${p.name}` : ""}`).join(", ");
function genAbi(name) {
  const abi = ABIS[name] ?? fail(`unknown ABI ${name}`);
  const by = (t) => abi.filter((x) => x.type === t).sort((a, b) => a.name.localeCompare(b.name));
  const structs = new Map();
  const collect = (ps) => ps.forEach((p) => { if (p.type.startsWith("tuple") && p.components) { structs.set(typeOf(p).replace(/\[\]$/, ""), p.components); collect(p.components); } });
  abi.forEach((x) => { collect(x.inputs ?? []); collect(x.outputs ?? []); });
  const out = [`Generated from \`${name}\` in [\`packages/sdk/src/abis.ts\`](src:packages/sdk/src/abis.ts) at [\`${SHORT_COMMIT}\`](${COMMIT_URL}).`, ""];
  const ctor = abi.find((x) => x.type === "constructor");
  if (ctor) out.push(`**Constructor:** \`constructor(${params(ctor.inputs)})\`${ctor.stateMutability === "payable" ? " payable" : ""}.${abi.some((x) => x.type === "receive") ? " Accepts plain ETH (`receive`)." : ""}`, "");
  const fns = by("function");
  out.push(`**Functions (${fns.length})**`, "", "| Function | Mutability | Returns |", "|---|---|---|");
  for (const f of fns) out.push(`| \`${cell(`${f.name}(${params(f.inputs)})`)}\` | ${f.stateMutability} | ${f.outputs?.length ? `\`${cell(params(f.outputs))}\`` : " "} |`);
  const evs = by("event");
  if (evs.length) { out.push("", `**Events (${evs.length})**`, "", "| Event |", "|---|"); for (const e of evs) out.push(`| \`${cell(`${e.name}(${params(e.inputs, { indexed: true })})`)}\` |`); }
  const errs = by("error");
  if (errs.length) { out.push("", `**Errors (${errs.length})**`, "", "| Error |", "|---|"); for (const e of errs) out.push(`| \`${cell(`${e.name}(${params(e.inputs)})`)}\` |`); }
  if (structs.size) { out.push("", "**Structs**", "", "| Struct | Fields |", "|---|---|"); for (const [k, v] of [...structs].sort()) out.push(`| \`${k}\` | \`${cell(params(v))}\` |`); }
  return out.join("\n");
}

function genLimits() {
  return LIMITS.map((l, i) => `${i + 1}. **\`${l.id}\`**. ${l.text}`).join("\n");
}

// Deployments.
const LABEL = {
  "live.sepolia.testUsd": "TestUSD (tUSD, 6 decimals)", "live.sepolia.settlementDesk": "SettlementDesk (origin)",
  "live.baseSepolia.testUsd": "TestUSD (tUSD, 6 decimals)", "live.baseSepolia.sagaDesk": "SagaDesk (origin)",
  "live.baseSepolia.gate": "WracklineGate", "live.lasna.watch": "WracklineWatch",
  "failureDemo.baseSepolia.gate": "WracklineGate (failure demo, Run E)", "failureDemo.lasna.watch": "WracklineWatch (failure demo, Run E)",
  "breaker.sepolia.controller": "GuardianController", "breaker.lasna.watch": "BreakerWatch", "breaker.baseSepolia.receiver": "BreakerReceiver", "breaker.baseSepolia.vault": "FreezableVault",
  "detection.sepolia.metricEmitter": "MetricEmitter (demo metric)", "detection.lasna.watch": "DetectionWatch", "detection.baseSepolia.receiver": "BreakerReceiver", "detection.baseSepolia.vault": "FreezableVault",
  "playground.sepolia.controller": "GuardianController (playground)", "playground.sepolia.tripper": "PlaygroundTripper (anyone trips, cooldown)",
  "playground.lasna.watch": "BreakerWatch (playground)", "playground.baseSepolia.receiver": "BreakerReceiver (playground)",
  "playground.baseSepolia.vault": "FreezableVault (playground)", "playground.baseSepolia.guardian": "PlaygroundGuardian (anyone unfreezes)",
  "clearing.baseSepolia.ledger": "ObligationLedger", "clearing.baseSepolia.vault": "SettlementVault", "clearing.lasna.engine": "ClearingEngine",
  "infrastructure.system": "Reactive system contract", "infrastructure.callbackProxy.baseSepolia": "Callback proxy", "infrastructure.callbackProxy.sepolia": "Callback proxy",
  "infrastructure.reactFaucetSepolia": "REACT faucet (send Sepolia ETH, at most 5 ETH per transaction)",
};
/** One table row per address in `obj`, with its SDK path under `root` ("DEPLOYMENTS.live.baseSepolia.gate"). */
function addressRows(obj, root) {
  const rows = [];
  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o)) {
      const p = path ? `${path}.${k}` : k;
      if (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v)) {
        const key = p.split(".").find((x) => SDK_CHAIN[x]);
        const chain = SDK_CHAIN[key] ?? { "infrastructure.system": "lasna", "infrastructure.reactFaucetSepolia": "sepolia" }[p] ?? fail(`no chain for ${p}`);
        const note = DEP.comments[v] ? ` (${DEP.comments[v]})` : "";
        rows.push(`| ${LABEL[p] ?? LABEL[p.replace(/^(nativeV1|postAudit|preAudit)\./, "")] ?? p}${note} | [[chain:${chain}]] | [\`${v}\`](addr:${chain}:${v}) | \`${root}.${p}\` |`);
      } else if (v && typeof v === "object") walk(v, p);
    }
  };
  walk(obj, "");
  return rows;
}
function genDeployments() {
  const D = DEP.current, R = DEP.retired;
  const sec = (title, key, intro) => [`## ${title} {#${key}}`, "", intro, "", "| Contract | Chain | Address | SDK path |", "|---|---|---|---|", ...addressRows({ [key]: D[key] }, "DEPLOYMENTS"), ""].join("\n");
  const retired = (key) => addressRows(Object.fromEntries(Object.entries(R[key]).filter(([k]) => k !== "recordedAt")), `RETIRED_DEPLOYMENTS.${key}`);
  return [
    srcNote(["packages/sdk/src/deployments.ts"]),
    "",
    `\`DEPLOYMENTS.recordedAt\` is \`${D.recordedAt}\` and \`network\` is \`${D.network}\`. Every address below is a testnet contract. None has had an independent audit. The same address can be a different contract on another chain (the same deployer nonce on each chain), so always open an address on the chain named in its row.`,
    "",
    sec("Release stack", "live", `The origins are Wrackline's own contracts: SettlementDesk on Ethereum Sepolia and SagaDesk on Base Sepolia, both settling in TestUSD. One operator deployed and drives every contract here, so \`DEPLOYMENTS.live.independent\` is \`${D.live.independent}\`. \`gateDeployedAtBlock\` is \`${D.live.gateDeployedAtBlock}\` (no gate log can be older).`),
    sec("Breaker: guardian decision", "breaker", `A guardian trips the scope on Sepolia; the watch on Lasna freezes it on Base Sepolia. Scope \`${D.breaker.scope}\`.`),
    sec("Breaker: automatic detection", "detection", `A \`Withdrawal\` over the per-event cap on Sepolia trips the detector on Lasna. Scope \`${D.detection.scope}\`.`),
    sec("Playground breaker", "playground", `Anyone trips scope \`${D.playground.scope}\` through the PlaygroundTripper, at most once per ${D.playground.cooldownSeconds} s, and anyone lifts it through the PlaygroundGuardian after the receiver's timelock. Its own stack, so it never touches the breakers above.`),
    sec("Clearing", "clearing", `Ledger and settlement vault on Base Sepolia, engine on Lasna. \`ledgerDeployedAtBlock\` is \`${D.clearing.ledgerDeployedAtBlock}\` (no obligation log can be older).`),
    sec("Reactive infrastructure", "infrastructure", `Not Wrackline contracts. The watches request callbacks with \`callbackGasLimit\` \`${D.callbackGasLimit}\`.`),
    "## Retired: release stack v1 {#native-v1}",
    "",
    `\`RETIRED_DEPLOYMENTS.nativeV1\` (recorded \`${R.nativeV1.recordedAt}\`): the first SettlementDesk on Wrackline's own origins, with its watch and gate. Its obligation ids bound only the debtor and the label (audit O-01), so it was replaced. The native runs before the fix used it ([Native runs](page:evidence/native)).`,
    "",
    "| Contract | Chain | Address | SDK path |",
    "|---|---|---|---|",
    ...retired("nativeV1"),
    "",
    "## Retired: first origins {#post-audit}",
    "",
    `\`RETIRED_DEPLOYMENTS.postAudit\` (recorded \`${R.postAudit.recordedAt}\`): the audited contracts as first redeployed, watching the first settlement and saga origins. Kept so the [post-audit evidence](page:evidence/post-audit) stays checkable. **Do not drive them with this SDK**: they watch origins and a token this SDK no longer describes.`,
    "",
    "| Contract | Chain | Address | SDK path |",
    "|---|---|---|---|",
    ...retired("postAudit"),
    "",
    "## Retired: pre-audit deployments {#pre-audit}",
    "",
    `\`RETIRED_DEPLOYMENTS.preAudit\` (recorded \`${R.preAudit.recordedAt}\`): the contracts of the first live runs, kept so the [pre-audit evidence](page:evidence/pre-audit) stays checkable on an explorer. **Do not drive them with this SDK**: their ABIs differ and they carry the bugs listed in [Security](page:learn/security).`,
    "",
    "| Contract | Chain | Address | SDK path |",
    "|---|---|---|---|",
    ...retired("preAudit"),
    "",
  ].join("\n");
}

// MCP tools and API routes.
const schemaType = (s = {}) => {
  if (s.anyOf) return s.anyOf.map(schemaType).join(" or ");
  if (s.enum) return s.enum.map((v) => `"${v}"`).join(" \\| ");
  if (s.type === "string" && s.pattern === "^0x[0-9a-fA-F]{40}$") return "address";
  if (s.type === "string" && s.pattern === "^0x[0-9a-fA-F]{64}$") return "bytes32";
  if (s.type === "string" && s.pattern === "^[0-9]+$") return `decimal string${s.maxLength ? ` (≤ ${s.maxLength} digits)` : ""}`;
  if (s.type === "string" && s.pattern?.startsWith("^0x(")) return "hex bytes";
  if (s.type === "string") return `string${s.minLength || s.maxLength ? ` (${s.minLength ?? 0}–${s.maxLength} chars)` : ""}`;
  if (s.type === "integer" || s.type === "number") return `${s.type}${s.minimum !== undefined || s.maximum !== undefined ? ` (${s.minimum ?? ""}–${s.maximum ?? ""})` : ""}`;
  if (s.type === "array") return `array of ${schemaType(s.items)}`;
  return s.type ?? "any";
};
function inputRows(op) {
  const rows = [];
  for (const p of op.parameters ?? []) rows.push({ name: p.name, where: "query", type: schemaType(p.schema), required: !!p.required, desc: p.description ?? p.schema?.description ?? "" });
  const body = op.requestBody?.content?.["application/json"]?.schema;
  if (body?.properties) for (const [k, v] of Object.entries(body.properties)) rows.push({ name: k, where: "body", type: schemaType(v), required: (body.required ?? []).includes(k), desc: v.description ?? "" });
  return rows;
}
const inputTable = (rows) => (rows.length
  ? ["| Input | Type | Required | Notes |", "|---|---|---|---|", ...rows.map((r) => `| \`${r.name}\` | ${cell(r.type)} | ${r.required ? "yes" : "no"} | ${cell(r.desc) || " "} |`)].join("\n")
  : "No inputs.");
const costOf = (op) => op.description?.match(/costs (\d+) unit/)?.[1];
const opAnchor = (op) => slugify(`${op.method} ${op.path}`.replace(/\//g, " "));
function genMcpTools() {
  const byOp = new Map(OPS.map((o) => [o.operationId, o]));
  const kinds = { read: "Read", prepare: "Prepare (unsigned)", write: "Write (off by default)" };
  const out = [srcNote(["packages/mcp/src/tools.ts", "packages/api/openapi.json"]), "",
    `${TOOLS.length} tool definitions: ${COUNTS["mcp.read"]} read, ${COUNTS["mcp.prepare"]} prepare and ${COUNTS["mcp.write"]} write. The write tool is not listed unless the operator sets \`WRACKLINE_ENABLE_WRITE=1\`. Inputs come from the OpenAPI document, which is generated from the same strict schemas the tools validate with: an unknown argument is an error.`, "",
    "| Tool | Kind | HTTP route |", "|---|---|---|"];
  for (const t of TOOLS) { const o = byOp.get(t.name); out.push(`| [\`${t.name}\`](#${t.name}) | ${kinds[t.kind]} | ${o ? `[\`${o.method} ${o.path}\`](page:reference/api-routes#${opAnchor(o)})` : "none"} |`); }
  out.push("");
  for (const t of TOOLS) {
    const o = byOp.get(t.name);
    out.push(`## ${t.name} {#${t.name}}`, "", `\`${t.kind}\` · **${t.title}**`, "", outsideCode(t.description, (s) => s.replace(/</g, "&lt;")), "");
    if (t.kind === "write") out.push(":::warning Write tool", "Hidden unless the operator sets `WRACKLINE_ENABLE_WRITE=1`. It broadcasts only bytes the caller already signed, to allowlisted contracts and functions. A mined transaction cannot be undone.", ":::", "");
    out.push(o ? inputTable(inputRows(o)) : "No matching route.", "");
  }
  return out.join("\n");
}
function genApiRoutes() {
  const out = [srcNote(["packages/api/openapi.json"]), "",
    `${OPS.length} operations, OpenAPI ${OPENAPI.openapi}, \`${OPENAPI.info.title}\` ${OPENAPI.info.version}. Default server: \`${OPENAPI.servers?.[0]?.url}\` (${OPENAPI.servers?.[0]?.description}). Every \`200\` is \`{ "result": …, "limits": […] }\`; every error is \`{ "error": { "code", "message" }, "limits": […] }\`.`, "",
    "| Route | Operation | Read cost |", "|---|---|---|"];
  for (const o of OPS) out.push(`| [\`${o.method} ${o.path}\`](#${opAnchor(o)}) | \`${o.operationId}\` | ${costOf(o) ?? " "} |`);
  out.push("");
  for (const o of OPS) {
    out.push(`## ${o.method} ${o.path} {#${opAnchor(o)}}`, "", `**${o.summary}**. Operation \`${o.operationId}\`${o.tags?.length ? `, tag \`${o.tags.join(", ")}\`` : ""}${TOOLS.some((t) => t.name === o.operationId) ? `, the same as the MCP tool [\`${o.operationId}\`](page:reference/mcp-tools#${o.operationId})` : ""}.`, "");
    if (o.description) out.push(outsideCode(o.description, (s) => s.replace(/</g, "&lt;")), "");
    out.push(inputTable(inputRows(o)), "");
    out.push("| Status | Meaning |", "|---|---|", ...Object.entries(o.responses).map(([code, r]) => `| \`${code}\` | ${cell(r.description)} |`), "");
  }
  return out.join("\n");
}
function genErrors() {
  const errorsTs = read("packages/sdk/src/errors.ts");
  const list = errorsTs.match(/Stable codes of \{@link WracklineError\}[\s\S]*?\*\//)?.[0] ?? fail("errors.ts layout");
  const codes = [...list.replace(/\n\s*\*\s{3,}/g, " ").matchAll(/- `([A-Z_]+)`: ([^\n]+)/g)].map((m) => [m[1], m[2].trim()]);
  const classes = [...(errorsTs.match(/export type ErrorCode =([\s\S]*?);/)?.[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  const apiCodes = OPENAPI.components.schemas.Error.properties.error.properties.code.enum;
  const out = [srcNote(["packages/sdk/src/errors.ts", "packages/api/openapi.json", "packages/sdk/src/abis.ts"]), "",
    "## WracklineError codes {#wracklineerror}", "",
    "Everything the SDK throws on purpose is a [`WracklineError`](page:reference/sdk/types-errors#WracklineError) with one of these codes. Match on the code, never on the message.", "",
    "| Code | Meaning |", "|---|---|", ...codes.map(([c, t]) => `| \`${c}\` | ${cell(tsdoc(t))} |`), "",
    "## describeError classes {#describe-error}", "",
    "[`describeError(e)`](page:reference/sdk/types-errors#describeError) turns any error into a safe `{ code, message, untrusted? }`: no RPC URL, no request body, and revert text kept apart as untrusted. Its `code` is one of:", "",
    classes.map((c) => `\`${c}\``).join(", ") + ".", "",
    "The MCP server and the HTTP API use the same classes for the `reason` of an upstream failure.", "",
    "## HTTP API error codes {#api}", "",
    "`error.code` in an API error body is one of:", "", apiCodes.map((c) => `\`${c}\``).join(", ") + ".", "",
    "See [HTTP API](page:build/api#errors) for the status code of each.", "",
    "## Contract custom errors {#contracts}", "",
    "From the generated ABIs. A simulation (`simulateTransaction`, the `wrackline_simulate_transaction` tool, `POST /v1/transactions/simulate`) decodes a revert to one of these names and its arguments. What the release-stack errors mean in practice is in [How release works](page:learn/release#when-release-or-reclaim-reverts).", ""];
  for (const [name, abi] of Object.entries(ABIS).sort()) {
    const errs = abi.filter((x) => x.type === "error").sort((a, b) => a.name.localeCompare(b.name));
    if (!errs.length) continue;
    out.push(`### ${name.replace(/Abi$/, "").replace(/^./, (c) => c.toUpperCase())} {#${name}}`, "", errs.map((e) => `\`${e.name}(${params(e.inputs)})\``).join(" · "), "");
  }
  return out.join("\n");
}
function genEvidenceRaw() {
  const native = [...TREE].filter((p) => p.startsWith("docs/evidence/native/") && p.endsWith(".txt")).sort();
  const files = [...TREE].filter((p) => p.startsWith("docs/evidence/post-audit/") && p.endsWith(".txt")).sort();
  const pre = [...TREE].filter((p) => /^docs\/evidence\/[^/]+\.txt$/.test(p)).sort();
  const out = [srcNote([...native, ...files]), "",
    "The unedited output of `script/evidence.sh`. The script reads every hop back from the chains and exits 0 only if every gating row verifies. `NOTE` rows never gate.", "",
    "## Native runs {#native}", "", "The runs on Wrackline's own origins, 2026-12-05. Listed in [Native runs](page:evidence/native).", ""];
  for (const f of native) out.push(`## ${posix.basename(f)} {#${slugify(posix.basename(f, ".txt"))}}`, "", `[Source](src:${f})`, "", "```text", read(f).trimEnd(), "```", "");
  out.push("## First origins, post-audit {#post-audit}", "", "The runs of 2026-12-04 on the first settlement and saga origins. Re-run them with the command on [Post-audit runs](page:evidence/post-audit#reproduce).", "");
  for (const f of files) out.push(`## ${posix.basename(f)} {#${slugify(posix.basename(f, ".txt"))}}`, "", `[Source](src:${f})`, "", "```text", read(f).trimEnd(), "```", "");
  out.push("## Pre-audit outputs {#pre-audit}", "", "The same tool's output for the pre-audit runs, on GitHub:", "", ...pre.map((f) => `- [\`${f}\`](src:${f})`), "");
  return out.join("\n");
}
function genChangelog() {
  const md = read("packages/sdk/CHANGELOG.md").replace(/^# [^\n]*\n/, "");
  return `${srcNote(["packages/sdk/CHANGELOG.md"])}\n\n${md.trim()}\n`;
}
/** Every finding code the SDK can report, with its severity, read from the source (templated codes expanded per caller). */
function genFindings() {
  const RAISED = { "wrackline.ts": "`diagnoseWatch`", "breaker.ts": "`breaker.diagnoseBreaker`", "clearing.ts": "`clearing.diagnoseClearing`", "reactive.ts": "`fundingFindings` (inside the breaker and clearing diagnoses)", "monitor.ts": "`monitorAll`" };
  const src = Object.fromEntries(Object.keys(RAISED).map((f) => [f, read(`packages/sdk/src/${f}`)]));
  const rows = new Map(), RANK = { critical: 0, warning: 1, info: 2, ok: 3 };
  const add = (code, sev, by) => { const k = `${code}|${sev}`; if (!rows.has(k)) rows.set(k, { code, sev, by: new Set() }); rows.get(k).by.add(by); };
  const templated = [];
  for (const [f, text] of Object.entries(src)) {
    for (const m of text.matchAll(/severity:\s*"(\w+)",\s*code:\s*(["`])([\w${}-]+)\2/g)) {
      if (m[3].includes("${role}")) templated.push({ sev: m[1], code: m[3] }); else add(m[3], m[1], RAISED[f]);
    }
  }
  for (const [f, text] of Object.entries(src)) for (const m of text.matchAll(/proxyFundingFindings\("(\w+)"/g)) for (const t of templated) add(t.code.replace("${role}", m[1]), t.sev, RAISED[f]);
  if (rows.size < 30) fail(`expected the SDK's finding codes, found ${rows.size}`);
  return ["| Code | Severity | Raised by |", "|---|---|---|",
    ...[...rows.values()].sort((a, b) => RANK[a.sev] - RANK[b.sev] || a.code.localeCompare(b.code)).map((r) => `| \`${r.code}\` | [[status:${r.sev}]] | ${[...r.by].sort().join(", ")} |`)].join("\n");
}
function genToolTable(kind) {
  return ["| Tool | What it does |", "|---|---|", ...TOOLS.filter((t) => !kind || t.kind === kind).map((t) => `| [\`${t.name}\`](page:reference/mcp-tools#${t.name}) | ${cell(t.title)} |`)].join("\n");
}
const GEN = {
  limits: genLimits, abi: genAbi, "mcp-tools": genMcpTools, "api-routes": genApiRoutes, errors: genErrors, deployments: genDeployments,
  "evidence-raw": genEvidenceRaw, findings: genFindings, changelog: genChangelog, "sdk-index": genSdkIndex, "tool-table": genToolTable,
};

// ================================================================ The site map (sidebar order = prev/next order)
const G = (slug, gen, meta) => ({ slug, gen, ...meta });
const NAV = [
  { title: "Get started", pages: ["get-started/what-is-wrackline", "get-started/quickstart", "get-started/try-it", "get-started/run-it-yourself"] },
  { title: "Learn", pages: ["learn/release", "learn/freeze", "learn/net", "learn/reactive-network", "learn/limits", "learn/security"] },
  { title: "Build", pages: ["build/sdk", "build/mcp", "build/api", "build/agent-skill", "build/deploy", "build/monitoring"] },
  { title: "Reference", pages: [
    "reference/contracts", ["reference/contracts/release", "reference/contracts/breaker", "reference/contracts/clearing", "reference/contracts/origins"],
    "reference/deployments",
    "reference/sdk", SDK.map((p) => p.slug),
    "reference/mcp-tools", "reference/api-routes", "reference/errors",
  ] },
  { title: "Evidence", pages: ["evidence/native", "evidence/post-audit", "evidence/pre-audit", "evidence/raw-outputs"] },
  { title: "More", pages: ["changelog", "glossary"] },
];
const GENERATED = [
  G("reference/deployments", "deployments", { title: "Deployments", description: "Every address the SDK records, with explorer links, and the retired contracts.", kicker: "Reference", sources: ["packages/sdk/src/deployments.ts"] }),
  G("reference/sdk", "sdk-index", { title: "SDK API", nav: "SDK API", description: "Every documented export of @wrackline/sdk, grouped by module, from its TSDoc.", kicker: "Reference", sources: ["packages/sdk/src/index.ts"] }),
  ...SDK.map((p) => G(p.slug, null, { title: p.title, description: `SDK reference: ${p.files.join(", ")}.`, kicker: "SDK API", sources: p.files.map((f) => `packages/sdk/src/${f}`), md: () => genSdkPage(p) })),
  G("reference/mcp-tools", "mcp-tools", { title: "MCP tools", description: `All ${TOOLS.length} tool definitions of @wrackline/mcp, with their inputs.`, kicker: "Reference", sources: ["packages/mcp/src/tools.ts", "packages/api/openapi.json"] }),
  G("reference/api-routes", "api-routes", { title: "API routes", description: `All ${OPS.length} operations of @wrackline/api, from its OpenAPI document.`, kicker: "Reference", sources: ["packages/api/openapi.json"] }),
  G("reference/errors", "errors", { title: "Errors", description: "SDK error codes, safe error classes, API error codes and every contract custom error.", kicker: "Reference", sources: ["packages/sdk/src/errors.ts", "packages/api/openapi.json", "packages/sdk/src/abis.ts"] }),
  G("evidence/raw-outputs", "evidence-raw", { title: "Raw evidence.sh outputs", nav: "Raw outputs", description: "The unedited readback of every settlement, saga and reclaim run, native and earlier.", kicker: "Evidence", sources: ["docs/evidence/native/", "docs/evidence/post-audit/"] }),
  G("changelog", "changelog", { title: "SDK changelog", nav: "Changelog", description: "What changed in @wrackline/sdk, from its CHANGELOG.md.", kicker: "More", sources: ["packages/sdk/CHANGELOG.md"] }),
];

// ================================================================ Markdown → HTML
const CALLOUT = { note: ["info", "Note"], warning: ["warning", "Warning"], critical: ["critical", "Critical"] };
let tabsetId = 0;
const ctx = { slug: "", mode: "html", anchors: [], tx: [] };

/** Custom blocks (:::note, :::tabs, :::steps, …) become placeholders, rendered from their own Markdown. */
function blocks(md, render) {
  const lines = md.split("\n"), out = [], made = [];
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(```|~~~)/.test(line)) fence = !fence;
    const open = !fence && line.match(/^:::(\w+)(?:\s+(.*))?$/);
    if (!open) { out.push(line); continue; }
    let depth = 1, j = i + 1, f = false;
    for (; j < lines.length; j++) {
      if (/^(```|~~~)/.test(lines[j])) f = !f;
      if (f) continue;
      if (/^:::\w/.test(lines[j])) depth++;
      else if (/^:::\s*$/.test(lines[j]) && --depth === 0) break;
    }
    if (j >= lines.length) fail(`${ctx.slug}: unclosed :::${open[1]}`);
    const inner = lines.slice(i + 1, j).join("\n"), [, kind, arg] = open;
    made.push(renderBlock(kind, arg, inner, render));
    out.push("", `<!--BLOCK:${made.length - 1}-->`, "");
    i = j;
  }
  return { md: out.join("\n"), made };
}
function renderBlock(kind, arg, inner, render) {
  const md = ctx.mode === "md";
  if (CALLOUT[kind]) {
    const [status, word] = CALLOUT[kind], title = arg?.trim();
    if (md) return `> **${title || word}.** ${render(inner).trim().replace(/\n/g, "\n> ")}`;
    return `<aside class="callout ${kind}" aria-label="${esc(title || word)}">${statusPill(status, title || word)}<div class="callout-body">${render(inner)}</div></aside>`;
  }
  if (kind === "tabs") {
    const tabs = inner.split(/^@tab\s+(.+)$/m).slice(1);
    const items = [];
    for (let k = 0; k < tabs.length; k += 2) items.push({ label: tabs[k].trim(), body: tabs[k + 1] });
    if (md) return items.map((t) => `**${t.label}**\n\n${render(t.body).trim()}`).join("\n\n");
    const id = `tabs${++tabsetId}`;
    return `<div class="tabset" data-tabset>
<div class="tabs" role="tablist" aria-label="${esc(arg?.trim() || "Alternatives")}"><span class="hl"></span>${items.map((t, k) => `<button type="button" role="tab" id="${id}-t${k}" aria-controls="${id}-p${k}" aria-selected="${k === 0}" tabindex="${k === 0 ? 0 : -1}">${esc(t.label)}</button>`).join("")}</div>
${items.map((t, k) => `<div class="tabpanel" role="tabpanel" id="${id}-p${k}" aria-labelledby="${id}-t${k}"${k ? " hidden" : ""}>${render(t.body)}</div>`).join("\n")}
</div>`;
  }
  if (kind === "steps") return md ? render(inner) : `<div class="steps">${render(inner)}</div>`;
  if (kind === "cards") return md ? render(inner) : `<div class="cards">${render(inner)}</div>`;
  // The page's one dark card (skill rule 7: at most one per section).
  if (kind === "dark") return md ? render(inner) : `<section class="card dark" aria-label="${esc(arg?.trim() || "Summary")}">${render(inner)}</section>`;
  if (kind === "search") return md ? "" : `<button type="button" class="home-search" data-search-open aria-haspopup="dialog">${SEARCH_ICON}<span>Search the docs</span><kbd>/</kbd></button>`;
  fail(`${ctx.slug}: unknown block :::${kind}`);
}
/** Custom link schemes and inline tokens → ordinary Markdown links for this page. */
function links(md) {
  return outsideCode(md, (s) => s
    .replace(/\[\[status:(ok|info|warning|critical|unknown)\]\]/g, (_, st) => (ctx.mode === "md" ? st : `<!--STATUS:${st}-->`))
    .replace(/\[\[chain:(\w+)\]\]/g, (_, c) => {
      if (!CHAIN_NAME[c]) fail(`${ctx.slug}: unknown chain ${c}`);
      if (ctx.mode === "md") return CHAIN_NAME[c];
      return `<!--CHAIN:${c}-->`; // filled after Markdown, which would escape raw HTML
    })
    .replace(/\[([^\]]*)\]\(((?:page|src|tx|addr):[^)\s]+)\)/g, (_, text, href) => {
      const [scheme, ...rest] = href.split(":"), v = rest.join(":");
      if (scheme === "page") {
        const [to, anchor] = v.split("#");
        if (!PAGES.has(to)) fail(`${ctx.slug}: link to a missing page ${to}`);
        if (anchor) ctx.anchors.push({ to, anchor });
        return `[${text || PAGES.get(to).title}](${rel(ctx.slug, to, ctx.mode === "md" ? ".md" : ".html")}${anchor ? `#${anchor}` : ""})`;
      }
      if (scheme === "src") {
        const file = v.split("#")[0].replace(/\/$/, "");
        if (!TREE.has(file) && ![...TREE].some((p) => p.startsWith(`${file}/`))) fail(`${ctx.slug}: source link to a file not in ${SHORT_COMMIT}: ${file}`);
        return `[${text || `\`${file}\``}](${SOURCE_BASE}${v})`;
      }
      const [chain, hash] = v.split(":");
      if (!EXPLORER[chain]) fail(`${ctx.slug}: unknown chain in ${href}`);
      if (scheme === "tx" && !/^0x[0-9a-fA-F]{64}$/.test(hash)) fail(`${ctx.slug}: bad tx hash ${hash}`);
      if (scheme === "addr" && !/^0x[0-9a-fA-F]{40}$/.test(hash)) fail(`${ctx.slug}: bad address ${hash}`);
      if (scheme === "tx") ctx.tx.push({ chain, hash });
      return `[${text || `\`${shortHash(hash)}\``}](${EXPLORER[chain]}/${scheme === "tx" ? "tx" : "address"}/${hash})`;
    })
    .replace(/\{\{([\w.]+)\}\}/g, (_, k) => (k in COUNTS ? String(COUNTS[k]) : fail(`${ctx.slug}: unknown value {{${k}}}`))));
}
function directives(md) {
  return md.replace(/^<!-- gen:([\w-]+)(?:\s+([^>]*?))?\s*-->$/gm, (_, name, arg) => (GEN[name] ?? fail(`${ctx.slug}: unknown generator ${name}`))(arg?.trim()));
}

// Syntax colouring for code blocks: comments, strings and keywords only (skill: pre.code .c .k .s).
const KW = {
  ts: "abstract as async await break case catch class const continue declare default delete do else enum export extends false finally for from function if implements import in instanceof interface keyof let new null of private protected public readonly return satisfies static super switch this throw true try type typeof undefined var void while yield",
  sol: "abstract address bool bytes bytes32 calldata constant constructor contract else emit enum error event external false for function if immutable import indexed interface internal is library mapping memory modifier payable private public pure require return returns revert storage string struct true uint uint8 uint64 uint128 uint256 unchecked view virtual while",
  sh: "cd do done echo else export fi for if in set then while",
};
const LANG = { ts: "ts", typescript: "ts", js: "ts", javascript: "ts", mjs: "ts", json: "json", jsonc: "json", bash: "sh", sh: "sh", shell: "sh", console: "sh", solidity: "sol", sol: "sol" };
function highlight(code, lang) {
  const L = LANG[lang], kw = new Set((KW[L] ?? "").split(" ").filter(Boolean)), out = [];
  if (!L) return esc(code);
  let i = 0;
  const span = (cls, s) => out.push(`<span class="${cls}">${esc(s)}</span>`);
  while (i < code.length) {
    const c = code[i], rest = code.slice(i);
    let m;
    if (L !== "json" && L !== "sh" && rest.startsWith("//")) { const e = code.indexOf("\n", i); const j = e < 0 ? code.length : e; span("c", code.slice(i, j)); i = j; continue; }
    if (L !== "json" && L !== "sh" && rest.startsWith("/*")) { const e = code.indexOf("*/", i + 2); const j = e < 0 ? code.length : e + 2; span("c", code.slice(i, j)); i = j; continue; }
    if (L === "sh" && c === "#" && (i === 0 || /\s/.test(code[i - 1]))) { const e = code.indexOf("\n", i); const j = e < 0 ? code.length : e; span("c", code.slice(i, j)); i = j; continue; }
    if (c === '"' || c === "'" || (c === "`" && L === "ts")) {
      let j = i + 1;
      while (j < code.length && code[j] !== c && !(c !== "`" && code[j] === "\n")) j += code[j] === "\\" ? 2 : 1;
      span("s", code.slice(i, j + 1)); i = j + 1; continue;
    }
    if ((m = rest.match(/^[A-Za-z_$][\w$]*/))) { if (kw.has(m[0]) && code[i - 1] !== ".") span("k", m[0]); else out.push(esc(m[0])); i += m[0].length; continue; }
    out.push(esc(c)); i++;
  }
  return out.join("");
}

function makeRenderer(toc) {
  const r = new Renderer(), base = new Renderer(), used = new Map();
  r.heading = function ({ tokens, depth }) {
    let html = this.parser.parseInline(tokens), id;
    const m = html.match(/\s*\{#([\w-]+)\}\s*$/);
    if (m) { id = m[1]; html = html.slice(0, m.index); }
    id ??= slugify(stripTags(html)) || `h-${used.size}`;
    if (used.has(id)) { const n = used.get(id) + 1; used.set(id, n); id = `${id}-${n}`; } else used.set(id, 1);
    if (depth === 2 || depth === 3) toc.push({ depth, id, text: stripTags(html) });
    return `<h${depth} id="${id}">${html}<a class="anchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a></h${depth}>\n`;
  };
  r.code = function ({ text, lang }) {
    const l = (lang ?? "").split(/\s/)[0];
    return `<div class="code"><div class="code-bar"><span class="lang">${esc(l || "text")}</span><button type="button" class="copy-btn">Copy</button></div><pre><code${l ? ` class="language-${esc(l)}"` : ""}>${highlight(text, l)}</code></pre></div>\n`;
  };
  r.table = function (token) { return `<div class="table-wrap">${base.table.call(this, token)}</div>\n`; };
  r.link = function ({ href, title, tokens }) {
    const text = this.parser.parseInline(tokens);
    if (href.startsWith("#")) ctx.anchors.push({ to: ctx.slug, anchor: href.slice(1) });
    const ext = /^https?:/.test(href);
    return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ""}${ext ? ' class="ext"' : ""}>${text}</a>`;
  };
  r.html = function ({ text }) {
    // Raw HTML in Markdown is not allowed, except the placeholders this build writes. Anything else is shown as text.
    return /^<!--(BLOCK:\d+|CHAIN:\w+|STATUS:\w+)-->$/.test(text.trim()) ? text : esc(text);
  };
  return r;
}
function renderMd(md) {
  // Returns { html, toc }. Blocks are rendered first, each with this same pipeline.
  const toc = [];
  const marked = new Marked({ gfm: true, renderer: makeRenderer(toc) });
  const inner = (s) => renderMd(s).html;
  const { md: flat, made } = blocks(links(md), inner);
  if (ctx.mode === "md") return { html: flat.replace(/\n*<!--BLOCK:(\d+)-->\n*/g, (_, n) => `\n\n${made[n]}\n\n`), toc };
  const html = marked.parse(flat)
    .replace(/<!--BLOCK:(\d+)-->/g, (_, n) => made[n])
    .replace(/<!--STATUS:(\w+)-->/g, (_, st) => statusPill(st, st))
    .replace(/<!--CHAIN:(\w+)-->/g, (_, c) => {
      const [key, scale] = CHAIN_LOGO[c], px = Math.round(18 * scale);
      return `<span class="chain"><span class="cmark s18">${chainImgs(key, px, { src: (f) => `${up(ctx.slug)}../assets/logos/${f}`, extra: "" })}</span>${CHAIN_NAME[c]}</span>`;
    });
  return { html, toc };
}
const publicMd = (md) => {
  // The Markdown twin: same links resolved to .md, blocks flattened, explicit ids and build comments removed.
  const { html } = renderMd(md);
  return html.replace(/[ \t]*\{#[\w-]+\}$/gm, "").replace(/\n{3,}/g, "\n\n").trim() + "\n";
};

// ================================================================ Pages
function frontMatter(text, file) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) fail(`${file}: no front matter`);
  const meta = {};
  for (const line of m[1].split("\n")) { const kv = line.match(/^(\w+):\s*(.*)$/); if (kv) meta[kv[1]] = kv[2].replace(/^"(.*)"$/, "$1"); }
  return { meta, body: text.slice(m[0].length) };
}
const PAGES = new Map();
for (const g of GENERATED) PAGES.set(g.slug, { ...g, generated: true });
(function walkContent(dir) {
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { walkContent(p); continue; }
    if (!n.endsWith(".md")) continue;
    const slug = relative(CONTENT, p).split("\\").join("/").replace(/\.md$/, "");
    if (PAGES.has(slug)) fail(`${slug}: authored and generated`);
    const { meta, body } = frontMatter(readFileSync(p, "utf8"), slug);
    for (const k of ["title", "description"]) if (!meta[k]) fail(`${slug}: front matter needs ${k}`);
    PAGES.set(slug, { slug, ...meta, body, editUrl: `${EDIT_BASE}${slug}.md`, sources: meta.sources?.split(",").map((s) => s.trim()).filter(Boolean) ?? [] });
  }
})(CONTENT);
const ORDER = ["index", ...NAV.flatMap((s) => s.pages.flat())];
for (const s of ORDER) if (!PAGES.has(s)) fail(`the site map names ${s}, which has no content file or generator`);
for (const s of PAGES.keys()) if (!ORDER.includes(s)) fail(`${s} is not in the site map`);
const sectionOf = (slug) => NAV.find((s) => s.pages.flat().includes(slug))?.title ?? "Docs";

// ================================================================ HTML shell
const FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='16' fill='%231C1C1C'/%3E%3Cpath d='M5 18 C 8.2 13.6, 11.2 13.6, 14 18 S 19.6 22.4, 22.4 18 S 26.4 14.2, 27.6 15.4' fill='none' stroke='%23F2F2F2' stroke-width='3.2' stroke-linecap='round'/%3E%3Ccircle cx='22.4' cy='18' r='3.6' fill='%23FF4A2B'/%3E%3C/svg%3E";
// Stricter than the landing page: no inline styles anywhere in the docs, so style-src needs no 'unsafe-inline'.
// connect-src 'self' is for search-index.json; the docs read no chain.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'";
const CHEV = '<svg class="chev" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg>';
const GH_ICON = '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
const SEARCH_ICON = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

const MENUS = {
  learn: { label: "Learn", items: [["learn/release", "Release", "Commit, prove, release, reclaim."], ["learn/freeze", "Freeze", "A decision or a detector freezes contracts elsewhere."], ["learn/net", "Net", "Lock at registration, net on Lasna, settle the difference."], ["learn/reactive-network", "Reactive", "Lasna, the callback proxy, REACT and silent debt."], ["learn/limits", "Limits", "All nine, stated plainly."], ["learn/security", "Evidence", "Internal review: what was found and fixed."]] },
  build: { label: "Build", items: [["build/sdk", "Chain", "TypeScript on viem. Read, prepare, simulate."], ["build/mcp", "Reactive", "Tools for any MCP client."], ["build/api", "Explorer", "HTTP routes with an OpenAPI spec."], ["build/agent-skill", "Receipt", "Teach an agent the stack."], ["build/deploy", "Release", "Your own breaker, detector or clearing stack."], ["build/monitoring", "Gauge", "monitorAll, diagnoses and preflight."]], feat: true },
  ref: { label: "Reference", items: [["reference/contracts", "Chain", "Functions, events, errors, ids."], ["reference/deployments", "Explorer", "Every address, with explorer links."], ["reference/sdk", "Evidence", "Every SDK export, from its TSDoc."], ["reference/mcp-tools", "Reactive", "Each tool and its inputs."], ["reference/api-routes", "Wallet", "Each route, its inputs and statuses."], ["reference/errors", "Limits", "Error codes and contract errors."]] },
};
const ICON_NAME = { Release: "Release", Freeze: "Freeze", Net: "Net", Reactive: "Reactive", Limits: "Limits", Evidence: "Evidence", Chain: "Chain", Explorer: "Explorer", Receipt: "Receipt", Gauge: "Gauge", Wallet: "Wallet" };
function navHtml(slug) {
  const r = up(slug), mb = `${r}../`, link = (to) => rel(slug, to);
  const mi = ([to, ic, line]) => `<a class="mi" href="${link(to)}"><span class="md">${icon(ICON_NAME[ic])}</span><span class="mt"><b>${esc(PAGES.get(to).nav ?? PAGES.get(to).title)}</b><small>${esc(line)}</small></span></a>`;
  const panel = (id, m) => m.feat
    ? `<div class="np" id="np-${id}" role="region" aria-label="${m.label}"><div class="np-grid two"><div class="np-col">${m.items.map(mi).join("")}</div><div class="np-feat"><span class="micro">Read every component in 3 lines</span><pre><span class="k">const</span> c = createClients();
<span class="k">const</span> r = <span class="k">await</span> monitorAll(c);
r.overall; <span class="c">// "ok" | "warning" | …</span></pre><p class="small">No wallet, no key. Every write comes back unsigned for your own wallet.</p><a class="np-go" href="${link("get-started/quickstart")}">Quickstart <span data-arrow></span></a></div></div></div>`
    : `<div class="np" id="np-${id}" role="region" aria-label="${m.label}"><div class="np-grid one">${m.items.map(mi).join("")}</div></div>`;
  const cur = sectionOf(slug);
  const all = [["get-started/what-is-wrackline", "Release", "Get started", "What it is, a quickstart, run it yourself."], ["learn/release", "Reactive", "Learn", "Release, freeze, net, and the limits."], ["build/sdk", "Chain", "Build", "SDK, MCP, API, skill, deploy, monitor."], ["reference/contracts", "Explorer", "Reference", "Contracts, deployments, SDK, tools, routes."], ["evidence/native", "Evidence", "Evidence", "Every run, every hash."]];
  return `<div class="nav-dim" id="nav-dim" aria-hidden="true"></div>
<div class="nav-wrap">
  <nav class="nav drop" id="nav" aria-label="Main">
    <div class="nav-row">
      <a class="logo" href="${mb}landing/index.html" aria-label="Wrackline home">
        <svg class="ring" viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="24"/></svg>
        <span>${mark({ size: 30 })}</span>
      </a>
      <div class="links" id="nav-links">
        <span class="hl"></span>
        <a href="${link("get-started/what-is-wrackline")}" data-nav${cur === "Get started" ? ' data-current' : ""}>Get started</a>
        ${Object.entries(MENUS).map(([id, m]) => `<button type="button" class="trig" data-menu="${id}" aria-expanded="false" aria-controls="np-${id}"${cur === m.label ? " data-current" : ""}>${m.label}${CHEV}</button>`).join("\n        ")}
        <a href="${link("evidence/native")}" data-nav${cur === "Evidence" ? " data-current" : ""}>Evidence</a>
      </div>
      <button type="button" class="nav-search" id="search-open" aria-label="Search the docs" aria-haspopup="dialog" aria-keyshortcuts="/ Control+K Meta+K">${SEARCH_ICON}<span class="ns-t">Search</span><kbd>/</kbd></button>
      <a class="gh" href="${GITHUB}" aria-label="Wrackline on GitHub">${GH_ICON}</a>
      ${themeButton()}
      <button type="button" class="trig burger" data-menu="all" aria-expanded="false" aria-controls="np-all" aria-label="Menu"><span></span><span></span></button>
      <a class="cta" href="${mb}landing/index.html#board">Open the board <span data-arrow></span></a>
    </div>
    <div class="nav-panels" id="nav-panels">
      ${Object.entries(MENUS).map(([id, m]) => panel(id, m)).join("\n      ")}
      <div class="np" id="np-all" role="region" aria-label="Menu"><div class="np-grid one">${all.map(([to, ic, t, line]) => `<a class="mi" href="${link(to)}"><span class="md">${icon(ic)}</span><span class="mt"><b>${t}</b><small>${line}</small></span></a>`).join("")}<a class="mi" href="${GITHUB}"><span class="md">${icon("Explorer")}</span><span class="mt"><b>GitHub</b><small>Read the code.</small></span></a></div></div>
    </div>
  </nav>
</div>`;
}
function sidebarHtml(slug) {
  const item = (s, children) => {
    const p = PAGES.get(s), on = s === slug, open = children?.some((c) => c === slug) || on;
    const sub = children ? `<ul class="sub${open ? " open" : ""}">${children.map((c) => item(c)).join("")}</ul>` : "";
    return `<li><a href="${rel(slug, s)}"${on ? ' aria-current="page"' : ""}>${esc(p.nav ?? p.title)}</a>${sub}</li>`;
  };
  const groups = NAV.map((g) => {
    const lis = [];
    for (let i = 0; i < g.pages.length; i++) {
      const s = g.pages[i], next = g.pages[i + 1];
      if (Array.isArray(s)) continue;
      lis.push(item(s, Array.isArray(next) ? next : null));
    }
    return `<p class="side-h">${g.title}</p><ul>${lis.join("")}</ul>`;
  }).join("");
  return `<a class="side-home" href="${rel(slug, "index")}"${slug === "index" ? ' aria-current="page"' : ""}>Overview</a>${groups}`;
}
function tocHtml(toc) {
  if (toc.length < 2) return "";
  return `<ul>${toc.map((t) => `<li class="d${t.depth}"><a href="#${t.id}">${esc(t.text)}</a></li>`).join("")}</ul>`;
}
function pageHtml(page, body, toc) {
  const slug = page.slug, r = up(slug), mb = `${r}../`, i = ORDER.indexOf(slug);
  const prev = i > 0 ? PAGES.get(ORDER[i - 1]) : null, next = i < ORDER.length - 1 ? PAGES.get(ORDER[i + 1]) : null;
  const section = sectionOf(slug), kicker = page.kicker ?? section;
  const pn = (p, dir) => (p ? `<a class="card lift pn-${dir}" href="${rel(slug, p.slug)}"><span class="micro muted">${dir === "prev" ? "Previous" : "Next"}</span><b>${esc(p.nav ?? p.title)}</b></a>` : "<span></span>");
  const crumbs = slug === "index" ? "" : `<nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="${rel(slug, "index")}">Docs</a></li><li>${esc(section)}</li><li><span aria-current="page">${esc(page.nav ?? page.title)}</span></li></ol></nav>`;
  const sources = page.generated
    ? `Generated by <code>build.mjs</code> from ${page.sources.map((s) => `<a class="ext" href="${SOURCE_BASE}${s}">${esc(s)}</a>`).join(", ")} at <a class="ext" href="${COMMIT_URL}">${SHORT_COMMIT}</a>.`
    : `<a class="ext" href="${page.editUrl}">Edit this page on GitHub</a>${page.sources.length ? ` · Sources: ${page.sources.map((s) => `<a class="ext" href="${SOURCE_BASE}${s}">${esc(s)}</a>`).join(", ")}` : ""}`;
  const tocBlock = tocHtml(toc);
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(page.title)} · Wrackline docs</title>
<meta name="description" content="${esc(page.description)}" />
<link rel="icon" href="${FAVICON}" />
<!-- Security policy (skill pages.md, decisions A10 and A19). Everything comes from this site; no inline script or style. -->
<meta http-equiv="Content-Security-Policy" content="${CSP}" />
<meta name="referrer" content="no-referrer" />
<link rel="preload" href="${mb}vendor/fonts/geist-latin.woff2" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="${mb}styles.css" />
<link rel="stylesheet" href="${r}docs.css" />
<link rel="alternate" type="text/markdown" href="${posix.basename(slug)}.md" />
<script src="${mb}boot.js"></script>
</head>
<body class="docs${slug === "index" ? " home" : ""}">
<a class="skip" href="#content">Skip to content</a>
${navHtml(slug)}
<div class="shell">
  <aside class="side" id="side" aria-label="Docs pages">
    <button type="button" class="side-toggle" aria-expanded="false" aria-controls="side-nav"><span class="micro muted">${esc(section)}</span><b>${esc(page.nav ?? page.title)}</b>${CHEV}</button>
    <nav id="side-nav" class="side-nav" aria-label="Docs">${sidebarHtml(slug)}</nav>
  </aside>
  <main id="content" class="doc" tabindex="-1">
    ${crumbs}
    <article class="prose">
      <header class="doc-head"><h1><span class="g">${esc(kicker)}</span>${esc(page.h1 ?? page.title)}</h1><p class="lead">${esc(page.description)}</p></header>
      ${tocBlock ? `<details class="toc-inline"><summary>On this page</summary><nav aria-label="On this page (inline)">${tocBlock}</nav></details>` : ""}
      ${body}
    </article>
    <p class="page-meta small muted">${sources} · <a href="${posix.basename(slug)}.md">View as Markdown</a></p>
    <nav class="pn" aria-label="Previous and next page">${pn(prev, "prev")}${pn(next, "next")}</nav>
  </main>
  <aside class="toc" aria-label="On this page">${tocBlock ? `<p class="micro muted">On this page</p><nav aria-label="On this page">${tocBlock}</nav>` : ""}</aside>
</div>
${footer({ base: mb, note: `These docs are built from <a href="${COMMIT_URL}">${SOURCE.branch} ${SHORT_COMMIT}</a>. <a href="${r}llms.txt">llms.txt</a>` })}
<button class="calm calm-float" id="calm" aria-pressed="false" title="Turn off motion (also follows your system setting)"><i></i>Calm water</button>
<dialog class="search" id="search" aria-labelledby="search-title">
  <h2 id="search-title" class="sr-only">Search the docs</h2>
  <div class="search-box">
    <label class="search-field">${SEARCH_ICON}<span class="sr-only">Search the docs</span><input id="search-input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="search-list" autocomplete="off" spellcheck="false" placeholder="Search the docs" aria-describedby="search-hint" /></label>
    <button type="button" class="search-close" id="search-close">Esc<span class="sr-only"> close search</span></button>
  </div>
  <ul class="search-list" id="search-list" role="listbox" aria-label="Results" hidden></ul>
  <div class="search-empty" id="search-empty" hidden><span class="pipe">${pip("alone", { hidden: true })}</span><p>Nothing found. Try a function name, an event or an error.</p></div>
  <p class="search-hint small muted" id="search-hint">Up and down arrows move, Enter opens, Escape closes.</p>
  <p class="sr-only" id="search-status" role="status"></p>
</dialog>
<p class="sr-only" id="docs-live" role="status"></p>
<!-- Vendored at pinned versions, with their licences: ../vendor/README.md (audit F-12). -->
<script src="${mb}vendor/gsap/gsap.min.js"></script>
<script type="module" src="${r}docs.js"></script>
</body>
</html>
`;
}

// ================================================================ Build
const outputs = new Map(); // relative path → content
const index = { v: 1, commit: SHORT_COMMIT, pages: [], entries: [] };
const llmsFull = [];
const allTx = [];
for (const slug of ORDER) {
  const page = PAGES.get(slug);
  const src = page.generated ? (page.md ? page.md() : GEN[page.gen]()) : page.body;
  ctx.slug = slug; ctx.mode = "html"; ctx.tx = [];
  const md = directives(src);
  const { html, toc } = renderMd(md);
  page.toc = toc; page.html = html;
  allTx.push(...ctx.tx.map((t) => ({ ...t, slug })));
  outputs.set(`${slug}.html`, pageHtml(page, html, toc));
  ctx.mode = "md";
  const mdOut = `# ${page.title}\n\n> ${page.description}\n\n${publicMd(md)}`;
  outputs.set(`${slug}.md`, mdOut);
  llmsFull.push(`<!-- ${slug}.md -->\n${mdOut.trim()}\n`);
  // Search entries: the page itself, then one per h2/h3 section, with its text.
  const pi = index.pages.push({ t: page.title, s: sectionOf(slug), u: `${slug}.html` }) - 1;
  const parts = html.replace(/<div class="code-bar">[\s\S]*?<\/div>/g, "").split(/(?=<h[23] id=")/);
  for (const part of parts) {
    const h = part.match(/^<h[23] id="([^"]+)">([\s\S]*?)<a class="anchor"/);
    const text = stripTags(part.replace(/^<h[23][\s\S]*?<\/h[23]>/, "")).replace(/\s+/g, " ").trim();
    index.entries.push([pi, h ? stripTags(h[2]) : "", h ? h[1] : "", text.slice(0, 1200)]);
  }
}
// Every internal anchor must exist.
const ids = new Map([...PAGES.values()].map((p) => [p.slug, new Set([...p.html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))]));
for (const { to, anchor } of ctx.anchors) if (!ids.get(to)?.has(anchor)) fail(`broken anchor: ${to}#${anchor}`);

// llms.txt (llmstxt.org): H1, a summary blockquote, then sections of links to the Markdown twins.
const llms = [
  "# Wrackline docs",
  "",
  "> Wrackline is one reactive stack on Reactive Network used three ways: an event proven on one chain releases a pre-funded payout on another, a decision or a detector freezes guarded contracts cross-chain, and obligations are netted on Lasna so only the difference moves. Testnet only (Ethereum Sepolia, Base Sepolia, Reactive Lasna), not independently audited, and one operator controls every contract.",
  "",
  `These docs are built from the \`${SOURCE.branch}\` branch at ${SHORT_COMMIT}. Every page has a Markdown twin (the links below); llms-full.txt has all of them in one file. The SDK, MCP server and HTTP API never sign or hold a key: writes come back as unsigned transactions.`,
  "",
  ...NAV.flatMap((g) => [`## ${g.title === "More" ? "Optional" : g.title}`, "", ...g.pages.flat().map((s) => `- [${PAGES.get(s).title}](${s}.md): ${PAGES.get(s).description}`), ""]),
].join("\n");
outputs.set("llms.txt", llms);
outputs.set("llms-full.txt", `# Wrackline docs, full text\n\n> Every page of the Wrackline docs as Markdown, in site order. Built from ${SOURCE.branch} ${SHORT_COMMIT}.\n\n${llmsFull.join("\n")}`);
outputs.set("search-index.json", JSON.stringify(index));

// Write what changed, and remove generated files that no longer exist (only .html/.md under the section folders).
let written = 0;
for (const [p, text] of outputs) {
  const file = join(HERE, p);
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file) && readFileSync(file, "utf8") === text) continue;
  writeFileSync(file, text); written++;
}
const keep = new Set(outputs.keys());
let removed = 0;
(function sweep(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n), r = relative(HERE, p).split("\\").join("/");
    if (r === "content" || r === "build.mjs") continue;
    if (statSync(p).isDirectory()) { sweep(p); continue; }
    if (/\.(html|md)$/.test(n) && !keep.has(r)) { rmSync(p); removed++; }
  }
})(HERE);
console.log(`Built ${ORDER.length} pages from ${SOURCE.branch} ${SHORT_COMMIT}: ${written} files written, ${removed} removed, ${outputs.size} outputs. ` +
  `${COUNTS["mcp.total"]} MCP tools, ${COUNTS["api.operations"]} API operations, ${COUNTS["sdk.symbols"]} SDK exports, ${allTx.length} explorer tx links.`);
