#!/usr/bin/env node
// Fails if the moodboard's :root tokens drift from the skill's canonical tokens.css.
//   node .kiro/skills/wrackline-design-system/scripts/check-tokens.mjs [path/to/styles.css]
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const canonical = resolve(here, "../assets/tokens.css");
const target = resolve(process.argv[2] ?? resolve(here, "../../../../docs/moodboard/styles.css"));

function tokens(file) {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const root = css.match(/:root\s*\{([\s\S]*?)\}/);
  if (!root) throw new Error(`no :root block in ${file}`);
  const out = new Map();
  for (const m of root[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim().replace(/\s+/g, " "));
  return out;
}

const a = tokens(canonical), b = tokens(target);
const problems = [];
for (const [k, v] of a) {
  if (!b.has(k)) problems.push(`missing in ${target}: ${k}`);
  else if (b.get(k) !== v) problems.push(`differs: ${k}  tokens.css=${v}  styles.css=${b.get(k)}`);
}
for (const k of b.keys()) if (!a.has(k)) problems.push(`not in tokens.css: ${k} (add it there, or remove it)`);

if (problems.length) {
  console.error(`Token drift (${problems.length}):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`Tokens in sync: ${a.size} tokens, ${target}`);
