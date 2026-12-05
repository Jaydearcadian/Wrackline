# Motion

## The rule

**An animation only advances on an observed fact.** Waypoints, legs, the barrier, the board order and the bead drop
all follow chain reads, never a timer. While the app is waiting, show motion that is honestly "waiting" (a travelling
dot, a pulse). Never show success early.

## Tokens (from `assets/tokens.css`)

| Token | Value | Use |
|---|---|---|
| `--ripple` | 90 ms | press, toggle |
| `--swell` | 180 ms | hover, focus, small state |
| `--wave` | 280 ms | panels, lists, toasts in |
| `--tide` | 520 ms | routes, reveals, input focus fill |
| `--foam-ease` | `cubic-bezier(.22,1,.36,1)` | enter |
| `--undertow` | `cubic-bezier(.64,0,.78,0)` | exit |
| `--slack` | `cubic-bezier(.45,0,.55,1)` | loops |
| buoy spring | stiffness 260, damping 24 (CSS stand-in: `cubic-bezier(.34,1.56,.64,1)` over 900 ms) | gauges, drag, counters |
| mooring spring | stiffness 420, damping 34 | snapping |

Every library reads these values. None uses its own defaults.

## One job per library

| Library | Owns | Never |
|---|---|---|
| CSS transitions | hover, focus, press | layout, sequences |
| CSS keyframes | ambient loops: dot glow, blink, fog, Pip's legs and breath, the pending pulse. They pause while their section is off screen (`pauseOffscreen()` in `art.js` sets `.off-screen`), and they never animate a `filter` on SVG | anything driven by data |
| CSS scroll-driven animations | reveals, the nav's logo ring. Always inside `@supports`, with content visible by default | pinned stories |
| Lenis | smooth scrolling on the landing page and the moodboard, driven by GSAP's ticker (`smoothScroll()` in `shared.js`) | app pages with forms and tables, the docs (decision A24) |
| GSAP + ScrollTrigger | logo draw, nav highlight, the passage timeline, barrier, net diagram, the Run E pinned story, hero intro (pins rise, Pip runs) | component layout |
| three.js / React Three Fiber | the landing's hero beach (`landing/scene.js`) and the moodboard hero's water contours (`main.js`): the vendored minimal build, imported lazily (after load, in view, idle) and never under reduced motion (`pages.md`, "Loading") | app pages |
| Motion (`motion/react`) | route transitions, the board re-sort (`layout`), shared elements (tile to page), dialogs, carousel drag | SVG path work |
| React Spring | gauge levels, counters | mount and unmount |
| AutoAnimate | lists that change: findings, steps, toasts, obligations | custom choreography |
| anime.js | icon micro-motion inside SVGs, status-dot morphs | page-level motion |
| Lottie (`lottie_light`) | bead settle, loader, empty-state loops | anything interactive |
| Rive | **not used** (decision D11): the barrier is SVG + GSAP | |

If time or bundle size forces cuts, drop in this order:
1. React Spring: Motion's springs cover gauges and counters.
2. anime.js: GSAP covers the icons.
3. Lottie: CSS or GSAP covers the bead and loader.
4. three.js: fall back to the static hero gradient.

## Nav drop-down (measured from the user's reference, frame by frame)

The user's reference clip is 2 s at 30 fps. Each value below was measured from its frames, then the timeline was fitted
to them. Our curve stays within ±7% of the reference at every frame between 67 and 300 ms.

| Part | Reference | Ours (`dropNav()` in `shared.js`, `#nav`; landing and docs) |
|---|---|---|
| Shape | The bar itself grows downward into the panel. It's one surface, the page is not pushed, and the width never changes | Same. `.nav-panels` uses `contain: inline-size`; the radius stays 28 px |
| Trigger | Opens ~70–100 ms after the pointer arrives | 80 ms hover intent. Leaving the nav closes a hover-opened menu after 140 ms. A click on a hover-opened trigger pins the menu instead of closing it |
| Page dim | Starts first, reaches ~32% black, 90% of the way by 200 ms | `opacity .32`, 360 ms, `power2.out`, at t=0 |
| Panel open | 36% at 33 ms, 57% at 67 ms, 90% at 200 ms, done by ~370 ms | 400 ms, `power3.out`, starting at 33 ms |
| Items in | Start ~100 ms after the dim, ~90% by 233 ms, settling a few px down | 200 ms, `power1.out`, from y −6 px and 2 px blur, 25 ms stagger, starting at 110 ms |
| Chevron | Points up while open | Rotates 180°, 260 ms, `power3.out` |
| Close | Items vanish in ~60 ms, then the panel collapses almost linearly in ~170 ms | Items 60 ms; panel 140 ms, linear, starting at 15 ms |
| Switch menus | Closes fully, then reopens. The dim dips to ~25% and doesn't clear | A serialised state machine (`request(id)`): close, then open. The dim dips to .075 while switching |

Also: Enter, Space or ArrowDown opens and focuses the first item; Tab walks the items and, past the last, closes the menu
and moves on; Escape closes and returns focus to the trigger (the full contract is in `components.md`, "Nav drop-down
internals"). Clicking the dim, scrolling or tabbing out of the nav closes. On phones, a menu button opens one combined
panel with the same motion.

**Implementation note:** Lenis needs `gsap.ticker.lagSmoothing(0)`. A heavy WebGL frame can starve the ticker, and a
tween created on a stale clock jumps to its end. Call `gsap.ticker.tick()` before building each nav timeline, and keep
the hero scene off the main thread's critical path.

## The app (`apps/web`)

The app has no animation library: CSS transitions and keyframes only, on the same tokens.

| Motion | How | Reduced motion |
|---|---|---|
| Use card hover and focus | border colour and a 2 px lift, `--swell` with `--foam-ease` | colour only, no lift |
| Timeline current step | the disc's halo breathes from 4 px to 7 px over 1.8 s (`tl-pulse`, `--foam-ease`), only under `no-preference` | a static ring |
| Palette open | a short fade and rise | none |
| Sidebar collapse, chevrons | width and rotation transitions | none (`.shell` transitions off) |
| Payout and playground stories | no motion of their own: a step turns green when a read shows it (the observed-fact rule) | the same |

The landing's Run E step rail follows the scrubbed timeline (`onUpdate`), and its rules fade between states over
`--swell`. Under Calm water or reduced motion the story is a static stack and the rail is hidden.

## Reduced motion

`prefers-reduced-motion: reduce`, or Calm water, gives:
- No Lenis.
- Pinned stories become static stacked sections, showing the end state.
- The hero scenes aren't loaded at all: the landing shows the static hero with the receipts row, the moodboard's dark
  card stays plain.
- Pins appear without the intro, and Pip stands without running.
- Loops stop.
- Status changes still update instantly. Information never depends on motion.
- Safety timings don't change: hold-to-confirm still needs 1.2 s, timed on its own clock, with a text cue instead of the
  sweep.

**Followed live (audit F-34).** `motion.calm` in `shared.js` is true when Calm water is on or the OS asks for reduced
motion, and it is read when code runs, never cached at load. Changing either setting applies at once, without a reload:
- one-off motion (nav, FAQ, tabs, carousel, the passage, counters) checks `motion.calm` each time it starts;
- long-lived motion subscribes with `motion.onChange(fn)`: Lenis is destroyed and recreated, the Run E story switches
  between the scrubbed timeline and the static stack, the How it works loop pauses with the receipt shown lit, and a
  running scene freezes on its last frame (or, if it never loaded, starts loading when motion comes back on);
- CSS loops stop through `[data-calm]` and the `prefers-reduced-motion` media query, which are live by nature.

Anything new that animates follows the same two patterns.

## Performance budgets

- **App shell:** ≤ 300 KB gzip. three.js never loads in the app.
- **Landing page** (measured 2026-12-04 in headless Chromium, SwiftShader standing in for a GPU, files served gzip -9):
  - JS before the scene ≤ 120 KB gzip: **86 KB** (GSAP, ScrollTrigger, Lenis, `art.js`, `shared.js`, `landing.js`,
    `scene.js`'s math). Everything before the scene: 164 KB gzip.
  - Total first load ≤ 300 KB: **296 KB gzip** with the scene (259 KB brotli), 164 KB without it. Before the audit
    close-out: about 311 KB, with three.js `+esm` from jsDelivr at 153 KB of it.
  - CLS ≤ 0.05: **0.0001–0.0021**, including with the fonts held back 1.5 s (was 0.011–0.019 here, 0.066 in the audit).
  - No long task over 200 ms after first paint: **not met on SwiftShader**, where scene start is one task of about
    420 ms (was about 700 ms). It is the first draw, which compiles the shaders on the CPU; with
    `KHR_parallel_shader_compile` (most real GPUs) that moves off the main thread. Re-measure on a real mid-range phone.
  - Idle main thread ≤ 5%: **0.7%** at the top with the scene, **3.3%** with `?scene=0` (Pip and the status loops).
    The moodboard is about 11%, nearly all of it the water shader on SwiftShader.
- **Rendering:** animate only `transform` and `opacity` outside SVG and WebGL. No `filter` on looping SVG.
- **Hero scene:** `powerPreference: "default"`; DPR capped at 1.75, and at 1 on phones (≤ 860 px). It pauses when off
  screen (IntersectionObserver). It isn't loaded under Calm water or reduced motion; if either switches on while it runs,
  it freezes on its last frame.
- **Live reads:** batched JSON-RPC (one request per chain, `rpcBatch()` in `shared.js`: each call is `{ key, method,
  params }` and results come back keyed by name, never by position), every 30 s, with a 12 s timeout. No polling while
  `document.hidden`; a tab that becomes visible re-reads if the last read is over 30 s old. A failure shows Unverified.
