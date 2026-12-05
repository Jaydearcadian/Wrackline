// Wrackline moodboard v2: drawn assets (mark, Pip, icons, status dots). Plain SVG strings so the same paths move into the
// app as components. Same drawings as v1, recoloured for the neutral + pop system, with a dark variant for dark cards.
// Themes: a drawing's ink is currentColor and its white parts carry class "a-p" (styles.css fills them with --paper), so
// it follows the theme and the surface it sits on. The literal fill stays as a fallback. The vivid pops, the hero tiles'
// greys and the Run E stage (imagery, dark in both themes) keep their literals. `C` is for scripts (canvas, GSAP).
export const C = {
  ink: "#141414", ink2: "#5C5C5C", ink3: "#8A8A8A", white: "#FFFFFF", card: "#FBFBFA", dark: "#1C1C1C", dark2: "#262626", onDark: "#F2F2F2", onDark2: "#A6A6A6",
  red: "#FF4A2B", green: "#2BD566", amber: "#FFB020", teal: "#12C2CF", blue: "#0052FF", eth: "#627EEA", grey: "#9A9A9A",
};
let uid = 0;
// The on-dark variant: light lines, dark body. .art-dark sets currentColor to --on-dark and --paper to --dark2.
const PAPER = `fill="${C.white}"`;
const darkify = (svg) => svg.replace(/^<svg class="/, '<svg class="art-dark ').replaceAll(PAPER, `fill="${C.dark2}"`);

// ---------------------------------------------------------------- Mark
// The wave is the tide (an event). The bead is the receipt. The moon is Reactive Network, the force you don't see.
export const WAVE = "M6 40 C 12 34, 18 34, 24 40 S 36 46, 42 40 S 52 35, 58 38";
/** `ink` defaults to currentColor: the nav's white logo disc sets it to --on-light, the page to --ink. */
export function mark({ size = 64, moon = true, ink = "currentColor", cls = "" } = {}) {
  const id = `mk${uid++}`;
  return `<svg class="mark ${cls}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <defs><mask id="${id}"><rect width="64" height="64" fill="#fff"/><circle cx="47.6" cy="13.6" r="6.6" fill="#000"/></mask></defs>
    ${moon ? `<circle class="mk-moon" cx="44" cy="17" r="7.2" fill="${ink}" mask="url(#${id})"/>` : ""}
    <path class="mk-wave" d="${WAVE}" fill="none" stroke="${ink}" stroke-width="3.6" stroke-linecap="round"/>
    <circle class="mk-bead" cx="42" cy="40" r="4.6" fill="${C.red}"/>
  </svg>`;
}
// The mark in a circle: the nav's left button, the app icon, the avatar on socials.
export function badge({ size = 40, light = true } = {}) {
  return `<span class="badge-mark ${light ? "light" : "dark"}" style="width:${size}px;height:${size}px">${mark({ size: size * 0.72, ink: light ? "currentColor" : C.onDark })}</span>`;
}
export function favicon({ size = 32, dark = false } = {}) {
  const bg = dark ? C.dark : C.white, ink = dark ? C.onDark : C.ink;
  return `<svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true"><circle cx="16" cy="16" r="16" fill="${bg}"/>
    <path d="M5 18 C 8.2 13.6, 11.2 13.6, 14 18 S 19.6 22.4, 22.4 18 S 26.4 14.2, 27.6 15.4" fill="none" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>
    <circle cx="22.4" cy="18" r="3.6" fill="${C.red}"/></svg>`;
}

// ---------------------------------------------------------------- Pip, the sanderling
const BODY = "M24 46 C 26 58, 42 66, 58 63 C 69 61, 78 55, 87 48 C 77 46.5, 66 42.5, 54 40.5 C 44 39, 33 38.5, 24 46 Z";
const WING = `<path d="M44 49 C 55 46, 69 47, 83 49" fill="none"/><path d="M58 55.5 C 66 54, 75 52, 85.5 49" fill="none"/>`;
const HEAD = (extra = "") => `<g class="head" ${extra}><circle class="a-p" cx="31" cy="38" r="10" ${PAPER}/>
  <path d="M22 40.6 L6.5 46" stroke-width="2.6"/><circle cx="28" cy="35.8" r="1.9" fill="currentColor" stroke="none"/></g>`;
const band = (x1, y1, x2, y2) => `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${C.red}" stroke-width="3.8" stroke-linecap="butt"/>`;
const LEGS = {
  two: `<path d="M49 63 L48 79 M48 79 L43 80.5 M48 79 L52.5 80.5 M57 62 L59 79 M59 79 L55 80.5 M59 79 L63.5 80.5" fill="none"/>${band(48.6, 68.3, 48.35, 72.6)}`,
  one: `<path d="M49 63 L48 79 M48 79 L43 80.5 M48 79 L52.5 80.5 M57 62 L61 66.5 L57.5 69" fill="none"/>${band(48.6, 68.3, 48.35, 72.6)}`,
  runA: `<g class="run-a"><path d="M49 63 L41 76 L36.5 76 M57 62 L65.5 74.5 L70 74" fill="none"/>${band(45.9, 68.1, 43.7, 71.6)}</g>`,
  runB: `<g class="run-b"><path d="M49 63 L53 78 L57.5 78 M57 62 L55 77 L50.5 77.5" fill="none"/>${band(50.5, 68.6, 51.6, 72.8)}</g>`,
};
/** Pip in a pose. `hidden: true` marks Pip decorative (aria-hidden), for places where a status pill already says the state. */
export function pip(pose = "stand", { size, cls = "", label, dark = false, hidden = false } = {}) {
  const w = size ? `width="${size}"` : "";
  const a11y = (l) => (hidden ? `aria-hidden="true"` : `role="img" aria-label="${l}"`);
  const open = (vb = "0 0 100 90") => `<svg class="pip ${cls} ${pose === "run" ? "running" : ""}" viewBox="${vb}" ${w} ${a11y(label ?? `Pip, ${pose}`)}>
    <g stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">`;
  const close = `</g></svg>`;
  const bird = (legs, head = HEAD(), extra = "") => `<g class="bob"><path class="breathe a-p" d="${BODY}" ${PAPER}/>${WING}${head}${extra}</g>${legs}`;
  let s;
  switch (pose) {
    case "one": s = open() + bird(LEGS.one) + close; break;
    case "run": s = open() + `<path d="M90 40 h8 M92 47 h6 M89 54 h5" stroke="${C.grey}" stroke-width="1.6"/>` + bird(LEGS.runA + LEGS.runB) + close; break;
    case "bead": s = open() + bird(LEGS.two, HEAD(), `<circle cx="6.2" cy="46.4" r="3.8" fill="${C.red}" stroke="none"/>`) + close; break;
    case "curious": s = open() + bird(LEGS.two, HEAD(`class="head head-scan" transform="rotate(-14 32 46)"`)) + close; break;
    case "sleep":
      s = open() + `<g transform="translate(0 8)"><path class="breathe a-p" d="${BODY}" ${PAPER}/>${WING}
        <circle class="a-p" cx="37" cy="44.5" r="9.6" ${PAPER}/><path d="M31.5 44 q 2.6 2.2 5.2 0" fill="none" stroke-width="1.8"/>
        <path d="M44 41.5 C 48 40, 52 40.5, 55 42" fill="none" stroke-width="2.2"/></g>
        <path d="M50 71 L49.5 79 M58 70 L58.6 79" fill="none"/>${band(49.8, 72.2, 49.65, 75.6)}
        <g fill="${C.grey}" stroke="none" font-family="Geist, sans-serif" font-weight="600">
          <text class="z" x="54" y="34" font-size="9">z</text><text class="z" x="61" y="26" font-size="11">z</text><text class="z" x="69" y="17" font-size="13">z</text></g>` + close; break;
    case "fog":
      s = open() + `<g opacity=".38">${bird(LEGS.two)}</g>
        <g stroke="${C.grey}" stroke-width="3" opacity=".8" fill="none">
          <path class="fogband" d="M-4 44 q 10 -6 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0"/>
          <path class="fogband" d="M-8 58 q 10 -6 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0"/>
          <path class="fogband" d="M-2 72 q 10 -6 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0" opacity=".6"/></g>` + close; break;
    case "alone":
      s = `<svg class="pip ${cls}" viewBox="0 0 300 90" ${w} ${a11y(label ?? "Pip alone on an empty beach")}>
        <path d="M0 80 C 60 74, 120 84, 180 79 S 260 74, 300 78" fill="none" stroke="currentColor" stroke-width="1.6"/>
        <g transform="translate(206 49) scale(.36)" stroke="currentColor" stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round">${bird(LEGS.one)}</g>
        <circle cx="76" cy="76.5" r="1.6" fill="${C.grey}"/><circle cx="120" cy="80" r="1.2" fill="${C.grey}"/></svg>`; break;
    default: s = open() + bird(LEGS.two) + close;
  }
  return dark ? darkify(s) : s;
}

// ---------------------------------------------------------------- Icons (24 grid, 1.6 stroke)
export const ICONS = {
  Reactive: `<path class="m-moon" d="M15.5 3.5a8.5 8.5 0 1 0 5 14.6A7.2 7.2 0 0 1 15.5 3.5z"/>`,
  Chain: `<path d="M8.5 21L10 10h4l1.5 11z"/><path d="M9.5 10h5"/><rect x="10.25" y="6.5" width="3.5" height="3.5"/><path d="M9.75 6.5L12 4l2.25 2.5"/><path d="M3 7.5l5 1M21 7.5l-5 1"/><path d="M6.5 21h11"/>`,
  Release: `<path d="M4 21V7M20 21V7M3 7h18"/><g class="m-gate"><path d="M7 11h10v6H7z"/><path d="M12 11v6"/></g><path d="M2.5 21h19"/>`,
  Freeze: `<path d="M5 21V4M19 21V4"/><g class="m-barrier"><path d="M5 9h14v5H5z"/><path d="M9 9v5M13 9v5"/></g><path d="M2 18c2.5-1.6 4.5 1.6 7 0s4.5 1.6 7 0 3.5 1.2 6 0"/>`,
  Net: `<g class="m-cur1"><path d="M3 9h14"/><path d="M14 6l3 3-3 3"/></g><g class="m-cur2"><path d="M21 15H7"/><path d="M10 12l-3 3 3 3"/></g>`,
  Wallet: `<g class="m-buoy"><path d="M12 3v3.5"/><path d="M8 11a4 4 0 0 1 8 0v2.5H8z"/><path d="M6.5 13.5h11L16 17.5H8z"/></g><path d="M2.5 21c2.4-1.6 4.6 1.6 7 0s4.6 1.6 7 0 3.6 1.2 5 0"/>`,
  Gauge: `<rect x="9" y="3" width="6" height="18" rx="3"/><path d="M9 14h6"/><path d="M5.5 8h2M5.5 12h2M5.5 16h2"/>`,
  Evidence: `<path d="M5 4.5h11a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/><path d="M9 8.5h6"/>`,
  Receipt: `<path d="M2.5 13.5c3-3 6 3 9.5 0s6.5 3 9.5 0"/><circle class="m-bead" cx="12" cy="13.5" r="2.4" fill="${C.red}" stroke="none"/>`,
  Limits: `<path d="M12 3.5l9 16H3z"/><path d="M12 10v4.5M12 17.2v.3"/>`,
  Unknown: `<path d="M3 9c2.5-1.6 4.5 1.6 7 0s4.5 1.6 7 0 3 1.2 4 .5"/><path d="M3 14c2.5-1.6 4.5 1.6 7 0s4.5 1.6 7 0 3 1.2 4 .5" opacity=".6"/><path d="M12 3v1.5M12 18.5V21" stroke-dasharray="1.5 2"/>`,
  Explorer: `<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4.5"/>`,
};
export const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

// ---------------------------------------------------------------- Status: a pill with a shaped, glowing dot
// The shape carries the meaning without colour: circle ok, diamond info, triangle warning, square critical,
// dashed ring unknown. The glow is the "pop".
export const STATUS = {
  ok: { word: "OK", color: C.green, shape: "circle" },
  info: { word: "Note", color: C.blue, shape: "diamond" },
  warning: { word: "Warning", color: C.amber, shape: "triangle" },
  critical: { word: "Critical", color: C.red, shape: "square" },
  unknown: { word: "Unverified", color: C.grey, shape: "ring" },
  net: { word: "Net", color: C.teal, shape: "diamond" },
};
export function dot(status, size = 10) {
  const s = STATUS[status], c = s.color, h = size / 2, g = `g${uid++}`;
  const shape = {
    circle: `<circle cx="${h}" cy="${h}" r="${h}" fill="${c}"/>`,
    diamond: `<rect x="${h * 0.3}" y="${h * 0.3}" width="${size * 0.7}" height="${size * 0.7}" fill="${c}" transform="rotate(45 ${h} ${h})"/>`,
    triangle: `<path d="M${h} 0 L${size} ${size} L0 ${size} Z" fill="${c}"/>`,
    square: `<rect width="${size}" height="${size}" rx="1.5" fill="${c}"/>`,
    ring: `<circle cx="${h}" cy="${h}" r="${h - 1}" fill="none" stroke="${c}" stroke-width="1.6" stroke-dasharray="2 1.6"/>`,
  }[s.shape];
  // The glow is a static radial halo, not a CSS drop-shadow: a filter on an SVG whose child breathes is re-rasterised every
  // frame (audit F-11). Unknown gets no glow, because a failed read must never look calm.
  const halo = s.shape === "ring" ? "" : `<defs><radialGradient id="${g}"><stop offset=".35" stop-color="${c}" stop-opacity=".5"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs><circle class="halo" cx="${h}" cy="${h}" r="${size}" fill="url(#${g})"/>`;
  return `<svg class="sdot sdot-${status}" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">${halo}${shape}</svg>`;
}
export const statusPill = (status, text) => `<span class="st st-${status}">${dot(status)}<span>${text ?? STATUS[status].word}</span></span>`;

// ---------------------------------------------------------------- Chain marks (official, unmodified: assets/logos/SOURCES.md)
export const CHAIN_MARK = {
  // `scale` balances the marks optically on the disc: the Base square reads heavier than the diamond or the ring.
  sepolia: { name: "Ethereum Sepolia", file: "ethereum.svg", scale: 0.64 },
  base: { name: "Base Sepolia", file: "base.svg", scale: 0.44 },
  // `dark`: the official variant for dark backgrounds, shown on the dark theme's disc (styles.css .cm-l / .cm-d).
  lasna: { name: "Reactive Lasna", file: "reactive.svg", dark: "reactive-on-dark.svg", scale: 0.7 },
};
export const chainSrc = (key, file = CHAIN_MARK[key].file) => new URL(`./assets/logos/${file}`, import.meta.url).href;
/** The <img> tags inside a chain disc: one, or the light and the on-dark variant when the mark has both (CSS shows one).
 *  `src(file)` makes the URL, so the docs build and the footer can write relative paths. */
export function chainImgs(key, px, { src = (f) => chainSrc(key, f), alt = "", extra = ' loading="lazy" decoding="async"' } = {}) {
  const m = CHAIN_MARK[key], img = (f, cls) => `<img${cls ? ` class="${cls}"` : ""} src="${src(f)}" alt="${alt}" width="${px}" height="${px}"${extra} />`;
  return m.dark ? img(m.file, "cm-l") + img(m.dark, "cm-d") : img(m.file);
}
/** A chain's official mark on its own disc (white, or the dark theme's lifted grey). `label` adds the chain's name for screen readers. */
export const chainLogo = (key, size = 18, { label = false } = {}) =>
  `<span class="cmark" style="width:${size}px;height:${size}px">${chainImgs(key, Math.round(size * CHAIN_MARK[key].scale), { alt: label ? CHAIN_MARK[key].name : "" })}</span>`;

// Fill every [data-art] placeholder.
export function paint(root = document) {
  root.querySelectorAll("[data-art]").forEach((el) => {
    const [kind, arg, extra] = el.dataset.art.split(":");
    const dark = "dark" in el.dataset;
    if (kind === "pip") el.innerHTML = pip(arg, { label: el.dataset.label, dark });
    else if (kind === "mark") el.innerHTML = mark({ size: Number(extra || 64), moon: arg !== "nomoon", ink: dark ? C.onDark : "currentColor" });
    else if (kind === "badge") el.innerHTML = badge({ size: Number(arg || 40), light: !dark });
    else if (kind === "fav") el.innerHTML = favicon({ size: Number(arg), dark });
    else if (kind === "icon") el.innerHTML = icon(arg);
    else if (kind === "status") el.innerHTML = statusPill(arg, el.dataset.text);
    // data-decorative: the chain's name is printed next to the mark, so the image needs no name of its own.
    else if (kind === "chain") el.outerHTML = chainLogo(arg, Number(extra || 26), { label: !("decorative" in el.dataset) });
    else if (kind === "story") el.innerHTML = storyStage();
  });
}

/** A colour from the palette with an alpha, for script-driven styles (GSAP tweens, canvas). CSS uses color-mix() instead. */
export const alpha = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${a})`;

/** Pause the infinite CSS loops (Pip, status glows, pulses) inside any of `selector` while it is off screen (audit F-11).
 *  styles.css: `.off-screen *:not(.reveal) { animation-play-state: paused }`. Scroll-driven reveals are left alone. */
export function pauseOffscreen(selector = "main > section, .story") {
  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle("off-screen", !e.isIntersecting)), { rootMargin: "120px 0px" });
  document.querySelectorAll(selector).forEach((el) => io.observe(el));
}

// ---------------------------------------------------------------- The Run E stage (landing and moodboard share it)
// The dark SVG beside the pinned story's captions. Its ids (#ev, #s-awake, #s-asleep, #s-tube, #s-fuel, #s-debt, #s-card)
// are what storyTimeline() in shared.js animates. The tube starts empty: Run E's watch was deployed with 0 REACT.
export const storyStage = () => `<svg viewBox="0 0 640 360" role="img" aria-label="A watch deployed with no REACT hears one event, falls into debt and falls asleep, and the next event passes it by">
  <rect width="640" height="360" rx="18" fill="${C.dark}"/>
  <path d="M0 262 C 80 250, 160 272, 240 262 S 400 250, 480 262 S 600 272, 640 262" fill="none" stroke="${C.onDark}" stroke-width="2"/>
  <path d="M0 300 C 120 290, 260 310, 380 298 S 560 290, 640 300" fill="none" stroke="${C.teal}" stroke-width="1.2" opacity=".4"/>
  <g id="ev"><circle class="e" cx="-20" cy="255" r="7" fill="${C.blue}"/><circle class="e" cx="-20" cy="255" r="7" fill="${C.blue}"/></g>
  <g id="s-awake" class="pip" transform="translate(262 128) scale(1.5)"></g>
  <g id="s-asleep" class="pip" transform="translate(262 128) scale(1.5)" opacity="0"></g>
  <g transform="translate(548 92)">
    <rect id="s-tube" x="0" y="0" width="28" height="170" rx="14" fill="${C.dark2}" stroke="${C.onDark}" stroke-width="1.5"/>
    <clipPath id="tubeclip"><rect x="2" y="2" width="24" height="166" rx="12"/></clipPath>
    <rect id="s-fuel" x="0" y="170" width="28" height="0" fill="${C.onDark}" clip-path="url(#tubeclip)"/>
    <line x1="-6" x2="34" y1="140" y2="140" stroke="${C.red}" stroke-width="2"/>
    <text x="14" y="194" text-anchor="middle" font-family="Geist" font-size="11" font-weight="600" fill="${C.onDark2}" letter-spacing=".8">0 REACT</text>
    <text id="s-debt" x="14" y="212" text-anchor="middle" font-family="Geist" font-size="11" font-weight="600" fill="${C.red}" opacity="0">owes 0.0188</text>
  </g>
  <g id="s-card" opacity="0" transform="translate(36 34)">
    <rect width="300" height="92" rx="16" fill="${C.card}"/>
    <rect x="16" y="16" width="10" height="10" rx="1.5" fill="${C.red}"/>
    <text x="34" y="25.5" font-family="Geist" font-size="10.5" font-weight="600" letter-spacing="1" fill="${C.ink}">CRITICAL</text>
    <text x="16" y="52" font-family="Geist" font-size="16" font-weight="600" fill="${C.ink}">Wrackline (failure demo)</text>
    <text x="16" y="74" font-family="Geist" font-size="12.5" fill="${C.ink2}">Owes 0.0188 REACT. Run E's fix: top up 1 REACT</text>
  </g>
</svg>`;

// ---------------------------------------------------------------- Hero row tiles (landing): the three uses, drawn on the tile
// On the tile's own surface on purpose: the hero frame's one dark surface is the scene itself (decision A1 in the skill: at
// most one dark card per view). Ink is currentColor and the white parts are --paper, so they follow the theme.
const TILE = (body) => `<svg viewBox="0 0 220 230" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${body}</svg>`;
export const TILE_ART = {
  release: TILE(`<path d="M0 150 q 18 -7 36 0 t 36 0 t 36 0 t 36 0 t 36 0 t 36 0 t 36 0" stroke="${C.teal}" stroke-width="2" fill="none" opacity=".55"/>
    <rect x="58" y="54" width="7" height="110" rx="2" fill="currentColor"/><rect x="155" y="54" width="7" height="110" rx="2" fill="currentColor"/><rect x="52" y="48" width="116" height="8" rx="4" fill="currentColor"/>
    <rect x="65" y="68" width="45" height="64" rx="3" class="a-p" ${PAPER} stroke="currentColor" stroke-width="1.8"/><rect x="110" y="68" width="45" height="64" rx="3" class="a-p" ${PAPER} stroke="currentColor" stroke-width="1.8"/>
    <circle cx="110" cy="100" r="9" fill="${C.green}"/>`),
  freeze: TILE(`<rect x="0" y="96" width="104" height="80" fill="${C.ink3}" opacity=".28"/><rect x="116" y="138" width="104" height="38" fill="${C.ink3}" opacity=".28"/>
    <rect x="98" y="30" width="7" height="146" rx="2" fill="currentColor"/><rect x="115" y="30" width="7" height="146" rx="2" fill="currentColor"/>
    <rect x="105" y="92" width="10" height="56" rx="2" fill="${C.red}"/>`),
  net: TILE(`<g stroke="${C.ink3}" stroke-width="2" fill="none"><path d="M44 80 C 90 50, 130 50, 176 80"/><path d="M182 98 C 176 136, 136 148, 116 146"/><path d="M104 146 C 72 146, 42 130, 38 98"/></g>
    <g stroke="${C.teal}" stroke-width="3" fill="none"><path d="M48 86 C 92 74, 128 74, 172 84"/><path d="M44 100 C 62 128, 82 138, 104 140"/></g>
    <g class="a-p" ${PAPER} stroke="currentColor" stroke-width="1.8"><circle cx="38" cy="88" r="12"/><circle cx="182" cy="88" r="12"/><circle cx="110" cy="146" r="12" fill="currentColor"/></g>`),
};
