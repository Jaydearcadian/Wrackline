> Internal review report, 2026-12-04. Consolidated status: [../AUDIT.md](../AUDIT.md). Paths under `.tools/` refer to the reviewer's local scratch workspace and are not in the repository.

# Wrackline frontend audit: landing prototype, moodboard v2, design-system skill

Reviewed on branch `design-moodboard` (HEAD `d1074a9`) in `wrackline`. I checked claims against
`docs/EVIDENCE.md`, against `src/**/*.sol` and `packages/*` on `devtools-webapp` (`wt-dev`, HEAD `02b93ee`),
and against `origin/main` (`a78dba9`), which is the branch the page links to. No source files were modified.

## How the audit was done

- **Static review:** `docs/moodboard/landing/{index.html,landing.css,landing.js,scene.js}`, `docs/moodboard/{index.html,main.js,styles.css,art.js}`,
  and the skill at `.kiro/skills/wrackline-design-system/**`. `v1/` got only a light check (it shares the three.js loader and CDN pattern).
- **Headless Chromium** (playwright-core, SwiftShader WebGL, axe-core 4.14). Scripts are in `.tools/audit/fe-scratch/`:
  - `audit.mjs` modes: `axe`, `headings`, `contrast`, `keys`, `rm`, `scene`, `perf`, `rpc`, `leak`;
  - `hoverclick.mjs` (nav hover-then-click);
  - `idle.mjs` (idle main-thread attribution);
  - `ts.mjs` (block timestamps of the cited transactions).

  Raw results are in `fe-scratch/out/*.json`, with screenshots `hero-webgl.png` and `hero-fallback.png`. Every server was started and closed inside its script.
- **On-chain checks:** I fetched receipts and block timestamps for 11 cited transactions from public RPCs. All have status 1.
- **Caveat:** the performance numbers come from headless Chromium on a CPU with SwiftShader standing in for a GPU. WebGL costs are indicative only. Transfer sizes for local files are uncompressed, because my test server doesn't gzip.

## Summary

| Area | Result | Worst |
|---|---|---|
| Accessibility (WCAG 2.2 AA) | No console errors and no horizontal overflow. axe on the landing (desktop and mobile) reports 4–5 rule violations: contrast, tooltip name, heading order, empty `th`, and a scrollable `pre` that isn't focusable. Keyboard gaps exist in the nav drop-down and tabs. Hold-to-confirm loses its hold under reduced motion. | Medium |
| Security / privacy | No XSS path found. RPC values are coerced through `BigInt`, which I verified with a hostile RPC reply. No CDN resource has SRI. The githack origin is shared with every other repo. A meta CSP is feasible after small changes. | Medium |
| Performance | 423 KB transferred with WebGL (three.js is 153 KB of it) and 270 KB with `?scene=0`. CSS loops cost about 19% of the main thread at idle. One long task of about 400 ms at scene start. CLS 0.066. | Medium |
| Claims and honesty | Hashes, run IDs, event and contract names, "<15 s", "240 owed, 40 moved", "8 receipts", "30 tools" and "33 routes" all match the evidence or the `devtools-webapp` code. But the links go to `main`, where 17 tools, 19 routes and no `deploy.sh` exist. The board's "Overall" pill shows OK even when every watcher is unreadable. The Run E story overstates what happened. | **High** |
| Design-system conformance | `check-tokens.mjs` passes (35 tokens in sync), but it only compares `:root`. There are 33 colour literals in `landing.css` and inline SVG hex in the HTML and JS. The page breaks "one dark card per view" and "unknown never healthy" (the Overall pill). Pip appears asleep next to Critical. | High (via F-01) |
| Skill accuracy | Frontmatter is valid: the name matches the folder and the description is 697 characters (limit 1024). Paths and timings are mostly right. The fallback spec is wrong. Most new landing components are missing from `components.md`. Some rules contradict each other or the code. | Medium |
| Code quality | No leaks over 65 s: 1 poll interval, stable heap and card count. There is dead code, and a lot of logic is duplicated between `landing.js` and `main.js`. RPC result mapping is positional. One mis-scoped selector makes the Uses animations play off screen. | Medium |

Severity counts: High 2 (F-01, F-02), Medium 12, Low 19, Info 2 (F-14, F-35).

## Claims checked

| Claim (where) | Source | Verdict |
|---|---|---|
| "8 receipts on the line", "Eight runs", "All eight runs" (landing `index.html:93`, `:34`, `:313`) | EVIDENCE has runs 1, 2, D, E, F, G, H, I | Correct |
| Run hashes in pins, carousel legs and tooltips (`landing.js:16-49`) | EVIDENCE tables | All 22 hashes match. I checked 11 on-chain, all status 1 |
| "<15 s", "Under 15 seconds" (nav, tile, Uses card, Run G; moodboard hero, slide, post) | EVIDENCE: "within the first 15-second poll". Block timestamps: Run G trip at 22:38:00, frozen at 22:38:02 UTC; Run H 04:01:24 → 04:01:26; Run 1 19:40:24 → 19:40:26 | Correct and conservative. The blocks are about 2 s apart |
| "240 owed, 40 moved", "40/240", A→B 20 and A→C 20, ring 100/80/60 | EVIDENCE Run I | Correct |
| `EpochCleared(0, 3, 2)` | `ClearingEngine.sol:26`, EVIDENCE Run I | Correct |
| SettlementExecuted, Seen/Requested, Wracklined, BreakerTripped, Withdrawal, FreezeRequested, Frozen, ObligationRegistered, ClearingRequested, Settled, `trip()` | `WracklineWatch.sol:68,71`, `WracklineGate.sol:94`, `GuardianController.sol:33,55`, `MetricEmitter.sol:8`, `BreakerWatch.sol:35`, `DetectionWatch.sol:53`, `BreakerReceiver.sol:54`, `ObligationLedger.sol:28,31`, `SettlementVault.sol:39`. SettlementExecuted is the settlement origin's event (EVIDENCE) | Correct |
| "checks the origin and the minimum amount", "came from the proxy and the right watch", "recorded shortfall, not a revert" | `WracklineWatch.sol:178`, `WracklineGate.sol:248` (modifiers), `SettlementVault.sol:15,100-102` | Correct |
| "30 read and prepare tools. The send tool stays hidden unless you enable it" / "30 tools" | `devtools-webapp` `packages/mcp/src/tools.ts`: 31 tools, of which `wrackline_send_signed_transaction` is gated by `WRACKLINE_ENABLE_WRITE` (`server.ts:24`). **`main`: 17 tools** | True on `devtools-webapp` only. The link goes to `main` (F-02) |
| "33 routes with an OpenAPI spec" | `devtools-webapp` `openapi.json`: 33 operations (31 tool routes plus `/healthz` and `/v1/limits`). **`main`: 19** | Same as above |
| SDK, MCP and API snippets: `monitorAll`, `breaker.prepareTrip(controller, scope, reason)`, `DEPLOYMENTS.breaker.*`, `wrackline_monitor`, `breaker_*`, `clearing_preview`, port 8787 on loopback, `.result.overall`, `POST /v1/breaker/prepare/trip {reason}` | `breaker.ts:212`, `deployments.ts:44,47`, `monitor.ts:58`, `cli.ts:5,7`, `tools.ts:32,186,231` on `devtools-webapp` | Correct on `devtools-webapp`. None of it exists on `main` |
| `deploy.sh` card and FAQ link `blob/main/script/deploy.sh` | Not on `main`; present on `devtools-webapp` | **404** (F-02) |
| "Every surface of the product carries these" (limits, `index.html:346`) | `limits.ts` has 8 limits | The page shows 6 (F-04) |
| "about 0.02 REACT per event" | `limits.ts`: rounded up from 0.0188; observed 0.0154–0.0188 | Correct |
| Run E story: "Its fuel runs out", "Every later event was lost", "top up 0.5 REACT" | EVIDENCE Run E: deployed with 0 REACT; event 2 lost; event 3 delivered after a 1 REACT deposit | Overstated (F-03) |
| "Recorded on testnet, 3–4 Dec 2026" | Blocks run from 2026-12-03 19:40 UTC to 2026-12-04 04:09 UTC | Correct. EVIDENCE.md's own "produced on 2026-12-03" is wrong (F-33) |
| "A freeze that isn't seen shows as 'not seen yet'" (FAQ, `index.html:368`) | Not found in `apps/web/src` | Describes behaviour that isn't built (F-31) |
| Moodboard "runs A–I" (`index.html:420`) | No runs A–C exist | Stale (F-32) |
| Moodboard hero "4/5 healthy, 1 latched" (`index.html:67`) | The live read today gives 4/5 with detection latched. The board on the same page computes 3/5 | Matches the chains, but contradicts its own board (F-32) |
| Moodboard swatch "ink #141414: 16.6:1" (`index.html:184`) | Computed ink on dark 1.08:1, on-dark text on dark 15.2:1, ink on card 17.8:1 | None of these is 16.6 (F-32) |

## Findings

### F-01 · High · `landing/landing.js:347-349`, `:365`: the board's Overall pill and freshness line show healthy when reads fail
- **Issue:** The summary card renders `statusPill("ok", "Read hh:mm")` whenever `anyRead` is true. `anyRead` is true if *any* single call on *either* chain returned a value. `#p-read` then says "Read … from Lasna and Base Sepolia" in the same case.
- **Verified:**
  - With Lasna blocked, the result is 0/5, all five cards Unverified, the Overall pill a green OK circle reading "Read 01:02:20 PM", and the text "Read … from Lasna and Base Sepolia".
  - With live data, the result is 4/5 with one Warning, and Overall still shows OK. The SDK's `monitorAll` would return `warning` (`monitor.ts:117`).
- **Impact:** This breaks skill rule 4 ("Unknown is never healthy") on the one live surface, and it misstates what was read. It is the most visible honesty defect on the page.
- **Fix:**
  - Set `overall` to the worst status over `d.watchers`, using `RANK`, as in `monitor.ts:117`. Render `statusPill(overall, …)` and put the read time in separate muted text.
  - Track `lasnaOk = L.some(x => x !== null)` and `baseOk = B.some(...)` separately. Name only the chains that answered, for example "Read 13:02 from Base Sepolia. Lasna didn't answer."
  - Pick the Pip pose from `overall`.

### F-02 · High · `landing/index.html:52-56`, `:331-336`, `:373`; `landing.js:440-456`: developer links point to `main`, where the claims are false
- **Issue:** The tool cards and nav links go to `github.com/Jaydearcadian/Wrackline/{blob,tree}/main/...`. On `origin/main`:
  - the MCP server has **17** tools, all `wrackline_*`;
  - the OpenAPI spec has **19** operations;
  - the SDK has no `monitorAll`, `breaker` or `clearing`, and the API has no `/v1/monitor`;
  - `script/deploy.sh` doesn't exist (404).

  "30 tools", "33 routes", the SDK, MCP and API snippets and the deploy card are all true only on the unmerged `devtools-webapp` branch.
- **Impact:** A judge who clicks through finds numbers and functions that don't match the page.
- **Fix:** Merge `devtools-webapp` into `main` before publishing. Otherwise pin every link to commit `02b93ee` (`/blob/02b93ee/...`). Add a check that derives the counts from `tools.ts` and `openapi.json` at publish time.

### F-03 · Medium · `landing/index.html:242`, `:244`, `:267`; story timeline `landing.js:406-417`; moodboard `index.html:381`, `:383`, `:407`: the Run E story overstates the evidence
- **Issue:** The section is introduced as "Run E, as it happened". But:
  - "Its fuel runs out", with a fuel tube draining from full: the watch was **deployed with 0 REACT**, so it never had fuel.
  - "Every later event was lost": **one** event (event 2) was lost, and event 3 was delivered after funding.
  - The card text says "top up 0.5 REACT", but the recorded deposit was 1 REACT.
- **Impact:** Small but real overstatement on the page's emotional centrepiece, in a product whose brand is "never claim more than was observed".
- **Fix:**
  - Caption 2: "It was deployed with no REACT. Nothing says so."
  - Caption 4: "The next event was lost. No error, no alert, and it was never replayed."
  - Start the tube empty or at a thin sliver.
  - Use "top up 1 REACT", or label the card as an example.

### F-04 · Medium · `landing/index.html:346-356`: the limits section claims completeness but shows 6 of 8
- **Issue:** `packages/sdk/src/limits.ts` defines 8 limits. The page and `brand.md` omit `commit-before-event` and `payout-not-origin-amount`, while saying "Every surface of the product carries these".
- **Fix:** Add both cards ("Commit before the event"; "The payout is the committed amount, not the origin's amount"), or soften the sentence. Update `brand.md`.

### F-05 · Medium · `landing/landing.js:139-143`: hover-then-click closes the drop-down
- **Issue:** Hover intent opens the menu after 80 ms. A click while it is open or opening calls `request(null)`.
- **Verified** (`hoverclick.mjs`): hovering for 150, 300 or 600 ms and then clicking leaves the menu closed. Only a click within about 40 ms keeps it open.
- **Impact:** Many mouse users click menu triggers by habit, and the menu flashes and closes for them.
- **Fix:** Store `openedBy = "hover"` and its time. Ignore a click that lands within about 700 ms of a hover open, or make clicks on a hover-opened trigger "pin" the menu. Line 143's double ternary also reduces to `M.open === id ? null : id`.

### F-06 · Medium · `landing/landing.js:144-146`, DOM order `index.html:30-80`: keyboard users can't Tab into an open menu
- **Issue:** Enter or Space opens the panel, but Tab moves to the next trigger ("Developers"). This is verified. The panels sit after the CTA in the DOM, so a keyboard user has to Tab past Evidence, GitHub and the CTA to reach them. Only ArrowDown (undocumented) focuses the first item. This is a WCAG 2.4.3 focus-order problem.
- **Fix:** When a menu opens by keyboard (Enter, Space or ArrowDown), focus its first `.mi`. Make Tab from the last item close the menu and continue to the next trigger. Support Up and Down arrows, Home and End inside the panel.

### F-07 · Medium · `landing/landing.css:30`, `:88`, `:110`: weak or removed focus indicators
- **Issue:**
  - `.mi:focus-visible { outline:none; background: rgba(255,255,255,.07) }` gives a 7% tint on `#1C1C1C`, roughly 1.2:1 against the surroundings. That is not a usable indicator (WCAG 2.4.7).
  - `.sel select { outline:none }` relies on a 1 px border darkening plus a 7%-alpha ring.
  - `.pin:focus-visible { outline:none }` is acceptable, because the bubble inverts to dark.
- **Fix:** For `.mi:focus-visible`, use `outline: 2px solid var(--on-dark); outline-offset: -2px`. For the select, use `.sel:has(select:focus-visible) { outline: 2px solid var(--blue); outline-offset: 2px }`.

### F-08 · Medium · contrast (WCAG 1.4.3)
Computed in the browser, and partly confirmed by axe:

| Element | Ratio | Needed | Where |
|---|---|---|---|
| `--ink3` #8A8A8A at 11–12 px on white: panel labels "Watcher", "Lives on", "Fuel"; "REACT" and "debt"; the "/5" unit | 3.45:1 | 4.5:1 | `landing.css:104,119`; `styles.css .num small` |
| Teal #12C2CF "40/240" big numbers on a light card | 2.1:1 | Fails even the 3:1 large-text threshold | `landing/index.html:227`; moodboard `.pop-demo`, slide and post |
| `.np-feat pre .c` code comments, 12 px | 3.14:1 | 4.5:1 | `landing.css:47` |
| Moodboard `.was` strikethrough, `.scale .k`, `<s>` | 3.33:1 | 4.5:1 | `styles.css` |

These pass:
- the grey headline line `.h2 .g`, 3.14:1 at 36–84 px (large text);
- hero white at 62% opacity, ≥4.3:1 even on the lightest fallback stop. In the WebGL frame the headline sits on dark sky, and the moon is clear of the text;
- hero body copy at 78% white, ≥5.7:1;
- the `-ink` pop variants, 4.6–5.4:1.

**Fix:** Small labels use `--ink2`. Big numbers on light use `--teal-ink` (4.9:1). Vivid teal stays on dark surfaces, where it is fine.

### F-09 · Medium · `landing/landing.js:225`, `:233` (no matching CSS): the no-WebGL fallback is visually broken
- **Issue:** With `?scene=0`, or wherever WebGL fails, `placeOverlays` never runs. All 8 pins and the running Pip stack at the card's top-left corner and stay focusable (screenshot `out/hero-fallback.png`). No `.no-webgl` rule exists, so `pages.md`'s "the text and panel still work" is only half true.
- **Fix:**
  - Add `.hero-card.no-webgl .pins, .hero-card.no-webgl .hero-pip { display:none }`, and put the 8 receipts in a static row or link list.
  - Or lay the pins along a CSS line at the `FRACS()` positions.

### F-10 · Medium · moodboard `main.js:273-284`: hold-to-confirm doesn't hold under reduced motion or without GSAP
- **Issue:** When `calm` is set or GSAP is missing, `startHold` calls `playFreeze()` immediately. A 300 ms tap trips the breaker when `reducedMotion: "reduce"` is on (verified). The skill says to use hold-to-confirm "for every irreversible action", so this pattern will be copied into the app.
- **Fix:** Time the hold with `performance.now()` and `setTimeout(1200)`, independent of animation. Under Calm water, show a static "Hold… 1 s" text or a stepped bar. Keep cancel-on-release.

### F-11 · Medium · `styles.css:98-104`, `:219-232`; `landing.css:271-272`: always-running CSS loops use about 19% of the main thread at idle
- **Measured** (`idle.mjs`, landing with `?scene=0`, page idle at the top):
  - 965 ms of main-thread task time per 5 s, with 300 style and layout passes (60 per second);
  - the same while scrolled to the FAQ;
  - 76 ms per 5 s with `animation-play-state: paused`, and 60 ms under Calm water.
- **Cause:** 38 infinite animations on SVG children, including Pip `breathe` and `z`, status `glow` and `blink`, `.p-beat` and `.p-warn`, plus a `drop-shadow` filter on every `.sdot`. They run off screen too.
- **Fix:**
  - Pause loops outside the viewport: an IntersectionObserver toggles `.in-view`, and the CSS is `:not(.in-view) * { animation-play-state: paused }`.
  - Drop the `filter: drop-shadow` on the dots in favour of a static glow circle.
  - Budget: ≤5% main thread when idle.

### F-12 · Medium · `landing/index.html:12`, `:390-392`; `scene.js:57`; moodboard `index.html:12`, `:510-512`, `main.js:95`; `v1`: third-party code without Subresource Integrity
- **Issue:** GSAP, ScrollTrigger, Lenis (JS and CSS) and three.js all load from jsDelivr with no `integrity`. three.js comes through `+esm`, a jsDelivr-generated bundle that can't be reliably pinned with SRI. A compromised or mis-served CDN response runs with full page privileges.
- **Fix:** Preferred is to vendor exact files into `docs/moodboard/vendor/`, which also removes a third party from the trust chain. Otherwise:
  - add `integrity="sha384-…" crossorigin="anonymous"` to the four static tags;
  - import `three@0.187.0/build/three.module.min.js` through an import map with an `integrity` entry (supported in Chromium 127+ and recent Safari and Firefox).

### F-13 · Low · hosting and CSP
- **Hosting:** `rawcdn.githack.com` can't send headers. It is also **one origin for every GitHub repo it serves**, so `localStorage` (`wl-calm`) and a CSP `'self'` are shared with any other githack file. That's acceptable for review links, but use GitHub Pages or similar for anything public.
- **CSP:** a meta CSP is feasible once these are removed:
  - the inline head script (`landing/index.html:15`; needs a hash or a move to a file);
  - the inline `onsubmit="return false"` (`:98`; make the panel a `<section>`);
  - about 150 `style=""` attributes in markup and in `innerHTML` templates, or else keep `style-src 'unsafe-inline'`.

  Suggested policy:

  `default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'sha256-<head script>'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src https://lasna-rpc.rnk.dev https://sepolia.base.org; base-uri 'none'; form-action 'none'; object-src 'none'`

  Note that `frame-ancestors` doesn't work in a meta tag.

### F-14 · Info · `landing.js:240-262`, `:342-372`, `:420`: no attacker-controlled HTML reaches `innerHTML` today
- **Checked:** Every `innerHTML` source is a constant (`RUNS`, `WATCHERS`, `SNIP`, `ILL`, `art.js`) or a number derived from an RPC value through `BigInt()`.
- **Verified:** A hostile RPC reply with `result: "<img src=x onerror=…>"` made `BigInt` throw. `batch()` caught it, everything fell to Unverified, and nothing executed.
- `?scene` is only compared with `"0"`, and `wl-calm` only with `"1"`. All `target="_blank"` links carry `rel="noreferrer"`.
- **Hardening:** Build the board and panel text with `textContent`, so a future field such as an RPC error message can't become an injection.

### F-15 · Low · `landing/index.html:15`, `landing.js:56`, `main.js:16`: unguarded `localStorage`
- **Issue:** Where storage throws (storage blocked, some sandboxed or embedded contexts), the Calm water click handler throws and the toggle does nothing.
- **Fix:** Wrap the reads and writes in `try/catch`, and fall back to an in-memory toggle without a reload.

### F-16 · Low · `landing.js:377`: privacy and background polling
- **Issue:** Visitors' IPs reach Google Fonts, jsDelivr, githack and two RPC operators. The RPC reads repeat every 30 s indefinitely, including in hidden tabs. I counted 6 fetches in 65 s.
- **Fix:**
  - Add a line in the footer ("Your browser reads Lasna and Base Sepolia directly from public RPCs").
  - Skip the poll when `document.hidden`, and re-poll on `visibilitychange`.
  - Consider self-hosting Geist.

### F-17 · Medium · `scene.js:57`, `:59`, `:79`, `:101`: three.js weight and WebGL cost
- **Measured:**
  - three.js `+esm` is 153 KB compressed, about 36% of the 423 KB first load. Desktop and mobile both load it.
  - Scene start produced a 406 ms long task (shader compile and first frames, on SwiftShader).
  - The geometry is 109k vertices of sand (420×260) plus 108k of sea (360×300).
  - Shaders call 5-octave `fbm` several times per fragment, including inside `sky()` for reflections.
  - `powerPreference: "high-performance"` wakes discrete GPUs on laptops.
- **Fix and budgets:**
  - Import three only after first paint and idle, and only when `#beach` is visible and `navigator.hardwareConcurrency`, memory and `saveData` permit.
  - Tree-shake by bundling the 8 classes used, or move to raw WebGL or OGL (about 10 KB).
  - Reduce segments to about 160×100; use DPR 1 on phones; cap at 30 fps; use `powerPreference: "default"`.
  - Budgets: landing JS before the scene ≤ 120 KB gzip; total first load ≤ 300 KB; no long task over 200 ms after FCP; LCP ≤ 2.5 s on a mid-range phone over 4G.

### F-18 · Low · `landing/index.html:12`: layout shift on font swap
- **Measured:** CLS 0.066, from one shift at about 150–250 ms involving the nav, H1, hero paragraph and panel boxes. This is consistent with `display=swap` from system-ui to Geist. The moodboard measures 0.016.
- **Fix:** `<link rel="preload" as="font" type="font/woff2" crossorigin>` for Geist, plus a `size-adjust`ed fallback `@font-face`, or self-hosted fonts. Budget CLS ≤ 0.05.

### F-19 · Medium · `landing.js:380-394`: Uses-card animations fire on the wrong element
- **Issue:** `onView('[data-use="release"]')` uses `querySelector`, which returns the **How-it-works tab button** (`index.html:168`, earlier in the document), not the card at `#uses`. The Release, Freeze and Net illustrations therefore play when the tab bar reaches 75% of the viewport, one section before the cards are visible. Readers see them already finished.
- **Fix:** Scope the selectors as `#uses [data-use="…"]`, both in `onView` and in the timeline selectors.

### F-20 · Low · tabs: `landing/index.html:167-169`, `:338-340`; `landing.js:463-472`, `:509-518`
- **Issue:**
  - There is no roving `tabindex`, so all three tabs are Tab stops.
  - There is no `aria-controls` or `aria-labelledby`, and no Home or End support.
  - The How-it-works diagram has no `role="tabpanel"`. The builders tablist has no accessible name.
  - `pre#code` is a scrollable region that can't be focused (axe `scrollable-region-focusable`, serious, mobile).
- **Fix:**
  - Set `tabindex="-1"` on unselected tabs and `0` on the selected one, and update them in `set()`.
  - Give tabs ids, and add `aria-controls` / `aria-labelledby`.
  - Give `#how-flow` the attribute `role="tabpanel"`, and `#tabs` an `aria-label="Code examples"`.
  - Give `pre#code` the attribute `tabindex="0"`.

### F-21 · Low · FAQ: `landing.js:548-562`, `landing.css:316`
- **Issue:** The FAQ buttons have no `aria-controls`. Collapsed answers are hidden only by `height:0; overflow:hidden`, so screen readers in browse mode still read every closed answer.
- **Fix:** Give each `.ans` an id and `hidden` when closed. Remove `hidden` before the open tween, and set it after the close tween.

### F-22 · Low · `landing/index.html:90`: empty tooltip role
- **Issue:** `#tip` has `role="tooltip"` and no name while it is empty (axe `aria-tooltip-name`, serious). Pins don't reference it, and their `aria-label` already carries the same text.
- **Fix:** Add `aria-hidden="true"` to `#tip`. Pins that are off-frame (`opacity:0`) should also get `tabindex="-1"`.

### F-23 · Low · redundant or noisy accessible names
- **Chain marks** get `alt` text even where the chain name is printed next to them: the Runs on strip (`index.html:136-138`), How stage 2 (`:179`) and the panel's "Lives on" (`:104`). Screen readers announce "Base Sepolia Base Sepolia".
- **Board Pips** announce "Pip, ok" and similar as images (`landing.js:358`), repeating the status pill.
- **Fix:** Use `chainLogo(key, n, { label: false })` wherever the name is adjacent. Add `aria-hidden` to decorative Pips.

### F-24 · Low · heading structure and table
- **Headings:** Board cards and carousel slides jump from `h2` to `h4` (axe `heading-order`; `landing.js:356`, `:420`). FAQ questions aren't headings.
- **Table:** The comparison table's first `<th>` is empty (`index.html:301`).
- **Fix:** Use `h3` for those cards, wrap FAQ buttons in `h3`, and use `<td></td>` or a visually hidden "Aspect" header.

### F-25 · Low · live regions
- **Issue:** `#car-count` (`aria-live="polite"`) is rewritten on every scroll frame (`landing.js:428-430`). Board status changes, such as a watcher going critical, are never announced.
- **Fix:** Update the count only when the index changes. Add one polite region that announces status *changes* only.

### F-26 · Low · `styles.css` (fixed nav and Calm water button): focus may be obscured (WCAG 2.4.11)
- **Issue:** Not verified by test. Reverse-tabbing scrolls elements to the top edge, under the 74 px fixed nav.
- **Fix:** `html { scroll-padding-top: 96px; scroll-padding-bottom: 72px }`.

### F-27 · Low · tokens only: colour literals outside tokens
- **Issue:**
  - `landing.css` has 33 colour literals, including `#303030` (`:42`), `#0A0A0A` (`:50`), the hero gradient (`:65`) and `#E6E6E6` (`:213`).
  - `landing.js` `ILL` (`:267-282`) and inline SVGs in `landing/index.html` carry hex values outside `art.js`.
  - `check-tokens.mjs` passes, because it compares only the two `:root` blocks.
- **Fix:** Add tokens for these (`--dark3`, `--scrim`, `--code-fg`). Move SVG art into `art.js`. Extend the checker (see the skill updates below).

### F-28 · Low · "one dark card per view"
- **Issue:** The hero row shows three dark tiles beside the dark scene card. The carousel shows the G and H dark cards side by side. "Why it's different" has a dark feature card, and the board's dark summary card is in view at the same time on tall screens.
- **Fix:** Either make the tiles light, with the illustration as the "pop", or write the exception into the rule.

### F-29 · Low · `landing.js:342`, `:358`; `main.js` stations: Pip beside danger
- **Issue:** A critical board station shows Pip asleep next to the "Critical" pill. Rule 11 says Pip never appears next to critical errors, but the skill's own pose table maps `sleep` to "in debt". The rule and the table contradict each other.
- **Fix:** Decide which one wins, and record the decision in `decisions.md`.

### F-30 · Low · status language misuse
- **Debt box:** The panel's debt box uses the Limits *triangle* icon (`index.html:109`) even when debt is 0, and in this system a triangle means warning. Use a neutral icon.
- **Clearing card:** It shows OK with "? epochs cleared" when that read fails (`landing.js:335`). Treat a failed `epochsCleared` read as Unverified for that card, or omit the number.

### F-31 · Low · smaller copy inaccuracies
- **Release diagram:** It shows Sepolia and the settlement origin only, but says "Recorded as Runs 1 and 2" (`landing.js:483`). Run 2 was a saga-origin `SagaRecovered` on Base Sepolia.
- **Guardable:** "Anything inheriting Guardable refuses withdrawals" (`:490`). It refuses only functions marked `whenNotFrozen` (`Guardable.sol:30-33`).
- **Run H cap:** "the 1,000,000 cap" (`:42`) has no unit. It is 1,000,000 units, which is 1 tUSDC.
- **FAQ "not seen yet":** This state isn't implemented in `apps/web`. Say "will show", or build it.
- **"Prepare a fix: top up":** It links to `#board` (`:262`), where nothing is prepared.
- **SDK import:** `import … from "@wrackline/sdk"` doesn't resolve, because the package isn't on npm (decision P4). Add a comment such as `// from the repo until npm`.

### F-32 · Low · moodboard: stale or inaccurate statements (`docs/moodboard/index.html`)
- **`:420`:** "runs A–I". Should be "runs 1, 2, D–I", or "the eight runs".
- **`:67`:** The hero says "4/5". The board below on the same page computes 3/5 from `main.js:135` stations. Label the hero as a snapshot, or derive it from the stations.
- **`:184`:** "ink #141414: 16.6:1" is wrong (see the claims table).
- **`main.js:164`:** "Read every 30 s from Sepolia, Base Sepolia and Lasna". The real reads are Lasna and Base Sepolia only.
- **Wireframe and motion sections** are out of date. The wireframe still has "hero … dark card with water" and "Live board · Motion". The motion section says "Lenis … landing only" but marks it "On this page".

### F-33 · Low · `docs/EVIDENCE.md:3`: wrong production date
- **Issue:** It says "Everything here was produced on 2026-12-03". Block timestamps put Run H (04:01 UTC) and Run I (04:09 UTC) on **2026-12-04**.
- **Fix:** "2026-12-03 to 2026-12-04 (UTC)".

### F-34 · Low · dead code, duplication, brittle code
- **Dead code** (`landing.js`):
  - `released` and the two `releasedCount` calls (`:296`, `:317`, `:320`) are computed every poll and never used. That is 2 wasted `eth_call`s per poll.
  - `dotHtml` (`:51`) is unused.
  - The ternary `chain === "base" ? "base" : chain` (`:188`) does nothing.
  - The redundant click ternary (`:143`).
  - Unused `el` parameters in `along` and `start` in the How-it-works loop.
  - Elsewhere: `.note-proto` (`landing.css:227`) is unused, and `assets/logos/reactive-on-dark.svg` is never referenced.
- **Duplication between `landing.js` and `main.js`:**
  - `slidingHighlight`, `drawLogo`, the Calm water and Lenis setup;
  - the Run E story timeline (about 25 lines, near-identical);
  - the `inner()` helper, the station card renderer and `RANK`/`POSE`;
  - the 40-line story SVG, duplicated in both HTML files.
  - Move these into a shared `docs/moodboard/shared.js`, which also stops the two copies drifting apart.
- **Brittle code:**
  - RPC results are mapped by position (`L[15]`, `L[16]`, `B[0..3]`, `WATCHERS[3]`, `WATCHERS[4]`). Build the call list as `{ key, call }` objects instead.
  - `$(a.getAttribute("href"))` runs on `<button>`s (`:74`), which means `querySelector(null)`.
  - `window.__nav` is a leftover debug global (`:156`).
  - `calm` is read once, so a change to the OS reduced-motion setting isn't followed.
  - The `landing.css:1-10` header says close is "~180 ms, ease-in-out", but the code is 140 ms linear.

### F-35 · Info · verified OK
- **Errors and layout:** No console or page errors in any run (desktop and mobile, both motion settings, RPC down, hostile RPC). No horizontal overflow at 390 px.
- **Reduced motion:** The story is static, Lenis is off, the scene renders one frame, GSAP is idle, and CSS loops are stopped. The Calm water toggle persists and sets `aria-pressed`.
- **Keyboard:** Escape closes the menu and returns focus. The carousel's arrow buttons and keys work. Focusing a pin shows its tooltip. Moodboard hold-to-trip works with Space and Enter held, and a short press cancels (with motion on).
- **No leaks over 65 s:** 1 poll interval, 6 RPC fetches, 7 ScrollTriggers, heap about 10 MB, the board card count stable.
- **RPC failures:** With both chains down, every card says "Couldn't read this. We won't call it healthy." and the summary says "Couldn't read".
- **Chain marks** are byte-identical to the official files (2.3 KB in total) and always sit on white discs.
- **Contract selectors** in `SEL` match `debt(address)`, `reserves(address)`, `latched()`, `frozen()`, `releasedCount()` and `epochsCleared()`.

## Design-system skill updates needed

The skill is at `.kiro/skills/wrackline-design-system/`. I did not edit it, because the brief says not to modify source files. These are the changes it needs:

1. **`references/pages.md`, "Fallback":** Today a missing WebGL context leaves the pins and Pip stacked top-left. Specify the fallback: hide pins and Pip and show a static receipts row (F-09).
2. **`SKILL.md` rule 1 and `components.md` "Big number":** Vivid pops are only for dots, glows and fills, and for big numbers **on dark**. On light, numbers use the `-ink` variant: teal on light is 2.1:1 (F-08).
3. **`SKILL.md` rule 6 and the checklist:** `--ink3` is for large text only (≥24 px, or ≥18.66 px bold). Name the cases currently breaking this: field labels, units, code comments.
4. **`SKILL.md` rule 7:** Define what "a view" is, and state whether the hero tiles and dark carousel slides are exceptions, or change the landing (F-28).
5. **`SKILL.md` rule 11 vs the Pip pose table in `brand.md`:** `sleep` = "in debt" puts Pip next to Critical on the board. Resolve it and log the decision (F-29).
6. **`components.md` "Board summary":** Overall = the worst status across stations, as in `monitor.ts:117`, never OK because "something was read". Freshness is reported per chain (F-01).
7. **`components.md`, missing components** (add anatomy, states and interaction for each):
   - problem cards (`.prob`, `.p-ill`);
   - the How it works diagram (`.how-bar`, `.stage`, `.conn`, `.conn.dashed`, `.pulse`, `.receipt`, loop-only-in-view);
   - the feature bento (`.feats`, `.f-big`, `.f-ic`, `.lift-d`);
   - the comparison table (`.cmp`);
   - tool cards (`.tools`, `.tool`);
   - the FAQ accordion (`.faq`, `.qa`, `.ans`, timings);
   - the Runs on strip (`.runs-on`, `.ro-chain`, `.ro-note`);
   - the nav drop-down internals (`.nav-panels`, `.np`, `.mi`, `.np-feat`, `.np-foot`, `.nav-dim`, `.burger`);
   - limits cards (`.limits-l`);
   - the hero frame, scrim and tooltip (`.hero-frame`, `.hero-card`, `.hero-scrim`, `.tip`);
   - the Run E pinned story (`.story`, `.story-pin`, `.static`).
8. **`components.md` "Nav" row:** It has two merged descriptions (new and old). Rewrite it once. Add the keyboard contract: Enter, Space or ArrowDown opens and focuses the first item; Tab leaves; Escape returns focus. Add the rule that a click must not close a hover-opened menu (F-05, F-06).
9. **`components.md` corrections:**
   - "Big number counts up on first view" doesn't happen on the landing.
   - The section container's `.reveal` isn't used on the landing.
   - Tabs need a roving tabindex, `aria-controls` and Home/End.
   - The FAQ needs `hidden` on closed answers.
   - The tooltip must be `aria-hidden` when the trigger already carries the text.
   - Chain marks: give the image a name only when no visible name sits next to it.
10. **`components.md` "Hold to confirm":** The 1.2 s hold is required under Calm water and without GSAP too. Time it apart from the animation (F-10).
11. **`references/motion.md`:**
    - "Lenis: landing page only" and "three.js: landing only" are both wrong, since the moodboard uses both. Correct them.
    - Add: infinite CSS loops pause off screen, and no `filter` animations on SVG (F-11).
    - Add landing budgets next to the app budget: JS before the scene ≤120 KB gzip, total ≤300 KB, CLS ≤0.05, no long task over 200 ms after FCP, idle main thread ≤5%, scene DPR 1 on phones (F-11, F-17, F-18).
    - Add: polling pauses while `document.hidden`.
12. **`references/brand.md` limits list:** Use all 8 limits from `packages/sdk/src/limits.ts`, adding commit-before-event and payout-not-origin-amount (F-04).
13. **`SKILL.md` rule 9 ("Real data or nothing"):** Add "Every link goes to the branch or commit where the claim is true. Counts (tools, routes, runs) are derived from code, not typed" (F-02).
14. **`scripts/check-tokens.mjs`:** It only diffs `:root` between `styles.css` and `tokens.css`, so it passes while `landing.css` has 33 colour literals. Extend it to scan `docs/moodboard/**/*.{css,js,html}` for hex, `rgb()` and `rgba()` outside `:root`. Allow `art.js` and `assets/logos/` and fail on the rest. Better still, run it in CI (F-27).
15. **`SKILL.md` workflow:**
    - Step 3 points to `.tools/pw/`, which is environment-specific and not in the repo. Describe it generically, or vendor a small `scripts/render-check.mjs`.
    - Add an axe run and a keyboard pass (drop-down, tabs, FAQ, carousel, pins, select) to the checklist.
    - Add "open the page with `?scene=0` and check the fallback".
16. **`references/decisions.md`:** The ID `V2` is used three times. Give each row a unique ID.
17. **`landing/landing.css:1-10`:** The header comment's close timing (~180 ms ease-in-out) disagrees with `motion.md` and the code (140 ms linear). Point the comment at `motion.md` instead of restating values.
18. **Frontmatter:** Valid as is. `name: wrackline-design-system` matches the folder, the description is 697 characters (≤1024), and `metadata` values are strings. No change needed. Bump `version` to 0.4 when the items above land.

## Not covered

- `docs/moodboard/v1/` got only a light check.
- `apps/web` on `devtools-webapp` was not audited. It was outside the listed scope, apart from checking whether the FAQ's "not seen yet" state exists there.
- Real-GPU performance and real screen readers (NVDA, VoiceOver) were not tested.
- F-26 (focus hidden under the fixed nav) is inferred from the layout, not tested.
