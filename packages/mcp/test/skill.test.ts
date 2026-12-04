import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TOOL_NAMES } from "../src/index.js";
import { LIMITS } from "@wrackline/sdk";

const skill = readFileSync(resolve(__dirname, "../../../skills/wrackline/SKILL.md"), "utf8");

describe("SKILL.md stays true to the tools and the limits", () => {
  it("has valid frontmatter with a name and a trigger-rich description", () => {
    const m = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(skill);
    expect(m).not.toBeNull();
    expect(m![1]).toBe("wrackline");
    expect(m![2]!.length).toBeGreaterThan(150);
    expect(m![2]).toMatch(/Testnet only, unaudited/);
  });
  it("references only tools that exist", () => {
    const referenced = [...skill.matchAll(/`((?:wrackline|talos|cleara)_[a-z_]+)`/g)].map((x) => x[1]!);
    expect(referenced.length).toBeGreaterThan(8);
    for (const r of new Set(referenced)) expect(TOOL_NAMES, r).toContain(r);
  });
  it("mentions every defined tool", () => {
    for (const t of TOOL_NAMES) expect(skill, t).toContain(`\`${t}\``);
  });
  it("tells the agent every limit the SDK defines", () => {
    const needles: Record<string, RegExp> = {
      "routed-not-settled": /ROUTED is not SETTLED/, "no-absence-detection": /Missing events cannot be detected/, "no-delivery-ack": /no delivery acknowledgement/,
      "commit-before-event": /Commit before the event/, "debt-is-silent": /goes silent, with no error/, "payout-not-origin-amount": /payout is not the origin amount/,
      "testnet-unaudited": /Testnet, unaudited/, "not-independent": /not independent/, "release-race": /Leave time for delivery before `reclaimAfter`/,
    };
    for (const l of LIMITS) { expect(needles[l.id], `no check for limit ${l.id}`).toBeDefined(); expect(skill, l.id).toMatch(needles[l.id]!); }
  });
  it("states the clearing-engine scope and forbids calling the slice clearing", () => {
    expect(skill).toMatch(/not\*\* Cleara's clearing\s+engine/);
    expect(skill).toMatch(/Do not call the Cleara slice "clearing"/);
  });
  it("forbids handling keys, and states nothing signs", () => {
    expect(skill).toMatch(/Nothing signs, and no key is ever involved/);
    expect(skill).toMatch(/Never ask for or accept a private key/);
    expect(skill).toMatch(/Do not ask for, accept, store or echo a private key/);
  });
  it("teaches the safe write order, and that pending is not success", () => {
    expect(skill).toMatch(/prepare, then simulate, then the user signs/);
    expect(skill).toMatch(/`pending` and `not-found` are not success/);
    expect(skill).toMatch(/Do not send without simulating first/);
    expect(skill).toMatch(/not listed at all\*\* when writes are off|not listed at all` when writes are off|is \*\*not listed at all\*\* when writes are off/);
  });
  it("does not use words the project refuses to claim, except to forbid them", () => {
    const stripped = skill.replace(/Do not call a run independent, trustless, secure, or production-ready\./, "").replace(/or that Wrackline "guarantees" anything/, "");
    expect(stripped).not.toMatch(/trustless|production-ready|guarantee/i);
  });
});
