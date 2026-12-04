import { useCallback, useEffect, useRef, useState } from "react";

export interface AsyncState<T> {
  data?: T;
  error?: string;
  loading: boolean;
  updatedAt?: Date;
  refresh: () => void;
}

/**
 * Run a read, keep the last good result while re-reading, and optionally re-run on an interval. A stale response from an
 * earlier run never overwrites a newer one. An error is kept next to the last data, never in place of a health status:
 * a failed read is shown as "could not read", not as healthy.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: readonly unknown[], opts: { intervalMs?: number; enabled?: boolean } = {}): AsyncState<T> {
  const [state, setState] = useState<Omit<AsyncState<T>, "refresh">>({ loading: opts.enabled !== false });
  const run = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const refresh = useCallback(() => {
    const id = ++run.current;
    setState((s) => ({ ...s, loading: true }));
    fnRef.current().then(
      (data) => id === run.current && setState({ data, loading: false, updatedAt: new Date() }),
      (e) => id === run.current && setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) })),
    );
  }, []);

  useEffect(() => {
    if (opts.enabled === false) return;
    refresh();
    if (!opts.intervalMs) return;
    const t = setInterval(refresh, opts.intervalMs);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, opts.intervalMs, opts.enabled]);

  return { ...state, refresh };
}
