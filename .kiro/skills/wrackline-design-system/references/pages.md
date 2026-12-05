# Pages

## Landing page (`docs/moodboard/landing/index.html`), top to bottom

1. **Hero** (a framed scene, after the user's architecture-site reference): a white frame (`.hero-frame`, 32 px radius,
   14 px padding) around a full-bleed scene card (`.hero-card`, 24 px radius). On it:
   - **Top-left text:** a glass pill with the three chain marks and "8 receipts on the line". Below it the two-tone
     white headline (the grey line is white at 62%), then the support line with the wrack line definition.
   - **Right:** the floating white live panel ("Read a watcher, live."), a `<section>` labelled by its `h2` (not a
     `<form>`: there is nothing to submit, and an inline `onsubmit` would need `'unsafe-inline'` in the CSP).
   - **The scene:** receipt pins over the beads, and Pip running to the newest bead.
   - **Bento row under the card:** "One stack, three uses." with a pill, a white card with the live
     healthy count and its note, and light tiles for Release, Freeze and Net with dark round arrow buttons (light
     because the scene is the frame's one dark surface, decision A1).
2. **The problem** (`#problem`): "Cross-chain needs a bot. Bots die quietly." Three cards: a bot you have to run, a key on
   a server, and it fails without a sound. The third is the dark card, with Pip asleep.
3. **How it works** (`#how`): "It happens there. Here, it responds." A Release / Freeze / Net tab switch above three
   stages (There → Reactive Network, the dark card → Here). Each stage shows its chain mark, the real contract and the
   event names. A pulse travels the solid leg, then the dashed leg, and the receipt bead lights. It loops only while in
   view.
4. **Three uses** (`#uses`): Release, Freeze (dark), Net, each with an illustration, a real number and its runs.
5. **The failure nobody sees:** the Run E pinned story, told as `docs/EVIDENCE.md` records it: deployed with 0 REACT,
   event 1 delivered and then 0.0188 REACT owed, event 2 lost and never replayed, a 1 REACT top-up restoring new events
   only. The stage SVG is `storyStage()` in `art.js` and the timeline is `storyTimeline()` in `shared.js`. Captions on
   the left with a five-step rail under them; the stage is centred on the right (L5).
6. **The board** (`#board`): "Four watchers. Read right now." Four live stations plus the dark summary, whose Overall is the worst station. A visually
   hidden `role="status"` paragraph (`#board-live`) announces status changes (see `components.md`, "Board status
   announcer").
7. **Why it's different** (`#why`): "Nothing to run. Nothing to trust blindly." One dark feature card spanning two
   rows, six light ones ("No key on any server", not "no keys": users, guardians and owners hold keys, L4), then an honest comparison table: your own keeper bot vs Wrackline, including what Wrackline
   can't do.
8. **Evidence** (`#evidence`): the eight-run carousel (runs 1, 2, D, E, F, G, H, I), all light cards.
9. **For builders** (`#builders`): six tool cards (SDK, HTTP API, MCP, agent skill, Guardable, deploy.sh), each with an
   honest status pill ("GitHub", "Self-host", "stdio"), then the SDK / MCP / API code tabs. The links
   go to the `devtools-webapp` branch, where 39 tools (plus an opt-in send), 42 routes, `monitorAll` and `deploy.sh` exist; they move to
   `main` when PR #2 merges (decision A4). Guardable links to `main`, where it is identical.
10. **What it doesn't do** (`#limits`): all nine limits from `packages/sdk/src/limits.ts`.
11. **Questions** (`#faq`): seven answers in an accordion. It opens with the nav's timings: 400 ms `power3.out` height,
    items 80 ms later; closes in 140 ms linear. Closed answers are `hidden`.
12. **Close** ("Open the app", "Read the guide", "Read the code"), then the **footer** (`footer()` in `shared.js`, put in place of `#site-foot` by `landing.js`; see
    `components.md`, "Footer"). Its Board link is the in-page `#board`, and its base row says the browser reads Lasna and
    Base Sepolia directly from their public RPCs.

The nav's **Docs** item, the Developers menu's Docs item and the phone menu link to the docs site, `../docs/index.html`
(decision A29). Every primary call to action on the landing ("Open the app": the nav pill, the live panel's button, the
close) goes to `../app/index.html#/home` (L6). The board stays one scroll away through the menus and the footer's Board
link. No visible text says "moodboard" or "not independently audited" (L3); the Security page in the docs holds what the
review covered.

The hero frame also carries a **Runs on** strip: the three chain marks, plus a note that the live origins are the
operator's own code.

**Why the headline is top-left, not bottom-left as in the reference:** the receipts lie along the bottom of the scene,
and text there would cover them. "The sky holds the promise, the beach holds the proof."

## The footer, on every page

The landing page, the moodboard and all docs pages end with the same footer, `footer({ base, landing, note })` in
`shared.js` (anatomy in `components.md`, "Footer"; decisions A32–A40). `base` is the path to `docs/moodboard/`, so its
links are relative everywhere. It links the docs pages relatively, the landing's `#board`, GitHub (`AUDIT.md` on
`devtools-webapp`), the three chains' sites, and `app/index.html` for "Open the app" (a 404 until the app is published).
Checks: every footer target resolves (except that one), and the tide drift is off under Calm water and reduced motion.

## Docs pages (`docs/moodboard/docs/`)

A separate static site, not part of the landing page (decision P3). Built by `node docs/moodboard/docs/build.mjs`, which
writes the HTML next to itself; the output is checked in, because githack serves files as-is (A19).

- **Sources.** Authored pages are Markdown in `docs/moodboard/docs/content/` (front matter: `title`, `description`,
  `kicker`, optional `h1`, `nav`, `sources`). Generated pages come from the `devtools-webapp` branch at the commit pinned
  in `SOURCE` at the top of `build.mjs`, read with `git show` (run `git fetch origin devtools-webapp` first): Deployments
  (`deployments.ts`), SDK API (the TSDoc in `packages/sdk/src`, one page per module group), MCP tools (`tools.ts` plus the
  OpenAPI inputs), API routes (`openapi.json`), Errors, the contract ABI tables (`abis.ts`), the raw `evidence.sh`
  outputs and the SDK changelog. Counts (`{{mcp.total}}` and the like) and the limits list are derived from the code,
  never typed. Each generated page names its source files and the commit.
- **Markdown extensions** (documented at the top of `build.mjs`): `page:` links (the build fails on a missing page or
  anchor), `src:` links (on GitHub at `SOURCE_BASE`; the build fails if the file isn't in the commit), `tx:`/`addr:`
  explorer links (explorer URLs read from `shared.js`), `[[chain:x]]`, `[[status:x]]`, and the blocks `:::note`,
  `:::warning`, `:::critical`, `:::tabs` (`@tab` lines), `:::steps`, `:::cards`, `:::dark`, `:::search`. Raw HTML in
  Markdown is escaped.
- **Outputs.** `<section>/<page>.html`, a Markdown twin `<page>.md` for each, `search-index.json`, `llms.txt`
  (llmstxt.org format: H1, blockquote, sections of links to the twins) and `llms-full.txt` (every page). The build is
  deterministic and removes only stale `.html`/`.md` files under the docs folder.
- **Anatomy, top to bottom.** Skip link; the landing's nav (`dropNav()`, decision A21) with a search pill; a three-column
  shell: the sidebar (`nav[aria-label=Docs]`, grouped, sticky, a disclosure under 900 px), the article in a `--surface`
  container (breadcrumb, two-tone `h1` with the section as the grey line, lead, content, "Edit this page on GitHub" or the
  generated-from line, "View as Markdown", prev/next cards), and "On this page" (h2 and h3, sticky, the current section
  marked `aria-current`; inline as a `<details>` under 1200 px). Then the site footer (`footer()` from `shared.js`,
  written in at build time, so it works without JavaScript; its base row names the source commit and `llms.txt`), Calm
  water, the search dialog.
- **Search.** `docs.js` fetches `search-index.json` on first open. `/`, Cmd+K or Ctrl+K opens a modal `<dialog>`; the
  input is a combobox over a `listbox`, every query word must match, title and heading matches rank first.
- **CSP.** `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self';
  connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'`. No `'unsafe-inline'`:
  nothing in the docs has a `style=""` attribute (A22). Scripts: vendored GSAP (for the nav) and `docs.js`. No Lenis (A24).
- **Links are relative**, so the site works from any `rawcdn.githack.com/<commit>/docs/moodboard/docs/` URL.
- **Checks before reporting docs work as done:** the build runs clean and twice gives no diff; `check-tokens.mjs` passes;
  every page at 1440 and 390 px has no console or page errors, no CSP violations, no horizontal overflow at 390, axe 0;
  every internal link and anchor resolves; search finds a function name and an error name; the nav works by click and
  keyboard; every address on Deployments equals `deployments.ts`, and every transaction on the Evidence pages appears in
  `docs/EVIDENCE.md`.

## Hero scene spec (`landing/scene.js`)

- **Look:** a moonlit night beach, greyscale on purpose. The only colour is the receipt beads, in their use colours.
- **Geometry:** one analytic function, shared by the GLSL and JavaScript, so the beads, pins and Pip sit exactly on the
  sand.
  - Shoreline: `z = a + b·x`, with `SHORE = { a: −0.9, b: −0.32 }`, so the beach reaches further out on the right.
  - Sand height: `sandY(x, z)`.
  - Wrack line: `wrackZ(x)`, 1.25 up the beach with a gentle wiggle.
- **Sea:**
  - Four directional sines, damped in shallow water.
  - A run-up term moves the shoreline (the swash).
  - Lighting: Fresnel sky reflection, a moon glint path, and fine ripples near the camera.
  - Foam at the edge, plus breaking lines just offshore.
- **Sand:** wet near the water, with moon specular and sky reflection. Grain from fbm noise. The wrack line is a dark,
  clumpy band.
- **Sky:** a zenith-to-horizon gradient, slow fbm clouds, a moon disc with a soft halo, fog to the horizon.
- **Camera:**
  - Position (0.2, 1.35, 6.2), looking at (−0.2, 0.32, −12). FOV 42, or 58 in portrait.
  - Slow drift plus a gentle mouse parallax.
  - The moon sits top-right of the headline, left of the panel.
- **Beads:**
  - Placement: solved so they land at fixed fractions of the frame's width, 7%–67% on desktop (clear of the panel)
    and 10%–90% on mobile.
  - Look: a bright core plus an additive glow. The hovered bead's glow grows.
- **Renderer:** `powerPreference: "default"`, DPR ≤ 1.75 (1 on phones). three.js is the vendored minimal build
  (`vendor/three/three.min.js`, see "Third-party code" below). Where `KHR_parallel_shader_compile` exists, the shaders
  compile with `compileAsync` before the first frame.
- **Loading (audit F-17):** the scene is decoration, so it never competes with first paint or the first live read.
  `landing.js` imports `scene.js`'s renderer only when all of these hold:
  - the page's `load` event has fired, the hero card is on screen (IntersectionObserver), and the browser is idle
    (`requestIdleCallback`, 2 s timeout); `idleAndVisible()` in `shared.js`;
  - `sceneAllowed()` in `shared.js`: no `?scene=0`, no Calm water, no `prefers-reduced-motion: reduce`, no Save-Data, and
    a WebGL constructor exists.

  While it loads, the card shows the static night gradient (no pins, no receipts row); the canvas fades in (`--tide`)
  once the first frame has placed the pins (`.scene-on`). If Calm water or reduced motion switches on while the scene
  runs, it freezes on its last frame; switching back resumes it, or starts loading it if it never loaded.
- **Static hero:** without a WebGL context, with `?scene=0`, under Calm water or reduced motion, or with Save-Data, the
  card gets `.no-webgl` and three.js is never downloaded:
  - the card shows a static night gradient made from tokens (`--ink`, `--dark2`, a `--white` tint);
  - the pins, Pip and the tooltip are removed (`display: none`, so they also leave the tab order);
  - a static receipts row (`.receipts`) shows the same eight runs as small links with their colour dots, bottom-left,
    clear of the panel (under the scene on phones);
  - the text and the live panel work as normal.

  Until the scene places its first frame (`.scene-on`), pins and Pip are hidden, so nothing stacks in a corner while
  three.js loads.

The moodboard hero's water contours (`main.js`) follow the same loading rules, including `?scene=0`; on phones its card
is below the fold, so it loads only when scrolled to.

## Addresses and chain constants (`docs/moodboard/shared.js`)

Every contract address, RPC URL, explorer URL, selector and recorded run hash used by the landing page and the moodboard
lives in section 1 of `shared.js`, and nowhere else. HTML never types an address: it carries `data-addr="<key>"`
(`decision`, `scope`, `wallet`, …, optional `data-head="6"` for the short form's length) and `fillAddresses()` fills it.
After a redeploy, edit `WATCHERS`, `BREAKER_SCOPE` and `SYSTEM` there; the recorded `RUNS` are historical and don't
change. One exception: the RPC origins are repeated in `connect-src` of the landing page's CSP `<meta>`, which can't
read JavaScript; change both together.

## Third-party code (audit F-12)

No page loads code, styles or fonts from a CDN or font host. Everything third-party is in `docs/moodboard/vendor/` at
an exact version, with its licence and sha384 in `vendor/README.md`:
- GSAP 3.15.1 and ScrollTrigger (GSAP Standard "no charge" licence), Lenis 1.3.30 (MIT): the upstream npm files, byte
  for byte.
- three.js 0.187.0 (MIT): an esbuild bundle of only the 16 classes in `vendor/three/entry.js`, 132 KB gzip against
  186 KB for the full library. To use another class, add it to `entry.js` and rebuild with the command in the README.
- Geist and Geist Mono (SIL OFL): Google Fonts' variable latin and latin-ext subsets.
- marked 18.4.0 (MIT): build-time only, for `docs/build.mjs`; no page loads it.

`check-tokens.mjs` skips `vendor/`. To update a library: `npm pack`, copy the file and its licence, update the README's
table, render both pages. Never add a `<script src="https://…">`: the CSP blocks it.

## Font loading (audit F-18)

- `@font-face` for Geist and Geist Mono is at the top of `styles.css`, `font-display: swap`, `unicode-range` per subset.
- Each page preloads only `geist-latin.woff2` (`<link rel="preload" as="font" type="font/woff2" crossorigin>`). Mono and
  latin-ext load on demand.
- `--sans` puts a size-adjusted local face before the system fonts: `"Geist", "Geist Fallback", "Inter", system-ui`.
  `Geist Fallback` is `local("Arial")` (or Liberation Sans, which has Arial's metrics) with `size-adjust: 102.24%`,
  `ascent-override: 98.3%`, `descent-override: 28.86%`, `line-gap-override: 0%`, measured by comparing Geist 400 with
  Liberation Sans 400 over the hero copy at 1000 px in Chromium (canvas `measureText`). Re-measure if the font files
  change. Where Arial is missing (Android, some Linux), text falls through to `system-ui` unadjusted.
- Widths that must not rewrap during the swap use `em`, not `ch` (`ch` is measured in whatever font is showing).
- Script-drawn content reserves its size before it is drawn: `[data-arrow]:empty` is 14×9 px, `.crowd .chains` keeps
  room for its three marks, and the panel's chip row has a one-row `min-height`.
- Measured (headless Chromium, landing at 1440×900): CLS 0.0001 with fonts on time, 0.0002–0.0021 with the font files
  held back 1.5 s (with and without an Arial-metric font installed), against 0.011–0.019 before (0.066 in the audit's run).

## Security headers and CSP (audit F-13)

Each page carries a CSP `<meta>` and `<meta name="referrer" content="no-referrer">`. The landing page's policy:

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self';
connect-src https://lasna-rpc.rnk.dev https://sepolia.base.org; object-src 'none'; base-uri 'none';
form-action 'none'; worker-src 'none'
```

The moodboard's is the same with `connect-src 'none'` (it reads no chain). Rules that keep it working:
- **No inline script.** The Calm water boot line is `docs/moodboard/boot.js`, a blocking `<script src>` in `<head>`. No
  `on…=""` attributes; listeners go in the modules.
- **Styles:** `'unsafe-inline'` stays in `style-src` because the markup and the templates carry `style=""` attributes.
  Script-set styles (`el.style`, GSAP) go through the CSSOM and need no exception. Removing the attributes would let the
  policy drop it.
- **Images:** `data:` is only for the inline SVG favicon. Chain marks are same-origin files.
- **A new RPC or origin** means a new `connect-src` entry, in the same change.

The review links on `rawcdn.githack.com` can't send headers, and that origin is shared with every repo it serves, so
`'self'` and `localStorage` are shared too. A public deployment (GitHub Pages behind a CDN, Netlify, Cloudflare Pages)
should send these as HTTP headers:

| Header | Value |
|---|---|
| `Content-Security-Policy` | the policy above, plus `frame-ancestors 'none'; upgrade-insecure-requests` (neither works in a `<meta>`) |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cache-Control` for `vendor/**` | `public, max-age=31536000, immutable` (rename a file when its version changes) |

## Moodboard (`docs/moodboard/index.html`, draft v2)

Sections 00–13: hero, what changed, core, brand, Pip, system (colour), type, icons and status, components, motion, story,
words, deck, social, and "Your call" (decisions D1–D12), then the site footer itself (`main.js` mounts it; decision A40). The hero's "4/5" is a labelled snapshot of the live board; the
components board is labelled demo data and stages one failed read, so it says 3/5. Draft v1 (chart-paper style) stays at
`docs/moodboard/v1/` for comparison; it is archived and exempt from the token check.

## The app (`apps/web`)

Published at `docs/moodboard/app/` (copied from `apps/web/dist`, source maps removed). It uses the tokens and the theme
system (V4) with its own shell: a collapsible sidebar (toggle at the top), a top bar with the theme toggle and the
RainbowKit wallet widget, and no footer (P7). Built from `app-plan.md` (P9):

- **Home** (`#/home`): the Get set up checklist, which ticks itself from chain reads and mints tUSD in one click; the
  three use cards; the live network (metrics, chart, watchers).
- **Payouts**: Create a payout (`#/payouts/new`: when it pays, who and how much, review; then the payout's live
  timeline and Make it happen) and My payouts (`#/payouts`: every payout's story or commitment card, one action each,
  search by id). Old `#/release/*` routes redirect here.
- **Freeze** (`#/freeze`): the playground breaker's story and actions first, then the live breakers.
- **Net** (`#/net`): add a debt you owe, close the round, then the ledger, engine and epochs.
- **Guide** (`#/guide`): six end-to-end tracks (set up, a bill payout, a job payout, freeze, net, check it) whose
  steps tick themselves from chain reads where they can (P13). Home links to it first ("New here? Follow the guide").
- **Proofs** (`#/evidence`) and **Help** (`#/help`: the words, who holds the keys, the limits).
- The sidebar's **Website** link goes back to the landing page (`../landing/index.html`, P12); Docs opens the docs.

Every write keeps the safety flow: simulate, review in plain words, sign in your own wallet, read the receipt back.
