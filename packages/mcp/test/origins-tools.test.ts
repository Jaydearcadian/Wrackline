/**
 * Offline tests for the origin and faucet tools: testusd_prepare_mint, settlement_prepare_settle, saga_prepare_open and
 * saga_prepare_end. Tools are called directly; nothing reads a chain.
 */
import { describe, expect, it } from "vitest";
import { decodeFunctionData, getAddress } from "viem";
import { DEPLOYMENTS, abis, obligationIdOf, sagaIdOf, type Clients } from "@wrackline/sdk";
import { TOOLS } from "../src/index.js";

const D = DEPLOYMENTS;
const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`);
const tool = (name: string) => TOOLS.find((t) => t.name === name)!;
const run = async (name: string, args: Record<string, unknown>) => (await tool(name).run({} as Clients, args)) as { result: any };
const ME = addr(0xa11ce), BOB = addr(0xb0b);
const fn = (abi: readonly unknown[], data: `0x${string}`) => decodeFunctionData({ abi: abi as never, data });

describe("testusd_prepare_mint", () => {
  it("mints on the named chain's TestUSD", async () => {
    for (const chain of ["sepolia", "baseSepolia"] as const) {
      const [tx] = (await run("testusd_prepare_mint", { chain, to: ME, amount: "100000000" })).result.transactions;
      expect(tx.to).toBe(D.live[chain].testUsd);
      expect(fn(abis.testUsdAbi, tx.data)).toMatchObject({ functionName: "mint", args: [ME, 100000000n] });
    }
  });
  it("refuses more than 10,000 tUSD and zero", async () => {
    await expect(run("testusd_prepare_mint", { chain: "baseSepolia", to: ME, amount: "10000000001" })).rejects.toThrow(/10,000 tUSD/);
    await expect(run("testusd_prepare_mint", { chain: "baseSepolia", to: ME, amount: "0" })).rejects.toThrow(/10,000 tUSD/);
  });
});

describe("settlement_prepare_settle", () => {
  it("returns the debtor-bound obligation id, then approve and settle", async () => {
    const out = (await run("settlement_prepare_settle", { debtor: ME, label: "invoice-7", creditor: BOB, amount: "2500000" })).result;
    const desk = D.live.sepolia.settlementDesk;
    expect(out.obligationId).toBe(obligationIdOf({ desk, debtor: ME, creditor: BOB, token: D.live.sepolia.testUsd, label: "invoice-7" }));
    const [approve, settle] = out.transactions;
    expect(approve.to).toBe(D.live.sepolia.testUsd);
    expect(fn(abis.testUsdAbi, approve.data)).toMatchObject({ functionName: "approve", args: [desk, 2500000n] });
    expect(settle.to).toBe(desk);
    expect(fn(abis.settlementDeskAbi, settle.data).functionName).toBe("settle");
  });
  it("refuses a creditor equal to the debtor", async () => {
    await expect(run("settlement_prepare_settle", { debtor: ME, label: "x", creditor: ME, amount: "1" })).rejects.toThrow(/creditor must not be the debtor/);
  });
});

describe("saga tools", () => {
  const desk = D.live.baseSepolia.sagaDesk;
  it("saga_prepare_open returns the agent-bound saga id, then approve and open", async () => {
    const out = (await run("saga_prepare_open", { agent: ME, label: "job-1", amount: "3000000", timeoutSeconds: "3600" })).result;
    expect(out.sagaId).toBe(sagaIdOf({ desk, agent: ME, label: "job-1" }));
    expect(fn(abis.sagaDeskAbi, out.transactions[1].data)).toMatchObject({ functionName: "open" });
    await expect(run("saga_prepare_open", { agent: ME, label: "job-1", amount: "1", timeoutSeconds: "2592001" })).rejects.toThrow(/30 days/);
  });
  it("saga_prepare_end builds recover, rollback and complete, and says complete is not watched", async () => {
    const id = sagaIdOf({ desk, agent: ME, label: "job-1" });
    const end = async (outcome: string, extra = {}) => (await run("saga_prepare_end", { label: "job-1", agent: ME, outcome, reason: "r", ...extra })).result;
    expect(fn(abis.sagaDeskAbi, (await end("recover")).transactions[0].data)).toMatchObject({ functionName: "recover", args: [id, "r"] });
    expect(fn(abis.sagaDeskAbi, (await end("rollback")).transactions[0].data)).toMatchObject({ functionName: "rollBack", args: [id, "r"] });
    const c = await end("complete", { recipient: BOB });
    expect(c.watched).toBe(false);
    expect(fn(abis.sagaDeskAbi, c.transactions[0].data)).toMatchObject({ functionName: "complete", args: [id, BOB] });
    await expect(end("complete")).rejects.toThrow(/needs a recipient/);
  });
});
