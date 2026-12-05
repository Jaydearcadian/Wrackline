/**
 * Blocked storage (cookies blocked for the site, some private modes, enterprise policies) makes every
 * `window.localStorage` call throw a SecurityError. The app's own reads already catch that, but RainbowKit reads its
 * recent-wallet list from localStorage while rendering, without a try, and would take the whole page down. So when
 * storage throws, `window.localStorage` is replaced, for this page only, by an in-memory store: settings then last
 * until the tab closes, which is what "not remembered" means everywhere else in the app.
 */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
  };
}

/** True if localStorage works. Otherwise installs the in-memory store and returns false. */
export function guardStorage(w: Window = window): boolean {
  try {
    const s = w.localStorage;
    s.getItem("wrackline.storage-check");
    return true;
  } catch {
    try {
      Object.defineProperty(w, "localStorage", { configurable: true, value: memoryStorage() });
    } catch {
      /* cannot shadow it: RainbowKit may still fail, the app's own reads are guarded */
    }
    return false;
  }
}
