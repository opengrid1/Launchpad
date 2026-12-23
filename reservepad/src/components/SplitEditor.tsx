import { isAddress, type Address } from "viem";
import { short } from "../wallet";

/** How a share of a coin's creator fee is paid: to a wallet, into buying the coin back and burning it, or into buying Inkbeat's own coin and burning it. */
export const PAY = 0, BURN_COIN = 1, BURN_OFFICIAL = 2;
export interface Row { kind: number; to: string; pct: string }
export interface Share { to: Address; bps: number; kind: number }
const ZERO = "0x0000000000000000000000000000000000000000" as Address;

export const PRESETS: { id: string; label: string; say: string; rows: Row[] }[] = [
  { id: "keep", label: "Keep it", say: "All of it to your wallet.", rows: [{ kind: PAY, to: "", pct: "100" }] },
  { id: "half", label: "Half burn", say: "Half to you, half buys the coin back and burns it.", rows: [{ kind: PAY, to: "", pct: "50" }, { kind: BURN_COIN, to: "", pct: "50" }] },
  { id: "burn", label: "Burn it all", say: "All of it buys the coin back and burns it. You keep nothing.", rows: [{ kind: BURN_COIN, to: "", pct: "100" }] },
];

/** Whether the rows are the plain case: everything to the launcher's own wallet. */
export const isPlain = (rows: Row[]) => rows.length === 1 && rows[0].kind === PAY && !rows[0].to.trim() && Number(rows[0].pct) === 100;

/** The rows as the contract takes them, or what is wrong with them. An empty wallet means the launcher's own. */
export function toShares(rows: Row[], self: Address | undefined): { shares?: Share[]; error?: string } {
  if (rows.length === 0 || rows.length > 10) return { error: "Between 1 and 10 shares" };
  let total = 0;
  const shares: Share[] = [];
  for (const r of rows) {
    const bps = Math.round(Number(r.pct) * 100);
    if (!(bps > 0)) return { error: "Every share needs a percentage" };
    total += bps;
    if (r.kind === PAY) {
      const to = r.to.trim() || self;
      if (!to || !isAddress(to)) return { error: r.to.trim() ? "That wallet address is not valid" : "Connect a wallet first" };
      shares.push({ to: to as Address, bps, kind: PAY });
    } else shares.push({ to: ZERO, bps, kind: r.kind });
  }
  if (total !== 10_000) return { error: `The shares add up to ${total / 100}%, not 100%` };
  return { shares };
}

/** A division as chain data, back into rows for the editor. */
export const toRows = (shares: readonly { to: string; bps: number | bigint; kind: number | bigint }[]): Row[] =>
  shares.map((s) => ({ kind: Number(s.kind), to: Number(s.kind) === PAY ? s.to : "", pct: String(Number(s.bps) / 100) }));

/** A division in a few words: "50% 0x12…ab · 30% burn · 20% burn $INKBEAT". */
export function splitSay(rows: Row[], symbol: string, self = "you") {
  return rows.map((r) => `${Number(r.pct)}% ${r.kind === PAY ? (r.to.trim() ? short(r.to.trim()) : self) : r.kind === BURN_COIN ? `burn $${symbol}` : "burn $INKBEAT"}`).join(" · ");
}

/** The rows of a division: what each share does, where it goes, and how much. */
export function SplitEditor({ rows, onChange, symbol }: { rows: Row[]; onChange: (rows: Row[]) => void; symbol: string }) {
  const set = (i: number, patch: Partial<Row>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const total = rows.reduce((n, r) => n + (Number(r.pct) || 0), 0);
  return (
    <div className="split-edit">
      {rows.map((r, i) => (
        <div className="split-row" key={i}>
          <select value={r.kind} onChange={(e) => set(i, { kind: Number(e.target.value) })} aria-label={`What share ${i + 1} does`}>
            <option value={PAY}>Pay a wallet</option>
            <option value={BURN_COIN}>Buy back and burn ${symbol || "the coin"}</option>
            <option value={BURN_OFFICIAL}>Buy back and burn $INKBEAT</option>
          </select>
          {r.kind === PAY
            ? <input className="mono" value={r.to} onChange={(e) => set(i, { to: e.target.value.trim() })} placeholder="your wallet, or 0x…" maxLength={42} aria-label={`Wallet of share ${i + 1}`} />
            : <span className="split-note">bought a little at a time and destroyed</span>}
          <span className="split-pct"><input value={r.pct} onChange={(e) => set(i, { pct: e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1") })} inputMode="decimal" aria-label={`Percentage of share ${i + 1}`} />%</span>
          <button type="button" className="txt" disabled={rows.length === 1} onClick={() => onChange(rows.filter((_, k) => k !== i))} aria-label={`Remove share ${i + 1}`}>Remove</button>
        </div>
      ))}
      <div className="split-foot">
        <button type="button" className="txt" disabled={rows.length >= 10} onClick={() => onChange([...rows, { kind: PAY, to: "", pct: String(Math.max(0, Math.round((100 - total) * 100) / 100)) }])}>Add a share</button>
        <span className={Math.round(total * 100) === 10_000 ? "" : "bad"}>Total {Math.round(total * 100) / 100}%</span>
      </div>
    </div>
  );
}
