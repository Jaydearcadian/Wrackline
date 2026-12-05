# Components

All of these exist in `docs/moodboard/styles.css`, `art.js`, `shared.js`, `landing/landing.css` and `landing/landing.js`, plus
the docs pieces in `docs/docs.css` and `docs/docs.js` ("Docs" below).
Anything both pages render (station and summary cards, the story, the nav highlight, the logo draw) lives once in
`shared.js`; drawings live in `art.js`. Never copy one of them into a page script. Reuse the
class names. The "interaction" column names the library that owns the motion (see `motion.md`). Timings are the code's.

**Shared rules:**
- **Focus ring:** `:focus-visible` is a 2 px `--blue` outline, 3 px offset, following the element's own radius. On dark
  surfaces (`.nav`, `.card.dark`, `.tabs`) the same ring is `--on-dark`, because blue on `--dark` is under 3:1. Where a
  parent clips overflow (`.nav-panels`, `.qa`), the ring is inset (negative offset). Never `outline: none` without a
  replacement.
- **Names:** decorative art is `aria-hidden`. Pip next to a status pill is `pip(pose, { hidden: true })`. A chain mark
  gets an image name only when no visible chain name sits next to it (`data-decorative` in HTML,
  `chainLogo(key, size, { label: true })` in JS where the name is absent, as on the carousel's legs).
- **Focus is never covered** (WCAG 2.4.11): `html` has `scroll-padding-top: 96px` (the fixed nav) and
  `scroll-padding-bottom: 72px` (the Calm water button), so focus scrolling and anchor jumps keep clear of both. Sections
  get no `scroll-margin` of their own (it would add to the padding), and Lenis uses the same 96 px (`NAV_CLEARANCE`). A
  new fixed element means a new padding value. Checked by tabbing the whole page forwards and backwards at 1440 and
  390 px: no focused element overlaps the nav or the button.
- **Text from a chain is text:** values read over RPC (and anything else from outside) go into the DOM with
  `textContent` or `h()` from `shared.js`, never through `innerHTML`. `art()` turns constant art (pills, Pip, marks) into
  nodes; never pass it data.
- **Live regions:** at most one per job. The board has one (`#board-live`), the carousel has its counter, the moodboard
  has its toast stack. Each says something only when its state changes.
- **Headings:** cards inside a section with an `h2` use `h3` (board stations, carousel slides, FAQ questions, deck and
  social mock-ups).

## Shell

| Component | Anatomy | Interaction |
|---|---|---|
| **Nav** (`.nav-wrap > .nav.drop`) | A floating dark pill, fixed and centred at the top, `--shadow-lg`. `.nav-row`: white logo circle (`.logo`, 44 px), How it works, Use cases ▾, Developers ▾ (`.trig` buttons), Evidence, GitHub icon (`.gh`), white CTA pill (`.cta`, "Open the app", to `app/index.html#/home`; the docs nav has the same pill). On phones: logo, menu button (`.burger`), CTA. Below the row, `.nav-panels` holds one `.np` per menu, part of the same surface. `.nav-dim` dims the page. | Logo: hover turns it −8° and scales 1.04 (CSS); a red ring fills with page scroll (CSS scroll-driven). A highlight pill slides under the hovered or current link (GSAP, ScrollTrigger for the current section). CTA scales to 0.97 on press. Drop-down motion: `motion.md`. The nav's markup and `dropNav()` are shared with the docs (decision A21); the styles are in `styles.css`. |
| **Nav drop-down internals** | `.np-grid` (`.one` or `.two` columns) of `.mi` items: a 40 px disc `.md` with an icon, a title and line `.mt`, an optional number `.mn`. Use cases ends with `.np-foot` ("All eight runs…"). Developers adds `.np-feat`, a white card with a 3-line code sample. The burger opens `#np-all`, one combined list. | **Pointer:** hover opens after 80 ms; a hover-opened menu closes 140 ms after the pointer leaves the nav, or when it moves onto a plain link. **A click never closes a menu that hover opened: it pins it** (it then stays until a second click, Escape, the dim, scrolling or focus leaving the nav). **Keyboard:** Enter, Space or ArrowDown on a trigger opens the menu and focuses its first item. Tab from an open trigger enters the panel; Tab walks the items; Tab past the last item closes the menu and moves to the next nav control; Shift+Tab from the first item returns to the trigger. ArrowUp/ArrowDown/Home/End move within the panel. Escape closes and returns focus to the trigger. `aria-expanded` and `aria-controls` on every trigger. |
| **Section container** (`.box`) | `--surface`, 30 px radius, 56/64 px padding, `--shadow-box`. Two faint vertical guide lines sit 28 px in from each side. | None on the landing. The moodboard's deck and social figures use `.reveal` (CSS scroll-driven, visible by default). |
| **Section head** (`.tag` + `.head-row`) | A red pill label (small uppercase, `--red-ink`), then a two-tone `.h2` on the left and a muted paragraph aligned right. | None. |
| **Theme switch** (`themeButton()` in the nav; the top bar in the app) | A round icon button, "Light theme", with `aria-pressed` true in light. It sets `<html data-theme>` and `localStorage` `wl-theme`. With storage blocked it still switches for the page. | Click or Enter. Dark is the default (V4). |
| **Calm water toggle** (`.calm`) | A pill switch fixed bottom-right. It persists in `localStorage` under `wl-calm`; `boot.js` applies it in `<head>` before first paint. `aria-pressed` shows the toggle's own state. | `calmToggle()` in `shared.js`. Applies at once, without a reload: everything that moves follows `motion.onChange` (`motion.md`, "Followed live"). If storage is blocked, it still applies for the visit. |

## Footer

One footer for the landing page, the moodboard and every docs page: `footer({ base, landing, note })` in `shared.js`
returns the markup as a string, and its styles are the `.ft` block in `styles.css`. The docs build writes it into each
page (`build.mjs` imports `shared.js` in Node, which is why `shared.js` reads browser globals only through `W`); the
landing page and the moodboard put it in place of `<div id="site-foot">` with `mountFooter()`. Never copy the markup
into a page. Decisions A32–A40.

| Part | Anatomy | Tokens and spacing | Behaviour |
|---|---|---|---|
| **Panel** (`footer.ft#site-foot > .ft-panel`) | A dark panel rising out of the light page: 56 px top radius (36 px under 640 px), square bottom, 12 px from the page edges (8 px on phones), up to 1680 px wide. Content is 1240 px wide, centred. | `--dark`, text `--on-dark`; padding 88 px top, `clamp(24px, 4vw, 56px)` sides, **84 px bottom** so the floating Calm water button never covers the chips; 64 px above it (40 px on phones). | Chrome, like the nav: not a card, so it doesn't count against "one dark card per section" (A1), and it holds no dark card. Focus rings inside are `--on-dark`. |
| **Tide lines** (`svg.ft-tide`) | `tideLines()` in `shared.js`: about 29 seeded, gently wavy horizontal paths in a 1440×1200 box, cropped from the top (`xMidYMin slice`), so the build writes the same bytes every run. About one in seven is `.hi`. | Stroke 1 px (`non-scaling-stroke`), `--on-dark` at 7% (`.hi` 13%), masked to fade out towards the bottom. `aria-hidden`. | A 28 s drift of the whole layer (−20 px, +12 px, `--slack`, alternate): a composited transform, nothing repaints. None under Calm water or reduced motion (live); paused off screen (`pauseOffscreen(".ft")`). |
| **Brand** (`.ft-brand`) | Centred: the mark (`mark()`, wave and moon in `--on-dark`, the red bead as the one pop), the name in two tones, the tagline. | Mark `clamp(96px, 10vw, 148px)`. Name `clamp(66px, 14.5vw, 196px)`, Geist 600, tracking −5.5%, line-height .86: "Wrack" `--on-dark2`, "line" `--on-dark`. Tagline italic, `clamp(17px, 1.5vw, 21px)`, `--on-dark2`, 20 px below. The name is a `<p>`, not a heading. | None. |
| **Columns** (`.ft-grid`) | Three areas, bottom-aligned: left `.ft-side` = **Project** (GitHub repo ↗, Docs, Evidence, Audit ↗) and **Built on** (Reactive Network, Base, Ethereum: the official marks from `assets/logos/` on 28 px white discs, each ↗ to the chain's site); centre the buttons; right **Quick links** in two columns (Release, Freeze, Net, Board · SDK, MCP, API, Limits). | 80 px below the brand. Headings `h2.ft-h` 18 px, weight 500, `--on-dark`, 14 px gap. Links 14.5 px `--on-dark2`, `--white` on hover. Quick links: 48 px column gap. | External links get the `.ft-ext` ↗ (`aria-hidden`), which nudges up-right on hover. All links open in the same tab (A27). |
| **Buttons** (`.ft-ctas`) | Two pills side by side: **Open the app** (`.btn.ft-go`, white, a `--dark` arrow disc), **Read the docs** (`.btn.ft-docs`, `--dark2` with a `--dark-line` border, a light arrow disc). | 14×22 px padding, 15 px text, 10 px apart. | The `.btn` press and arrow-disc motion. "Open the app" goes to `app/index.html`, which 404s until the app is published (a comment in the markup says so). |
| **Base row** (`.ft-base`) | Left: one small line, "No cookies. Calm water is remembered in this browser." plus the page's `note` (the landing: the browser reads the RPCs directly; the docs: the source commit and `llms.txt`; the moodboard: draft v1). Right: chips "Testnet only", "Not independently audited" (a link to the docs' Security page), "© 2026 Wrackline". | 56 px below the columns, 20 px above a `--dark-line` rule. Note 12.5 px `--on-dark2`. Chips 12.5 px, weight 500, `--hover-on-dark` fill, `--on-dark` text. | The linked chip brightens on hover. |
| **Responsive** | Under 1100 px the buttons move to their own centred row above the columns. Under 640 px everything stacks in one column (brand, buttons, Project, Built on, Quick links, note, chips) and the buttons are full-width pills. | Quick links keep their two columns on phones. | No horizontal overflow at 390 px. |

- **Do:** keep links relative through `base`, so they resolve from `landing/`, the moodboard root and every docs depth. Keep
  the limits honest in the chips. Change the footer only in `footer()` and `.ft`, then rebuild the docs.
- **Don't:** add Pip (the footer holds actions, A2), a cookie or privacy chip (the site sets no cookies), `style=""`
  attributes (the docs' CSP has no `'unsafe-inline'`, A22), a marquee or autoplaying strip, or chain data: `footer()` takes
  constant markup only.

## Hero (landing)

| Component | Anatomy | Interaction |
|---|---|---|
| **Hero frame** (`.hero-frame > .hero-card`) | A white frame (32 px radius, 14 px padding) around the full-bleed scene card (24 px radius, `clamp(600px, 100vh − 220px, 760px)` tall). Inside: `#beach` canvas, `.hero-scrim` (two `--ink` gradients behind the text), `.pins`, `.hero-pip`, `.tip`, `.receipts`, `.hero-text`, `.panel`. | The scene: `pages.md`. `.scene-on` is added on the first placed frame; until then pins and Pip are hidden. `.no-webgl` (no context, or `?scene=0`) removes pins, Pip and the tooltip and shows `.receipts`. |
| **Receipt pin** (`.pin`) | A white map-pin bubble with the run ID and a coloured dot, over a stem, floating above a bead. Each is a link to the receipt with a full `aria-label`. | Hover, focus or a first tap shows the tooltip. A click opens the explorer; on touch, the first tap explains and the second opens. Off-frame pins (opacity 0) get `tabindex="-1"`. |
| **Tooltip** (`.tip`) | A white card: status pill, title, detail, chain mark and short hash. | Fades and scales in (`--swell`). It is `aria-hidden`: each pin's own label already carries the text. |
| **Static receipts row** (`.receipts`) | Fallback only. A micro label ("The eight receipts") and a wrapping row of white pills, each a colour dot plus "Run X · Use", linking to the receipt. Bottom-left of the scene, clear of the panel; under the 470 px scene on phones. | Hover lifts 2 px. |
| **Live panel** (`.panel`) | A white floating card, a `<section>` labelled by its `h2`: title, watcher select (`.fld > .sel`), "Lives on" (read-only `.sel.ro`: chain mark, short address, explorer link), status and metric chips, fuel and debt boxes (`.bx`, neutral gauge and wallet icons), the freshness line, a dark CTA and a light CTA. | Changing the watcher re-renders the chips with a short fade. When the watcher is critical, the light CTA becomes "See why on the board". The freshness line names the chains that answered. |
| **Hero row** (`.hero-row`) | `.hr-main` (`--surface`): "One stack, three uses." and a "No keys, anywhere" pill, plus `.hr-stat`, a white card with "Watchers healthy", the live n/5 and a note (read time, or "n unverified, not counted as healthy"). Then three light tiles. | When nothing could be read: "–/5" and "Couldn't read the chains". |
| **Hero row tile** (`.tile`) | Light (`--surface`): a drawing from `TILE_ART` in `art.js`, a dark round arrow button top-right, a caption bottom-left. | Hover lifts it 4 px and turns the arrow from 45° to 0°. |
| **Runs on strip** (`.runs-on`) | Inside the hero frame: a micro label, three `.ro-chain` items (decorative mark plus name), and `.ro-note`, a muted note that the live origins are the operator's own code. | None. |

## Content

| Component | Anatomy | Interaction |
|---|---|---|
| **Card** (`.card`) | `--card`, 1 px `--line` border, 20 px radius, 22 px padding. | `.lift`: hover raises it 3 px with `--shadow-sm`. `.lift-d` (on dark cards): raises it 3 px only. |
| **Dark card** (`.card.dark`) | `--dark`, no border, `--shadow-lg`. At most one per view (SKILL rule 7). | None. |
| **Big number** (`.num` + `small`) | Geist 500, 40–68 px, tracking −5.5%, tabular. The unit is in `small`, `--ink2` (`--on-dark2` on dark). Under it, `.num-cap` gives a muted caption. Coloured numbers: vivid pop on dark, `-ink` pop on light. | Static on the landing. The moodboard hero counts up on load (GSAP); React Spring in the app. |
| **Micro label** (`.micro`) | 10.5 px, weight 600, tracking 8%, uppercase. `.micro.muted` is `--ink2`. | None. |
| **Status pill** (`statusPill(status, text)`) | A pill with a shaped dot and an uppercase word. Statuses: `ok`, `info`, `warning`, `critical`, `unknown`, `net`. The glow is a static radial halo drawn in the SVG (no CSS filter). | The ok dot breathes. The critical dot blinks in steps. The unknown dot has no glow. Loops pause off screen. |
| **Chip** (`.chip`) | A `--surface` pill, 12.5 px, tabular. | None. |
| **Chain mark** (`.cmark`) | The official logo on a white disc. Stacked marks (`.chains`) overlap by 8 px. | On hover, the stacked marks lift in turn (CSS). |
| **Icons** (`icon(name)`) | 24 px grid, 1.6 px stroke, round caps, drawn in a disc. | Hover darkens the disc and inverts the stroke. The meaningful part moves: the moon waxes, the gate lifts, the barrier drops, the currents flow, the buoy bobs. CSS here; anime.js in the app. |
| **Problem cards** (`.prob .card`, `.p-ill`) | Three cards with a 130 px illustration well (`.p-ill`, `--surface`, `--dark2` on dark), a number, a title and a line. The third is the section's dark card, with Pip asleep. | `.p-beat` (heartbeat line) and `.p-warn` (blinking dot) loop, paused off screen. |
| **How it works** (`.how-bar`, `.how`, `.stage`, `.conn`, `.receipt`) | `.how-bar`: a tablist (Release, Freeze, Net) and the run line (`#how-run`). `.how` (`role="tabpanel"`): three `.stage` cards (There → Reactive Network, the dark card → Here), each with a number, chain mark, title, body and contract or event names (`.st-code`). Between them, `.conn` (solid) and `.conn.dashed` (no delivery acknowledgement), each with a `.pulse`; the last stage has a `.receipt` bead. Vertical under 960 px. | Tabs: see Tabs. Switching fades the text out (120 ms) and back (280 ms, `power3.out`, 15 ms stagger). A pulse travels the solid leg (700 ms), the Reactive stage glows teal, the pulse travels the dashed leg (900 ms), and the receipt pops (`back.out`). It loops (GSAP) only while the diagram is in view. |
| **Three uses** (`.uses .card`, `.ill`) | Release, Freeze (the dark card), Net: a status pill, a 150 px illustration, a title, a line, then `.foot` with the real number and its runs. | Each illustration plays once when its own card (`#uses [data-use=…]`) reaches 75% of the viewport: gates part, the barrier drops, the net lines draw (GSAP). |
| **Run E story** (`.story`, `.story-pin`, `.story-copy .cap`, `.story-stage[data-art="story"]`) | The stage SVG is `storyStage()` in `art.js` and the timeline is `storyTimeline()` in `shared.js`, shared by both pages. A 320vh section with a sticky pin, 48/56 px padding, columns 1fr / 1.45fr. Left (`.story-side`): the five captions stacked in one grid cell (`grid-area: 1 / 1`, so GSAP can own `transform`), and under them the step rail (`ol.story-steps`: Watching, No fuel, Owes, Deaf, Caught; a 3 px top rule per step, `.on` in `--ink`, `.done` in `--ink3`). Right: a dark SVG stage, centred (`align-self: center`) (Pip, the tide line, an empty fuel tube marked "0 REACT", two events, the debt label and a Critical card reading "Run E's fix: top up 1 REACT"). | Scrubbed by ScrollTrigger; the rail follows the timeline's time (`onUpdate`), so caption, drawing and rail never disagree. The tube outline turns amber, event 1 lands and the debt appears, Pip falls asleep, event 2 passes and greys out (lost), the card rises. `.static` (Calm water, reduced motion or no GSAP) stacks the captions and shows the end state; it switches both ways live. |
| **Feature bento** (`.feats`, `.f-big`, `.f-ic`) | Four columns: one dark `.f-big` card spanning two rows (pill, title, line, `.f-art` drawing), six light cards with a 44 px icon disc (`.f-ic`). Two columns under 960 px, one under 560 px. | `.lift` cards turn their icon (scale 1.08, −4°); `.f-big` uses `.lift-d`. |
| **Comparison table** (`.cmp`) | A card holding a three-column table: aspect (empty `td` header), your own keeper bot, Wrackline (badge in the header, a faint green tint). Last row links to the limits. Scrolls horizontally under 620 px. | None. |
| **Evidence carousel** (`.track`, `.run`, `.legs`) | Scroll-snap light cards, one per recorded run (status pill, run ID, `h3` title, detail, a leg per transaction with a labelled chain mark and short hash). Round prev and next buttons and a polite "Run X · n of 8" counter. | Mouse drag, arrows and arrow keys. No autoplay. The counter updates only when the slide changes. Motion's drag in the app. |
| **Tool cards** (`.tools`, `.tool`) | Six light cards in three columns: icon disc, name, one line, and an honest status pill ("GitHub · npm after audit", "Self-host", "stdio", "Ready", "Solidity", "Foundry"). Each links to its code on the branch where it exists. | `.lift`. |
| **Limits cards** (`.limits-l`) | Nine light cards in three columns, one per limit in `limits.ts` (see `brand.md`): a status pill (warning, critical for debt, unknown for testnet and operator), a bold title, one line. | None. |
| **FAQ accordion** (`.faq`, `.qa`, `.ans`) | Up to 920 px wide. Each `.qa` is a card holding an `h3 > button` (question, chevron) with `aria-expanded` and `aria-controls`, and an `.ans` region that is `hidden` when closed. | Opens with the nav's timings: height 400 ms `power3.out`, content in 200 ms from 80 ms (y −6 px, 2 px blur), chevron 260 ms. Closes: content 60 ms, height 140 ms linear. `hidden` comes off before opening and goes back on after closing. |
| **Empty state** | `pip("alone")` plus one calm sentence. | None. |

## Controls

| Component | Anatomy | Interaction |
|---|---|---|
| **Button** (`.btn`) | A pill. Variants: default (light), `.dark` (primary), `.red` (destructive, freeze only: `--red-ink` fill, so white text passes AA), `.sm`, `.wide`. An optional arrow disc `.ic`. | Press scales to 0.97 (`--ripple`). Hover lifts the shadow (`--swell`). The arrow disc turns 45° and nudges forward. |
| **Hold to confirm** (`.hold`) | A red button whose fill sweeps left to right (`--p`). | Must be held for **1.2 s**, timed with its own timer, not by the animation, so it holds under Calm water, reduced motion and without GSAP. While held, the label reads "Keep holding… 1.2 s" (the cue that works without motion). Releasing early cancels. Enter and Space work too. Use it for every irreversible action. |
| **Select field** (`.fld > .sel`) | A label above (`--ink2`), then a 46 px rounded field with a leading icon or status dot and a caret. `.ro` is the read-only variant on `--surface`. | Focus shows an ink border and a soft ring (`--ring-soft`); keyboard focus adds the 2 px blue ring around the field (`.sel:has(select:focus-visible)`). |
| **Input** (`.field input`) | A 14 px-radius field with a label above and a message below. | Focus shows an ink border and ring. Invalid shows a red border, a red ring and a plain message. It never shakes while the user types. |
| **Tabs** (`.tabs`) | A dark pill track with a sliding white highlight. `role="tablist"` with an `aria-label`; each tab has an id and `aria-controls`; the panel has `aria-labelledby` the selected tab (and `tabindex="0"` if it scrolls, as the code `pre` does). | **Roving tabindex:** only the selected tab is a Tab stop. ArrowLeft/ArrowRight (wrapping), Home and End move and select. The panel content cross-fades (GSAP). |
| **Toast** (`.toast`) | A dark pill with a status dot. At most 3 show at once. | Enters with `--wave`, exits with `--undertow`. AutoAnimate in the app. |

## Wrackline-specific

| Component | Anatomy | Interaction |
|---|---|---|
| **Board station** (`.station`, `stationCard()` in `shared.js`) | Name (`h3`), status pill, a one-line headline, a slim fuel bar with a red threshold line, a big "events of fuel left" number, the decorative Pip pose for the state (`one`, `curious`, `fog`, `sleep`), and an explorer link. Unknown cards get a diagonal hatch and a dashed bar. Critical cards get a red border and halo. | The board sorts worst first. A status change makes the cards glide to their new places (FLIP: GSAP here, Motion `layout` in the app). The fuel bar springs. |
| **Board summary** (`fillSummary()` in `shared.js`) | The board's dark card: "Overall" with the **worst** station's pill (never OK because something was read), "n/5 healthy right now" ("–" when nothing was read; unverified stations don't count), Pip in the overall pose, and the per-chain freshness line ("Read 13:02 from Base Sepolia. Lasna didn't answer, so every watcher shows as unverified."). | Re-read every 30 s while the tab is visible. |
| **Board status announcer** (`#board-live`, `statusAnnouncer()` in `shared.js`) | One visually hidden (`.sr-only`) `<p role="status">` after the board grid: a polite live region. | Silent on the first read and on any re-read that changed nothing. When a station's status differs from the previous read it says "{name} is now {Word}: {headline}", and "Overall: {Word}." if the overall changed too. It clears and refills the text, so a repeat is read again. |
| **Passage** (`.route`) | Waypoint pills (Reviewed, Simulated, Signed, origin chain, destination chain) joined by legs. The cross-chain leg is dashed. | A state machine: each step advances only on its observed fact. A blue dot travels the dashed leg while waiting. A failed simulation shakes the step and turns it red, and the wallet is never asked to sign. |
| **Barrier** | An SVG on a dark card: two posts, a red gate, water on both sides. The state shows as a word and a status pill. | The gate drops with a bounce and the held water rises, but only when the freeze is read back on the destination chain. Built in SVG + GSAP, not Rive. |
| **Net diagram** | Three participants with gross obligations as grey arrows. | "Net it": the gross arrows fade, teal net arrows draw in, and the counter goes 240 → 40 (in `--teal-ink`). |

## Docs

In `docs/moodboard/docs/docs.css` and `docs.js`; the build writes the markup (`build.mjs`). See `pages.md`, "Docs pages".

| Component | Anatomy | Interaction |
|---|---|---|
| **Docs shell** (`.shell`) | Sidebar (`.side > nav.side-nav`, grouped by `.side-h`, current page `aria-current="page"` on a white pill; the SDK API pages nest under `.sub`), the article (`main.doc`, `--surface`, 30 px radius) and "On this page" (`.toc`). | The sidebar scrolls the current page into view. Under 1200 px the TOC moves inline (`details.toc-inline`); under 900 px the sidebar becomes a disclosure (`.side-toggle`, `aria-expanded`). |
| **Docs headline** (`.doc-head h1`) | Two-tone: `.g` is the section or kicker in `--ink3` (large text only), then the title in ink; a lead paragraph in `--ink2`. | None. |
| **Search pill** (`.nav-search`) and **search dialog** (`dialog.search`) | A dark pill in the nav row (icon, "Search", a `/` key hint; icon only under 960 px, `aria-label` "Search the docs"). The dialog: a labelled `input[role=combobox]`, a `ul[role=listbox]` of `li[role=option]` (heading, section · page, a snippet with `<mark>`), an empty state with Pip alone, a key hint and a polite status line. | `/`, Cmd+K or Ctrl+K opens; ArrowUp/ArrowDown move (`aria-activedescendant`, `aria-selected`); Enter opens the result; Escape or the backdrop closes and focus returns to the opener. Opens with a `--wave` fade, off under Calm water. |
| **Code block** (`.code`) | Dark chrome, not a card (A1, A25): `.code-bar` with the language and a `.copy-btn` pill, then `pre > code` in Geist Mono with `.c` (`--on-dark2`), `.k` (`--teal`), `.s` (`--green`). | Copy writes the code to the clipboard, the button reads "Copied" for 1.6 s and `#docs-live` says so; without clipboard access the code is selected instead. A `pre` that scrolls sideways becomes focusable with a unique region name. |
| **Code tabs** (`.tabset`) | The landing's `.tabs` track (`role=tablist`, sliding white `.hl`) over one `role=tabpanel` per tab; the others are `hidden`. | Roving tabindex (`rove()` in `shared.js`): ArrowLeft/ArrowRight wrap, Home, End. |
| **Callout** (`aside.callout`) | A light card with a status pill: `note` (info), `warning`, `critical` (red border and halo). | None. |
| **Steps** (`.steps`) | A numbered timeline: dark 30 px discs joined by a hairline. | None. |
| **Path cards** (`.cards`) | Light cards in an auto-fill grid; the first link stretches over the card. | Hover raises 3 px; the focus ring wraps the card. |
| **Table** (`.table-wrap`) | A light card around a GFM table; linked hashes and addresses stay on one line. | Scrolls sideways when it must, and is then focusable with a unique region name. |
| **Prev/next** (`.pn`) | Two `.card.lift` links: a micro label and the page title. | `.lift`. |


## App (`apps/web`)

React 19 components in `apps/web/src`, styled by `apps/web/src/styles.css` on the same tokens (`tokens.css`, synced with
`assets/tokens.css`). Dark by default, light through the theme switch (V4). Every write goes through the transaction
runner; nothing else asks the wallet.

| Component | Anatomy | Interaction |
|---|---|---|
| **App shell** (`App.tsx`, `.shell`) | Sidebar slot, the main panel over the night-beach `Backdrop`, the top bar (`header.appbar`), the command palette. No footer (P7). | `Ctrl/⌘K` and `/` open the palette. Each route change scrolls to the top and focuses the page heading (`main` is labelled by `#page-title`). |
| **Sidebar** (`Sidebar.tsx`) | Top: the badge, name and tagline, and the collapse toggle (top right; under the mark in the rail). A search field that opens the palette. Groups: Home; **Try it** (Payouts with Create a payout and My payouts, Freeze, Net); **Learn** (Guide, Proofs, Help). Bottom: **Website** (the landing page, P12), Docs (new tab), What's new. | Collapses to an icon rail (remembered under `wrackline.sidebar.collapsed`); rail icons keep names in `title` and `aria-label`. On phones it is a drawer from the top bar's menu button; Escape closes it. |
| **Top bar** (`.appbar`) | Right: the theme switch, then the wallet widget. On phones also the menu button, the badge and a search button. | The widget sits at the top right at every width. |
| **Wallet widget** (`WalletWidget.tsx`) | Disconnected: a white "Connect wallet" pill that opens RainbowKit's list (Create a wallet: Coinbase Smart Wallet; Installed: every EIP-6963 extension). Connected: chain mark, short address, a menu (Copy address, View on explorer, Get test ETH, Disconnect). | Menu is a real `menu` with arrow keys and Escape (focus returns to the chip). |
| **Page head** (`PageHead` in `pages/common.tsx`) | Two-tone `h1`: the section in grey (`.g`), the task in ink; a lede of one or two sentences that says what the page is for. Tools (Refresh, a selector) on the right. | None. |
| **Use cards** (`.uses .use-card`) | Three cards on Home: icon disc, title, two sentences, a bold call to action ("Create a payout", "Try a freeze", "Add a debt"). The whole card is the link. | Hover and focus: border to `--on-dark2`, lift 2 px (`--swell`, `--foam-ease`); no lift under reduced motion. |
| **Setup checklist** (`.get-started .gs-steps`, Home's "Get set up") | Numbered discs that turn green with a check when the chain read confirms the step: wallet, test ETH on both chains, tUSD on both chains. Each tUSD step carries its own one-click mint (a transaction runner). A chip says "n of 5 done". | Reads every 30 s (`useSetupState`). |
| **Guide track** (`.guide-track`, `pages/Guide.tsx`) | A card per track: numbered steps like the setup checklist, each with what to do, a link to the page that does it, and either "Ticks itself when the chains show it" or a **Done** checkbox (remembered under `wrackline.guide.v1`). A chip: "n of m · time". | Chain-checked steps re-read every 10 to 15 s. |
| **Choice cards** (`.choices > .choice`, `.choice.big`) | Radio cards: a 16 px radio, a title, one or two sub lines. `.choices.two` puts two big cards side by side ("When a bill is settled", "When a job ends"); `.compact` lists outcomes. The selected card is `.on` (`--dark2`, brighter border). | Native radios: arrow keys move, Space selects. |
| **Plain summary** (`.plain-sum`) | One sentence above the runner: "Lock 1.00 tUSD for you, paid when bill 'x' is settled. You can take it back after 60 minutes if nothing happens." | Updates as the form changes. |
| **Transaction runner** (`TxRunner.tsx`, `.txrunner`) | "Review: …" opens the steps (`ol` labelled "Steps to …"), each with a plain sentence (`lib/plain.ts`) and the SDK's text inside Developer details. "Simulate and send n transactions" simulates each step as the account, then asks the wallet one step at a time and reads each receipt back. | A failing simulation says "This would fail: <decoded error>. Nothing was sent." and the wallet is never asked. A changed form invalidates the review. Unresolved sends keep their hash, so a re-run can't blind-resend. |
| **Timeline** (`Timeline` in `pages/payouts/PayoutLive.tsx`, `ol.timeline`) | Vertical steps: a 28 px disc and a bold title with one sentence under it. States: `tl-done` (green disc with a check, solid green connector), `tl-current` (white ring, a soft pulsing halo), `tl-todo` (muted), `tl-off` (55% opacity, for an ending that doesn't pay). Connectors are dashed until done: no delivery acknowledgement. | Used for a payout's story (Locked, Bill settled or Job ended, Proof on Base, Paid or Taken back) and for the playground (Trip, Frozen on Base, Unfreeze timer, Open again). Reads every 6 s until final. |
| **Make it happen** (`.make`) | A bordered panel under a timeline: an `h3` ("Make it happen: settle the bill"), one or two sentences naming who and what, then a runner. For a job: three outcome choices and a `role="status"` line saying whether that ending releases the payout. | Shown only while the trigger is still to come. Someone else's bill or job: a sentence naming who can do it instead of a button. |
| **Payout card** (`article.payout`) | Head: the amount and "when bill 'x' is settled", a status pill (Waiting for the trigger, Ready to release, Paid, Taken back). Then the timeline, Make it happen and the commitment card (inside "Payout details and actions" in My payouts). | |
| **Commitment card** (`article.commitment`, `CommitmentCard.tsx`) | The gate's view of one payout: a stepper, a sentence for the next action, key-value rows, the one runner that applies (release, reclaim or claim), Developer details with every id. | "Search the logs for a proof" and "Check again" while waiting. |
| **Playground card** (`.playground`, `pages/Playground.tsx`) | Head with an Open or Frozen pill, two sentences, the four-step timeline, the one action that applies now (trip with a reason, start the timer, unfreeze), and "Feel the freeze" (deposit and withdraw). | Reads every 6 s. A trip inside the cooldown says when the next is allowed. |
| **Metric** (`.metric`) | A card: label, big number (or Unverified), a sub line, a change since an earlier read this session. | None. |
| **Fields** (`Field`, `Select`, `Advanced`, `CodeCard` in `components/ui.tsx`) | Label above, input, hint and error below (`aria-describedby`). `Advanced` is a closed `<details>` titled "Developer details". `CodeCard` is a terminal-style snippet with line numbers and Copy. | Errors name the field: "take back after: at least 15 minutes". |
| **Glossary** (`dl.glossary`, Help) | Term in bold, one plain sentence. The same words the app uses everywhere (A45). | None. |
