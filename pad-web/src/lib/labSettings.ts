import { useSyncExternalStore } from "react";

/**
 * A visitor's own choices on Launchlab, kept in this browser: how the board lists coins, what a
 * coin's chart opens on, and the slippage a trade starts with. Nothing here leaves the device.
 */
export type LabSettings = { view: "grid" | "list"; chartUnit: "mcap" | "price"; chartMode: "candles" | "line"; slippage: number };
export const SLIPPAGES = [50, 100, 300, 1000];
const KEY = "lab.settings.v1";
const DEFAULTS: LabSettings = { view: "grid", chartUnit: "mcap", chartMode: "candles", slippage: 100 };

function read(): LabSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LabSettings>;
    return {
      view: s.view === "list" ? "list" : "grid",
      chartUnit: s.chartUnit === "price" ? "price" : "mcap",
      chartMode: s.chartMode === "line" ? "line" : "candles",
      slippage: SLIPPAGES.includes(Number(s.slippage)) ? Number(s.slippage) : DEFAULTS.slippage,
    };
  } catch {
    return DEFAULTS;
  }
}

let state = read();
const subs = new Set<() => void>();
export const getSettings = () => state;
export function setSettings(patch: Partial<LabSettings>) {
  state = { ...state, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: the choice lasts until the tab closes */ }
  subs.forEach((f) => f());
}
export const resetSettings = () => setSettings(DEFAULTS);
export const useSettings = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
