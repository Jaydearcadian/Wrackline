# Wrackline design concept (DRAFT for review)

> **Superseded in part by the moodboard (`docs/moodboard/index.html`, draft v1).** The moodboard changes the tagline to
> "When it happens there, it happens here.", simplifies the logo to wave + bead + moon, adds the mascot Pip, cuts the
> lighthouse light codes and the extra metaphors, and recommends building the barrier in SVG + GSAP instead of Rive.
> Where the two disagree, the moodboard wins until you decide.

Status: concept only. Nothing here is built yet. The style tile is `docs/design/style-tile.png` (source
`style-tile.html`), and the draft mark is `docs/design/logo-mark.svg`. Everything below is a proposal for you to accept,
change or cut.

---

## 1. Concept

A **wrack line** is the line of seaweed and debris a high tide leaves on a beach. It is evidence: the water reached
here, even after it has gone. That is what this product does. An event happens on one chain, Reactive Network carries
its effect to another, and a receipt is left on the record.

The metaphor carries the whole product:

| Product idea | Coastal idea | Where it shows |
|---|---|---|
| Reactive Network | **The moon**: unseen, it moves water somewhere else | the mark, the Lasna chain badge |
| An origin event | **The tide** coming in | hero, the passage animation |
| The receipt (`Wracklined`, freeze record, settlement) | **The wrack line**, and the bead left on it | the mark, success states |
| Release | **High water**: the tide reaches the mark and the gate opens | Release page, Kelp |
| Freeze | **Storm barrier**: a surge barrier closes across the estuary | Freeze page, Signal red |
| Net | **Slack water**: opposing currents cancel and only the net flow moves | Net page, Brass |
| Monitoring | **Tide stations**: each component is a gauge on the coast | the board |
| Health status | **Coastal warning flags** (no flag, small-craft pennant, storm flag) | every status badge |
| Unknown status | **Fog**: you cannot see, so you do not assume calm | unread tiles |
| The chains | **Lighthouses**, each with its own light character | chain badges |
| LIMITS | **Notice to Mariners**, the official safety bulletin | persistent drawer |
| Evidence runs A–I | **The ship's logbook** | Logbook page and carousel |

### Design principles

1. **The motion is evidence, never decoration that claims something.** An animation only advances on an observed fact.
   The cross-chain leg of a transaction stays dashed ("in transit, unconfirmed") until the destination state is read
   back, because Reactive Network gives no delivery acknowledgement. Success is shown when a receipt exists.
2. **Silence is the failure.** Unknown is styled as fog: hatched, desaturated, and ranked worse than a warning. Nothing
   that failed to read can ever look calm.
3. **Calm by default, loud only when it matters.** The ambient motion is slow and low-contrast. Signal red and strong
   motion are reserved for freezes, critical findings and irreversible actions.
4. **Plain words.** The nautical layer is in visuals and names, not puns. Limit texts stay verbatim.
5. **Accessible first.** Status is shape plus word plus colour. Every animation has a reduced-motion form.

## 2. Art direction

**Style: a nautical chart printed on paper.** Warm sand paper, ink line work, a faint chart grid, bathymetric contour
lines and italic depth soundings. Flat colour, no gradients except water, no glassmorphism, no stock 3D.

- **Soundings are real data.** The small italic numbers in the background are live block heights and balances, not
  random numbers. Decoration does not pretend to be data.
- **Water is the only gradient**, Tideline to Depth, and appears only where there is water: gauges, the hero, the
  passage line.
- **Texture**: a 2% paper grain (one tiled PNG) and the contour SVG. Both are under 20 KB.
- **Dark mode** ("night chart"): Night `#0B1320` page, Foam text, contours in Tideline at 30%. Same tokens, inverted.

### Palette

Every text colour passes WCAG AA (4.5:1) on both Sand and Shoal (computed; see the tile).

| Token | Hex | Use |
|---|---|---|
| Ink | `#0F1B2D` | text, the line, primary buttons |
| Depth | `#1F3A5F` | headings, deep water |
| Shoal | `#D6E6EE` | shallow-water fills, panels |
| Sand | `#F3EDE1` | page |
| Foam | `#FBFAF6` | cards, text on dark |
| Kelp | `#2F6B4F` | ok, release |
| Signal | `#B8322A` | critical, freeze, the bead |
| Amber | `#8F5408` | warning |
| Brass | `#765820` | net, instruments |
| Fog | `#5C626D` | unknown, muted text |
| Tideline | `#2F6573` | links, focus rings, contours |
| Night | `#0B1320` | dark-mode page |

### Type

All SIL OFL 1.1 and self-hosted (no font CDN at runtime).

- **Fraunces** (variable: `opsz`, `wght`, `SOFT`, `WONK`): display, page titles and the numbers that matter. Its
  `SOFT` and `WONK` axes are animatable, which drives several micro-interactions.
- **Geist**: interface text.
- **Geist Mono** with `tabular-nums`: hashes, addresses, amounts and block numbers, so digits do not jitter when they
  change.

Scale (rem): 0.75 · 0.875 · 1 · 1.125 · 1.5 · 2.25 · 3.5 · 5. Display sizes use `opsz` 144; body text uses `opsz` 14.

### Logo

- **Mark**: a crescent moon above a tide line, a Signal-red bead resting on the line, and three fragments of wrack below
  it (the three uses). It works at 16 px as moon, line and bead only.
- **Wordmark**: lowercase `wrackline` in Fraunces 560, `SOFT` 60, `WONK` 1.
- **Lockups**: horizontal (mark, then wordmark), stacked, and mark-only for the favicon.
- **Motion**: on first load the line draws left to right, the moon fades in and the bead drops onto the line (900 ms,
  once per session). Idle: the line breathes ±1 px every 6 s. When a transaction is confirmed anywhere in the app, the
  bead drops again.
- The draft needs a final pass: outline the wordmark to paths, optical spacing, and a favicon test at 16 and 32 px.

### Iconography

A custom set on a 24 px grid with a 1.5 px stroke and round caps, drawn like chart symbols: moon (Reactive),
lighthouse (chain), gate (release), barrier (freeze), opposing currents (net), buoy (wallet), gauge, logbook, receipt
(the bead on a wave), notice. About 24 icons in total, as inline SVG components so their paths can animate.

**Status flags**, taken from the real coastal warning display system:

| Status | Flag | Behaviour |
|---|---|---|
| ok | no flag (an empty staff with a check) | still |
| info | Tideline pennant | still |
| warning | Amber small-craft pennant | flutters slowly |
| critical | Signal storm flag (red square, black centre) | flutters, with an attention pulse once on change |
| unknown | dashed staff in fog | fog drifts across it |

**Chain lighthouses**: each chain has a light character, like a real lighthouse. Sepolia flashes twice every 6 s
(`Fl(2) 6s`, yellow-white). Base is occulting every 4 s (`Oc 4s`, blue). Lasna is the moon. A chain's light plays its
pattern only while a transaction is pending on that chain, so the light means "something is happening here".

## 3. The motion system

### Tokens: one set, shared by every library

Defined once in `motion/tokens.ts` and exported to CSS custom properties, GSAP `CustomEase`, Motion transitions,
react-spring configs and anime.js. No library uses its own defaults.

| Token | Value | Use |
|---|---|---|
| `ripple` | 90 ms | press, toggle |
| `swell` | 180 ms | hover, focus, small state changes |
| `wave` | 280 ms | panels, layout, list items |
| `tide` | 520 ms | route change, reveals |
| `passage` | real time | follows chain events; never faked |
| `ease.foam` | `cubic-bezier(.22, 1, .36, 1)` | entering |
| `ease.undertow` | `cubic-bezier(.64, 0, .78, 0)` | exiting |
| `ease.slack` | `cubic-bezier(.45, 0, .55, 1)` | loops |
| `spring.buoy` | stiffness 260, damping 24 | gauges, drag, counters |
| `spring.mooring` | stiffness 420, damping 34 | snapping (carousel, toggles) |

### One job per library

You listed eleven tools, and many of them overlap. Each one gets a single job, and two rules hold:
- One element property has exactly one owner.
- Nothing heavy loads on a page that does not use it.

| Tool | Its job here | It never does |
|---|---|---|
| **CSS transitions** | hover, focus, press: colour, border, shadow, small transforms on buttons, inputs and links | layout or sequences |
| **CSS keyframes** | ambient loops: fog drift, flag flutter, lighthouse flash, pending pulse, skeleton shimmer, error shake | anything data-driven |
| **CSS scroll-driven animations** | reading-progress line, card reveals on view, background contour parallax. Always inside `@supports (animation-timeline: view())`, with content visible by default | pinned storytelling |
| **Lenis** | smooth wheel scrolling on the Landing and Logbook pages only, driven from GSAP's ticker | app pages with forms and tables, which keep native scroll |
| **GSAP** (+ ScrollTrigger, SplitText, DrawSVG, MorphSVG) | the Landing scroll story (pin and scrub), logo draw, and the **passage timeline** for a cross-chain transaction | component layout |
| **Motion** (`motion/react`) | route transitions (`AnimatePresence`), layout animation (tiles re-ordering by severity), shared elements (`layoutId` from a tile to its page), dialogs, the carousel's drag | SVG path work, scroll stories |
| **React Spring** | continuous, interruptible values from data: gauge water levels, number counters, the width of netting flows on the Net page | mount/unmount, routes |
| **AutoAnimate** | lists whose items come and go: findings, obligations, transaction steps, toasts | anything needing a custom choreography |
| **anime.js** | icon micro-interactions inside the SVG (stroke draw, the barrier dropping, currents flowing on hover), and status-flag morphs | page-level motion |
| **Lottie** (`lottie_light` build) | frame-based illustration: the success "bead settles on the line", empty states ("calm water, no obligations"), the loader | anything interactive |
| **Rive** | the **storm barrier control** on Freeze: a state machine bound to on-chain state (open, armed, tripped, frozen, unfreeze pending, latched) | anything else |
| **three.js / React Three Fiber** | the Landing hero: a water-surface shader under the moon, with the tide level scrubbed by scroll | app pages |

If time or bundle size runs short, cut in this order. Each one has a replacement already in the stack:
1. **React Spring**: Motion's springs can drive the gauges.
2. **anime.js**: GSAP can animate the icons.
3. **Rive**: a GSAP and SVG version of the barrier.
4. **Lottie**: CSS or GSAP for the bead drop.
5. **three.js**: a static water illustration with CSS parallax.

### Reduced motion and performance

- `prefers-reduced-motion: reduce`, or the in-app "Calm water" toggle in the footer, does the following:
  - Lenis is off.
  - Scroll stories become static sections.
  - The R3F hero becomes a still poster.
  - Lottie and Rive show their final frame.
  - Flags stop fluttering.
  - Only opacity fades of 150 ms or less remain.
  - Status changes still update instantly, because information is never lost.
- **Budgets.** The app shell, including today's 190 KB gzip of viem and ABIs, stays at or under 300 KB gzip. Heavy
  libraries load per route:
  - three.js and R3F on Landing only.
  - Rive on Freeze only.
  - Lottie when first needed.
  - Lenis and the GSAP scroll plugins on Landing and Logbook.
- **Frame rate.** Animate only `transform` and `opacity` outside SVG. R3F uses `frameloop="demand"`, caps DPR at 1.5 and
  pauses when off screen. Scroll animations hold 60 fps on a mid-range laptop.
- `aria-live="polite"` for the board's overall status and for transaction phases. Animations never carry information
  that the text does not.

## 4. Components and micro-interactions

### Tide station (monitor tile)
- **Content**: a flag in the corner, the name in Fraunces, a one-line headline, a **gauge** (a glass tube whose water
  level is the REACT funding, with a dashed red line at the low-funds threshold) and key metrics in mono.
- **Hover**: the card lifts 2 px and its shadow deepens (CSS, `swell`). The water in the gauge ripples once (react-spring
  impulse). The heading's `SOFT` axis eases from 50 to 100 (CSS transition on `font-variation-settings`).
- **Data change**: numbers tick to their new values (react-spring); the water level settles with `spring.buoy`. A status
  change morphs the flag (anime.js) and **re-orders the tiles by severity** (Motion `layout`), so the worst one rises to
  the top.
- **Unknown**: fog hatch drifting slowly (CSS keyframes, 18 s loop), muted text, the word UNVERIFIED. Never green.
- **Click**: the tile expands into its page header (Motion `layoutId`), so the board and the page feel like one surface.
- **Finding with a fix**: a "Prepare fix" link opens the right page with the action form filled in and pulses it once.

### Passage (the transaction runner, restyled)
- **Route**: a horizontal line with waypoints: Reviewed → Simulated → Wallet → Mined on chain A → Seen on chain B (for
  cross-chain effects).
- **Line**: drawn by a GSAP timeline whose playhead moves **only when the app observes the next fact**. Between facts, the
  segment ahead shimmers, dashed. The chain's lighthouse flashes its pattern while that chain has a pending transaction.
- **Revert in simulation**: the waypoint shakes 6 px (CSS keyframes, 3 cycles, `ripple`), turns Signal, and shows the
  decoded error. No wallet prompt appears.
- **Success**: the bead drops onto the line (Lottie), and the logo's bead in the nav drops too.
- **Cross-chain leg**: after a trip mines on Sepolia, the leg to Base stays dashed while the app polls the scope state.
  When the freeze is read back, the leg completes and the Rive barrier closes. After 2 minutes it says plainly "not
  observed yet; Reactive gives no delivery acknowledgement" and keeps checking.
- **Steps list**: AutoAnimate.

### Storm barrier (Freeze page centrepiece)
- **Rive state machine** with inputs `armed`, `frozen`, `pendingUnfreeze`, `latched` and a `trip` trigger, all bound to
  chain reads, not to button clicks.
- **Trip**: pressing "Trip" opens a confirm dialog (Motion). Holding the confirm button for 1.2 s fills it (CSS) and only
  then sends, so an irreversible action needs intent. The barrier closes only when the freeze is read back on Base.
- **Unfreeze**: the timelock shows as a draining tide clock.
- **Fallback**: an SVG barrier animated with GSAP, with the same states.

### Net flows (Net page)
- **Before**: obligations are drawn as curved currents between participants, with stroke widths sprung (react-spring).
- **Preview**: currents that cancel fade and merge (GSAP morph), leaving only the net payments. "240 gross, 40 moved" is
  the visual.
- **Scratchpad**: typing re-computes and re-animates live, debounced to 150 ms.
- **Rows**: obligation rows enter and leave with AutoAnimate.

### Logbook carousel (evidence runs A–I)
- **Cards**: one per run, styled as a log page: the date, the three chains as columns, and each transaction hash as a
  waypoint linking to the explorer.
- **Navigation**: Motion drag with snap (`spring.mooring`), arrow keys and buttons. No autoplay. `aria-roledescription`
  is "carousel", with "Run 3 of 9" announced.
- **Active card**: its route draws across the chain columns (GSAP DrawSVG).
- **Cards in view**: reveal with a CSS scroll-driven fade.

### Buttons, inputs, links
- **Buttons**: press scales to 0.98 (`ripple`) and hover darkens (`swell`). The primary button's label slides up and is
  replaced by the current phase ("Simulating…").
- **Inputs**: the underline fills from the left like an incoming tide on focus (CSS transition on `background-size`).
  Invalid input gets a 2 px Signal underline and a message; no shake on typing.
- **Focus ring**: a 2 px Tideline ring offset by 3 px, like a buoy's ring. Always visible on keyboard focus.
- **Links to explorers**: an arrow nudges 2 px on hover; addresses copy on click with a short "copied" toast
  (AutoAnimate stack).

### Icons
- **Hover** (anime.js, `swell`): the moon's crescent waxes slightly, the gate opens 20%, the barrier drops 2 px, the
  currents flow one cycle, the buoy bobs.
- **Press**: `ripple`.
- **Active nav icon**: drawn in Ink. Inactive icons: Fog.

## 5. Pages, and how everything connects

### Information architecture

```
/            Landing ("The tide table")   story of the three uses, live soundings, a door to the board
/board       Tide stations                 the monitoring board (today's Monitor)
/release     High water                    today's Release page, restyled
/freeze      Storm barrier                 today's Freeze page, with the barrier centrepiece
/net         Slack water                   today's Net page, with net flows
/logbook     Ship's log                    evidence runs A–I as a carousel, plus details
```

Landing and Logbook are new. The four app pages exist today.

### The global shell (on every page)
- **Nav**: the mark (bead-drop on confirmed transactions), the page links, the **overall status flag** (a live summary
  of the board, so you never lose sight of health from any page; clicking it opens the board), the **chain lighthouses**,
  and the wallet ("berth") chip.
- **Testnet bar**: "Testnet · unaudited" is always visible and never dismissible.
- **Notice to Mariners**: a drawer holding LIMITS, opened from the footer and from any finding that cites a limit.

### One data spine, one event bus
- **Data**: a single `useMonitor()` store polls `monitorAll` every 30 s and feeds the board, the nav flag and every
  page's header, so there is one poller, not several. Page reads share the same cache.
- **Events**: a small typed bus turns data changes into events. The data layer never imports an animation library;
  animation layers only subscribe. The events are:
  - `status:changed {component, from, to}`
  - `tx:phase {chain, phase, hash}`
  - `crosschain:observed {component, fact}`
  - `route:changed`

| Event | Reactions |
|---|---|
| `status:changed` | the tile's flag morphs (anime.js), the tiles re-order (Motion), the nav flag updates, `aria-live` announces it. Worse than before: one attention pulse |
| `tx:phase` | the passage line advances (GSAP), the chain's lighthouse flashes while pending (CSS), the steps list updates (AutoAnimate) |
| `tx:phase` success | the bead drops (Lottie), the logo bead drops, the page re-reads its data |
| `crosschain:observed` | the dashed leg completes (GSAP), the barrier closes or opens (Rive), the board tile updates without waiting 30 s |
| `route:changed` | the tide-wipe page transition (Motion, `tide`), and a shared element if the route came from a tile |

### Cross-page flows
- **Board → page**: a tile expands into the page header (shared element), and the page opens scrolled to that
  component's state.
- **Finding → fix**: "Prepare fix" goes to the right page with the form filled in and pulsed. After the fix succeeds,
  the board re-reads immediately and the flag lowers.
- **Freeze page → board**: the board's breaker tile shows "in transit" with a dashed edge until the freeze is read back.
- **Logbook → live**: each run links to the live component it exercised ("see this vault now").
- **Landing → app**: the hero's tide rises with scroll. The last section docks into the board: the live tiles slide in
  as the hero water settles to the gauges' level.

## 6. Open decisions and risks

1. **Rive and Lottie assets need authoring.** Rive `.riv` files are made in the Rive editor, and I cannot produce one
   from code. Someone needs to draw the barrier state machine, or we ship the GSAP and SVG fallback, which is designed
   above as a first-class version. Simple Lottie JSON (the bead drop, the loader) I can hand-write. Anything richer
   needs After Effects or LottieFiles, and the licence of any downloaded file must be checked.
2. **Scope against the deadline.** The deadline is 21:00 WAT on Dec 5, about 38 hours away. I suggest:
   - **Core**: tokens, type, mark, palette; restyle the four pages; the shell (nav flag, lighthouses, Notice to
     Mariners); tide-station tiles with gauges; the passage; page transitions; the CSS layers. This uses CSS, Motion,
     GSAP, AutoAnimate, react-spring and anime.js.
   - **Then**: Logbook carousel, Lenis, the Landing scroll story, the Lottie bead.
   - **Stretch**: the R3F hero, the Rive barrier (if the asset exists in time), net flows.
3. **Bundle**: route-level code splitting is required, not optional. The current single bundle is already 665 KB raw.
4. **Licences**:
   - The free-to-use libraries are MIT, with GSAP 3.15 under its standard no-charge licence. The licences were read
     from npm on 2026-12-04.
   - GSAP's licence covers its plugins. It excludes tools that compete with Webflow's visual builder, which does not
     apply here.
   - The fonts are OFL.
5. **Browser support**:
   - CSS scroll-driven animations became Baseline in October 2026 with Firefox 159, per
     [web.dev](https://web.dev/blog/web-platform-10-2026). They are still wrapped in `@supports`, because older
     browsers simply skip them.
   - React Three Fiber 9.8 needs React below 19.4. The app is on 19.3.1.
   - anime.js is now v5; its API will be confirmed when it is installed.

## 7. Build order once this is approved

1. Tokens (`motion/tokens.ts`, CSS variables), fonts, mark, palette, dark mode.
2. Shell: nav, status flag, lighthouses, Notice to Mariners, route transitions, route-level code splitting.
3. Board: tide stations, gauges, severity re-ordering, shared-element expansion.
4. Passage: restyle the transaction runner, the event bus, the cross-chain observation leg.
5. Release, Freeze, Net restyled; icon set; micro-interactions.
6. Logbook and carousel; Lenis and the GSAP scroll story on Landing.
7. Lottie bead; R3F hero; Rive barrier or its fallback; net flows.
8. Reduced-motion pass, performance budget check, real-browser smoke test updated for the new UI.
