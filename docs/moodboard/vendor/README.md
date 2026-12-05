# Vendored third-party code

The landing page, the docs and the moodboard load no code from a CDN (audit F-12). Everything they run from outside this repo is
here, at an exact version, with its licence. This lets the pages run offline and under a strict Content Security Policy
(`default-src 'self'`, see the design-system skill's `references/pages.md`).

`check-tokens.mjs` skips this folder: these files are upstream code, not Wrackline styling.

| File | Upstream | Version | Licence | Bytes | gzip | sha384 |
|---|---|---|---|---|---|---|
| `gsap/gsap.min.js` | npm `gsap`, `dist/gsap.min.js` | 3.15.1 | GSAP Standard "no charge" licence (`gsap/LICENSE.md`) | 73,357 | 28,511 | `3vCAhD+a3BOliP3QqjQINn6ZWiZxoqu0WFxX5ZQZgqekDZuSb1mJBrrLMmu94H8f` |
| `gsap/ScrollTrigger.min.js` | npm `gsap`, `dist/ScrollTrigger.min.js` | 3.15.1 | as above | 44,683 | 18,028 | `H2WL1iy/jKQQ7MTHU2hskZKNHTYWWD/KgKE1vCNnaWY8An2ESTh23KN/fTp8XS3j` |
| `lenis/lenis.min.js` | npm `lenis`, `dist/lenis.min.js` | 1.3.30 | MIT (`lenis/LICENSE`) | 22,311 | 6,240 | `z+kih++H4MusvnV4RVSUxpzFn/GVoeNl+dnM4RUkmy8lIBvvB4E1q9sINYhS9Bcj` |
| `lenis/lenis.css` | npm `lenis`, `dist/lenis.css` | 1.3.30 | MIT | 513 | 241 | `gvLq/iOMNnPchdosgVym5huSVkKipHCQaqSw2Eg0V52Mzmlf169ZOsXcNc2cNu8x` |
| `three/three.min.js` | npm `three`, `build/three.module.js`, tree-shaken to `three/entry.js` (see below) | 0.187.0 | MIT (`three/LICENSE`) | 541,470 | 134,775 | `TPTvtkaHzkuiPEDzn2ueO4LjixXYaGMFiz14t9t2cbQPVFgvf0hbpuvIuC8aYGzg` |
| `fonts/geist-latin.woff2`, `fonts/geist-latin-ext.woff2` | Google Fonts, Geist v5 (variable, wght 300–700) | v5 | SIL OFL 1.1 (`fonts/OFL.txt`) | 29,400 + 16,512 | (already compressed) | `tOfKDG7s…/35Rh`, `SbY0HmKy…d/hsf` |
| `fonts/geist-mono-latin.woff2`, `fonts/geist-mono-latin-ext.woff2` | Google Fonts, Geist Mono v6 (variable, wght 400–600) | v6 | SIL OFL 1.1 | 23,128 + 14,696 | (already compressed) | `RVJo9B5J…u/JL`, `jD+2tV8P…z65` |
| `marked/marked.esm.mjs` | npm `marked`, `lib/marked.esm.js` (renamed `.mjs` so Node loads it as a module) | 18.4.0 | MIT (`marked/LICENSE`) | 56,581 | 17,168 | `gVZYvNlZeHzofbBk9aPGpilVvOe51uFEDHXK+qP0BeCCDNBVKvj8+Q4HF58nSUNP` |

`marked` is build-time only: `../docs/build.mjs` uses it to turn the docs' Markdown into HTML. No page loads it.

The GSAP and Lenis files are byte-identical to the jsDelivr files the pages used before, whose SRI hashes were in the
HTML (the hashes above are the same values). `fonts/OFL.txt` is `LICENSE.txt` from the npm `geist` package (1.9.2).
The `@font-face` rules are in `../styles.css`.

## three.js: a minimal build

npm `three` 0.187.0 ships no minified ES module, and the full library is about 186 KB gzip. The pages use 16 classes, so
`three/three.min.js` is an esbuild bundle of `three/entry.js` only: 132 KB gzip (109 KB brotli), against 153 KB for the
jsDelivr `+esm` bundle used before. Most of what remains is `WebGLRenderer` and its shader library, which three.js can't
split further. To add a class, add it to `entry.js` and rebuild:

```sh
mkdir -p /tmp/three-build && cd /tmp/three-build
npm i three@0.187.0 esbuild@0.25.12
cp <repo>/docs/moodboard/vendor/three/entry.js .
npx esbuild entry.js --bundle --format=esm --minify --target=es2022 --legal-comments=eof --outfile=three.min.js
cp three.min.js <repo>/docs/moodboard/vendor/three/three.min.js
```

The build is deterministic: the same versions give the same sha384 as in the table.

## Updating a library

1. `npm pack <name>@<version>`, copy the file, and keep its licence file next to it.
2. Update the version, sizes and sha384 in this table (`node -e` with `crypto.createHash("sha384")`).
3. Render both pages with and without `?scene=0` and run axe (the skill's workflow, step 4).
