import { useEffect, useRef, useState } from "react";
import { chainNow } from "./clock";
import { dataVersion, useStore } from "./store";

type State<T> = { data?: T; error?: string; loading: boolean };
const cache = new Map<string, unknown>();

/**
 * Loads data and keeps it fresh: refetches when `key` changes, on an interval,
 * and after any confirmed transaction. The last value stays on screen while a
 * refetch runs. Pass a null key to skip loading.
 *
 *   const { data, loading, error, reload } = useLoad(["coin", address], () => loadCoin(address), { every: 15_000 });
 */
export function useLoad<T>(key: readonly unknown[] | null, fn: () => Promise<T>, opts: { every?: number } = {}) {
  const k = key ? JSON.stringify(key, (_, v) => (typeof v === "bigint" ? v.toString() : v)) : null;
  const version = useStore(dataVersion);
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<State<T>>(() => ({ data: k ? (cache.get(k) as T | undefined) : undefined, loading: !!k }));
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!k) {
      setState({ loading: false });
      return;
    }
    let alive = true;
    setState((s) => ({ data: (cache.get(k) as T | undefined) ?? (s.data as T | undefined), loading: true }));
    fnRef.current().then(
      (data) => {
        cache.set(k, data);
        if (alive) setState({ data, loading: false });
      },
      (e) => {
        if (alive) setState((s) => ({ data: s.data, loading: false, error: e instanceof Error ? e.message.split("\n")[0] : String(e) }));
      },
    );
    return () => {
      alive = false;
    };
  }, [k, version, tick]);

  useEffect(() => {
    if (!opts.every || !k) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    }, opts.every);
    return () => clearInterval(t);
  }, [opts.every, k]);

  return { ...state, reload: () => setTick((n) => n + 1) };
}

/** Chain time in seconds, ticking every `ms`: use it for countdowns. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(chainNow);
  useEffect(() => {
    const t = setInterval(() => setNow(chainNow()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
