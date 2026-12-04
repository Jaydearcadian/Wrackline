/**
 * The Release, Net and Freeze pages rendered with the SDK's NEW read shapes (2026-12 contract audit fixes), with every
 * chain read mocked. The browser smoke reads the recorded deployments, which are the retired contracts until the
 * redeploy, so this is where the pages' new cards are checked end to end.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Address } from "viem";
import type { Clients } from "@wrackline/sdk";
import * as sdk from "@wrackline/sdk";
import { AppProvider } from "../src/lib/context";
import type { Eip1193 } from "../src/lib/wallet";
import { FreezePage } from "../src/pages/Freeze";
import { NetPage } from "../src/pages/Net";
import { ReleasePage } from "../src/pages/Release";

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
const wallet = (): Eip1193 => ({ request: vi.fn(async ({ method }: { method: string }) => (method === "eth_accounts" ? [ME] : method === "eth_chainId" ? "0x14a34" : null)) });
const health = { address: D.clearing.lasna.engine, hasCode: true, balance: 0n, reserves: 10n ** 18n, debt: 0n, estimatedEventsRemaining: 50n };

beforeEach(() => vi.clearAllMocks());

describe("Release page", () => {
  it("the commit form has the outcome selector; the lookup asks for the sponsor and the outcome", async () => {
    m.diagnoseWatch.mockResolvedValue({
      severity: "ok", healthy: true, findings: [], limits: sdk.LIMITS, gateChecked: "given", estimatedEventsRemaining: 10n,
      watch: { watch: D.live.lasna.watch, active: true, hasCode: true, gate: D.live.baseSepolia.gate, balance: 0n, reserves: 0n, debt: 0n, originCount: 1n, originsTruncated: false, counters: { seen: 3n, requested: 2n, skippedUnrecognised: 0n, skippedMalformed: 0n, skippedDust: 0n, skippedNoGate: 0n, skippedPaused: 0n }, origins: [{ chainId: 84532n, emitter: D.live.baseSepolia.talosSagaVault, kind: 2, topic0: sdk.TOPICS.talosSagaRecovered, minOriginAmount: 0n }] },
      gate: { releasedCount: 1n, minReclaimDelaySeconds: 3600n } as never,
    } as never);
    render(<AppProvider clients={clients()} provider={wallet()} rules={[]}><ReleasePage /></AppProvider>);
    const commit = (await screen.findByText("Commit a payout")).closest("section")!;
    expect(within(commit).getByRole("combobox", { name: /Only this outcome/ })).toBeTruthy();
    const lookup = screen.getByText("Look up, release or reclaim a commitment").closest("section")!;
    expect(within(lookup).getByLabelText(/Sponsor \(who sent the commit\)/)).toBeTruthy();
    expect(within(lookup).getByRole("combobox", { name: /Only this outcome/ })).toBeTruthy();
    expect(screen.getByText(/records a proof/)).toBeTruthy();
  });
});

describe("Net page", () => {
  const ledger = {
    ledger: D.clearing.baseSepolia.ledger, token: D.live.baseSepolia.talosTestUsdc, clearer: ME, vault: D.clearing.baseSepolia.vault, vaultBound: true,
    maxObligationsPerEpoch: 16n, maxParticipants: 8n, minAmount: 1_000_000n, currentEpoch: 3n, currentEpochCount: 2n, currentEpochParticipants: 3n, openClosableAt: 1_800_000_000n,
  };
  function setup(o: { bound?: boolean; failed?: bigint } = {}) {
    m.clearing.getLedgerState.mockResolvedValue({ ...ledger, vaultBound: o.bound ?? true });
    m.clearing.diagnoseClearing.mockResolvedValue({
      severity: "warning", healthy: false, limits: sdk.LIMITS, recentEpochs: [],
      findings: [{ severity: "warning", code: "epoch-unwindable", message: "Epoch 1 is closed but has not settled." }],
      engine: { engine: D.clearing.lasna.engine, originChainId: 84532n, ledger: ledger.ledger, destinationChainId: 84532n, vault: ledger.vault, seen: 9n, epochsCleared: 2n, epochsFailed: o.failed ?? 1n, maxParticipants: 8n, health },
    } as never);
    m.clearing.getCollateral.mockResolvedValue({ vault: ledger.vault, account: ME, free: 5_000_000n, locks: [{ epoch: 1n, amount: 7_000_000n, closedAt: 100n, unwindableAt: 3_700n, unwindable: true }, { epoch: 3n, amount: 1_000_000n, closedAt: 0n, unwindableAt: 0n, unwindable: false }], lockedTotal: 8_000_000n, total: 13_000_000n, fromEpoch: 0n, toEpoch: 3n, chainTime: 9_999n });
  }
  it("shows the ledger's limits, failed epochs, free vs locked collateral, and unwind for an unwindable lock", async () => {
    setup();
    render(<AppProvider clients={clients(2_000_000n)} provider={wallet()} rules={[]}><NetPage /></AppProvider>);
    const card = (await screen.findByText("Ledger (Base Sepolia)")).closest("section")!;
    expect(within(card).getByText("3 of max 8")).toBeTruthy();
    expect(within(card).getByText(/^1 tUSDC$/)).toBeTruthy();
    expect(screen.getByText("2 / 1")).toBeTruthy(); // epochs cleared / failed
    const vault = screen.getByText("Settlement vault: your collateral").closest("section")!;
    await waitFor(() => expect(within(vault).getByText("5 tUSDC")).toBeTruthy());
    expect(within(vault).getByText("8 tUSDC")).toBeTruthy();
    expect(within(vault).getByRole("button", { name: "Review: unwind epoch 1" })).toBeTruthy();
    expect(within(vault).queryByRole("button", { name: "Review: unwind epoch 3" })).toBeNull();
    expect(screen.getByText(/so deposit first/)).toBeTruthy();
    expect(screen.queryByText(/shortfall/i)).toBeNull();
  });
  it("short of free balance, the register button deposits first; an unbound vault says registration is impossible", async () => {
    setup({ bound: false });
    render(<AppProvider clients={clients(2_000_000n)} provider={wallet()} rules={[]}><NetPage /></AppProvider>);
    expect(await screen.findByText(/not bound: registration is impossible/)).toBeTruthy();
  });
  it("with a bound vault and 2 tUSDC free, owing 10 makes the button 'deposit, then register'", async () => {
    setup();
    render(<AppProvider clients={clients(2_000_000n)} provider={wallet()} rules={[]}><NetPage /></AppProvider>);
    expect(await screen.findByRole("button", { name: "Review: deposit, then register" })).toBeTruthy();
    expect(screen.getByText(/short by 8 tUSDC/)).toBeTruthy();
  });
});

describe("Freeze page", () => {
  it("shows pause state, the pending guardian handover, the controller owner and the two-step handover card", async () => {
    m.breaker.diagnoseBreaker.mockResolvedValue({
      severity: "warning", healthy: false, limits: sdk.LIMITS, findings: [{ severity: "warning", code: "watch-paused", message: "The breaker watch is PAUSED." }],
      watch: { watch: D.breaker.lasna.watch, kind: "decision", hasCode: true, active: false, destinationsSet: true, destinations: [{ chainId: 84532n, receiver: D.breaker.baseSepolia.receiver }], destinationCount: 1n, destinationsTruncated: false, seen: 1n, fired: 1n, skipped: 0n, health },
      receivers: [{ receiver: D.breaker.baseSepolia.receiver, hasCode: true, callbackSender: D.breaker.lasna.watch, serviceProvider: ZERO, guardian: ME, pendingGuardian: BOB, unfreezeDelaySeconds: 3600n, tripsReceived: 0n, globalFrozen: false, ethBalance: 1n, proxyDebt: 0n, proxyReserves: 0n }],
    } as never);
    m.breaker.getScopeState.mockResolvedValue({ receiver: D.breaker.baseSepolia.receiver, scope: D.breaker.scope, frozen: false, frozenDirectly: false, since: 0n, originChainId: 0n, originController: ZERO, originTxHash: `0x${"00".repeat(32)}`, unfreezeReadyAt: 0n, unfreezeExecutable: false, chainTime: 1n } as never);
    m.breaker.getGuardedVault.mockResolvedValue({ vault: D.breaker.baseSepolia.vault, frozen: false, scope: D.breaker.scope, breaker: D.breaker.baseSepolia.receiver, token: D.live.baseSepolia.talosTestUsdc, balance: 0n });
    m.breaker.isGuardian.mockResolvedValue(true);
    m.breaker.getControllerState.mockResolvedValue({ controller: D.breaker.sepolia.controller, owner: ME, pendingOwner: ZERO });
    render(<AppProvider clients={clients()} provider={wallet()} rules={[]}><FreezePage /></AppProvider>);
    expect(await screen.findByText(/PAUSED: reacts to nothing/)).toBeTruthy();
    expect(screen.getByText(/not yet accepted/)).toBeTruthy();
    const card = screen.getByText("Handover (two steps: propose, then accept)").closest("section")!;
    expect(within(card).getByText("Guardian controller ownership (Sepolia)")).toBeTruthy();
    expect(within(card).getByText("Receiver guardian (Base Sepolia)")).toBeTruthy();
    expect(within(card).getAllByRole("button", { name: /Review: step 2: accept/ })).toHaveLength(2);
  });
});
