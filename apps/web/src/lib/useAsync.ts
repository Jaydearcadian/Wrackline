import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface AsyncState<T> {
  data?: T;
  error?: string;
  loading: boolean;
  updatedAt?: Date;
  refresh: () => void;
}

interface Snapshot<T> {
  /** Identity of the deps the snapshot was read for. A snapshot is only ever returned for the same deps. */
  key?: object;
  data?: T;
  error?: string;
  loading: boolean;
  updatedAt?: Date;
}

/**
 * Run a read, keep the last good result while re-reading, and optionally re-run on an interval.
 *
 * Every result is keyed by the `deps` it was read for (W-02). When the deps change (a stack or account switch), the
 * previous data is never returned again: the hook reports `loading` with no data until a read for the new deps lands,
 * and if that read fails it reports the error with no data, so a failed read can never sit next to another stack's
 * figures. Within the same deps, a refresh keeps the last good data next to any error ("could not read", never healthy).
 *
 * A superseded run is cancelled: its `AbortSignal` fires (readers check it between rounds of requests) and its result,
 * success or failure, is discarded. A stale response from an earlier run never overwrites a newer one.
 */
export function useAsync<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  deps: readonly unknown[],
  opts: { intervalMs?: number; enabled?: boolean } = {},
): AsyncState<T> {
  const enabled = opts.enabled !== false;
  // A fresh object whenever any dep changes: the identity is the key.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const key = useMemo(() => ({}), deps);
  const [state, setState] = useState<Snapshot<T>>({ loading: false });
  const keyRef = useRef(key);
  keyRef.current = key;
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useRef(0);
  const ctrl = useRef<AbortController | undefined>(undefined);

  const refresh = useCallback(() => {
    const id = ++run.current;
    const k = keyRef.current;
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    const live = () => id === run.current && !c.signal.aborted && k === keyRef.current;
    setState((s) => (s.key === k ? { ...s, loading: true } : { key: k, loading: true }));
    let p: Promise<T>;
    try {
      p = fnRef.current(c.signal);
    } catch (e) {
      p = Promise.reject(e);
    }
    p.then(
      (data) => { if (live()) setState({ key: k, data, loading: false, updatedAt: new Date() }); },
      (e) => {
        if (live()) setState((s) => ({ ...(s.key === k ? s : { key: k }), loading: false, error: e instanceof Error ? e.message : String(e) }));
      },
    );
  }, []);

  useEffect(() => {
    if (!enabled) return;
    refresh();
    const t = opts.intervalMs ? setInterval(refresh, opts.intervalMs) : undefined;
    return () => {
      if (t) clearInterval(t);
      // Cancel the in-flight run for these deps; its result must not land after the deps changed or on unmount.
      ctrl.current?.abort();
      run.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, opts.intervalMs, enabled]);

  const current = state.key === key;
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: enabled && (!current || state.loading),
    updatedAt: current ? state.updatedAt : undefined,
    refresh,
  };
}
