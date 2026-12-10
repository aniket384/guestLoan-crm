"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";

type State<T> = { url: string | null; data: T | null; error: string };

/** Fetch-on-change hook. `loading` is derived (no state is set synchronously in effects). */
export function useFetch<T>(url: string | null) {
  const [state, setState] = useState<State<T>>({ url: null, data: null, error: "" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    api<T>(url)
      .then((d) => { if (!cancelled) setState({ url, data: d, error: "" }); })
      .catch((e) => { if (!cancelled) setState({ url, data: null, error: e instanceof Error ? e.message : "Failed to load" }); });
    return () => { cancelled = true; };
  }, [url, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const loading = !!url && state.url !== url;
  const current = state.url === url ? state : { url, data: state.data, error: "" };
  return { data: current.data, error: current.error, loading, reload };
}

export function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
