// Wrackline moodboard: the drawn assets (mark, Pip, icons, flags). Plain SVG strings, so the same paths can be copied
// into the app as components and animated there.
const INK = "#0F1B2D", SIGNAL = "#B8322A", FOAM = "#FBFAF6", FOG = "#5C626D", TIDE = "#2F6573";
let uid = 0;

// ---------------------------------------------------------------- Mark
// The wave is the tide (an event). The bead is the receipt. The moon is Reactive Network, the force you don't see.
export const WAVE = "M6 40 C 12 34, 18 34, 24 40 S 36 46, 42 40 S 52 35, 58 38";
export function mark({ size = 64, moon = true, ink = INK, bead = SIGNAL, cls = "" } = {}) {
  const id = `mk${uid++}`;
  return `<svg class="mark ${cls}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <defs><mask id="${id}"><rect width="64" height="64" fill="#fff"/><circle cx="47.6" cy="13.6" r="6.6" fill="#000"/></mask></defs>
    ${moon ? `<circle class="mk-moon" cx="44" cy="17" r="7.2" fill="${ink}" mask="url(#${id})"/>` : ""}
    <path class="mk-wave" d="${WAVE}" fill="none" stroke="${ink}" stroke-width="3.4" stroke-linecap="round"/>
    <circle class="mk-bead" cx="42" cy="40" r="4.2" fill="${bead}"/>
  </svg>`;
}
// Favicon: wave and bead only, redrawn heavier so it survives 16 px.
export function favicon({ size = 32, bg = "#F3EDE1", ink = INK } = {}) {
  return `<svg viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">
    <rect width="32" height="32" rx="7" fill="${bg}"/>
    <path d="M4 18.5 C 7.5 13.5, 11 13.5, 14 18.5 S 20 23.5, 23 18.5 S 27.5 14, 29 15.5" fill="none" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>
    <circle cx="23" cy="18.5" r="3.6" fill="${SIGNAL}"/>
  </svg>`;
}

// ---------------------------------------------------------------- Pip, the sanderling
// Five shapes: teardrop body, round head, needle beak, hairline legs, dot eye. One accent: a red leg band (real
// shorebirds are banded this way), which rhymes with the bead in the mark.
const BODY = "M24 46 C 26 58, 42 66, 58 63 C 69 61, 78 55, 87 48 C 77 46.5, 66 42.5, 54 40.5 C 44 39, 33 38.5, 24 46 Z";
const WING = `<path d="M44 49 C 55 46, 69 47, 83 49" fill="none"/><path d="M58 55.5 C 66 54, 75 52, 85.5 49" fill="none"/>`;
const HEAD = (extra = "") => `<g class="head" ${extra}><circle cx="31" cy="38" r="10" fill="${FOAM}"/>
  <path d="M22 40.6 L6.5 46" stroke-width="2.6"/><circle cx="28" cy="35.8" r="1.9" fill="${INK}" stroke="none"/></g>`;
const band = (x1, y1, x2, y2) => `<path d="M${x1} ${y1} L${x2} ${y2}" stroke="${SIGNAL}" stroke-width="3.8" stroke-linecap="butt"/>`;
const LEGS = {
  two: `<path d="M49 63 L48 79 M48 79 L43 80.5 M48 79 L52.5 80.5 M57 62 L59 79 M59 79 L55 80.5 M59 79 L63.5 80.5" fill="none"/>${band(48.6, 68.3, 48.35, 72.6)}`,
  one: `<path d="M49 63 L48 79 M48 79 L43 80.5 M48 79 L52.5 80.5 M57 62 L61 66.5 L57.5 69" fill="none"/>${band(48.6, 68.3, 48.35, 72.6)}`,
  runA: `<g class="run-a"><path d="M49 63 L41 76 L36.5 76 M57 62 L65.5 74.5 L70 74" fill="none"/>${band(45.9, 68.1, 43.7, 71.6)}</g>`,
  runB: `<g class="run-b"><path d="M49 63 L53 78 L57.5 78 M57 62 L55 77 L50.5 77.5" fill="none"/>${band(50.5, 68.6, 51.6, 72.8)}</g>`,
};

export function pip(pose = "stand", { size, cls = "", label } = {}) {
  const w = size ? `width="${size}"` : "";
  const open = (vb = "0 0 100 90") => `<svg class="pip ${cls} ${pose === "run" ? "running" : ""}" viewBox="${vb}" ${w} role="img" aria-label="${label ?? `Pip, ${pose}`}">
    <g stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">`;
  const close = `</g></svg>`;
  const bird = (legs, head = HEAD(), extra = "") => `<g class="bob"><path class="breathe" d="${BODY}" fill="${FOAM}"/>${WING}${head}${extra}</g>${legs}`;
  switch (pose) {
    case "one": return open() + bird(LEGS.one) + close;
    case "run": return open() + `<path d="M90 40 h8 M92 47 h6 M89 54 h5" stroke="${FOG}" stroke-width="1.6"/>` + bird(LEGS.runA + LEGS.runB) + close;
    case "bead": return open() + bird(LEGS.two, HEAD(), `<circle cx="6.2" cy="46.4" r="3.6" fill="${SIGNAL}" stroke="none"/>`) + close;
    case "curious": return open() + bird(LEGS.two, HEAD(`class="head head-scan" transform="rotate(-14 32 46)"`)) + close;
    case "sleep":
      return open() + `<g transform="translate(0 8)"><path class="breathe" d="${BODY}" fill="${FOAM}"/>${WING}
        <circle cx="37" cy="44.5" r="9.6" fill="${FOAM}"/><path d="M31.5 44 q 2.6 2.2 5.2 0" fill="none" stroke-width="1.8"/>
        <path d="M44 41.5 C 48 40, 52 40.5, 55 42" fill="none" stroke-width="2.2"/></g>
        <path d="M50 71 L49.5 79 M58 70 L58.6 79" fill="none"/>${band(49.8, 72.2, 49.65, 75.6)}
        <g fill="${TIDE}" stroke="none" font-family="Fraunces, serif" font-style="italic">
          <text class="z" x="54" y="34" font-size="9">z</text><text class="z" x="61" y="26" font-size="11">z</text><text class="z" x="69" y="17" font-size="13">z</text></g>` + close;
    case "fog":
      return open() + `<g opacity=".42">${bird(LEGS.two)}</g>
        <g stroke="${FOG}" stroke-width="3" opacity=".7" fill="none">
          <path class="fogband" d="M-4 44 q 10 -6 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0"/>
          <path class="fogband" d="M-8 58 q 10 -6 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0"/>
          <path class="fogband" d="M-2 72 q 10 -6 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0" opacity=".6"/></g>` + close;
    case "alone":
      return `<svg class="pip ${cls}" viewBox="0 0 300 90" ${w} role="img" aria-label="${label ?? "Pip alone on an empty beach"}">
        <path d="M0 80 C 60 74, 120 84, 180 79 S 260 74, 300 78" fill="none" stroke="${INK}" stroke-width="1.6"/>
        <path d="M0 87 C 70 82, 150 90, 300 85" fill="none" stroke="${TIDE}" stroke-width="1" opacity=".5"/>
        <g transform="translate(206 49) scale(.36)" stroke="${INK}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${bird(LEGS.one)}</g>
        <circle cx="76" cy="76.5" r="1.6" fill="${FOG}"/><circle cx="120" cy="80" r="1.2" fill="${FOG}"/></svg>`;
    default: return open() + bird(LEGS.two) + close;
  }
}

// ---------------------------------------------------------------- Icons (24 grid, 1.5 stroke)
export const ICONS = {
  Reactive: `<path class="m-moon" d="M15.5 3.5a8.5 8.5 0 1 0 5 14.6A7.2 7.2 0 0 1 15.5 3.5z"/>`,
  Chain: `<path d="M8.5 21L10 10h4l1.5 11z"/><path d="M9.5 10h5"/><rect x="10.25" y="6.5" width="3.5" height="3.5"/><path d="M9.75 6.5L12 4l2.25 2.5"/><path d="M3 7.5l5 1M21 7.5l-5 1"/><path d="M6.5 21h11"/>`,
  Release: `<path d="M4 21V7M20 21V7M3 7h18"/><g class="m-gate"><path d="M7 11h10v6H7z"/><path d="M12 11v6"/></g><path d="M2.5 21h19"/>`,
  Freeze: `<path d="M5 21V4M19 21V4"/><g class="m-barrier"><path d="M5 9h14v5H5z"/><path d="M9 9v5M13 9v5"/></g><path d="M2 18c2.5-1.6 4.5 1.6 7 0s4.5 1.6 7 0 3.5 1.2 6 0"/>`,
  Net: `<g class="m-cur1"><path d="M3 9h14"/><path d="M14 6l3 3-3 3"/></g><g class="m-cur2"><path d="M21 15H7"/><path d="M10 12l-3 3 3 3"/></g>`,
  Wallet: `<g class="m-buoy"><path d="M12 3v3.5"/><path d="M8 11a4 4 0 0 1 8 0v2.5H8z"/><path d="M6.5 13.5h11L16 17.5H8z"/></g><path d="M2.5 21c2.4-1.6 4.6 1.6 7 0s4.6 1.6 7 0 3.6 1.2 5 0"/>`,
  Gauge: `<rect x="9" y="3" width="6" height="18" rx="3"/><path d="M9 14h6"/><path d="M5.5 8h2M5.5 12h2M5.5 16h2"/>`,
  Logbook: `<path d="M5 4.5h11a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/><path d="M9 8.5h6"/>`,
  Receipt: `<path d="M2.5 13.5c3-3 6 3 9.5 0s6.5 3 9.5 0"/><circle class="m-bead" cx="12" cy="13.5" r="2.2" fill="${SIGNAL}" stroke="none"/>`,
  Notice: `<path d="M12 3.5l9 16H3z"/><path d="M12 10v4.5M12 17.2v.3"/>`,
  Unknown: `<path d="M3 9c2.5-1.6 4.5 1.6 7 0s4.5 1.6 7 0 3 1.2 4 .5"/><path d="M3 14c2.5-1.6 4.5 1.6 7 0s4.5 1.6 7 0 3 1.2 4 .5" opacity=".6"/><path d="M12 3v1.5M12 18.5V21" stroke-dasharray="1.5 2"/>`,
  Explorer: `<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4.5"/>`,
};
export const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

// ---------------------------------------------------------------- Status flags (coastal warning display)
export function flag(status, size = 64) {
  const staff = (dash = false) => `<line x1="14" y1="6" x2="14" y2="58" stroke="${dash ? FOG : INK}" stroke-width="2.5" ${dash ? 'stroke-dasharray="4 4"' : ""}/>`;
  const svg = (inner) => `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">${inner}</svg>`;
  switch (status) {
    case "ok": return svg(`${staff()}<circle cx="32" cy="20" r="9" fill="none" stroke="#2F6B4F" stroke-width="2.8"/><path d="M27.5 20.2l3 3 6-6" stroke="#2F6B4F" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
    case "info": return svg(`${staff()}<rect class="flutter" x="14" y="8" width="26" height="15" fill="${TIDE}"/>`);
    case "warning": return svg(`${staff()}<path class="flutter" d="M14 8 L46 16.5 L14 25 Z" fill="#8F5408"/>`);
    case "critical": return svg(`${staff()}<g class="flutter fast"><rect x="14" y="8" width="30" height="23" fill="${SIGNAL}"/><rect x="24" y="14.5" width="10" height="10" fill="${INK}"/></g>`);
    default: return svg(`${staff(true)}<g class="fogline" stroke="${FOG}" stroke-width="2.6" fill="none"><path d="M2 30 q 8 -6 16 0 t 16 0 t 16 0 t 16 0"/><path d="M-2 40 q 8 -6 16 0 t 16 0 t 16 0 t 16 0" opacity=".55"/></g>`);
  }
}

// Fill every [data-art] placeholder in the page.
export function paint(root = document) {
  root.querySelectorAll("[data-art]").forEach((el) => {
    const [kind, arg, extra] = el.dataset.art.split(":");
    if (kind === "pip") el.innerHTML = pip(arg, { label: el.dataset.label });
    else if (kind === "mark") el.innerHTML = mark({ size: Number(extra || 64), moon: arg !== "nomoon", ink: el.dataset.ink, bead: el.dataset.bead });
    else if (kind === "fav") el.innerHTML = favicon({ size: Number(arg), bg: el.dataset.bg, ink: el.dataset.ink });
    else if (kind === "icon") el.innerHTML = icon(arg);
    else if (kind === "flag") el.innerHTML = flag(arg, Number(extra || 64));
  });
}
