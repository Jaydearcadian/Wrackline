import { decodeFunctionData, erc20Abi, formatUnits, hexToString, parseAbi, type Abi, type Address, type Hex } from "viem";
import { abis, CHAIN_BY_ID, CHAINS, DEPLOYMENTS, TOPICS, type ChainKey, type PreparedTx } from "@wrackline/sdk";
import { CHAIN_LABEL, chainLabelOf } from "./format";
import { metricEmitterAbi } from "./harness";

/**
 * Plain-language summaries of prepared transactions, for the review step. The SDK's `description` is written for
 * developers and agents (full addresses, ids, base units, CAPITALISED warnings); it stays in "Developer details". This
 * module reads the step's own calldata, so the sentence a user reads is derived from exactly what the wallet will sign,
 * and adds what calldata cannot carry (the label the user typed, the commitment's amount) from `PlainCtx`.
 */

/** A piece of a plain sentence: text, or an address the review renders short, linked and with a copy button. */
export type Seg = string | { addr: Address; chain: ChainKey };
export interface PlainStep {
  /** One or two sentences. */
  text: Seg[];
  /** A short, plain caution under the sentence, when one matters (for example "lock before the event"). */
  note?: string;
}

export interface TokenMeta { name: string; decimals: number }

export interface PlainCtx {
  /** The connected account: shown as "you". */
  me?: Address;
  /** Tokens by lower-case address, beyond the ones this module knows. */
  tokens?: Record<string, TokenMeta>;
  /** The label the user typed for a key (lower-case key hex to label), so "obligation 'audit-3'" instead of a hash. */
  keyLabels?: Record<string, string>;
  /** What a release, reclaim or claim is about: the commitment's amount, token and beneficiary, read from the gate. */
  commitment?: { amount: bigint; token?: Address; beneficiary?: Address; reclaimAfter?: bigint };
  /** For claim: the escrowed amount. */
  amount?: bigint;
  /** The token a vault or ledger step moves (deposit, withdraw, register), which its calldata does not name. */
  vaultToken?: Address;
  /** BCP 47 locale for times; the browser's default when absent. */
  locale?: string;
  /** "Now", for "today" in times. Defaults to the clock. */
  nowSeconds?: number;
}

const lc = (a: string) => a.toLowerCase();
const D = DEPLOYMENTS;

/** Tokens the app uses. TestUSD (open mint, 6 decimals) is the release payout token. */
const KNOWN_TOKENS: Record<string, TokenMeta> = {
  [lc(D.live.baseSepolia.testUsd)]: { name: "tUSD", decimals: 6 },
  [lc(D.live.sepolia.testUsd)]: { name: "tUSD", decimals: 6 },
};

/** Contracts by address, with a plain name and the ABI to read their calldata. */
const depositToAbi = parseAbi(["function depositTo(address)"]);
const CONTRACTS: Record<string, { name: string; abi: Abi }> = Object.fromEntries(([
  [D.live.baseSepolia.gate, "the Wrackline gate", abis.wracklineGateAbi],
  [D.live.baseSepolia.testUsd, "the TestUSD token", abis.testUsdAbi],
  [D.live.sepolia.testUsd, "the TestUSD token on Ethereum Sepolia", abis.testUsdAbi],
  [D.live.sepolia.settlementDesk, "the SettlementDesk", abis.settlementDeskAbi],
  [D.live.baseSepolia.sagaDesk, "the SagaDesk", abis.sagaDeskAbi],
  [D.playground?.sepolia.tripper, "the playground breaker", abis.playgroundTripperAbi],
  [D.playground?.baseSepolia.guardian, "the playground breaker's unfreeze", abis.playgroundGuardianAbi],
  [D.playground?.baseSepolia.vault, "the playground vault", abis.freezableVaultAbi],
  [D.playground?.baseSepolia.receiver, "the playground receiver", abis.breakerReceiverAbi],
  [D.playground?.lasna.watch, "the playground watch", abis.breakerWatchAbi],
  [D.live.lasna.watch, "the release watch", abis.wracklineWatchAbi],
  [D.infrastructure.system, "Reactive's system contract", depositToAbi],
  [D.infrastructure.callbackProxy.baseSepolia, "the Base Sepolia callback proxy", depositToAbi],
  [D.breaker?.sepolia.controller, "the guardian controller", abis.guardianControllerAbi],
  [D.breaker?.baseSepolia.receiver, "the breaker's receiver", abis.breakerReceiverAbi],
  [D.breaker?.baseSepolia.vault, "the guarded demo vault", abis.freezableVaultAbi],
  [D.breaker?.lasna.watch, "the breaker watch", abis.breakerWatchAbi],
  [D.detection?.sepolia.metricEmitter, "the demo metric emitter", metricEmitterAbi],
  [D.detection?.baseSepolia.receiver, "the detection receiver", abis.breakerReceiverAbi],
  [D.detection?.baseSepolia.vault, "the detection demo vault", abis.freezableVaultAbi],
  [D.detection?.lasna.watch, "the detector", abis.detectionWatchAbi],
  [D.clearing?.baseSepolia.ledger, "the obligation ledger", abis.obligationLedgerAbi],
  [D.clearing?.baseSepolia.vault, "the settlement vault", abis.settlementVaultAbi],
  [D.clearing?.lasna.engine, "the clearing engine", abis.clearingEngineAbi],
] as [string | undefined, string, unknown][]).filter(([a]) => !!a).map(([a, name, abi]) => [lc(a!), { name, abi: abi as Abi }]));

/** Every ABI, for calldata sent to an address this module does not know (another stack). */
const ALL_ABIS: Abi[] = [erc20Abi as Abi, abis.wracklineGateAbi, abis.testUsdAbi, depositToAbi, abis.guardianControllerAbi, abis.breakerReceiverAbi, abis.freezableVaultAbi,
  abis.breakerWatchAbi, abis.detectionWatchAbi, metricEmitterAbi, abis.obligationLedgerAbi, abis.settlementVaultAbi, abis.settlementDeskAbi, abis.sagaDeskAbi,
  abis.playgroundTripperAbi, abis.playgroundGuardianAbi] as Abi[];

function decode(tx: Pick<PreparedTx, "to" | "data">): { fn: string; args: readonly unknown[] } | undefined {
  const known = CONTRACTS[lc(tx.to)];
  for (const abi of known ? [known.abi, erc20Abi as Abi] : ALL_ABIS) {
    try {
      const d = decodeFunctionData({ abi, data: tx.data as Hex });
      return { fn: d.functionName, args: (d.args ?? []) as readonly unknown[] };
    } catch { /* not this ABI */ }
  }
  return undefined;
}

/** "1.00", "0.50", "1,250.75", "0.000001": at least two decimals, at most the token's, grouped. */
export function humanAmount(v: bigint, decimals: number, maxFraction = 6): string {
  const [whole, frac = ""] = formatUnits(v, decimals).split(".");
  const f = frac.slice(0, maxFraction).replace(/0+$/, "").padEnd(2, "0");
  return `${BigInt(whole!).toLocaleString("en-US")}.${f}`;
}

/** A unix time as the viewer's local time: "18:40 UTC" today, "Dec 5, 18:40 UTC" another day. */
export function localTime(unixSeconds: bigint | number, locale?: string, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const d = new Date(Number(unixSeconds) * 1000);
  const now = new Date(nowSeconds * 1000);
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
  return sameDay ? time : `${d.toLocaleDateString(locale, { month: "short", day: "numeric" })}, ${time}`;
}

const tokenOf = (t: Address | undefined, ctx: PlainCtx): TokenMeta | undefined => (t ? ctx.tokens?.[lc(t)] ?? KNOWN_TOKENS[lc(t)] : undefined);
const amountOf = (v: bigint, token: Address | undefined, ctx: PlainCtx): string => {
  const m = tokenOf(token, ctx);
  return m ? `${humanAmount(v, m.decimals)} ${m.name}` : `${v} units of the token`;
};
const native = (tx: PreparedTx) => `${humanAmount(tx.value, 18)} ${CHAINS[tx.chain].chain.nativeCurrency.symbol}`;
const isMe = (a: Address | undefined, ctx: PlainCtx) => !!a && !!ctx.me && lc(a) === lc(ctx.me);
const who = (a: Address, chain: ChainKey, ctx: PlainCtx): Seg[] => (isMe(a, ctx) ? [{ addr: a, chain }, " (you)"] : [{ addr: a, chain }]);
const nameOf = (a: Address) => CONTRACTS[lc(a)]?.name;
const chainName = (id: bigint | number) => chainLabelOf(id) ?? CHAIN_BY_ID[Number(id)]?.chain.name ?? `chain ${id}`;

function originPhrase(originChainId: bigint, key: Hex, topic0: bigint, ctx: PlainCtx): string {
  const label = ctx.keyLabels?.[lc(key)];
  const named = label ? `'${label}'` : `with key ${key.slice(0, 6)}…${key.slice(-4)}`;
  const where = chainName(originChainId);
  if (Number(originChainId) === CHAINS.sepolia.chain.id) return `Pays out when obligation ${named} is settled on ${where}.`;
  const t = topic0 === 0n ? undefined : `0x${topic0.toString(16).padStart(64, "0")}`;
  const how = t === lc(TOPICS.sagaRecovered) ? "recovers" : t === lc(TOPICS.sagaRolledBack) ? "rolls back" : "ends (recovered or rolled back)";
  return `Pays out when saga ${named} ${how} on ${where}.`;
}

/**
 * The plain summary of one prepared step. Never throws: an unknown call gets a plain generic sentence. A step that
 * carries value always says how much it sends (W-07), in the chain's own currency.
 */
export function plainStep(tx: PreparedTx, ctx: PlainCtx = {}): PlainStep {
  const p = describe(tx, ctx);
  if (tx.value > 0n && !p.text.some((g) => typeof g === "string" && g.includes(native(tx)))) p.text = [...p.text, ` Sends ${native(tx)} with it.`];
  // Adjacent text pieces become one.
  const text: Seg[] = [];
  for (const g of p.text) {
    const last = text[text.length - 1];
    if (typeof g === "string" && typeof last === "string") text[text.length - 1] = last + g;
    else if (g !== "") text.push(g);
  }
  return { ...p, text };
}

function describe(tx: PreparedTx, ctx: PlainCtx): PlainStep {
  const d = decode(tx);
  const to = tx.to;
  const place = nameOf(to);
  const c = tx.chain;
  const t = (fn: string) => d?.fn === fn;
  const a = (d?.args ?? []) as readonly unknown[];

  if (t("approve")) {
    const [spender, amount] = a as [Address, bigint];
    return { text: [`Allow ${nameOf(spender) ?? "the contract "}`, ...(nameOf(spender) ? [] : [{ addr: spender, chain: c }]), ` to take ${amountOf(amount, to, ctx)} from your wallet. Needed for the next step; nothing moves yet.`] };
  }
  if (t("commit")) {
    const p = a[0] as { originChainId: bigint; key: Hex; beneficiary: Address; token: Address; amount: bigint; reclaimAfter: bigint; requiredTopic0: bigint };
    return {
      text: [`Lock ${amountOf(p.amount, p.token, ctx)} for `, ...who(p.beneficiary, c, ctx), `. ${originPhrase(p.originChainId, p.key, p.requiredTopic0, ctx)} You can take it back after ${localTime(p.reclaimAfter, ctx.locale, ctx.nowSeconds)} if nothing happens.`],
      note: "Lock it before the event happens: a proof recorded before this lock can never release it.",
    };
  }
  if (t("release")) {
    const m = ctx.commitment;
    return m?.beneficiary
      ? { text: [`Release ${amountOf(m.amount, m.token, ctx)} to `, ...who(m.beneficiary, c, ctx), ". The proof is on the gate, so anyone may send this; it can only pay the beneficiary."] }
      : { text: ["Release this commitment to its beneficiary. The proof is on the gate, so anyone may send this; it can only pay the beneficiary."] };
  }
  if (t("reclaim")) {
    const m = ctx.commitment;
    return { text: [`Take back ${m ? amountOf(m.amount, m.token, ctx) : "the payout"} you locked${m?.reclaimAfter ? `. Allowed because the reclaim time (${localTime(m.reclaimAfter, ctx.locale, ctx.nowSeconds)}) has passed and no proof has landed` : ""}.`] };
  }
  if (t("claim")) {
    const [token] = a as [Address];
    return { text: [`Claim ${ctx.amount !== undefined ? amountOf(ctx.amount, token, ctx) : "the payout"} the gate is holding for you. It was released to you but could not be sent directly.`] };
  }
  if (t("mint")) {
    const [rcpt, amount] = a as [Address, bigint];
    return { text: [`Mint ${amountOf(amount, to, ctx)} to `, ...who(rcpt, c, ctx), ". Free testnet tokens with no value."] };
  }
  if (t("depositTo")) {
    const [target] = a as [Address];
    const what = nameOf(target) ?? "the contract";
    return lc(to) === lc(D.infrastructure.system)
      ? { text: [`Add ${native(tx)} to the gas balance of ${what} `, { addr: target, chain: "lasna" }, " on Reactive Lasna. It pays off any debt first. Events missed while it was short are not replayed."] }
      : { text: [`Add ${native(tx)} to the callback gas of ${what} `, { addr: target, chain: c }, ` on ${CHAIN_LABEL[c]}. It pays off any debt first.`] };
  }
  if (t("settle")) {
    const [label, creditor, token, amount] = a as [Hex, Address, Address, bigint];
    return { text: [`Settle bill '${labelText(label)}': pay ${amountOf(amount, token, ctx)} to `, ...who(creditor, c, ctx), ` on Ethereum Sepolia. Any payout locked on this bill is then released.`] };
  }
  if (t("open")) {
    const [label, token, amount, timeout] = a as [Hex, Address, bigint, bigint];
    return { text: [`Start job '${labelText(label)}': put ${amountOf(amount, token, ctx)} in escrow on Base Sepolia for at most ${Math.round(Number(timeout) / 60)} minutes. You are its agent: you decide how it ends.`] };
  }
  if (t("recover") || t("rollBack")) {
    const how = t("recover") ? "recovered" : "rolled back";
    return { text: [`End this job as ${how}. Its escrow goes back to you, and payouts locked on "${how}" (or on either outcome) can be released.`] };
  }
  if (t("complete")) {
    const [, rcpt] = a as [Hex, Address];
    return { text: ["End this job as completed: its escrow goes to ", ...who(rcpt, c, ctx), ". This releases no payout: Wrackline watches only recovered and rolled back."] };
  }
  if (t("trip") && d?.args.length === 1) {
    const [reason] = a as [string];
    return { text: [`Freeze the playground vault on Base Sepolia, with the reason "${String(reason).slice(0, 120)}". Anyone can unfreeze it again after a 10-minute timelock.`] };
  }
  if (t("requestUnfreeze") && d?.args.length === 0) return { text: ["Start the 10-minute timer to unfreeze the playground vault. Nothing unfreezes yet."] };
  if (t("executeUnfreeze") && d?.args.length === 0) return { text: ["Unfreeze the playground vault now that the timer has run."] };
  if (t("requestClearing")) return { text: ["Close this clearing round. Reactive Network nets every registered debt, and only the difference moves."] };
  if (t("trip")) {
    const [, reason] = a as [Hex, string];
    return { text: [`Freeze the chosen scope on every guarded chain, with the reason "${String(reason).slice(0, 120)}". There is no remote undo: each chain's guardian unfreezes locally after a timelock.`] };
  }
  if (t("requestUnfreeze")) return { text: ["Ask to unfreeze this scope on Base Sepolia. It starts the timelock; nothing unfreezes yet."] };
  if (t("executeUnfreeze")) return { text: ["Unfreeze this scope on Base Sepolia now that the timelock has passed."] };
  if (t("cancelUnfreeze")) return { text: ["Cancel the pending unfreeze of this scope on Base Sepolia. The scope stays frozen."] };
  if (t("rearm")) return { text: ["Re-arm the detector so it can trip again. This does not unfreeze anything."] };
  if (t("transferOwnership") || t("setGuardian")) {
    const [next] = a as [Address];
    return { text: [`Propose `, ...who(next, c, ctx), ` as the next ${t("setGuardian") ? "guardian" : "owner"} of ${place ?? "this contract"}. Nothing changes until that account accepts.`] };
  }
  if (t("acceptOwnership") || t("acceptGuardian")) return { text: [`Accept the ${t("acceptGuardian") ? "guardian" : "owner"} role of ${place ?? "this contract"}. From now on your account holds it.`] };
  if (t("emitWithdrawal")) {
    const [acct, amount] = a as [Address, bigint];
    return { text: [`Emit a test withdrawal of ${amount} units for `, ...who(acct, c, ctx), " on Ethereum Sepolia. If it is over the detector's cap and the detector is armed, the demo vault freezes on Base Sepolia."] };
  }
  if (t("deposit")) {
    const [amount] = a as [bigint];
    return { text: [`Deposit ${amountOf(amount, ctx.vaultToken, ctx)} into ${place ?? "the vault"}.`] };
  }
  if (t("withdraw")) {
    const [amount] = a as [bigint];
    return { text: [`Withdraw ${amountOf(amount, ctx.vaultToken, ctx)} from ${place ?? "the vault"} to your wallet.`] };
  }
  if (t("register")) {
    const [creditor, amount] = a as [Address, bigint];
    return { text: [`Record that you owe `, ...who(creditor, c, ctx), ` ${amountOf(amount, ctx.vaultToken, ctx)} in this clearing round.`] };
  }
  if (t("unwind")) return { text: [`Return the collateral of clearing round ${String(a[0])}: its settlement never arrived.`] };
  if (t("pause")) return { text: [`Pause ${place ?? "the watch"}: it reacts to nothing until resumed.`] };
  if (t("resume")) return { text: [`Resume ${place ?? "the watch"}.`] };
  if (t("coverDebt")) return { text: [`Pay the debt of ${place ?? "the contract"} from its own balance.`] };

  // Anything else: name the function and the contract; the full description is in Developer details.
  return {
    text: [d ? `Call ${d.fn} on ${place ?? "the contract "}` : `Send a transaction to ${place ?? "the contract "}`, ...(place ? [] : [{ addr: to, chain: c } as Seg]), "."],
  };
}

/** A bytes32 label as text ("rent-12"), or a short hex if it is not printable. */
function labelText(label: Hex): string {
  try {
    const t = hexToString(label, { size: 32 }).replace(/\0+$/, "");
    return /^[\x20-\x7e]{1,31}$/.test(t) ? t : `${label.slice(0, 10)}…`;
  } catch { return `${label.slice(0, 10)}…`; }
}

/** The plain sentence as text, for tests, titles and screen-reader labels. */
export const plainText = (p: PlainStep) => p.text.map((s) => (typeof s === "string" ? s : `${s.addr.slice(0, 6)}…${s.addr.slice(-4)}`)).join("");
