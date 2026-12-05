import { describe, expect, it } from "vitest";
import type { Address, Hex } from "viem";
import * as sdk from "@wrackline/sdk";
import { plainStep, plainText } from "../src/lib/plain";
import { timelineOf } from "../src/pages/payouts/PayoutLive";
import type { PayoutRecord } from "../src/pages/payouts/model";

const ME = "0x1d771Ec828755949f4D3701647667F1F17051239" as Address;
const D = sdk.DEPLOYMENTS;
const bill: PayoutRecord = {
  id: `0x${"11".repeat(32)}` as Hex, trigger: "bill", label: "rent-12", party: ME, creditor: "0x2f3c23A2360d136Fb8C06C8133774e54172cd853", billAmount: "2500000",
  outcome: "either", key: `0x${"22".repeat(32)}` as Hex, beneficiary: ME, amount: "1000000", createdAt: 0,
};
const job: PayoutRecord = { ...bill, trigger: "job", label: "job-7", outcome: "recovered", creditor: undefined, billAmount: undefined };
const commitment = (status: sdk.Commitment["status"]) => ({ exists: true, status, reclaimAfter: 1_800_000_000n } as unknown as sdk.Commitment);
const states = (steps: ReturnType<typeof timelineOf>) => steps.map((s) => s.state).join(" ");

describe("the payout timeline", () => {
  it("bill: locked, waiting for the settlement, then proof, then paid", () => {
    expect(states(timelineOf(bill, undefined))).toBe("current todo todo todo");
    const base = { c: commitment("Funded"), proof: null, bill: { settled: false, settledAt: 0n }, job: undefined, partyIsMe: true, balance: 0n };
    expect(states(timelineOf(bill, base))).toBe("done current todo todo");
    expect(states(timelineOf(bill, { ...base, bill: { settled: true, settledAt: 1_800_000_000n } }))).toBe("done done current todo");
    expect(states(timelineOf(bill, { ...base, bill: { settled: true, settledAt: 1n }, proof: `0x${"33".repeat(32)}` as Hex }))).toBe("done done done current");
    const paid = timelineOf(bill, { ...base, c: commitment("Released"), bill: { settled: true, settledAt: 1n } });
    expect(states(paid)).toBe("done done done done");
    expect(paid[3]!.text).toBe("1.00 tUSD was paid to the recipient by the same callback that recorded the proof. Nobody sent a release.");
  });
  it("job: an end with the other outcome, or completed, does not pay", () => {
    const base = { c: commitment("Funded"), proof: null, bill: undefined, partyIsMe: true, balance: 0n };
    const s = (status: sdk.saga.Saga["status"]) => ({ ...base, job: { status } as sdk.saga.Saga });
    expect(states(timelineOf(job, s("OPEN")))).toBe("done current todo todo");
    expect(states(timelineOf(job, s("RECOVERED")))).toBe("done done current todo");
    expect(states(timelineOf(job, s("ROLLED_BACK")))).toBe("done off todo todo");
    expect(timelineOf(job, s("COMPLETED"))[1]!.text).toMatch(/ended completed, which does not pay this payout/);
    expect(states(timelineOf({ ...job, outcome: "either" }, s("ROLLED_BACK")))).toBe("done done current todo");
  });
});

describe("plain sentences for the new writes", () => {
  const p = (tx: sdk.PreparedTx) => plainText(plainStep(tx, { me: ME }));
  it("settle, start a job, end it three ways, and the playground", () => {
    expect(p(sdk.settlement.prepareSettle(D.live.sepolia.settlementDesk, { label: "rent-12", creditor: ME, token: D.live.sepolia.testUsd, amount: 2_500_000n })))
      .toBe("Settle bill 'rent-12': pay 2.50 tUSD to 0x1d77…1239 (you) on Ethereum Sepolia. Any payout locked on this bill is then released.");
    expect(p(sdk.saga.prepareOpenSaga(D.live.baseSepolia.sagaDesk, { label: "job-7", token: D.live.baseSepolia.testUsd, amount: 1_000_000n, timeoutSeconds: 3600n })))
      .toMatch(/^Start job 'job-7': put 1\.00 tUSD in escrow on Base Sepolia for at most 60 minutes\./);
    const id = `0x${"22".repeat(32)}` as Hex;
    expect(p(sdk.saga.prepareRecoverSaga(D.live.baseSepolia.sagaDesk, id, "r"))).toMatch(/^End this job as recovered\./);
    expect(p(sdk.saga.prepareRollBackSaga(D.live.baseSepolia.sagaDesk, id, "r"))).toMatch(/^End this job as rolled back\./);
    expect(p(sdk.saga.prepareCompleteSaga(D.live.baseSepolia.sagaDesk, id, ME))).toMatch(/This releases no payout/);
    expect(p(sdk.breaker.preparePlaygroundTrip(D.playground.sepolia.tripper, "try"))).toMatch(/^Freeze the playground vault on Base Sepolia, with the reason "try"/);
    expect(p(sdk.breaker.preparePlaygroundUnfreeze(D.playground.baseSepolia.guardian, "request"))).toMatch(/^Start the 10-minute timer/);
    expect(p(sdk.breaker.preparePlaygroundUnfreeze(D.playground.baseSepolia.guardian, "execute"))).toMatch(/^Unfreeze the playground vault/);
    expect(p(sdk.prepareMintTestUsd({ chain: "sepolia", token: D.live.sepolia.testUsd, to: ME, amount: 100_000_000n }))).toBe("Mint 100.00 tUSD to 0x1d77…1239 (you). Free testnet tokens with no value.");
  });
});
