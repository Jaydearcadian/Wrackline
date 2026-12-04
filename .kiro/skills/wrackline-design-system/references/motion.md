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
| CSS keyframes | ambient loops: dot glow, blink, fog, Pip's legs and breath, the pending pulse | anything driven by data |
| CSS scroll-driven animations | reveals, the nav's logo ring. Always inside `@supports`, with content visible by default | pinned stories |
| Lenis | smooth scrolling on the landing page only, driven by GSAP's ticker | app pages with forms and tables |
| GSAP + ScrollTrigger | logo draw, nav highlight, the passage timeline, barrier, net diagram, the Run E pinned story, hero intro (pins rise, Pip runs) | component layout |
| three.js / React Three Fiber | the hero beach scene, landing only (`landing/scene.js`) | app pages |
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

## Reduced motion

`prefers-reduced-motion: reduce`, or Calm water, gives:
- No Lenis.
- Pinned stories become static stacked sections.
- The hero scene renders one still frame.
- Pins appear without the intro, and Pip stands without running.
- Loops stop.
- Status changes still update instantly. Information never depends on motion.

## Performance budgets

- **App shell:** ≤ 300 KB gzip. three.js loads on the landing page only, as a dynamic import.
- **Rendering:** animate only `transform` and `opacity` outside SVG and WebGL.
- **Hero scene:** DPR capped at 1.75. It pauses when off screen (IntersectionObserver) and renders on demand under Calm
  water.
- **Live reads:** batched JSON-RPC (one request per chain), every 30 s, with a 12 s timeout. A failure shows
  Unverified.
