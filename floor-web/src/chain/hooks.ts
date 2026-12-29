import { useCallback, useEffect, useRef, useState } from "react";

/** Loads something, reloads it on a timer, and keeps the last good value while reloading. */
export function useLive<T>(load: () => Promise<T>, deps: unknown[], everyMs = 15_000) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const run = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++run.current;
    try {
      const v = await load();
      if (mine === run.current) { setData(v); setError(""); }
    } catch (e) {
      if (mine === run.current) setError((e as Error).message || "Could not load.");
    } finally {
      if (mine === run.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    setLoading(true);
    setData(undefined);
    reload();
    if (!everyMs) return;
    const id = setInterval(() => { if (!document.hidden) reload(); }, everyMs);
    return () => clearInterval(id);
  }, [reload, everyMs]);

  return { data, error, loading, reload };
}
