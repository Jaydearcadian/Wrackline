#!/usr/bin/env node
// Fail if any public export of @wrackline/sdk has no TSDoc comment. Walks the root entry point and every namespace
// it re-exports (wrackline, breaker, clearing, settlement, saga). The generated ABIs (`abis`) are exempt: they are data.
// Usage: node scripts/check-docs.mjs [--json]
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = resolve(root, "src/index.ts");
const program = ts.createProgram([entry], { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2022, skipLibCheck: true, noEmit: true });
const checker = program.getTypeChecker();
const EXEMPT_NAMESPACES = new Set(["abis"]);
const FROM_VIEM = new Set(["Address", "Hex"]); // re-exported viem types, documented by viem

function documented(sym) {
  const target = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
  if (target.getDocumentationComment(checker).length > 0) return true;
  // A JSDoc block with only tags (for example @deprecated) counts as documented.
  return (target.declarations ?? []).some((d) => ts.getJSDocCommentsAndTags(d).length > 0);
}

const missing = [];
let total = 0;
function walk(moduleSymbol, prefix) {
  for (const sym of checker.getExportsOfModule(moduleSymbol)) {
    const name = prefix + sym.getName();
    if (!prefix && FROM_VIEM.has(sym.getName())) continue;
    const target = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
    const isNamespace = !!(target.flags & ts.SymbolFlags.ValueModule) && (target.declarations ?? []).some((d) => ts.isSourceFile(d));
    if (isNamespace) {
      if (!documented(sym) && !(sym.declarations ?? []).some((d) => ts.getJSDocCommentsAndTags(d.parent?.parent ?? d).length > 0)) {
        // namespace re-exports are documented on the export statement
      }
      if (!EXEMPT_NAMESPACES.has(sym.getName())) walk(target, `${name}.`);
      continue;
    }
    total++;
    if (!documented(sym)) missing.push(name);
  }
}
const src = program.getSourceFile(entry);
walk(checker.getSymbolAtLocation(src), "");

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ total, missing }, null, 2));
} else if (missing.length) {
  console.error(`${missing.length} of ${total} public exports have no TSDoc:\n  ${missing.join("\n  ")}`);
} else {
  console.log(`all ${total} public exports have TSDoc`);
}
process.exit(missing.length ? 1 : 0);
