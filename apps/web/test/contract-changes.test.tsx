/**
 * The web app's flows for the 2026-12 contract audit fixes: the "only this outcome" selector and the Proven proof plus
 * Release button (Release page), deposit-before-register and unwind (Net page), the two-step handover and the
 * MetricEmitter-owner note (Freeze page). Offline: the wallet is a stub and no page reads a chain.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { decodeFunctionData, getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { DEPLOYMENTS, TOPICS, abis, clearing, keyIdOf, type Clients, type Commitment, type ProofSearch, type WatchOriginInfo } from "@wrackline/sdk";
import { AppProvider } from "../src/lib/context";
import { InputError } from "../src/lib/format";
import { prepareEmitMetric } from "../src/lib/harness";
import type { Eip1193 } from "../src/lib/wallet";
import { Handover } from "../src/pages/Freeze";
import { refusalText, registerSteps } from "../src/pages/Net";
import { OUTCOMES, ProofResult, outcomeFor } from "../src/pages/Release";

const ME = getAddress("0x1d771Ec828755949f4D3701647667F1F17051239");
const BOB = getAddress("0x000000000000000000000000000000000000b0b0");
const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const GATE = DEPLOYMENTS.live.baseSepolia.gate;

function wallet(account: Address = ME): Eip1193 {
  return {
    request: vi.fn(async ({ method }: { method: string }) => {
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [account];
      if (method === "eth_chainId") return "0x14a34";
      throw new Error(`unexpected ${method}`);
    }),
  };
}
async function mount(ui: React.ReactNode, account: Address = ME) {
  const p = wallet(account);
  render(<AppProvider clients={{} as Clients} provider={p} rules={[]}>{ui}</AppProvider>);
  await waitFor(() => expect(p.request).toHaveBeenCalledWith({ method: "eth_accounts" }));
}

describe("Release: only this outcome", () => {
  const cleara: WatchOriginInfo = { chainId: 11155111n, emitter: DEPLOYMENTS.live.sepolia.clearaSettlementAdapter, topic0: TOPICS.clearaSettlementExecuted, kind: 1, minOriginAmount: 0n };
  const talos: WatchOriginInfo = { chainId: 84532n, emitter: DEPLOYMENTS.live.baseSepolia.talosSagaVault, topic0: TOPICS.talosSagaRecovered, kind: 2, minOriginAmount: 0n };
  it("the options are any, Talos SagaRecovered and Talos SagaRolledBack, by topic0", () => {
    expect(Object.values(OUTCOMES).map((o) => o.topic0)).toEqual(["0x" + "00".repeat(32), TOPICS.talosSagaRecovered, TOPICS.talosSagaRolledBack]);
    expect(outcomeFor(talos, "recovered")).toBe(TOPICS.talosSagaRecovered);
    expect(outcomeFor(cleara, "any")).toBe(OUTCOMES.any.topic0);
  });
  it("a Talos outcome on a Cleara origin is refused: it could never release", () => {
    expect(() => outcomeFor(cleara, "rolledBack")).toThrow(InputError);
  });
});

describe("Release: the Proven proof and the Release button", () => {
  const keyId = keyIdOf(84532, DEPLOYMENTS.live.baseSepolia.talosSagaVault, keccak256(toHex("s")));
  const commitment: Commitment = {
    commitmentId: keccak256(toHex("c")), exists: true, status: "Funded", sponsor: ME, beneficiary: BOB, token: DEPLOYMENTS.live.baseSepolia.talosTestUsdc,
    amount: 5n, minOriginAmount: 0n, reclaimAfter: 2_000_000_000n, createdSeq: 4n, keyId, requiredTopic0: TOPICS.talosSagaRecovered, chainTime: 1n, reclaimable: false,
  };
  const proof = (seq: bigint, eventId: Hex) => ({ eventId, exists: true, keyId, topic0: TOPICS.talosSagaRecovered, originAmount: 9n, seq, originTxHash: keccak256(toHex("o")) });
  const base = { commitment, scannedFromBlock: 1n, scannedToBlock: 2n, requestedFromBlock: 1n, windows: 3, truncated: null };
  it("shows the proof and builds release(commitmentId, eventId) for review before anything is signed", async () => {
    const ev = keccak256(toHex("e"));
    const match = { proof: proof(5n, ev), txHash: keccak256(toHex("cb")), blockNumber: 2n, blockers: [] };
    const search: ProofSearch = { ...base, match, candidates: [match], complete: true };
    await mount(<ProofResult gate={GATE} commitment={commitment} search={search} onDone={() => undefined} />);
    expect(screen.getByText(ev)).toBeTruthy();
    expect(screen.getByText(/5 \(after the commit's 4\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Review: release the payout/ }));
    expect(screen.getByText(/Release commitment .* against the proof of origin event/)).toBeTruthy();
  });
  it("a proof the gate named directly (releasingProofOf) has no tx hash and is not linked as one", async () => {
    const ev = keccak256(toHex("direct"));
    const match = { proof: proof(6n, ev), txHash: "0x" as Hex, blockNumber: 0n, blockers: [] };
    await mount(<ProofResult gate={GATE} commitment={commitment} search={{ ...base, windows: 0, match, candidates: [match], complete: true }} onDone={() => undefined} />);
    expect(screen.getByText(/named by the gate \(releasingProofOf\)/)).toBeTruthy();
    expect(screen.queryByTitle("0x")).toBeNull();
    expect(screen.getByRole("button", { name: /Review: release the payout/ })).toBeTruthy();
  });
  it("no match: says whether that is final, and lists why other proofs cannot release it", async () => {
    const early = { proof: proof(3n, keccak256(toHex("old"))), txHash: keccak256(toHex("cb2")), blockNumber: 1n, blockers: [{ code: "ProvenBeforeCommit" as const, message: "recorded before the commit" }] };
    await mount(<ProofResult gate={GATE} commitment={commitment} search={{ ...base, candidates: [early], complete: false, truncated: "window-cap" }} onDone={() => undefined} />);
    expect(screen.getByText(/this is not proof that there is none/)).toBeTruthy();
    expect(screen.getByText(/ProvenBeforeCommit: recorded before the commit/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /release the payout/ })).toBeNull();
  });
});

describe("Net: deposit before register, unwind, failed epochs", () => {
  const ledger: clearing.LedgerState = {
    ledger: DEPLOYMENTS.clearing.baseSepolia.ledger, token: DEPLOYMENTS.live.baseSepolia.talosTestUsdc, clearer: ME, vault: DEPLOYMENTS.clearing.baseSepolia.vault, vaultBound: true,
    maxObligationsPerEpoch: 16n, maxParticipants: 8n, minAmount: 10n, currentEpoch: 1n, currentEpochCount: 0n, currentEpochParticipants: 0n, openClosableAt: 0n,
  };
  it("short of free balance: approve and deposit the difference, then register", () => {
    const steps = registerSteps(ledger, BOB, 40n, 15n);
    expect(steps.map((t) => t.to)).toEqual([ledger.token, ledger.vault, ledger.ledger]);
    expect(decodeFunctionData({ abi: abis.settlementVaultAbi, data: steps[1]!.data })).toMatchObject({ functionName: "deposit", args: [25n] });
    expect(registerSteps(ledger, BOB, 40n, 40n)).toHaveLength(1);
  });
  it("refuses what the ledger would revert: below the minimum, an unbound vault, no wallet", () => {
    expect(() => registerSteps(ledger, BOB, 9n, 100n)).toThrow(/minimum/);
    expect(() => registerSteps({ ...ledger, vaultBound: false }, BOB, 40n, 100n)).toThrow(/bindVault/);
    expect(() => registerSteps(ledger, BOB, 40n, undefined)).toThrow(/Connect a wallet/);
  });
  it("explains a ledger refusal and an engine failure differently", () => {
    const A = "0x000000000000000000000000000000000000000a" as Address;
    expect(refusalText(clearing.previewClearing([{ debtor: A, creditor: BOB, amount: 1n }], { minAmount: 2n }))).toMatch(/ledger would refuse/);
    expect(refusalText(clearing.previewClearing([{ debtor: A, creditor: A, amount: 1n }]))).toMatch(/engine would FAIL this epoch.*every lock is returned/);
    expect(refusalText(clearing.previewClearing([{ debtor: A, creditor: BOB, amount: 1n }]))).toBeUndefined();
  });
});

describe("Freeze: two-step handover and the emitter owner", () => {
  const C = DEPLOYMENTS.breaker.sepolia.controller;
  const props = (pending: Address = ZERO) => ({
    title: "Controller", holderLabel: "Owner", holder: ME, pending, chain: "sepolia" as const, note: "n",
    propose: (next: Address) => ({ chain: "sepolia" as const, chainId: 11155111, to: C, data: "0x" as Hex, value: 0n, description: `propose ${next}`, requires: [] }),
    accept: () => ({ chain: "sepolia" as const, chainId: 11155111, to: C, data: "0x" as Hex, value: 0n, description: "accept it", requires: [] }),
    onDone: () => undefined,
  });
  it("the holder may propose; accepting with nothing pending is refused before review", async () => {
    await mount(<Handover {...props()} />);
    fireEvent.change(screen.getByLabelText(/Step 1: propose the next owner/), { target: { value: BOB } });
    fireEvent.click(screen.getByRole("button", { name: /Review: propose a new owner/ }));
    expect(screen.getByText(new RegExp(`propose ${BOB}`))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Review: step 2: accept/ }));
    expect(screen.getByText(/Nothing to accept/)).toBeTruthy();
  });
  it("someone else cannot propose, and only the proposed account can accept", async () => {
    await mount(<Handover {...props(BOB)} />, BOB);
    fireEvent.click(screen.getByRole("button", { name: /Review: propose a new owner/ }));
    expect(screen.getByText(/Only the current owner/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Review: step 2: accept/ }));
    expect(screen.getByText(/accept it/)).toBeTruthy();
  });
  it("the metric harness step says only the emitter's owner may send it", () => {
    expect(prepareEmitMetric(ME, 1n).requires.join(" ")).toMatch(/OWNER.*NotOwner/);
  });
});
