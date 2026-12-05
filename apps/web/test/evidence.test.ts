import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { RUNS } from "../src/lib/evidence";
import { BACKDROP_H, BACKDROP_W, sceneAt } from "../src/components/Backdrop";

describe("recorded runs", () => {
  it("every hash the Evidence page links is in docs/EVIDENCE.md", () => {
    const md = readFileSync(resolve(__dirname, "../../../docs/EVIDENCE.md"), "utf8").toLowerCase();
    const hashes = RUNS.flatMap((r) => r.legs.map((l) => l.tx));
    expect(hashes.length).toBeGreaterThan(15);
    for (const h of hashes) expect(md, h).toContain(h.toLowerCase());
    for (const r of RUNS) expect(md, r.id).toContain(r.id.toLowerCase()); // the campaign ledger's run name
  });
});

describe("night-beach backdrop", () => {
  it("is mostly dark greys, with a bright moon top-right and a few coloured beads on the wrack line", () => {
    let sum = 0, beads = 0, bright = 0;
    for (let y = 0; y < BACKDROP_H; y++) for (let x = 0; x < BACKDROP_W; x++) {
      const s = sceneAt(x, y);
      sum += s.l;
      if (s.bead) beads++;
      if (s.l > 0.9) bright++;
    }
    expect(sum / (BACKDROP_W * BACKDROP_H)).toBeLessThan(0.3); // dark: readable cards on it
    expect(beads).toBeGreaterThan(0);
    expect(beads).toBeLessThan(60);
    expect(bright).toBeGreaterThan(20); // the moon
    expect(sceneAt(BACKDROP_W * 0.76 - 6, BACKDROP_H * 0.2 + 3).l).toBeGreaterThan(0.9); // the lit side of the crescent
  });
});
