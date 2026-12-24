import { useSyncExternalStore } from "react";

/** A tiny external store: one value, subscribers, a React hook. */
export function createStore<T>(initial: T) {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(next: T | ((prev: T) => T)) {
      state = typeof next === "function" ? (next as (p: T) => T)(state) : next;
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

export function useStore<T>(store: ReturnType<typeof createStore<T>>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

export type Toast = { id: number; kind: "info" | "ok" | "err"; title: string; body?: string; tx?: string };
export const toasts = createStore<Toast[]>([]);
let nextId = 1;

export function toast(t: Omit<Toast, "id">, ms = 6000) {
  const id = nextId++;
  toasts.set((list) => [...list.slice(-3), { ...t, id }]);
  if (ms > 0) setTimeout(() => dismiss(id), ms);
  return id;
}

export function dismiss(id: number) {
  toasts.set((list) => list.filter((t) => t.id !== id));
}

// ---------------------------------------------------------------------------
// Data version: bumped after every confirmed transaction so reads refetch.
// ---------------------------------------------------------------------------

export const dataVersion = createStore(0);
export const refreshData = () => dataVersion.set((v) => v + 1);
