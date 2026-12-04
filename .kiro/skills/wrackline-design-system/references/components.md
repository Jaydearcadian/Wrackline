# Components

All of these exist in `docs/moodboard/styles.css`, `art.js` and `landing/landing.css`. Reuse the class names. The
"interaction" column names the library that owns the motion (see `motion.md`).

## Shell

| Component | Anatomy | Interaction |
|---|---|---|
| **Nav** (`.nav-wrap > .nav.drop`) | Items: logo circle · How it works · Use cases ▾ · Developers ▾ · Evidence · GitHub icon · white CTA ("Open the board", later "Launch app"). On phones: logo · menu button · CTA. The drop-down panels are part of the bar (see motion.md); Use cases lists the three uses with their real numbers; Developers lists Docs, SDK, HTTP API, MCP, Agent skill with a white "Read the board in 3 lines" card. A floating dark pill, fixed and centred at the top, `--shadow-lg`. From left to right: a white logo circle (`.logo`, 44 px, with the mark), plain links, and a white call-to-action pill (`.cta`). In the app the CTA is the wallet: a chain mark plus the short address, or "Connect wallet". | Hovering the logo turns it −8° and scales it to 1.04 (CSS). A red ring around the logo fills with page scroll (CSS scroll-driven). A highlight pill slides under the hovered or current link (GSAP, using ScrollTrigger to track the current section). The CTA scales to 0.97 on press. |
| **Section container** (`.box`) | `--surface`, 30 px radius, 56/64 px padding. Two faint vertical guide lines sit 28 px in from each side. | It reveals on view (`.reveal`, CSS scroll-driven, visible by default). |
| **Section head** (`.tag` + `.head-row`) | A red pill label (small uppercase, `--red-ink`), then a two-tone `.h2` on the left and a muted paragraph aligned right. | None. |
| **Calm water toggle** (`.calm`) | A pill switch fixed bottom-right. It persists in `localStorage` under `wl-calm`. | Reloads with all motion off. |

## Content

| Component | Anatomy | Interaction |
|---|---|---|
| **Card** (`.card`) | `--card`, 1 px `--line` border, 20 px radius, 22 px padding. | `.lift`: hover raises it 3 px with `--shadow-sm`. |
| **Dark card** (`.card.dark`) | `--dark`, no border, `--shadow-lg`. One per view. | None. |
| **Big number** (`.num` + `small`) | Geist 500, 44–68 px, tracking −5.5%, tabular. The unit is in `small`, `--ink3`. Under it, `.num-cap` gives a muted caption. | Counts up on first view (GSAP in the moodboard; React Spring in the app). |
| **Micro label** (`.micro`) | 10.5 px, weight 600, tracking 8%, uppercase. | None. |
| **Status pill** (`statusPill(status, text)`) | A pill with a shaped, glowing dot and an uppercase word. Statuses: `ok`, `info`, `warning`, `critical`, `unknown`, `net`. | The ok dot breathes. The critical dot blinks in steps. The unknown dot has no glow. |
| **Chip** (`.chip`) | A `--surface` pill, 12.5 px, tabular. | None. |
| **Chain mark** (`.cmark`) | The official logo on a white disc. Stacked marks (`.chains`) overlap by 8 px. | On hover, the stacked marks lift in turn (CSS). |
| **Icons** (`icon(name)`) | 24 px grid, 1.6 px stroke, round caps, drawn in a disc. | Hover darkens the disc and inverts the stroke. The meaningful part moves: the moon waxes, the gate lifts, the barrier drops, the currents flow, the buoy bobs. CSS here; anime.js in the app. |

## Controls

| Component | Anatomy | Interaction |
|---|---|---|
| **Button** (`.btn`) | A pill. Variants: default (light), `.dark` (primary), `.red` (destructive, freeze only), `.sm`, `.wide`. An optional arrow disc `.ic`. | Press scales to 0.97 (`--ripple`). Hover lifts the shadow (`--swell`). The arrow disc turns 45° and nudges forward. |
| **Hold to confirm** (`.hold`) | A red button whose fill sweeps left to right. | It must be held for 1.2 s to fire, and releasing early cancels. Enter and Space work too. Use it for every irreversible action. |
| **Select field** (`.fld > .sel`) | A label above, then a 46 px rounded field with a leading icon or status dot and a caret. `.ro` is the read-only variant on `--surface`. | Focus shows an ink border and a 4 px soft ring. |
| **Input** (`.field input`) | A 14 px-radius field with a label above and a message below. | Focus shows an ink border and ring. Invalid shows a red border, a red ring and a plain message. It never shakes while the user types. |
| **Tabs** (`.tabs`) | A dark pill track with a sliding white highlight. | Arrow keys move between tabs. The panel content cross-fades (GSAP). |
| **Carousel** (`.track`) | Scroll-snap cards, round prev and next buttons, and a live "Run X · n of 8" counter. | Mouse drag, arrows and keyboard. No autoplay. Motion's drag in the app. |
| **Toast** (`.toast`) | A dark pill with a status dot. At most 3 show at once. | Enters with `--wave`, exits with `--undertow`. AutoAnimate in the app. |

## Wrackline-specific

| Component | Anatomy | Interaction |
|---|---|---|
| **Board station** (`.station`) | Name, status pill, a one-line headline, a slim fuel bar with a red threshold line, a big "events of fuel left" number, the Pip pose for the state, and an explorer link. Unknown cards get a diagonal hatch and a dashed bar. Critical cards get a red border and halo. | The board sorts worst first. A status change makes the cards glide to their new places (FLIP: GSAP here, Motion `layout` in the app). The fuel bar springs. |
| **Board summary** | A dark card with the overall status, "n/5 healthy right now", Pip, and the read time. | Re-read every 30 s. |
| **Passage** (`.route`) | Waypoint pills (Reviewed, Simulated, Signed, origin chain, destination chain) joined by legs. The cross-chain leg is dashed. | A state machine: each step advances only on its observed fact. A blue dot travels the dashed leg while waiting. A failed simulation shakes the step and turns it red, and the wallet is never asked to sign. |
| **Barrier** | An SVG on a dark card: two posts, a red gate, water on both sides. The state shows as a word and a status pill. | The gate drops with a bounce and the held water rises, but only when the freeze is read back on the destination chain. Built in SVG + GSAP, not Rive. |
| **Net diagram** | Three participants with gross obligations as grey arrows. | "Net it": the gross arrows fade, teal net arrows draw in, and the counter goes 240 → 40. |
| **Receipt pin** (`.pin`, landing) | A white map-pin bubble with the run letter and a coloured dot, over a stem, floating above a bead in the hero scene. | Hover, focus or a first tap shows the tooltip (a white card: status pill, title, detail, chain mark and short hash). A click opens the explorer. On touch, the first tap explains and the second opens. |
| **Live panel** (`.panel`, landing) | A white floating card on the hero: title, watcher select, "Lives on" with a chain mark and an explorer link, status and metric chips, fuel and debt boxes, a freshness line, then a dark CTA and a light CTA. | Changing the watcher re-renders the chips with a short fade. When the watcher is critical, the light CTA becomes "Prepare a fix". |
| **Hero row tile** (`.tile`) | A dark illustrated tile with a white round arrow button (top-right) and a caption at the bottom-left. | Hover lifts it 4 px and turns the arrow from 45° to 0°. |
| **Empty state** | `pip("alone")` plus one calm sentence. | None. |
