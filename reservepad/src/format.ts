import { ETH_USD } from "./sim/engine";

const trim = (s: string) => (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s);

export function eth(v: number, digits = 3) {
  if (v === 0) return "0";
  if (Math.abs(v) < 10 ** -digits) return `<${(10 ** -digits).toFixed(digits)}`;
  return trim(v.toFixed(digits));
}
export function usd(v: number) {
  const a = Math.abs(v);
  if (a >= 1e6) return `$${trim((v / 1e6).toFixed(2))}M`;
  if (a >= 1e4) return `$${trim((v / 1e3).toFixed(1))}K`;
  if (a >= 100) return `$${Math.round(v).toLocaleString("en-US")}`;
  return `$${v.toFixed(2)}`;
}
export const ethUsd = (v: number) => usd(v * ETH_USD);
export function coins(v: number) {
  const a = Math.abs(v);
  if (a >= 1e9) return `${trim((v / 1e9).toFixed(2))}B`;
  if (a >= 1e6) return `${trim((v / 1e6).toFixed(2))}M`;
  if (a >= 1e3) return `${trim((v / 1e3).toFixed(1))}K`;
  return String(Math.round(v));
}
export const pct = (v: number, digits = 2) => `${(v * 100).toFixed(digits)}%`;
export const signedPct = (v: number, digits = 2) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(digits)}%`;
export function ago(t: number, now = Date.now() / 1000) {
  const s = Math.max(0, Math.round(now - t));
  if (s < 5) return "now";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
