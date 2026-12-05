import { useEffect, useRef } from "react";

/**
 * The main panel's backdrop: Wrackline's night beach (moonlit sky with clouds, a dark sea with the moon's glint, foam,
 * the sand and the wrack line with a few receipt beads) as a small ordered-dither pixel image, scaled up with crisp
 * pixels. Drawn once into a 320×180 canvas: no network image, no WebGL, no animation (so nothing to switch off under
 * reduced motion). Greyscale from the tokens; the beads are the only colour.
 */
export const BACKDROP_W = 320;
export const BACKDROP_H = 180;

type RGB = [number, number, number];

function hexToRgb(v: string): RGB | undefined {
  const m = /^#([0-9a-f]{6})$/i.exec(v.trim());
  if (!m) return undefined;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Token colours from the stylesheet. Returns undefined (and the panel keeps its plain token background) if unreadable. */
function tokens(el: Element) {
  const cs = getComputedStyle(el);
  const get = (n: string) => hexToRgb(cs.getPropertyValue(n));
  const t = { ink: get("--ink"), dark2: get("--dark2"), onDark2: get("--on-dark2"), onDark: get("--on-dark"), red: get("--red"), green: get("--green"), teal: get("--teal") };
  return Object.values(t).every(Boolean) ? (t as Record<keyof typeof t, RGB>) : undefined;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const s = (t: number) => t * t * (3 - 2 * t);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * s(xf) + (c - a) * s(yf) + (a - b - c + d) * s(xf) * s(yf);
}
const fbm = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15;
const smooth = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** Luminance of the scene at (x, y), 0..1, plus an optional bead colour. Pure: also used by the unit test. */
export function sceneAt(x: number, y: number, W = BACKDROP_W, H = BACKDROP_H): { l: number; bead?: "red" | "green" | "teal" } {
  const horizon = H * 0.5;
  const shore = H * 0.69 + 2.4 * Math.sin(x / 23) + 1.2 * Math.sin(x / 7.3);
  const wrack = H * 0.83 + 2 * Math.sin(x / 17 + 1) + (noise(x / 5, 3) - 0.5) * 2.4;
  const mx = W * 0.76, my = H * 0.2;
  const dm = Math.hypot(x - mx, (y - my) * 1.05);
  if (y < horizon) {
    let l = 0.05 + 0.13 * Math.pow(y / horizon, 1.6);
    const halo = Math.exp(-(dm * dm) / (2 * 34 * 34));
    l += 0.22 * halo;
    const cloud = smooth(0.52, 0.72, fbm(x / 46, y / 13 + 4)) * smooth(horizon, horizon * 0.55, y);
    l = l + (0.24 + 0.38 * halo - l) * cloud * 0.8;
    if (dm < 9.5) {
      // A crescent: the moon disc minus an offset disc.
      const inner = Math.hypot(x - (mx + 4.2), y - (my - 2.2));
      l = inner < 8.2 ? l : 0.95;
    }
    if (cloud < 0.05 && dm > 14 && y < horizon * 0.8 && hash(x, y) > 0.9965) l = 0.62;
    return { l };
  }
  if (y < shore) {
    const depth = (y - horizon) / (shore - horizon);
    let l = 0.08 + 0.06 * depth + 0.035 * Math.sin(y * 1.9 + Math.sin(x / 9) * 2.2);
    const spread = 4 + depth * 22;
    const glint = Math.exp(-((x - mx) * (x - mx)) / (spread * spread)) * (hash(Math.floor(x / 2), Math.floor(y)) > 0.35 ? 1 : 0.25);
    l += 0.5 * glint * (1 - depth * 0.5);
    if (shore - y < 2.2 && noise(x / 3, y) > 0.3) l = 0.78; // foam at the edge
    return { l: Math.min(1, l) };
  }
  const sandDepth = (y - shore) / (H - shore);
  let l = y - shore < 7 ? 0.2 + 0.05 * noise(x / 4, y) : 0.27 + 0.07 * fbm(x / 7, y / 3) - 0.06 * sandDepth;
  if (Math.abs(y - wrack) < 1.2 + noise(x / 3, 7) * 1.6) {
    l = 0.09;
    const slot = Math.floor(x / 37);
    const bx = slot * 37 + 18;
    if (Math.abs(x - bx) < 1.1 && Math.abs(y - wrack) < 1.1 && hash(slot, 1) > 0.45) return { l, bead: (["red", "green", "teal"] as const)[slot % 3] };
  }
  return { l };
}

/** Draw the scene into `canvas` with an ordered dither over a few greys between the tokens. */
export function drawBackdrop(canvas: HTMLCanvasElement): boolean {
  const t = tokens(canvas);
  const ctx = canvas.getContext("2d");
  if (!t || !ctx) return false;
  const W = BACKDROP_W, H = BACKDROP_H;
  canvas.width = W;
  canvas.height = H;
  const greys: RGB[] = [t.ink, mix(t.ink, t.dark2, 0.6), t.dark2, mix(t.dark2, t.onDark2, 0.45), t.onDark2, t.onDark];
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const s = sceneAt(x, y);
      let c: RGB;
      if (s.bead) c = t[s.bead];
      else {
        const v = Math.min(0.999, Math.max(0, s.l)) * (greys.length - 1);
        const i = Math.min(greys.length - 1, Math.floor(v + BAYER[(y % 4) * 4 + (x % 4)]!));
        c = greys[i]!;
      }
      const o = (y * W + x) * 4;
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return true;
}

export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try {
      drawBackdrop(ref.current);
    } catch {
      // no 2D canvas (tests, old browsers): the panel keeps its token background
    }
  }, []);
  return <canvas ref={ref} className="backdrop" aria-hidden="true" width={BACKDROP_W} height={BACKDROP_H} />;
}
