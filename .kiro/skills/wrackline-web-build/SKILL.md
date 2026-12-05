---
name: wrackline-web-build
description: How Wrackline's web surfaces are built, published and wired together - the landing page, the docs site and the in-browser app - and how to add or change a page in each. Covers the two branches and where each surface's source lives, the shared code (tokens, shared.js, art.js, the footer, the theme), the docs build (build.mjs, Markdown extensions, generated reference pages pinned to a commit), the app (React + Vite + wagmi + RainbowKit + the SDK, hash routes, the transaction runner), the link map between surfaces, the CSP and hosting rules, the republish checklist after a code change or a redeploy, and the checks to run (token sync, theme and footer verification, browser smoke, screenshots). Use with wrackline-design-system whenever you build, change, wire up or publish any Wrackline web page or UI.
metadata:
  version: "1.0"
  companion: wrackline-design-system
---

# Wrackline web build

**One skill with two halves.** [`wrackline-design-system`](../wrackline-design-system/SKILL.md) says what every surface
looks like and how it moves: tokens, brand, components, motion, page structure, decisions. This half says how each
surface is **built, published and connected**. Building a new page uses both: the design system for its parts, this
skill for where the file goes, what it shares, how it is linked and how it ships.

## The three surfaces, at a glance

| Surface | Source (branch) | Built by | Published at | Reads chains? |
|---|---|---|---|---|
| **Landing page** | `docs/moodboard/landing/` + `shared.js`, `art.js`, `styles.css` (`design-moodboard`) | nothing: hand-written static HTML, CSS and ES modules, vendored libraries | `docs/moodboard/landing/index.html` | yes: the board, from public RPCs in the browser |
| **Docs site** | `docs/moodboard/docs/content/**/*.md` + `build.mjs` (`design-moodboard`); generated pages read code from `devtools-webapp` at a pinned commit | `node docs/moodboard/docs/build.mjs` | `docs/moodboard/docs/` | no |
| **App** | `apps/web/` (`devtools-webapp`), on `@wrackline/sdk` from the same branch | `npm run build` in `apps/web` (Vite) | `docs/moodboard/app/` (a copy of `apps/web/dist`, without source maps) | yes: reads and writes through the visitor's wallet |

Everything is static. Any host that serves `docs/moodboard/` as files works (githack pinned to a commit today; GitHub
Pages tomorrow). No server, no keys, no build on the host.

## Read before you build

1. [`references/surfaces.md`](references/surfaces.md): how each surface is built, file by file, and the rules each one
   keeps (CSP, no inline script, vendoring, deterministic docs build, the app's write path).
2. [`references/wiring.md`](references/wiring.md): the link map between the surfaces, the shared code and where every
   piece of chain data comes from (one place per fact).
3. [`references/recipes.md`](references/recipes.md): add a landing section, a docs page, an app page or an app write;
   change a contract address after a redeploy.
4. [`references/publish.md`](references/publish.md): the republish checklist and the checks, with the exact commands.

## The non-negotiables

1. **One source per fact.** Addresses come from the SDK's `DEPLOYMENTS` (app, docs) or the first block of `shared.js`
   (landing). Recorded runs come from `docs/EVIDENCE.md` and the campaign ledger. Counts (tools, routes, limits) are
   generated from code in the docs and checked by hand on the landing. Never type a hash from memory.
2. **Static and safe to host anywhere.** No inline `<script>`, no `on…=""` handlers, no CDN: the landing and docs carry a
   strict CSP, and the app's CSP is generated at build time from its RPC list. Third-party code lives in
   `docs/moodboard/vendor/` at pinned versions.
3. **Relative links between surfaces.** The landing, docs and app sit side by side under `docs/moodboard/`, so every
   cross-surface link is relative (`../app/index.html#/home`, `../../app/…` from a docs page, `../landing/index.html`
   from the app). Only GitHub links are absolute.
4. **The app never signs and the site never holds a key.** Every app write is built by the SDK, simulated in the
   browser, explained in plain words, then signed in the visitor's wallet. Nothing else may ask the wallet.
5. **Publish what you tested.** The published app is the build the smoke test ran against; the docs are built from a
   pinned `SOURCE.commit`; the pinned links you hand out name the commit.
6. **Shared chrome, one copy.** The footer (`footer()`), the theme switch (`themeButton()`, `boot.js`), the nav
   drop-down (`dropNav()`) and the tokens exist once and are imported. Change them in one place, then rebuild the docs.

## Workflow

1. Decide the surface (landing for the story, docs for how and why, app for doing). If it is new, read
   `references/surfaces.md` for that surface and the design system's `pages.md`.
2. Build it with the design system's components; wire it with `references/wiring.md` (links in both directions,
   data from its one source).
3. Run the checks in `references/publish.md` for every surface you touched.
4. Commit on the right branch (`design-moodboard` for the site and the published app; `devtools-webapp` for the app's
   source, the SDK and the docs' generated sources), push, and hand out links pinned to the commit.
5. Record any new decision in the design system's `decisions.md`.
