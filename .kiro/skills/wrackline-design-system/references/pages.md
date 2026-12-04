# Pages

## Landing page (`docs/moodboard/landing/index.html`), top to bottom

1. **Hero** (a framed scene, after the user's architecture-site reference): a white frame (`.hero-frame`, 32 px radius,
   14 px padding) around a full-bleed scene card (`.hero-card`, 24 px radius). On it:
   - **Top-left text:** a glass pill with the three chain marks and "8 receipts on the line". Below it the two-tone
     white headline (the grey line is white at 62%), then the support line with the wrack line definition.
   - **Right:** the floating white live panel ("Read a watcher, live.").
   - **The scene:** receipt pins over the beads, and Pip running to the newest bead.
   - **Bento row under the card:** "One stack, three uses." with a "No keys, anywhere" pill, a white card with the live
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
   only.
6. **The board** (`#board`): five live stations plus the dark summary, whose Overall is the worst station.
7. **Why it's different** (`#why`): "Nothing to run. Nothing to trust blindly." One dark feature card spanning two
   rows, six light ones, then an honest comparison table: your own keeper bot vs Wrackline, including what Wrackline
   can't do.
8. **Evidence** (`#evidence`): the eight-run carousel (runs 1, 2, D, E, F, G, H, I), all light cards.
9. **For builders** (`#builders`): six tool cards (SDK, HTTP API, MCP, agent skill, Guardable, deploy.sh), each with an
   honest status pill ("GitHub · npm after audit", "Self-host", "stdio"), then the SDK / MCP / API code tabs. The links
   go to the `devtools-webapp` branch, where 30 tools, 33 routes, `monitorAll` and `deploy.sh` exist; they move to
   `main` when PR #2 merges (decision A4). Guardable links to `main`, where it is identical.
10. **What it doesn't do** (`#limits`): all eight limits from `packages/sdk/src/limits.ts`.
11. **Questions** (`#faq`): seven answers in an accordion. It opens with the nav's timings: 400 ms `power3.out` height,
    items 80 ms later; closes in 140 ms linear. Closed answers are `hidden`.
12. **Close**, then the footer (the user's reference is coming). The footer says the browser reads Lasna and Base
    Sepolia directly from their public RPCs.

The hero frame also carries a **Runs on** strip: the three chain marks, plus a note that the live origins are the
operator's own code.

**Why the headline is top-left, not bottom-left as in the reference:** the receipts lie along the bottom of the scene,
and text there would cover them. "The sky holds the promise, the beach holds the proof."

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
- **Renderer:** `powerPreference: "default"`, DPR ≤ 1.75 (1 on phones).
- **Fallback:** without a WebGL context, or with `?scene=0`, the card gets `.no-webgl`:
  - the card shows a static night gradient made from tokens (`--ink`, `--dark2`, a `--white` tint);
  - the pins, Pip and the tooltip are removed (`display: none`, so they also leave the tab order);
  - a static receipts row (`.receipts`) shows the same eight runs as small links with their colour dots, bottom-left,
    clear of the panel (under the scene on phones);
  - the text and the live panel work as normal.

  Until the scene places its first frame (`.scene-on`), pins and Pip are hidden, so nothing stacks in a corner while
  three.js loads.

## Moodboard (`docs/moodboard/index.html`, draft v2)

Sections 00–13: hero, what changed, core, brand, Pip, system (colour), type, icons and status, components, motion, story,
words, deck, social, and "Your call" (decisions D1–D12). The hero's "4/5" is a labelled snapshot of the live board; the
components board is labelled demo data and stages one failed read, so it says 3/5. Draft v1 (chart-paper style) stays at
`docs/moodboard/v1/` for comparison; it is archived and exempt from the token check.

## The app (`apps/web`)

It still uses functional default styling. It will adopt this system: tokens, nav pill with the wallet CTA, stations,
passage, barrier, pills. Pages: Board, Release, Freeze, Net, plus Evidence. Writes still go through the user's own wallet
after a simulation. Nothing about the safety flow changes for styling.
