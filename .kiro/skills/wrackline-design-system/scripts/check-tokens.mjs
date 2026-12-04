#!/usr/bin/env node
// Design-system checks for the moodboard and landing prototype. Exits 1 if either fails.
//
// 1. Token sync: the :root block of docs/moodboard/styles.css must match assets/tokens.css exactly.
// 2. No colour literals outside :root: hex, rgb(), rgba(), hsl() and hsla() are banned in docs/moodboard/**/*.{css,js,html},
//    so every colour comes from a token (or color-mix() of tokens). Scripts take colours from `C` in art.js.
//    Exempt, because they are drawings or official files, not UI styling:
//      - art.js (the drawn assets: mark, Pip, icons, tiles, the Run E stage) and assets/logos/ (official chain marks)
//      - vendor/ (third-party code at pinned versions: GSAP, Lenis, three.js, fonts; see vendor/README.md)
//      - v1/ (draft v1, archived for comparison and not maintained)
//      - inline <svg> art in HTML, and GLSL template literals (/* glsl */ `...`) in JS
//      - any line carrying a `tokens-allow: <reason>` comment
//    In HTML only style="" attributes and <style> blocks are scanned, so hex codes printed as text (the swatches) pass.
//
//   node .kiro/skills/wrackline-design-system/scripts/check-tokens.mjs [path/to/docs/moodboard]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const canonical = resolve(here, "../assets/tokens.css");
const site = resolve(process.argv[2] ?? resolve(here, "../../../../docs/moodboard"));
const styles = join(site, "styles.css");
const EXEMPT = [/^v1\//, /^assets\/logos\//, /^vendor\//, /(^|\/)art\.js$/, /(^|\/)node_modules\//];

// ---------------------------------------------------------------- 1. token sync
function tokens(file) {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const root = css.match(/:root\s*\{([\s\S]*?)\}/);
  if (!root) throw new Error(`no :root block in ${file}`);
  const out = new Map();
  for (const m of root[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim().replace(/\s+/g, " "));
  return out;
}
const a = tokens(canonical), b = tokens(styles);
const drift = [];
for (const [k, v] of a) {
  if (!b.has(k)) drift.push(`missing in styles.css: ${k}`);
  else if (b.get(k) !== v) drift.push(`differs: ${k}  tokens.css=${v}  styles.css=${b.get(k)}`);
}
for (const k of b.keys()) if (!a.has(k)) drift.push(`not in tokens.css: ${k} (add it there, or remove it)`);

// ---------------------------------------------------------------- 2. colour literals
// Stripped regions are blanked to spaces (newlines kept), so match offsets still map to the right line.
const blank = (s) => s.replace(/[^\n]/g, " ");
const strip = (text, re) => text.replace(re, blank);
const HEX = /(?<![\w&#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const FN = /\b(?:rgba?|hsla?)\(/g;

function scan(text, from = 0, to = text.length) {
  const part = text.slice(from, to), hits = [];
  for (const re of [HEX, FN]) for (const m of part.matchAll(re)) hits.push({ at: from + m.index, what: m[0] });
  return hits;
}
function literals(file, raw) {
  let text = raw, hits = [];
  if (file.endsWith(".css")) {
    text = strip(text, /\/\*[\s\S]*?\*\//g);
    text = strip(text, /:root\s*\{[^}]*\}/g);
    hits = scan(text);
  } else if (file.endsWith(".js") || file.endsWith(".mjs")) {
    text = strip(text, /\/\*\s*glsl\s*\*\/\s*`[\s\S]*?`/g);
    text = strip(text, /\/\*[\s\S]*?\*\//g);
    text = strip(text, /(^|[^:\\])\/\/[^\n]*/g);
    hits = scan(text);
  } else if (file.endsWith(".html")) {
    text = strip(text, /<!--[\s\S]*?-->/g);
    text = strip(text, /<svg\b[\s\S]*?<\/svg>/g);
    for (const m of text.matchAll(/\bstyle="([^"]*)"/g)) hits.push(...scan(text, m.index, m.index + m[0].length));
    for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) hits.push(...scan(text, m.index, m.index + m[0].length));
  }
  const lines = raw.split("\n");
  return hits
    .map((h) => ({ ...h, line: raw.slice(0, h.at).split("\n").length }))
    .filter((h) => !/tokens-allow:/.test(lines[h.line - 1]))
    .sort((x, y) => x.at - y.at);
}
function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n), rel = relative(site, p).split("\\").join("/");
    if (EXEMPT.some((re) => re.test(rel) || re.test(rel + "/"))) return [];
    return statSync(p).isDirectory() ? walk(p) : /\.(css|m?js|html)$/.test(n) ? [p] : [];
  });
}
const files = walk(site), found = [];
for (const f of files) for (const h of literals(f, readFileSync(f, "utf8"))) found.push(`${relative(site, f)}:${h.line}  ${h.what}`);

// ---------------------------------------------------------------- report
if (drift.length) console.error(`Token drift between tokens.css and styles.css (${drift.length}):\n  ${drift.join("\n  ")}`);
if (found.length) console.error(`Colour literals outside :root (${found.length}). Use a token, color-mix() of tokens, or C from art.js:\n  ${found.join("\n  ")}`);
if (drift.length || found.length) process.exit(1);
console.log(`Tokens in sync: ${a.size} tokens. No colour literals outside :root in ${files.length} files under ${site}.`);
