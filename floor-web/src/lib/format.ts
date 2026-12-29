export function compact(n: number, digits = 2) {
  const a = Math.abs(n);
  if (a >= 1e9) return trim(n / 1e9, digits) + "B";
  if (a >= 1e6) return trim(n / 1e6, digits) + "M";
  if (a >= 1e3) return trim(n / 1e3, digits) + "K";
  return trim(n, digits);
}

function trim(n: number, digits: number) {
  const a = Math.abs(n);
  const d = a >= 100 ? Math.max(0, digits - 2) : a >= 10 ? Math.max(0, digits - 1) : digits;
  return n.toFixed(d);
}

/** A BNB amount shown in dollars at `rate` dollars per BNB. Shows a dash until the rate is known. */
export const usd = (bnbAmount: number, rate: number) => (!rate ? "–" : bnbAmount === 0 ? "$0" : "$" + compact(bnbAmount * rate));

export function bnb(n: number) {
  if (n === 0) return "0";
  if (n >= 100) return compact(n, 2);
  if (n >= 1) return n.toFixed(2);
  if (n >= 0.001) return n.toFixed(4);
  return n.toPrecision(2);
}

/** Small token prices, written like $0.0₄23 (four zeros after the point). */
export function price(usdValue: number) {
  if (!isFinite(usdValue) || usdValue <= 0) return "–";
  if (usdValue >= 0.01) return "$" + usdValue.toFixed(4);
  const s = usdValue.toFixed(14);
  const frac = s.split(".")[1] ?? "";
  const zeros = frac.match(/^0*/)?.[0].length ?? 0;
  const sig = frac.slice(zeros, zeros + 3);
  const sub = String(zeros).split("").map((c) => "₀₁₂₃₄₅₆₇₈₉"[Number(c)]).join("");
  return `$0.0${sub}${sig}`;
}

export const pct = (x: number, digits = 1) => (x * 100).toFixed(digits) + "%";
export const short = (a: string) => a.slice(0, 5) + "…" + a.slice(-3);
export const shortLong = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);

export function ago(t: number, nowMs = Date.now()) {
  const s = Math.max(0, (nowMs - t) / 1000);
  if (s < 60) return Math.floor(s) + "s";
  if (s < 3600) return Math.floor(s / 60) + "m";
  if (s < 86400) return Math.floor(s / 3600) + "h";
  return Math.floor(s / 86400) + "d";
}

export const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const dateTime = (t: number) => new Date(t).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
