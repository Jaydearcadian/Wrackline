// TxRunner safety on the wagmi wallet layer: the review cannot go stale (W-01), the wallet must still be on the
// simulated account and chain at send time (W-03), the mined transaction is compared with the review (W-04), and a
// retry after a timeout checks the earlier hash before sending anything (W-05). The SDK's network calls are mocked; the
// wallet is a fake EIP-1193 provider behind wagmi's real injected connector (test/providers.tsx).
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clients, PreparedTx } from "@wrackline/sdk";
import * as sdk from "@wrackline/sdk";
import { INPUTS_CHANGED, TxRunner } from "../src/components/TxRunner";
import { useApp } from "../src/lib/context";
import { parseUint } from "../src/lib/format";
import { AppProvider, CHAIN_HEX, fakeWallet } from "./providers";

vi.mock("@wrackline/sdk", async (orig) => {
  const real = await orig<typeof import("@wrackline/sdk")>();
  return { ...real, simulateTransaction: vi.fn(), getTransactionStatus: vi.fn() };
});
// FreezePage reads the chain through useAsync; give it a fixed snapshot instead.
let fixture: unknown;
vi.mock("../src/lib/useAsync", () => ({ useAsync: () => fixture }));
const m = vi.mocked(sdk);

const A = "0x1d771Ec828755949f4D3701647667F1F17051239";
const OTHER = "0x0000000000000000000000000000000000000B0b";
const HASH = `0x${"cd".repeat(32)}` as const;
const wallet = (chain: "baseSepolia" | "sepolia" = "baseSepolia") => fakeWallet(A, { chain });

const withdraw = (n: bigint): PreparedTx => ({
  chain: "baseSepolia", chainId: 84532, to: sdk.DEPLOYMENTS.breaker.baseSepolia.vault,
  data: `0x2e1a7d4d${n.toString(16).padStart(64, "0")}`, value: 0n, description: `Withdraw ${n}.`, requires: [],
});

/** A form with one live input feeding a TxRunner, like the real pages. */
function Form(props: { confirm?: (v: string) => string }) {
  const [v, setV] = useState("1");
  return (
    <div>
      <input aria-label="amount" value={v} onChange={(e) => setV(e.target.value)} />
      <TxRunner label="withdraw" confirm={props.confirm?.(v)} summary={`Withdraw ${v} units`} build={() => [withdraw(parseUint(v, "amount"))]} />
    </div>
  );
}

async function mount(ui: React.ReactNode, w: ReturnType<typeof wallet>, clients: Clients = {} as Clients) {
  render(<AppProvider clients={clients} provider={w.p} rules={[]}>{ui}</AppProvider>);
  // Wait until wagmi has connected the fake wallet and the context has the account.
  await screen.findByTestId("connected", undefined, { timeout: 5000 });
}

const sendButton = () => screen.findByRole("button", { name: /Simulate and send/ }) as Promise<HTMLButtonElement>;

beforeEach(() => {
  vi.clearAllMocks();
  m.simulateTransaction.mockResolvedValue({ ok: true, allowed: true, reasons: [], nonce: 5 });
  m.getTransactionStatus.mockResolvedValue({ chain: "baseSepolia", hash: HASH, status: "success" });
});
afterEach(() => vi.restoreAllMocks());

describe("W-01: the review cannot go stale", () => {
  it("disables sending once the form no longer builds the reviewed steps, and re-enables it when it does again", async () => {
    const w = wallet();
    await mount(<Form />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    expect(screen.getByText("Withdraw 1 units")).toBeTruthy();
    const run = await sendButton();
    expect(run.disabled).toBe(false);

    fireEvent.change(screen.getByLabelText("amount"), { target: { value: "2" } });
    expect(run.disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/form changed since this review/);
    // The review still shows what was reviewed, not the live form.
    expect(screen.getByText("Withdraw 1 units")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Review again" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("amount"), { target: { value: "1" } });
    expect(run.disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("snapshots the confirmation at review time and unticks it when the inputs change", async () => {
    const w = wallet();
    await mount(<Form confirm={(v) => `I understand I withdraw ${v}.`} />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    const box = screen.getByLabelText("I understand I withdraw 1.") as HTMLInputElement;
    fireEvent.click(box);
    expect(box.checked).toBe(true);

    fireEvent.change(screen.getByLabelText("amount"), { target: { value: "9" } });
    // Still the reviewed text; never the live form's.
    expect(screen.queryByLabelText("I understand I withdraw 9.")).toBeNull();
    expect((screen.getByLabelText("I understand I withdraw 1.") as HTMLInputElement).checked).toBe(false);
    expect((await sendButton()).disabled).toBe(true);
  });

  it("re-checks before sending: inputs that change mid-run stop the run and nothing is sent", async () => {
    const w = wallet();
    await mount(<Form />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    m.simulateTransaction.mockImplementation(async () => {
      fireEvent.change(screen.getByLabelText("amount"), { target: { value: "7" } });
      return { ok: true, allowed: true, reasons: [] };
    });
    fireEvent.click(await sendButton());
    expect(await screen.findByText(INPUTS_CHANGED)).toBeTruthy();
    expect(w.sent).toHaveLength(0);
  });

  it("an unbuildable form counts as changed", async () => {
    const w = wallet();
    await mount(<Form />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.change(screen.getByLabelText("amount"), { target: { value: "" } });
    expect((await sendButton()).disabled).toBe(true);
  });

  it("FreezePage: a reviewed GLOBAL trip cannot be sent under the vault-scope confirmation", async () => {
    const S = sdk.DEPLOYMENTS.breaker;
    fixture = {
      loading: false, refresh: () => undefined,
      data: {
        diag: { severity: "ok", findings: [], receivers: [], watch: { seen: 0n, fired: 0n, skipped: 0n, destinations: [], health: { address: S.lasna.watch, hasCode: true, balance: 0n, reserves: 0n, debt: 0n, estimatedEventsRemaining: 0n } } },
        scope: { frozen: false, frozenDirectly: false, since: 0n, originTxHash: `0x${"0".repeat(64)}`, unfreezeReadyAt: 0n, unfreezeExecutable: false, chainTime: 0n },
        vault: { token: sdk.DEPLOYMENTS.live.baseSepolia.talosTestUsdc, frozen: false, balance: 0n },
        guardian: true, token: { symbol: "tUSDC", decimals: 6, balance: 0n },
      },
    };
    const { FreezePage } = await import("../src/pages/Freeze");
    const w = wallet("sepolia");
    await mount(<FreezePage />, w);

    const scope = screen.getByDisplayValue("The demo vault's scope") as HTMLSelectElement;
    fireEvent.change(scope, { target: { value: "global" } });
    fireEvent.change(screen.getByPlaceholderText(/suspected exploit/), { target: { value: "test" } });
    fireEvent.click(screen.getByRole("button", { name: /Review: trip the breaker/ }));
    // The user changes their mind in the form without reviewing again (the audit's repro).
    fireEvent.change(scope, { target: { value: "vault" } });

    // The confirmation still describes what was reviewed, and sending is disabled until a new review.
    expect(screen.getByLabelText(/I understand this freezes EVERY guarded contract/)).toBeTruthy();
    expect(screen.queryByLabelText(/I understand this freezes this scope/)).toBeNull();
    const run = await sendButton();
    expect(run.disabled).toBe(true);
    fireEvent.click(run);
    expect(w.sent).toHaveLength(0);

    // A fresh review describes and sends the vault scope.
    fireEvent.click(screen.getByRole("button", { name: "Review again" }));
    fireEvent.click(screen.getByLabelText(/I understand this freezes this scope/));
    fireEvent.click(await sendButton());
    await waitFor(() => expect(w.sent).toHaveLength(1));
    const sentScope = `0x${(w.sent[0]!.data as string).slice(10, 74)}`;
    expect(sentScope).toBe(S.scope.toLowerCase());
    expect(sentScope).not.toBe(sdk.breaker.GLOBAL_SCOPE);
  });
});

describe("W-03: the wallet must still be the simulated account and chain at send time", () => {
  it("aborts when the wallet switches account during simulation", async () => {
    const w = wallet();
    await mount(<TxRunner label="withdraw" build={() => [withdraw(1n)]} />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    m.simulateTransaction.mockImplementation(async () => {
      act(() => w.switchAccount(OTHER));
      return { ok: true, allowed: true, reasons: [] };
    });
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/account is now 0x0000000000000000000000000000000000000B0b, but the transaction was simulated as 0x1d771Ec8.*Nothing was sent/)).toBeTruthy();
    expect(m.simulateTransaction.mock.calls[0]![1].from).toBe(A);
    expect(w.sent).toHaveLength(0);
  });

  it("aborts when the wallet changes network after the switch and before the send", async () => {
    const w = wallet();
    type Req = (a: { method: string; params?: unknown[] }) => Promise<unknown>;
    const p = vi.mocked(w.p.request as Req);
    // The stub's own implementation, typed as the request function it wraps (no non-null assertion: fail loudly if absent).
    const stubbed = p.getMockImplementation();
    if (!stubbed) throw new Error("the wallet stub's request has no implementation to wrap");
    const inner: Req = stubbed;
    let chainReads = 0;
    let running = false;
    // ensureChain reads the chain once (already right); the next read is the pre-send check: report Sepolia there.
    p.mockImplementation(async (a: { method: string; params?: unknown[] }) => {
      if (a.method === "eth_chainId" && running && ++chainReads === 2) w.switchChainSilently(CHAIN_HEX.sepolia);
      return inner(a);
    });
    await mount(<TxRunner label="withdraw" build={() => [withdraw(1n)]} />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    running = true;
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/wallet switched to Sepolia before sending; this step is for Base Sepolia\. Nothing was sent\./)).toBeTruthy();
    expect(w.sent).toHaveLength(0);
  });

  it("a builder that embeds the account goes stale when the account changes", async () => {
    const w = wallet();
    function MintToMe() {
      const { account } = useApp();
      return <TxRunner label="mint" build={() => [{ ...withdraw(1n), data: `0x40c10f19${(account ?? "").slice(2).toLowerCase().padStart(64, "0")}` as `0x${string}` }]} />;
    }
    await mount(<MintToMe />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: mint/ }));
    expect((await sendButton()).disabled).toBe(false);
    act(() => w.switchAccount(OTHER));
    await waitFor(async () => expect((await sendButton()).disabled).toBe(true));
  });
});

describe("W-04: the transaction under the returned hash is compared with the review", () => {
  it("stops and says so when the chain holds a different transaction", async () => {
    const w = wallet();
    const tx = withdraw(1n);
    const getTransaction = vi.fn().mockResolvedValue({ from: A, to: OTHER, input: tx.data, value: 0n, chainId: 84532 });
    const clients = { baseSepolia: { getTransaction } } as unknown as Clients;
    const onDone = vi.fn();
    await mount(<TxRunner label="withdraw" build={() => [tx, withdraw(2n)]} onDone={onDone} />, w, clients);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/under this hash is not the one reviewed: sent to 0x0000000000000000000000000000000000000B0b/)).toBeTruthy();
    expect(getTransaction).toHaveBeenCalledWith({ hash: HASH });
    expect(w.sent).toHaveLength(1); // the second step is not sent
    expect(onDone).not.toHaveBeenCalled();
  });

  it("passes when the chain holds the reviewed transaction", async () => {
    const w = wallet();
    const tx = withdraw(1n);
    const clients = { baseSepolia: { getTransaction: vi.fn().mockResolvedValue({ from: A.toLowerCase(), to: tx.to.toLowerCase(), input: tx.data, value: 0n, chainId: 84532 }) } } as unknown as Clients;
    await mount(<TxRunner label="withdraw" build={() => [tx]} />, w, clients);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Done\. Every step is mined\./)).toBeTruthy();
  });
});

describe("W-05: a retry after a timeout checks the earlier hash first", () => {
  /** Make the 3-minute poll limit pass after the first poll. */
  function fastClock() {
    let now = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    return () => { now += 200_000; };
  }

  it("resumes waiting on a still-pending hash instead of sending again", async () => {
    const jump = fastClock();
    m.getTransactionStatus
      .mockImplementationOnce(async () => { jump(); return { chain: "baseSepolia", hash: HASH, status: "pending" }; })
      .mockResolvedValueOnce({ chain: "baseSepolia", hash: HASH, status: "pending" }) // the re-run's check
      .mockResolvedValue({ chain: "baseSepolia", hash: HASH, status: "success" });
    const w = wallet();
    await mount(<TxRunner label="top up" build={() => [{ ...withdraw(1n), value: 10n ** 17n }]} />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: top up/ }));
    // W-07: the plain sentence says what the step sends, and Developer details has ether units next to wei.
    expect(screen.getByText(/Sends 0\.10 ETH with it\./)).toBeTruthy();
    expect(screen.getByText("0.1 ETH (100000000000000000 wei)")).toBeTruthy();
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Still not mined after 3 minutes.*does not send a new one while it is pending/, undefined, { timeout: 8000 })).toBeTruthy();
    expect(w.sent).toHaveLength(1);

    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Done\. Every step is mined\./)).toBeTruthy();
    expect(w.sent).toHaveLength(1);
    expect(m.simulateTransaction).toHaveBeenCalledTimes(1);
  });

  it("a re-review of the same inputs keeps the unresolved hash", async () => {
    const jump = fastClock();
    m.getTransactionStatus
      .mockImplementationOnce(async () => { jump(); return { chain: "baseSepolia", hash: HASH, status: "pending" }; })
      .mockResolvedValue({ chain: "baseSepolia", hash: HASH, status: "success" });
    const w = wallet();
    await mount(<TxRunner label="withdraw" build={() => [withdraw(1n)]} />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    await screen.findByText(/Still not mined after 3 minutes/, undefined, { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: "Re-check inputs" }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Done\. Every step is mined\./)).toBeTruthy();
    expect(w.sent).toHaveLength(1);
  });

  it("asks before sending again when the earlier hash is gone and its nonce was used", async () => {
    const jump = fastClock();
    m.getTransactionStatus
      .mockImplementationOnce(async () => { jump(); return { chain: "baseSepolia", hash: HASH, status: "not-found" }; })
      .mockResolvedValueOnce({ chain: "baseSepolia", hash: HASH, status: "not-found" })
      .mockResolvedValue({ chain: "baseSepolia", hash: HASH, status: "success" });
    const getTransactionCount = vi.fn().mockResolvedValue(6); // the simulation saw nonce 5
    const clients = { baseSepolia: { getTransactionCount, getTransaction: vi.fn().mockRejectedValue(new Error("not found")) } } as unknown as Clients;
    const w = wallet();
    await mount(<TxRunner label="withdraw" build={() => [withdraw(1n)]} />, w, clients);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Not found on Base Sepolia after 3 minutes/, undefined, { timeout: 8000 })).toBeTruthy();

    fireEvent.click(await sendButton());
    expect(await screen.findByText(/same nonce has been mined.*Nothing new was sent\. Run again to send a new transaction anyway\./)).toBeTruthy();
    expect(getTransactionCount).toHaveBeenCalledWith({ address: A, blockTag: "latest" });
    expect(w.sent).toHaveLength(1);

    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Done\. Every step is mined\./)).toBeTruthy();
    expect(w.sent).toHaveLength(2);
  });
});

describe("simulate before the wallet sees anything, and fund before sending", () => {
  it("simulates first: a revert stops the run before any chain switch or send reaches the wallet", async () => {
    const w = fakeWallet(A, { chain: "sepolia" });
    m.simulateTransaction.mockImplementation(async () => {
      // At simulation time the wallet has been asked for nothing but its account and chain.
      expect(w.calls.map((c) => c.method).filter((x) => !["eth_accounts", "eth_requestAccounts", "eth_chainId", "wallet_requestPermissions"].includes(x))).toEqual([]);
      return { ok: false, allowed: true, reasons: [], revert: { raw: "0x", name: "Frozen", message: "Frozen(0x6206…)" } };
    });
    await mount(<TxRunner label="withdraw" build={() => [withdraw(1n)]} />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/This would fail: Frozen\(0x6206…\)\. Nothing was sent\./)).toBeTruthy();
    expect(w.calls.map((c) => c.method)).not.toContain("wallet_switchEthereumChain");
    expect(w.sent).toHaveLength(0);
  });

  it("an empty account gets 'Get test ETH' with the Base Sepolia faucets instead of a wallet prompt", async () => {
    const w = wallet();
    const c = { getBalance: vi.fn().mockResolvedValue(0n), estimateFeesPerGas: vi.fn().mockResolvedValue({ maxFeePerGas: 2_000_000n }), getGasPrice: vi.fn() };
    m.simulateTransaction.mockResolvedValue({ ok: true, allowed: true, reasons: [], gasEstimate: 60_000n, nonce: 0 });
    await mount(<TxRunner label="withdraw" build={() => [withdraw(1n)]} />, w, { baseSepolia: c } as unknown as Clients);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Not enough ETH on Base Sepolia to pay for this step: it needs about 0\.000000156 ETH and the account has 0\. Get test ETH, then run again\. Nothing was sent\./)).toBeTruthy();
    const note = screen.getByRole("note", { name: /Get test gas for Base Sepolia/ });
    expect((note.querySelector("a") as HTMLAnchorElement).href).toBe("https://docs.base.org/base-chain/tools/network-faucets");
    expect(c.getBalance).toHaveBeenCalledWith({ address: A });
    expect(w.sent).toHaveLength(0);
  });

  it("an empty account is stopped even when the fee read fails", async () => {
    const w = wallet();
    const c = { getBalance: vi.fn().mockResolvedValue(0n), estimateFeesPerGas: vi.fn().mockRejectedValue(new Error("HTTP 429")), getGasPrice: vi.fn().mockRejectedValue(new Error("HTTP 429")) };
    m.simulateTransaction.mockResolvedValue({ ok: true, allowed: true, reasons: [], gasEstimate: 60_000n, nonce: 0 });
    await mount(<TxRunner label="withdraw" build={() => [withdraw(1n)]} />, w, { baseSepolia: c } as unknown as Clients);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Not enough ETH on Base Sepolia to pay for this step: the account has 0 ETH\. Get test ETH, then run again\. Nothing was sent\./)).toBeTruthy();
    expect(w.sent).toHaveLength(0);
  });

  it("a funded account goes on to the wallet, with exactly the reviewed fields", async () => {
    const w = wallet();
    const tx = withdraw(3n);
    const c = { getBalance: vi.fn().mockResolvedValue(10n ** 16n), estimateFeesPerGas: vi.fn().mockResolvedValue({ maxFeePerGas: 2_000_000n }), getGasPrice: vi.fn(),
      getTransaction: vi.fn().mockResolvedValue({ from: A, to: tx.to, input: tx.data, value: 0n, chainId: 84532 }) };
    m.simulateTransaction.mockResolvedValue({ ok: true, allowed: true, reasons: [], gasEstimate: 60_000n, nonce: 0 });
    await mount(<TxRunner label="withdraw" build={() => [tx]} />, w, { baseSepolia: c } as unknown as Clients);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Done\. Every step is mined\./)).toBeTruthy();
    expect(w.sent).toEqual([{ from: A, to: tx.to, data: tx.data, value: "0x0", chainId: CHAIN_HEX.baseSepolia }]);
  });

  it("switches the wallet to the step's chain through wagmi before sending", async () => {
    const w = fakeWallet(A, { chain: "sepolia" });
    await mount(<TxRunner label="withdraw" build={() => [withdraw(1n)]} />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/Done\. Every step is mined\./)).toBeTruthy();
    const methods = w.calls.map((c) => c.method);
    expect(methods.indexOf("wallet_switchEthereumChain")).toBeGreaterThan(-1);
    expect(methods.indexOf("wallet_switchEthereumChain")).toBeLessThan(methods.indexOf("eth_sendTransaction"));
    expect(w.sent[0]!.chainId).toBe(CHAIN_HEX.baseSepolia);
  });

  it("a wallet rejection is explained and nothing is retried on its own", async () => {
    const w = fakeWallet(A, { refuseSend: true });
    await mount(<TxRunner label="withdraw" build={() => [withdraw(1n)]} />, w);
    fireEvent.click(screen.getByRole("button", { name: /Review: withdraw/ }));
    fireEvent.click(await sendButton());
    expect(await screen.findByText(/You rejected the request in your wallet\. Nothing was sent\./)).toBeTruthy();
    expect(w.sent).toHaveLength(1);
    expect(m.getTransactionStatus).not.toHaveBeenCalled();
  });
});
