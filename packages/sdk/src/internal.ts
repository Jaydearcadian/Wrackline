/**
 * Helpers shared by the SDK's modules. NOT part of the public API: nothing here is re-exported from the package root.
 */
import type { Hex } from "viem";
import { WracklineError } from "./errors.js";

type Node = { name?: unknown; cause?: unknown };

/** True if `e` or anything in its `cause` chain has one of these error class names (viem errors carry `name`). */
export function errorChainHas(e: unknown, ...names: string[]): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 12 && cur && typeof cur === "object"; i++) {
    if (typeof (cur as Node).name === "string" && names.includes((cur as Node).name as string)) return true;
    cur = (cur as Node).cause;
  }
  return false;
}

/** Freeze an object and everything reachable from it that is a plain object or an array. */
export function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) {
      if (v && typeof v === "object" && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype)) deepFreeze(v);
    }
  }
  return o;
}

/** Throw `INVALID_ARGUMENT` unless `v` is a finite, non-negative number. */
export function assertNonNegativeNumber(v: unknown, name: string): void {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new WracklineError("INVALID_ARGUMENT", `${name} must be a finite, non-negative number`);
}

/** Throw `INVALID_ARGUMENT` unless `v` is a positive integer. */
export function assertPositiveInteger(v: unknown, name: string): void {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) throw new WracklineError("INVALID_ARGUMENT", `${name} must be a positive integer`);
}

/** Throw `INVALID_ARGUMENT` unless `v` is a bigint at least zero. */
export function assertNonNegativeBigint(v: unknown, name: string): void {
  if (typeof v !== "bigint" || v < 0n) throw new WracklineError("INVALID_ARGUMENT", `${name} must be a non-negative bigint (wei or base units)`);
}

/** Throw `INVALID_ARGUMENT` unless `v` is 0x-prefixed hex of exactly `bytes` bytes. */
export function assertHexBytes(v: unknown, bytes: number, name: string): void {
  if (typeof v !== "string" || !new RegExp(`^0x[0-9a-fA-F]{${bytes * 2}}$`).test(v)) throw new WracklineError("INVALID_ARGUMENT", `${name} must be ${bytes} bytes of 0x-prefixed hex`);
}

/** The error to throw for a fired signal: its reason if that is already a WracklineError (a deadline), else ABORTED. */
export function abortErrorOf(signal: AbortSignal): WracklineError {
  const r = signal.reason as unknown;
  if (r instanceof WracklineError) return r;
  return new WracklineError("ABORTED", "The operation was aborted.", { cause: r });
}

/** Throw if the signal has fired. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortErrorOf(signal);
}

/** Reject as soon as `signal` fires, whatever `p` is doing. `p` keeps running; its result is ignored. */
export function raceAbort<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) {
    p.catch(() => undefined);
    return Promise.reject(abortErrorOf(signal));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortErrorOf(signal));
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => { signal.removeEventListener("abort", onAbort); resolve(v); },
      (e) => { signal.removeEventListener("abort", onAbort); reject(e); },
    );
  });
}

/** Sleep `ms`, waking early (with an error) if the signal fires. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise<void>((r) => setTimeout(r, ms));
  let t: ReturnType<typeof setTimeout> | undefined;
  return raceAbort(new Promise<void>((r) => { t = setTimeout(r, ms); }), signal).finally(() => clearTimeout(t));
}

/** A CONFIG_ERROR naming a deployment section that is missing. */
export function missingSection(section: string): WracklineError {
  return new WracklineError("CONFIG_ERROR", `This deployment has no ${section}. Pass the address explicitly, or add it to your deployment.`);
}

const UINT256_MAX = 2n ** 256n - 1n;

/**
 * A topic0 as the gate stores it (uint256). Accepts a bigint or 32 bytes of 0x-hex (for example `TOPICS.talosSagaRecovered`).
 * `0n` means "any watched event for the key".
 *
 * @throws {@link WracklineError} `INVALID_ARGUMENT` for anything else.
 */
export function topic0AsUint(v: bigint | Hex | undefined, name = "requiredTopic0"): bigint {
  if (v === undefined) return 0n;
  if (typeof v === "bigint") {
    if (v < 0n || v > UINT256_MAX) throw new WracklineError("INVALID_ARGUMENT", `${name} must fit in uint256`);
    return v;
  }
  if (typeof v === "string" && /^0x[0-9a-fA-F]{1,64}$/.test(v)) return BigInt(v);
  throw new WracklineError("INVALID_ARGUMENT", `${name} must be a bigint or up to 32 bytes of 0x-prefixed hex (0 = any outcome)`);
}

/** A uint256 topic as 32 bytes of 0x-hex, lowercase. */
export function topicHex(v: bigint): Hex {
  return `0x${v.toString(16).padStart(64, "0")}` as Hex;
}
