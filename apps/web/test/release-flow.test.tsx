/**
 * The Release flow: the state machine (Lock → Waiting → Proven → Released, or Reclaimed), the commit parameters the
 * Lock form builds, and the next action each commitment card offers from the gate's own reads.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keccak256, toHex, type Address, type Hex } from "viem";
import * as sdk from "@wrackline/sdk";
import type { Clients, Commitment, WatchOriginInfo } from "@wrackline/sdk";
import { lockParams, minReclaimMinutes, originFor } from "../src/pages/release/Lock";
import { CommitmentCard } from "../src/pages/release/CommitmentCard";
import { flowOf, stepperOf } from "../src/pages/release";
import { AppProvider, fakeWallet } from "./providers";

vi.mock("@wrackline/sdk", async (orig) => {
  const real = await orig<typeof import("@wrackline/sdk")>();
  return { ...real, getCommitmentById: vi.fn(), getReleasingProof: vi.fn(), findProof: vi.fn() };
});
const m = vi.mocked(sdk);
const D = sdk.DEPLOYMENTS;
const ME = "0x1d771Ec828755949f4D3701647667F1F17051239" as Address;
const BOB = "0x000000000000000000000000000000000000B0b0" as Address;
const ID = keccak256(toHex("commitment")) as Hex;
const PROOF = keccak256(toHex("proof")) as Hex;

describe("flowOf: the release state machine", () => {
  const base = { reclaimable: false, sponsor: ME, beneficiary: BOB, me: ME } as const;
  it("None is the lock stage", () => {
    expect(flowOf({ ...base, status: "None", releasingProof: null })).toMatchObject({ stage: "lock", actions: [] });
  });
  it("Funded with no proof waits; the sponsor may reclaim only after the reclaim time", () => {
    expect(flowOf({ ...base, status: "Funded", releasingProof: null })).toMatchObject({ stage: "waiting", actions: [] });
    expect(flowOf({ ...base, status: "Funded", releasingProof: null, reclaimable: true })).toMatchObject({ stage: "waiting", actions: ["reclaim"] });
    expect(flowOf({ ...base, status: "Funded", releasingProof: null, reclaimable: true, me: BOB })).toMatchObject({ actions: [] });
  });
  it("Funded with a releasing proof is proven: release is anyone's, and reclaim is gone (ReleasableByProof)", () => {
    const f = flowOf({ ...base, status: "Funded", releasingProof: PROOF, reclaimable: true });
    expect(f).toMatchObject({ stage: "proven", actions: ["release"] });
    expect(f.note).toMatch(/ReleasableByProof/);
    expect(flowOf({ ...base, status: "Funded", releasingProof: PROOF, me: undefined }).actions).toEqual(["release"]);
  });
  it("an unread proof is never reported as none", () => {
    const f = flowOf({ ...base, status: "Funded", releasingProof: undefined });
    expect(f.stage).toBe("waiting");
    expect(f.note).toMatch(/Couldn't check the gate for a proof/);
  });
  it("Released offers claim only to the beneficiary and only with an escrow", () => {
    expect(flowOf({ ...base, status: "Released", releasingProof: null, me: BOB, escrowed: 5n }).actions).toEqual(["claim"]);
    expect(flowOf({ ...base, status: "Released", releasingProof: null, me: BOB, escrowed: 0n }).actions).toEqual([]);
    expect(flowOf({ ...base, status: "Released", releasingProof: null, me: ME, escrowed: 5n }).actions).toEqual([]);
  });
  it("Reclaimed ends it", () => {
    expect(flowOf({ ...base, status: "Reclaimed", releasingProof: null })).toMatchObject({ stage: "reclaimed", actions: [] });
  });
  it("the stepper marks done, current and to-come, and Reclaimed replaces the last two stages", () => {
    expect(stepperOf("waiting").map((s) => s.state)).toEqual(["done", "current", "todo", "todo"]);
    expect(stepperOf("released").map((s) => s.state)).toEqual(["done", "done", "done", "done"]);
    expect(stepperOf("reclaimed").map((s) => s.label)).toEqual(["Lock", "Waiting for the event", "Reclaimed"]);
  });
});

describe("lockParams: what the Lock form commits", () => {
  const origins: WatchOriginInfo[] = [
    { chainId: 11155111n, emitter: D.live.sepolia.settlementDesk, kind: 1, topic0: sdk.TOPICS.settlementExecuted, minOriginAmount: 0n },
    { chainId: 84532n, emitter: D.live.baseSepolia.sagaDesk, kind: 2, topic0: sdk.TOPICS.sagaRecovered, minOriginAmount: 0n },
  ];
  const form = { source: "saga" as const, keyMode: "label" as const, key: "run-7", party: "", toMe: true, beneficiary: "", amount: "1.5", outcome: "recovered" as const, minutes: "" };
  const ctx = { origins, account: ME, minDelay: 600n, decimals: 6, nowSeconds: 1_800_000_000 };
  it("derives the key the way the desk does, binds the sponsor, defaults the beneficiary to me", () => {
    const p = lockParams(form, ctx);
    expect(p).toMatchObject({ originChainId: 84532n, originContract: D.live.baseSepolia.sagaDesk, key: sdk.sagaIdOf({ desk: D.live.baseSepolia.sagaDesk, agent: ME, label: "run-7" }), sponsor: ME, beneficiary: ME, token: D.live.baseSepolia.testUsd, amount: 1_500_000n, requiredTopic0: sdk.TOPICS.sagaRecovered });
    expect(p.reclaimAfter).toBe(BigInt(1_800_000_000 + 15 * 60));
    expect(lockParams({ ...form, source: "settlement" }, ctx)).toMatchObject({ key: sdk.obligationIdOf({ desk: D.live.sepolia.settlementDesk, debtor: ME, label: "run-7" }), requiredTopic0: sdk.ANY_OUTCOME });
  });
  it("refuses what the gate would revert, before review", () => {
    expect(() => lockParams(form, { ...ctx, account: undefined })).toThrow(/bound to the account that commits/);
    expect(() => lockParams({ ...form, minutes: "9" }, ctx)).toThrow(/at least 10 min/);
    expect(() => lockParams({ ...form, keyMode: "raw", key: "run-7" }, ctx)).toThrow(/paste 0x/);
    expect(() => lockParams({ ...form, toMe: false, beneficiary: "0x123" }, ctx)).toThrow(/beneficiary/);
    expect(() => lockParams({ ...form, amount: "1e6" }, ctx)).toThrow(/positive decimal/);
  });
  it("the reclaim minimum is the gate's delay plus five minutes, and origins map by kind", () => {
    expect(minReclaimMinutes(600n)).toBe(15);
    expect(minReclaimMinutes(3601n)).toBe(66);
    expect(originFor(origins, "settlement")?.kind).toBe(1);
    expect(originFor(origins, "saga")?.kind).toBe(2);
  });
});

describe("CommitmentCard: the next action from the gate's reads", () => {
  const commitment = (o: Partial<Commitment>): Commitment => ({
    commitmentId: ID, exists: true, status: "Funded", sponsor: ME, beneficiary: BOB, token: D.live.baseSepolia.testUsd, amount: 2_000_000n, minOriginAmount: 0n,
    reclaimAfter: 1_700_000_000n, createdSeq: 3n, keyId: keccak256(toHex("k")), requiredTopic0: sdk.ANY_OUTCOME, chainTime: 1_800_000_000n, reclaimable: false, ...o,
  });
  const escrowClients = (escrowed: bigint) => ({ baseSepolia: { readContract: vi.fn().mockResolvedValue(escrowed) } } as unknown as Clients);
  async function mount(c: Commitment, proof: Hex | null, clients: Clients = escrowClients(0n), me: Address = ME) {
    m.getCommitmentById.mockResolvedValue(c);
    m.getReleasingProof.mockResolvedValue(proof);
    const w = fakeWallet(me);
    render(<AppProvider clients={clients} provider={w.p} rules={[]}><CommitmentCard id={ID} /></AppProvider>);
    await screen.findByTestId("connected");
    return screen.findByRole("article", { name: /Commitment 0x/ });
  }
  beforeEach(() => vi.clearAllMocks());

  it("proven: Release, with the gate's proof in the step", async () => {
    const card = await mount(commitment({}), PROOF);
    await within(card).findAllByText("Proven");
    fireEvent.click(within(card).getByRole("button", { name: /Review: release the payout/ }));
    expect(within(card).getByText(new RegExp(`Release commitment ${ID}.*${PROOF}`))).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /reclaim/ })).toBeNull();
  });

  it("no proof and past the reclaim time: the sponsor gets Reclaim, explained", async () => {
    const card = await mount(commitment({ reclaimable: true }), null);
    await within(card).findAllByText("Waiting");
    expect(within(card).getByText(/only while no proof that would release it is on the gate/)).toBeTruthy();
    expect(within(card).getByRole("button", { name: /Review: reclaim the payout/ })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: /release the payout/ })).toBeNull();
  });

  it("released with an escrow: the beneficiary gets Claim", async () => {
    const card = await mount(commitment({ status: "Released" }), null, escrowClients(2_000_000n), BOB);
    await within(card).findAllByText("Released");
    expect(within(card).getByRole("button", { name: /Review: claim the escrowed payout/ })).toBeTruthy();
  });

  it("a failed read says so and offers nothing", async () => {
    m.getCommitmentById.mockRejectedValue(new Error("HTTP 429"));
    const w = fakeWallet(ME);
    render(<AppProvider clients={escrowClients(0n)} provider={w.p} rules={[]}><CommitmentCard id={ID} /></AppProvider>);
    expect(await screen.findByText(/Couldn't read this commitment: HTTP 429\. We won't guess its state\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Review:/ })).toBeNull();
  });
});
