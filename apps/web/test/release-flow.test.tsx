/**
 * The Release flow: the state machine (Lock → Waiting → Proven → Released, or Reclaimed), the commit parameters the
 * Lock form builds, and the next action each commitment card offers from the gate's own reads.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keccak256, toHex, type Address, type Hex } from "viem";
import * as sdk from "@wrackline/sdk";
import type { Clients, Commitment, WatchOriginInfo } from "@wrackline/sdk";
import { commitParams, DEMO_CREDITOR, newDraft, payoutSentence, resolveDraft } from "../src/pages/payouts/model";
import { minMinutesFor } from "../src/pages/payouts/NewPayout";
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

describe("the payout model: what Create a payout commits", () => {
  const base = { ...newDraft("job"), label: "run-7", amount: "1.5", outcome: "recovered" as const };
  it("derives the ids the way the desks do, binds the sponsor, defaults the recipient to me", () => {
    const r = resolveDraft(base, ME);
    const p = commitParams(r, ME, 15, 1_800_000_000);
    expect(p).toMatchObject({ originChainId: 84532, originContract: D.live.baseSepolia.sagaDesk, key: sdk.sagaIdOf({ desk: D.live.baseSepolia.sagaDesk, agent: ME, label: "run-7" }), sponsor: ME, beneficiary: ME, token: D.live.baseSepolia.testUsd, amount: 1_500_000n, requiredTopic0: sdk.TOPICS.sagaRecovered });
    expect(p.reclaimAfter).toBe(BigInt(1_800_000_000 + 15 * 60));
    const bill = resolveDraft({ ...base, trigger: "bill", billAmount: "2.50" }, ME);
    expect(bill.key).toBe(sdk.obligationIdOf({ desk: D.live.sepolia.settlementDesk, debtor: ME, creditor: DEMO_CREDITOR, token: D.live.sepolia.testUsd, label: "run-7" }));
    expect(commitParams(bill, ME, 15, 0)).toMatchObject({ requiredTopic0: sdk.ANY_OUTCOME, minOriginAmount: 2_500_000n });
    expect(payoutSentence(bill)).toBe("when bill 'run-7' is settled");
    expect(payoutSentence(r)).toBe("when job 'run-7' is recovered");
  });
  it("refuses what the desks or the gate would refuse, before review", () => {
    expect(() => resolveDraft(base, undefined)).toThrow(/Connect a wallet first/);
    expect(() => resolveDraft({ ...base, label: "x".repeat(32) }, ME)).toThrow(/at most 31/);
    expect(() => resolveDraft({ ...base, beneficiary: "0x123" }, ME)).toThrow(/recipient/);
    expect(() => resolveDraft({ ...base, amount: "0" }, ME)).toThrow(/more than zero/);
    expect(() => resolveDraft({ ...base, trigger: "bill", creditor: ME }, ME)).toThrow(/can't pay themselves/);
  });
  it("the take-back minimum is the gate's delay plus five minutes", () => {
    expect(minMinutesFor(600n)).toBe(15);
    expect(minMinutesFor(3601n)).toBe(66);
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
