import { formatUnits } from "viem";
import { chainNow } from "./clock";

export const short = (a?: string, n = 4) => (a ? `${a.slice(0, n + 2)}…${a.slice(-n)}` : "");

/** $1.23K style; small values keep their significant digits. */
export function usd(n: number | undefined | null, compact = true): string {
  if (n == null || !isFinite(n)) return "—";
  const a = Math.abs(n);
  if (compact) {
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (a >= 1e4) return `$${(n / 1e3).toFixed(1)}K`;
    if (a >= 1e3) return `$${(n / 1e3).toFixed(2)}K`;
  }
  if (a === 0) return "$0";
  if (a < 0.000001) return `$${n.toExponential(2)}`;
  if (a < 1) return `$${n.toPrecision(3)}`;
  // whole dollars stand alone; anything else shows both cents digits ($958.20, never $958.2)
  const cents = Math.round(a * 100) % 100 === 0 ? 0 : 2;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: cents, maximumFractionDigits: cents })}`;
}

/** A plain number with sensible digits: 1,234.5 · 0.00123 · 1.2M */
export function num(n: number | undefined | null, digits = 4): string {
  if (n == null || !isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  if (a === 0) return "0";
  if (a < 0.000001) return "<0.000001";
  if (a < 1) return String(Number(n.toPrecision(a < 0.0001 ? 2 : Math.min(digits, 4))));
  return n.toLocaleString("en-US", { maximumFractionDigits: a >= 100 ? 2 : digits });
}

/** Token units to a number (lossy: for display only). */
export const units = (v: bigint | undefined | null, decimals = 18) => (v == null ? 0 : Number(formatUnits(v, decimals)));

/** Token units to display text. */
export const amount = (v: bigint | undefined | null, decimals = 18, digits = 4) => num(units(v, decimals), digits);

export const pct = (bps: number | bigint, digits = 2) => `${(Number(bps) / 100).toFixed(digits).replace(/\.?0+$/, "")}%`;

/** How long ago a chain timestamp was, on the chain's clock. */
export function ago(ts: number, now = chainNow()): string {
  const s = Math.max(0, Math.floor(now - ts));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

export const isAddress = (s: string | undefined): s is `0x${string}` => /^0x[0-9a-fA-F]{40}$/.test(s ?? "");
export const sameAddr = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Parses a decimal string typed by a user into token units; null when it is not a number. */
export function parseAmount(text: string, decimals = 18): bigint | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  const [whole, frac = ""] = t.split(".");
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** A price in USD that stays short: tiny values fold their zeros, $0.0₅746 for $0.00000746. */
export function price(n: number | undefined | null): string {
  if (n == null || !isFinite(n)) return "—";
  if (n <= 0 || n >= 0.0001) return usd(n, false);
  const zeros = -Math.floor(Math.log10(n)) - 1;
  const digits = Math.round(n * 10 ** (zeros + 3)).toString().replace(/0+$/, "") || "0";
  const sub = String(zeros).replace(/\d/g, (d) => "₀₁₂₃₄₅₆₇₈₉"[Number(d)]);
  return `$0.0${sub}${digits}`;
}
