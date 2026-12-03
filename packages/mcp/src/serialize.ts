/**
 * Turn SDK results into JSON. BigInt becomes a decimal string, because JSON has no BigInt and a JS number would
 * silently lose precision on wei amounts.
 */
export function toJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}
