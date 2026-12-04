// Mark dist/cjs as CommonJS (the package itself is "type": "module"), so Node and TypeScript read the .js and .d.ts
// files there as CJS.
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
writeFileSync(resolve(root, "dist/cjs/package.json"), `${JSON.stringify({ type: "commonjs" }, null, 2)}\n`);
console.error("dist/esm (ESM) and dist/cjs (CommonJS) built");
