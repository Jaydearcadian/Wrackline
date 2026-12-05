import { toJSONSafe } from "@wrackline/sdk";

/**
 * Turn SDK results into JSON. BigInt becomes a decimal string, because JSON has no BigInt and a JS number would
 * silently lose precision on wei amounts. Maps become plain objects.
 */
export function toJson(value: unknown): unknown {
  return toJSONSafe(value);
}
