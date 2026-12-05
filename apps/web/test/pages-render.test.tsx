/**
 * The Lock, Find, Net and Freeze pages rendered with the SDK's read shapes, with every chain read mocked, so the pages'
 * cards are checked end to end without depending on the live chains' state. Wallet: the fake behind wagmi.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Address } from "viem";
import type { Clients } from "@wrackline/sdk";
import * as sdk from "@wrackline/sdk";
import { FreezePage } from "../src/pages/Freeze";
import { NetPage } from "../src/pages/Net";
import { LockPage } from "../src/pages/release";
import { AppProvider, fakeWallet } from "./providers";

vi.mock("@wrackline/sdk", async (orig) => {
  const real = await orig<typeof import("@wrackline/sdk")>();
  return {
    ...real,
    diagnoseWatch: vi.fn(),
    clearing: { ...real.clearing, getLedgerState: vi.fn(), diagnoseClearing: vi.fn(), getCollateral: vi.fn() },
    breaker: { ...real.breaker, diagnoseBreaker: vi.fn(), getScopeState: vi.fn(), getGuardedVault: vi.fn(), isGuardian: vi.fn(), getControllerState: vi.fn(), getEmitterOwner: vi.fn() },
  };
});
const m = vi.mocked(sdk, true);
const D = sdk.DEPLOYMENTS;
const ME = "0x1d771Ec828755949f4D3701647667F1F17051239" as Address;
const BOB = "0x000000000000000000000000000000000000B0b0" as Address;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;

function clients(free = 0n): Clients {
  const readContract = vi.fn(async ({ functionName }: { functionName: string }) => (functionName === "symbol" ? "tUSDC" : functionName === "decimals" ? 6 : functionName === "balanceOf" ? free : 0n));
  return { baseSepolia: { readContract }, sepolia: { readContract }, lasna: { readContract } } as unknown as Clients;
}
const health = { address: D.clearing.lasna.engine, hasCode: true, balance: 0n, reserves: 10n ** 18n, debt: 0n, estimatedEventsRemaining: 50n };
async function mount(ui: React.ReactNode, account: Address | null = ME, c: Clients = clients()) {
  const w = account ? fakeWallet(account) : null;
  render(<AppProvider clients={c} provider={w?.p ?? null} rules={[]}>{ui}</AppProvider>);
  if (w) await screen.findByTestId("connected");
  return w;
}

beforeEach(() => vi.clearAllMocks());

const watchDiag = () => ({
  severity: "ok", healthy: true, findings: [], limits: sdk.LIMITS, gateChecked: "given", estimatedEventsRemaining: 10n,
  watch: {
    watch: D.live.lasna.watch, active: true, hasCode: true, gate: D.live.baseSepolia.gate, balance: 0n, reserves: 0n, debt: 0n, originCount: 3n, originsTruncated: false,
    counters: { seen: 3n, requested: 2n, skippedUnrecognised: 0n, skippedMalformed: 0n, skippedDust: 0n, skippedNoGate: 0n, skippedPaused: 0n },
    origins: [
      { chainId: 11155111n, emitter: D.live.sepolia.settlementDesk, kind: 1, topic0: sdk.TOPICS.settlementExecuted, minOriginAmount: 0n },
      { chainId: 84532n, emitter: D.live.baseSepolia.sagaDesk, kind: 2, topic0: sdk.TOPICS.sagaRecovered, minOriginAmount: 0n },
      { chainId: 84532n, emitter: D.live.baseSepolia.sagaDesk, kind: 3, topic0: sdk.TOPICS.sagaRolledBack, minOriginAmount: 0n },
    ],
  },
  gate: { releasedCount: 1n, minReclaimDelaySeconds: 600n },
});

describe("Lock a payout", () => {
  it("shows the sponsor-bound commitment id before committing, and the saga outcome choice only for sagas", async () => {
    m.diagnoseWatch.mockResolvedValue(watchDiag() as never);
    await mount(<LockPage />);
    const label = await screen.findByLabelText("Label");
    expect(screen.queryByRole("combobox", { name: /Only if/ })).toBeNull();
    fireEvent.change(label, { target: { value: "run-42" } });
    const id = sdk.commitmentIdOf(11155111n, D.live.sepolia.settlementDesk, sdk.obligationIdOf({ desk: D.live.sepolia.settlementDesk, debtor: ME, label: "run-42" }), ME, 0n);
    await waitFor(() => expect(screen.getByTestId("commit-id").textContent).toBe(id));

    fireEvent.click(screen.getByRole("radio", { name: /A saga/ }));
    const outcome = screen.getByRole("combobox", { name: /Only if/ });
    expect([...(outcome as HTMLSelectElement).options].map((o) => o.text)).toEqual(["Any watched event for the key", "Only if it recovers (SagaRecovered)", "Only if it rolls back (SagaRolledBack)"]);
    fireEvent.change(outcome, { target: { value: "recovered" } });
    const sagaCommitId = sdk.commitmentIdOf(84532n, D.live.baseSepolia.sagaDesk, sdk.sagaIdOf({ desk: D.live.baseSepolia.sagaDesk, agent: ME, label: "run-42" }), ME, sdk.TOPICS.sagaRecovered);
    await waitFor(() => expect(screen.getByTestId("commit-id").textContent).toBe(sagaCommitId));
  });

  it("reviews approve + commit, with the reclaim time at least the gate's minimum plus the margin", async () => {
    m.diagnoseWatch.mockResolvedValue(watchDiag() as never);
    await mount(<LockPage />);
    fireEvent.change(await screen.findByLabelText("Label"), { target: { value: "run-42" } });
    expect(screen.getByPlaceholderText("15")).toBeTruthy(); // 600 s = 10 min, plus 5 min margin
    fireEvent.change(screen.getByLabelText(/Reclaim after/), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: /Review: lock the payout/ }));
    expect(await screen.findByText(/reclaim time: at least 10 min/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Reclaim after/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Review: lock the payout/ }));
    const steps = await screen.findByRole("list", { name: /Steps to lock the payout/ });
    expect(within(steps).getAllByRole("listitem").filter((li) => li.classList.contains("step"))).toHaveLength(2);
    // Plain sentences for people; the SDK's developer description is in Developer details.
    expect(within(steps).getByText(/Allow the Wrackline gate to take 1\.00 tUSD from your wallet/)).toBeTruthy();
    // The sponsor's own address is a short, copyable chip inside the sentence ("for 0x1d77…1239 (you)").
    const lock = within(steps).getByText(/^Lock 1\.00 tUSD for \(you\)\. Pays out when obligation 'run-42' is settled on Ethereum Sepolia\. You can take it back after .+ if nothing happens\.$/);
    expect(within(lock).getByRole("button", { name: `Copy address ${ME}` })).toBeTruthy();
    expect(within(steps).queryByText(/COMMIT BEFORE THE EVENT|base units|Approve the gate/)).toBeNull();
    expect(screen.getByText(/COMMIT BEFORE THE EVENT/).closest("details")).toBeTruthy();
    // The developer drawer has the same action as an SDK snippet.
    fireEvent.click(screen.getAllByText("Developer details").at(-1)!);
    expect(screen.getByText(/Copy & run: the same action with the SDK/)).toBeTruthy();
  });

  it("signed out, the id waits for an address and the review asks to sign in", async () => {
    m.diagnoseWatch.mockResolvedValue(watchDiag() as never);
    await mount(<LockPage />, null);
    fireEvent.change(await screen.findByLabelText("Label"), { target: { value: "x" } });
    expect(screen.getByText(/Connect a wallet to see your commitment id: it includes your address\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Review: lock the payout/ }));
    expect(await screen.findByText(/Connect a wallet first: the commitment id is bound to the account that commits\./)).toBeTruthy();
  });
});

describe("Net page (read-only, Soon)", () => {
  const ledger = {
    ledger: D.clearing.baseSepolia.ledger, token: D.live.baseSepolia.testUsd, clearer: ME, vault: D.clearing.baseSepolia.vault, vaultBound: true,
    maxObligationsPerEpoch: 16n, maxParticipants: 8n, minAmount: 1_000_000n, currentEpoch: 3n, currentEpochCount: 2n, currentEpochParticipants: 3n, openClosableAt: 1_800_000_000n,
  };
  function setup(o: { bound?: boolean } = {}) {
    m.clearing.getLedgerState.mockResolvedValue({ ...ledger, vaultBound: o.bound ?? true });
    m.clearing.diagnoseClearing.mockResolvedValue({
      severity: "warning", healthy: false, limits: sdk.LIMITS, recentEpochs: [],
      findings: [{ severity: "warning", code: "epoch-unwindable", message: "Epoch 1 is closed but has not settled." }],
      engine: { engine: D.clearing.lasna.engine, originChainId: 84532n, ledger: ledger.ledger, destinationChainId: 84532n, vault: ledger.vault, seen: 9n, epochsCleared: 2n, epochsFailed: 1n, maxParticipants: 8n, health },
    } as never);
  }
  it("shows the ledger's limits and failed epochs, says Soon, and offers no write", async () => {
    setup();
    await mount(<NetPage />);
    const card = (await screen.findByText("Ledger (Base Sepolia)")).closest("section")!;
    expect(within(card).getByText("3 of max 8")).toBeTruthy();
    expect(within(card).getByText(/^1 tUSDC$/)).toBeTruthy();
    expect(screen.getByText("2 / 1")).toBeTruthy();
    expect(screen.getByText("Soon")).toBeTruthy();
    expect(screen.getByText(/Epoch 1 is closed but has not settled/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Review:/ })).toBeNull();
  });
  it("an unbound vault says registration is impossible", async () => {
    setup({ bound: false });
    await mount(<NetPage />);
    expect(await screen.findByText(/not bound: registration is impossible/)).toBeTruthy();
  });
});

describe("Freeze page", () => {
  function setup(guardian: Address) {
    m.breaker.diagnoseBreaker.mockResolvedValue({
      severity: "warning", healthy: false, limits: sdk.LIMITS, findings: [{ severity: "warning", code: "watch-paused", message: "The breaker watch is PAUSED." }],
      watch: { watch: D.breaker.lasna.watch, kind: "decision", hasCode: true, active: false, destinationsSet: true, destinations: [{ chainId: 84532n, receiver: D.breaker.baseSepolia.receiver }], destinationCount: 1n, destinationsTruncated: false, seen: 1n, fired: 1n, skipped: 0n, health },
      receivers: [{ receiver: D.breaker.baseSepolia.receiver, hasCode: true, callbackSender: D.breaker.lasna.watch, serviceProvider: ZERO, guardian, pendingGuardian: BOB, unfreezeDelaySeconds: 3600n, tripsReceived: 0n, globalFrozen: false, ethBalance: 1n, proxyDebt: 0n, proxyReserves: 0n }],
    } as never);
    m.breaker.getScopeState.mockResolvedValue({ receiver: D.breaker.baseSepolia.receiver, scope: D.breaker.scope, frozen: false, frozenDirectly: false, since: 0n, originChainId: 0n, originController: ZERO, originTxHash: `0x${"00".repeat(32)}`, unfreezeReadyAt: 0n, unfreezeExecutable: false, chainTime: 1n } as never);
    m.breaker.getGuardedVault.mockResolvedValue({ vault: D.breaker.baseSepolia.vault, frozen: false, scope: D.breaker.scope, breaker: D.breaker.baseSepolia.receiver, token: D.live.baseSepolia.testUsd, balance: 0n });
    m.breaker.getControllerState.mockResolvedValue({ controller: D.breaker.sepolia.controller, owner: guardian, pendingOwner: ZERO });
  }

  it("for the guardian and owner: pause state, the pending handover, and the existing guardian flows", async () => {
    setup(ME);
    m.breaker.isGuardian.mockResolvedValue(true);
    await mount(<FreezePage />);
    expect(await screen.findByText(/PAUSED: reacts to nothing/)).toBeTruthy();
    expect(screen.getByText(/not yet accepted/)).toBeTruthy();
    expect(screen.getByText("Trip (the decision)")).toBeTruthy();
    expect(screen.getByText("Unfreeze (local, guardian only, timelocked)")).toBeTruthy();
    const card = screen.getByText("Handover (two steps: propose, then accept)").closest("section")!;
    expect(within(card).getByText("Guardian controller ownership (Sepolia)")).toBeTruthy();
    expect(within(card).getByText("Receiver guardian (Base Sepolia)")).toBeTruthy();
  });

  it("for a visitor: read-only, names the guardian, and says a visitor can only watch", async () => {
    setup(BOB);
    m.breaker.isGuardian.mockResolvedValue(false);
    await mount(<FreezePage />, "0x2E882fD939866A5Af5e4812758778f2f28162340");
    const who = (await screen.findByText("Who can act")).closest("section")!;
    expect(within(who).getByText("Watching")).toBeTruthy();
    expect(within(who).getByText(/you can watch the status here; nothing on this page asks you to sign/)).toBeTruthy();
    expect(within(who).getAllByTitle(BOB).length).toBeGreaterThan(0);
    for (const t of ["Trip (the decision)", "Unfreeze (local, guardian only, timelocked)", "Handover (two steps: propose, then accept)"]) expect(screen.queryByText(t)).toBeNull();
  });
});
