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
| Lenis | smooth scrolling on the landing page and the moodboard, driven by GSAP's ticker | app pages with forms and tables |
| GSAP + ScrollTrigger | logo draw, nav highlight, the passage timeline, barrier, net diagram, the Run E pinned story, hero intro (pins rise, Pip runs) | component layout |
| three.js / React Three Fiber | the landing's hero beach (`landing/scene.js`) and the moodboard hero's water contours (`main.js`), each a dynamic import | app pages |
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

| Part | Reference | Ours (`landing.js`, `#nav`) |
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

## Reduced motion

`prefers-reduced-motion: reduce`, or Calm water, gives:
- No Lenis.
- Pinned stories become static stacked sections.
- The hero scene renders one still frame.
- Pins appear without the intro, and Pip stands without running.
- Loops stop.
- Status changes still update instantly. Information never depends on motion.
- Safety timings don't change: hold-to-confirm still needs 1.2 s, timed on its own clock, with a text cue instead of the
  sweep.

## Performance budgets

- **App shell:** ≤ 300 KB gzip. three.js never loads in the app.
- **Landing page:**
  - JS before the scene ≤ 120 KB gzip; total first load ≤ 300 KB. Today it is ~437 KB with WebGL (three.js `+esm` is
    ~153 KB of it) and ~284 KB with `?scene=0`, so the scene is over budget.
  - CLS ≤ 0.05 (today 0.066, from the Geist font swap); no long task over 200 ms after first paint (today one of
    ~400–500 ms at scene start, on SwiftShader).
  - Idle main thread ≤ 5% (today ~3% with `?scene=0`, after pausing off-screen loops).
- **Rendering:** animate only `transform` and `opacity` outside SVG and WebGL. No `filter` on looping SVG.
- **Hero scene:** `powerPreference: "default"`; DPR capped at 1.75, and at 1 on phones (≤ 860 px). It pauses when off
  screen (IntersectionObserver) and renders on demand under Calm water.
- **Live reads:** batched JSON-RPC (one request per chain), every 30 s, with a 12 s timeout. No polling while
  `document.hidden`; a tab that becomes visible re-reads if the last read is over 30 s old. A failure shows Unverified.
