/**
 * The first successful read of each dashboard counter in this browser session, so a metric card can say what changed
 * since then ("+2 since 22:10"). A delta exists only when there is a real earlier read to compare with: never on the
 * first read, never when the current read failed.
 */
const KEY = "wrackline.baseline.v2";

type Baseline = Record<string, { v: string; at: number }>;

let memory: Baseline | undefined;

function load(): Baseline {
  if (memory) return memory;
  memory = {};
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (raw) memory = JSON.parse(raw) as Baseline;
  } catch {
    // no session storage: the baseline lives in memory only
  }
  return memory;
}

/** Record each defined value as its key's baseline if the key has none yet. */
export function noteRead(values: Record<string, bigint | undefined>, at = Date.now()): void {
  const b = load();
  let changed = false;
  for (const [k, v] of Object.entries(values)) {
    if (v !== undefined && !b[k]) { b[k] = { v: v.toString(), at }; changed = true; }
  }
  if (changed) {
    try { window.sessionStorage.setItem(KEY, JSON.stringify(b)); } catch { /* memory only */ }
  }
}

/** The change since the key's baseline, or undefined when there is nothing real to compare with. */
export function deltaOf(key: string, current: bigint | undefined, readAt: number | undefined): { delta: bigint; since: number } | undefined {
  const base = load()[key];
  if (!base || current === undefined || readAt === undefined || readAt <= base.at) return undefined;
  return { delta: current - BigInt(base.v), since: base.at };
}

/** For tests. */
export function resetBaseline() {
  memory = undefined;
  try { window.sessionStorage.removeItem(KEY); } catch { /* nothing */ }
}
