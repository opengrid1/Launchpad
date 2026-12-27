import { useSyncExternalStore } from "react";
import { OK } from "./skin";

/**
 * A visitor's own choices on Launchlab, kept in this browser: how the board lists coins, what a
 * coin's chart opens on, and the slippage a trade starts with. Nothing here leaves the device.
 */
export type LabTheme = "light" | "dark" | "auto";
export type LabSettings = { theme: LabTheme; view: "grid" | "list"; chartUnit: "mcap" | "price"; chartMode: "candles" | "line"; slippage: number };
export const SLIPPAGES = [50, 100, 300, 1000];
const KEY = "lab.settings.v1";
// Okpad opens dark; Launchlab opens light
const DEFAULTS: LabSettings = { theme: OK ? "dark" : "light", view: "grid", chartUnit: "mcap", chartMode: "candles", slippage: 100 };

function read(): LabSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LabSettings>;
    return {
      theme: s.theme === "dark" || s.theme === "auto" || s.theme === "light" ? s.theme : DEFAULTS.theme,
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

/** Whether the page is drawn dark right now: the visitor's choice, or the device's when they left it to the device. */
const device = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
export const isDark = () => (getSettings().theme === "auto" ? !!device?.matches : getSettings().theme === "dark");
function paint() {
  const dark = isDark();
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", OK ? (dark ? "#070707" : "#f4f4f1") : dark ? "#0c0d12" : "#f5f5f7");
}
/** Draws the chosen theme now and keeps it in step with the settings and the device. Called once as the site starts. */
export function startTheme() {
  paint();
  subs.add(paint);
  device?.addEventListener("change", paint);
}
