import { formatUnits, getAddress, isAddress, isHex, parseUnits, type Address, type Hex } from "viem";
import type { ChainKey } from "@wrackline/sdk";

export const CHAIN_LABEL: Record<ChainKey, string> = { sepolia: "Ethereum Sepolia", baseSepolia: "Base Sepolia", lasna: "Reactive Lasna" };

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
  if (/controller|metric|adapter|cleara/i.test(role)) return "sepolia";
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

export function parseAddress(s: string, what = "address"): Address {
  const t = s.trim();
  if (!isAddress(t, { strict: false })) throw new InputError(`${what}: not a valid address`);
  return getAddress(t);
}

export function parseAmount(s: string, decimals: number, what = "amount"): bigint {
  const t = s.trim();
  if (!/^\d+(\.\d+)?$/.test(t)) throw new InputError(`${what}: enter a positive decimal number`);
  const frac = t.split(".")[1] ?? "";
  if (frac.length > decimals) throw new InputError(`${what}: at most ${decimals} decimal places`);
  const v = parseUnits(t, decimals);
  if (v === 0n) throw new InputError(`${what}: must be more than zero`);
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
