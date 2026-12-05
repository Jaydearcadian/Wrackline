import { formatUnits, getAddress, isAddress, isHex, parseUnits, type Address, type Hex } from "viem";
import type { ChainKey } from "@wrackline/sdk";

export const CHAIN_LABEL: Record<ChainKey, string> = { sepolia: "Ethereum Sepolia", baseSepolia: "Base Sepolia", lasna: "Reactive Lasna" };
const CHAIN_IDS: Record<number, ChainKey> = { 11155111: "sepolia", 84532: "baseSepolia", 5318007: "lasna" };
/** The app's name for a chain id ("Ethereum Sepolia"), or undefined for a chain the app does not use. */
export const chainLabelOf = (id: bigint | number): string | undefined => { const k = CHAIN_IDS[Number(id)]; return k ? CHAIN_LABEL[k] : undefined; };

/** Explorer roots. Each was checked to resolve `/address/<a>` and `/tx/<h>` pages. */
export const EXPLORERS: Record<ChainKey, string> = {
  sepolia: "https://sepolia.etherscan.io",
  baseSepolia: "https://sepolia.basescan.org",
  lasna: "https://lasna.reactscan.net",
};

export const addressUrl = (chain: ChainKey, a: string) => `${EXPLORERS[chain]}/address/${a}`;
export const txUrl = (chain: ChainKey, h: string) => `${EXPLORERS[chain]}/tx/${h}`;

/**
 * Which chain a monitor address lives on, from its role name. Reactive contracts (watches, the engine) are on Lasna;
 * the breaker controller and metric source are on Sepolia; everything a user holds funds in is on Base Sepolia.
 */
export function chainOfRole(role: string): ChainKey {
  if (/watch|engine|detector/i.test(role)) return "lasna";
  if (/controller|metric|settlement|desk-sepolia/i.test(role)) return "sepolia";
  return "baseSepolia";
}

export const short = (h: string) => (h.length > 14 ? `${h.slice(0, 6)}…${h.slice(-4)}` : h);

/** A decimal amount without trailing zeros, capped at `maxFraction` digits. */
export function fmtAmount(v: bigint, decimals: number, maxFraction = 6): string {
  const s = formatUnits(v, decimals);
  const [whole, frac = ""] = s.split(".");
  const f = frac.slice(0, maxFraction).replace(/0+$/, "");
  return f ? `${whole}.${f}` : whole!;
}

export function fmtTime(unixSeconds: bigint): string {
  if (unixSeconds === 0n) return "never";
  return new Date(Number(unixSeconds) * 1000).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

export function fmtDuration(seconds: bigint): string {
  const s = Number(seconds < 0n ? -seconds : seconds);
  if (s < 90) return `${s}s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  if (s < 172_800) return `${(s / 3600).toFixed(1)} h`;
  return `${(s / 86_400).toFixed(1)} days`;
}

/** Thrown by the parsers below. The message is shown to the user as-is. */
export class InputError extends Error {}

/**
 * A 20-byte address. Mixed case must carry a valid EIP-55 checksum (viem's strict default), so a mistyped character in a
 * copied address is caught. All-lowercase and all-uppercase hex carry no checksum and are accepted.
 */
export function parseAddress(s: string, what = "address"): Address {
  const t = s.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(t)) throw new InputError(`${what}: not a valid address`);
  const hex = t.slice(2);
  // viem's strict check accepts all-lowercase but not all-uppercase; both are checksum-free forms, so accept both.
  if (hex === hex.toUpperCase()) return getAddress(`0x${hex.toLowerCase()}`);
  if (!isAddress(t)) throw new InputError(`${what}: checksum does not match; re-copy the address`);
  return getAddress(t);
}

/** `${verb} ${amount}` when the amount is known, otherwise undefined. */
export const withAmount = (verb: string, amount: string | undefined) => (amount ? `${verb} ${amount}` : undefined);

/**
 * "1.50 tUSDC" for a valid amount input, otherwise undefined. For review summaries: people read token amounts, so the
 * base units are left to Developer details (the calldata).
 */
export function amountSummary(s: string, decimals: number, symbol: string): string | undefined {
  try {
    const v = parseAmount(s, decimals);
    const [whole, frac = ""] = fmtAmount(v, decimals, decimals).split(".");
    return `${whole}.${frac.padEnd(2, "0")} ${symbol}`;
  } catch {
    return undefined;
  }
}

/**
 * A positive decimal amount in a token's own units, parsed exactly (no floating point). Only ASCII digits with at most one
 * "." are accepted: no sign, exponent ("1e6"), hex ("0x10"), separators, leading or trailing "." or extra decimals. More
 * fraction digits than the token has is an error, never a silent rounding (0.0000000000000000004 ETH is not 0).
 */
export function parseAmount(s: string, decimals: number, what = "amount"): bigint {
  const t = s.trim();
  if (t.length > 80 || !/^[0-9]+(\.[0-9]+)?$/.test(t)) throw new InputError(`${what}: enter a positive decimal number such as 1 or 0.5`);
  const frac = t.split(".")[1] ?? "";
  if (frac.length > decimals) throw new InputError(`${what}: at most ${decimals} decimal places`);
  const v = parseUnits(t, decimals);
  if (v === 0n) throw new InputError(`${what}: must be more than zero`);
  return v;
}

/**
 * A native-currency amount (ETH or REACT, 18 decimals) for a value-bearing step, with an upper bound compared as bigint.
 * Same strict rules as `parseAmount`.
 */
export function parseNativeAmount(s: string, symbol: string, max: bigint, what = "amount"): bigint {
  const v = parseAmount(s, 18, what);
  if (v > max) throw new InputError(`${what}: more than ${fmtAmount(max, 18)} ${symbol} is not needed for a testnet demo`);
  return v;
}

export function parseBytes32(s: string, what = "value"): Hex {
  const t = s.trim();
  if (!isHex(t) || t.length !== 66) throw new InputError(`${what}: expected 0x followed by 64 hex characters`);
  return t.toLowerCase() as Hex;
}

export function parseUint(s: string, what = "number"): bigint {
  const t = s.trim();
  if (!/^\d+$/.test(t)) throw new InputError(`${what}: enter a whole number`);
  return BigInt(t);
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
