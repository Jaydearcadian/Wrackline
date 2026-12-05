import { getAddress, type Address, type Hex } from "viem";
import { ANY_OUTCOME, DEPLOYMENTS, TOPICS, commitmentIdOf, obligationIdOf, sagaIdOf, type CommitParams } from "@wrackline/sdk";
import { InputError, parseAddress, parseAmount } from "../../lib/format";

/**
 * A payout in the app's words. "Bill": pays when a named debtor settles a bill (SettlementDesk, Ethereum Sepolia). "Job":
 * pays when an agent's job ends (SagaDesk, Base Sepolia), recovered, rolled back, or either.
 */
export type Trigger = "bill" | "job";
export type JobOutcome = "recovered" | "rolledBack" | "either";

export const D = DEPLOYMENTS.live;
export const GATE = D.baseSepolia.gate;
export const PAYOUT_TOKEN = D.baseSepolia.testUsd;
export const DECIMALS = 6;
export const SEPOLIA_CHAIN_ID = 11155111;
export const BASE_CHAIN_ID = 84532;

export const OUTCOME_TOPIC: Record<JobOutcome, Hex> = { recovered: TOPICS.sagaRecovered, rolledBack: TOPICS.sagaRolledBack, either: ANY_OUTCOME };
export const OUTCOME_WORDS: Record<JobOutcome, string> = { recovered: "is recovered", rolledBack: "is rolled back", either: "ends recovered or rolled back" };

export interface Draft {
  trigger: Trigger;
  /** A short name for the bill or job: up to 31 bytes. */
  label: string;
  /** Bill: the debtor. Job: the agent. Empty means the connected account. */
  party: string;
  /** Bill: who the debtor pays. Empty means the default demo creditor. */
  creditor: string;
  /** Bill: what the debtor pays, in tUSD. */
  billAmount: string;
  outcome: JobOutcome;
  /** Who receives the payout. Empty means the connected account. */
  beneficiary: string;
  /** The payout, in tUSD. */
  amount: string;
  /** Minutes until the sponsor may take it back. */
  minutes: string;
}

/** A creditor for demo bills when the visitor pays themselves: any account other than the debtor works. */
export const DEMO_CREDITOR: Address = getAddress("0x2f3c23A2360d136Fb8C06C8133774e54172cd853");

export const newDraft = (trigger: Trigger = "bill"): Draft => ({
  trigger, label: suggestLabel(trigger), party: "", creditor: "", billAmount: "2.50", outcome: "recovered", beneficiary: "", amount: "1.00", minutes: "",
});

export function suggestLabel(trigger: Trigger): string {
  const n = Math.floor(Date.now() / 1000).toString(36).slice(-5);
  return trigger === "bill" ? `bill-${n}` : `job-${n}`;
}

/** The labels as the desks take them: at most 31 bytes. */
export function checkLabel(label: string): string {
  const t = label.trim();
  if (!t) throw new InputError("name: give the bill or job a short name");
  if (new TextEncoder().encode(t).length > 31) throw new InputError("name: at most 31 characters");
  return t;
}

export interface Resolved {
  trigger: Trigger;
  label: string;
  party: Address;
  creditor?: Address;
  billAmount?: bigint;
  outcome: JobOutcome;
  key: Hex;
  originChainId: number;
  originContract: Address;
  requiredTopic0: Hex;
  beneficiary: Address;
  amount: bigint;
}

/** Turn the form into the exact ids and parameters. Throws InputError with a sentence for the first problem. */
export function resolveDraft(d: Draft, me: Address | undefined): Resolved {
  if (!me) throw new InputError("Connect a wallet first: the payout is locked from your account.");
  const label = checkLabel(d.label);
  const party = d.party.trim() ? parseAddress(d.party, d.trigger === "bill" ? "debtor" : "agent") : me;
  const beneficiary = d.beneficiary.trim() ? parseAddress(d.beneficiary, "recipient") : me;
  const amount = parseAmount(d.amount, DECIMALS);
  if (amount === 0n) throw new InputError("payout: more than 0 tUSD");
  if (d.trigger === "bill") {
    const creditor = d.creditor.trim() ? parseAddress(d.creditor, "creditor") : party.toLowerCase() === DEMO_CREDITOR.toLowerCase() ? me : DEMO_CREDITOR;
    if (creditor.toLowerCase() === party.toLowerCase()) throw new InputError("creditor: the debtor can't pay themselves. Pick another creditor.");
    const billAmount = parseAmount(d.billAmount, DECIMALS);
    if (billAmount === 0n) throw new InputError("bill amount: more than 0 tUSD");
    const key = obligationIdOf({ desk: D.sepolia.settlementDesk, debtor: party, creditor, token: D.sepolia.testUsd, label });
    return { trigger: "bill", label, party, creditor, billAmount, outcome: "either", key, originChainId: SEPOLIA_CHAIN_ID, originContract: D.sepolia.settlementDesk, requiredTopic0: ANY_OUTCOME, beneficiary, amount };
  }
  const key = sagaIdOf({ desk: D.baseSepolia.sagaDesk, agent: party, label });
  return { trigger: "job", label, party, outcome: d.outcome, key, originChainId: BASE_CHAIN_ID, originContract: D.baseSepolia.sagaDesk, requiredTopic0: OUTCOME_TOPIC[d.outcome], beneficiary, amount };
}

export const commitmentIdFor = (r: Resolved, sponsor: Address): Hex => commitmentIdOf(r.originChainId, r.originContract, r.key, sponsor, r.requiredTopic0);

/** The commit parameters. `minutes` is the take-back delay; the gate's minimum is `minDelay` seconds. */
export function commitParams(r: Resolved, sponsor: Address, minutes: number, nowSeconds: number): CommitParams {
  return {
    originChainId: r.originChainId, originContract: r.originContract, key: r.key, sponsor, beneficiary: r.beneficiary,
    token: PAYOUT_TOKEN, amount: r.amount, minOriginAmount: r.trigger === "bill" ? r.billAmount! : 0n,
    reclaimAfter: BigInt(nowSeconds + minutes * 60), requiredTopic0: r.requiredTopic0,
  };
}

/** The sentence a payout is described by, everywhere in the app. */
export function payoutSentence(r: Pick<Resolved, "trigger" | "label" | "outcome">): string {
  return r.trigger === "bill" ? `when bill '${r.label}' is settled` : `when job '${r.label}' ${OUTCOME_WORDS[r.outcome]}`;
}

// ------------------------------------------------------------------------------------------------ this browser's record

/**
 * What the app remembers about a payout it locked, so it can show the story and offer "Make it happen": the chain only
 * stores ids. Kept in this browser (localStorage), per account. Losing it loses nothing on-chain.
 */
export interface PayoutRecord {
  id: Hex;
  trigger: Trigger;
  label: string;
  party: Address;
  creditor?: Address;
  /** Base units, as a decimal string (JSON has no bigint). */
  billAmount?: string;
  outcome: JobOutcome;
  key: Hex;
  beneficiary: Address;
  amount: string;
  createdAt: number;
}

const KEY = "wrackline.payouts.v2";

function readAll(): Record<string, PayoutRecord[]> {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, PayoutRecord[]>) : {};
  } catch { return {}; }
}

export function payoutRecords(account?: Address): PayoutRecord[] {
  if (!account) return [];
  const list = readAll()[account.toLowerCase()] ?? [];
  return list.filter((r) => r && /^0x[0-9a-f]{64}$/i.test(r.id) && (r.trigger === "bill" || r.trigger === "job"));
}

export function payoutRecord(account: Address | undefined, id: Hex): PayoutRecord | undefined {
  return payoutRecords(account).find((r) => r.id.toLowerCase() === id.toLowerCase());
}

export function rememberPayout(account: Address, r: Resolved, id: Hex) {
  const all = readAll();
  const k = account.toLowerCase();
  const rec: PayoutRecord = {
    id, trigger: r.trigger, label: r.label, party: r.party, ...(r.creditor ? { creditor: r.creditor } : {}),
    ...(r.billAmount !== undefined ? { billAmount: r.billAmount.toString() } : {}), outcome: r.outcome, key: r.key,
    beneficiary: r.beneficiary, amount: r.amount.toString(), createdAt: Math.floor(Date.now() / 1000),
  };
  all[k] = [rec, ...(all[k] ?? []).filter((x) => x.id.toLowerCase() !== id.toLowerCase())].slice(0, 200);
  try { window.localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* not remembered; the gate's events still list it */ }
}
