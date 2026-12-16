import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { Art } from "../components/Art";
import { Bull } from "../components/Bull";
import { InkCandles } from "../components/InkCandles";
import { BASE, DEPLOYED, env, FEES, isHidden, isPinned, mechChips, THEME } from "../lib/env";
import { PAD2 } from "../lib/contracts";
import { STOCKS } from "../lib/stocks";
import { ago, num, pct, usd, wei } from "../lib/format";
import { useCandles, useQuotes, useTokens, type Token } from "../lib/hooks";

type Col = "new" | "mcap" | "chg" | "vol" | "holders" | "paid";
/** What a coin has paid its holders, in USD (the platform's share is not counted). */
const paidUsd = (t: Token) => (t.rewards ? wei(t.rewards.holders) * t.pair.usd : 0);
const value = (t: Token, c: Col): number =>
  c === "mcap" ? Number(t.marketCapUsd) : c === "chg" ? t.priceChange24hPct ?? -1e9 : c === "vol" ? wei(t.volume24hWei) * t.pair.usd : c === "holders" ? t.holderCount ?? 0 : c === "paid" ? paidUsd(t) : t.createdAt;
export const pairLabel = (t: Token) => (t.pair.isNative ? "ETH" : t.pair.symbol.replace(/^w/i, "").replace(/x$/i, "").toUpperCase());
/** Whether this chain has stocks to pair with; without them the stock filters and counts are left out. */
const HAS_STOCKS = STOCKS.length > 0;
export const Check = () => <span className="ix-check" title="Official"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 6.4 5 8.8l4.5-5.4" /></svg></span>;

/** The coin shown large at the top: the official one, else the biggest. Its line is the real price. */
function Spotlight({ t }: { t: Token }) {
  const { data: hourly } = useCandles(t.address, "1h");
  const { data: minutes } = useCandles(t.address, "5m");
  // A coin only hours old has too few hourly points for a line: use five-minute ones until it does.
  const candles = (hourly?.length ?? 0) >= 12 ? hourly : (minutes?.length ?? 0) >= 2 ? minutes : hourly;
  const path = useMemo(() => {
    const pts = (candles ?? []).slice(-48).map((c) => Number(c.close));
    if (pts.length < 2) return null;
    const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
    const xy = pts.map((v, i) => [(i / (pts.length - 1)) * 400, 110 - ((v - lo) / span) * 96] as const);
    const line = "M" + xy.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L");
    return { line, area: `${line} L400 120 L0 120 Z` };
  }, [candles]);
  const c = t.priceChange24hPct;
  return (
    <Link to={`/t/${t.address}`} className="ix-spot">
      <div className="ix-spot-top">
        <Art src={t.metadata?.logo} name={t.name} className="ix-spot-art" />
        <div className="ix-spot-id"><b>{t.name}{isPinned(t.address) && <Check />}</b><span>{t.symbol} · {pairLabel(t)}{PAD2 ? ` · ${t.fees.taxPct}% fee` : ""}</span></div>
        <span className="ix-spot-go">Trade</span>
      </div>
      <div className="ix-spot-px"><b>{usd(t.marketCapUsd, { compact: true })}</b>{c != null && <span className={c >= 0 ? "up" : "down"}>{pct(c)}</span>}</div>
      <svg className="ix-spot-line" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="ix-spot-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={THEME.acc} stopOpacity=".38" /><stop offset="1" stopColor={THEME.acc} stopOpacity="0" /></linearGradient></defs>
        {path ? <><path d={path.area} fill="url(#ix-spot-fill)" /><path d={path.line} fill="none" stroke={THEME.accInk} strokeWidth="1.6" vectorEffect="non-scaling-stroke" /></> : <path d="M0 96 L400 96" stroke={THEME.line2} strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
      <dl className="ix-spot-meta">
        <div><dt>Volume</dt><dd>{usd(wei(t.volume24hWei) * t.pair.usd, { compact: true })}</dd></div>
        <div><dt>Holders</dt><dd>{num(t.holderCount, 0)}</dd></div>
        <div><dt>Paid</dt><dd>{usd(paidUsd(t), { compact: true })}</dd></div>
      </dl>
    </Link>
  );
}

/** The second design's home. */
export default function Markets() {
  const { data: all, isLoading } = useTokens();
  const { data: quotes } = useQuotes();
  const tokens = useMemo(() => all?.filter((t) => !isHidden(t.address)), [all]);
  const [col, setCol] = useState<Col>("new");
  const [desc, setDesc] = useState(true);
  const [only, setOnly] = useState<"all" | "eth" | "stock">("all");
  const sortBy = (c: Col) => { if (c === col) setDesc((d) => !d); else { setCol(c); setDesc(true); } };

  const list = useMemo(() => {
    let l = (tokens ?? []).slice();
    if (only === "eth") l = l.filter((t) => t.pair.isNative);
    if (only === "stock") l = l.filter((t) => !t.pair.isNative);
    l.sort((a, b) => (desc ? value(b, col) - value(a, col) : value(a, col) - value(b, col)));
    l.sort((a, b) => Number(isPinned(b.address)) - Number(isPinned(a.address)));
    return l;
  }, [tokens, only, col, desc]);
  const totals = useMemo(() => {
    const t = tokens ?? [];
    return { n: t.length, vol: t.reduce((s, x) => s + wei(x.volume24hWei) * x.pair.usd, 0), paid: t.reduce((s, x) => s + paidUsd(x), 0), holders: t.reduce((s, x) => s + (x.holderCount ?? 0), 0) };
  }, [tokens]);
  const stocks = quotes ? quotes.filter((x) => x.approved && !x.isNative).length : 0;
  const spot = useMemo(() => (tokens ?? []).find((t) => isPinned(t.address)) ?? (tokens ?? []).slice().sort((a, b) => Number(b.marketCapUsd) - Number(a.marketCapUsd))[0], [tokens]);
  const Th = ({ c, children }: { c: Col; children: string }) => (
    <button className={"ix-th num" + (col === c ? " on" : "")} onClick={() => sortBy(c)} aria-sort={col === c ? (desc ? "descending" : "ascending") : "none"}>{children}<i>{col === c ? (desc ? "↓" : "↑") : ""}</i></button>
  );

  return (
    <main className="ix-page">
      <section className="ix-hero">
        <div className="ix-hero-say">
          {HAS_STOCKS ? <h1>Memecoins, paired with <em>real stocks.</em></h1> : <h1>Hold the coin. <em>Get paid on every trade.</em></h1>}
          <p>{PAD2 ? "Every coin sets its own fee: paid to holders in real stock or ETH, burned, or both." : HAS_STOCKS ? "Every trade pays holders in ETH." : `${FEES.holderPct}% of every trade fee goes straight to holders' wallets, in ETH.`}</p>
          <div className="ix-hero-cta"><Link to="/launch" className="btn acc">Launch a coin</Link><Link to="/docs" className="ix-link">How it works <span aria-hidden="true">→</span></Link></div>
        </div>
        {spot ? <Spotlight t={spot} /> : BASE ? <Bull tone className="ix-hero-bull" /> : <InkCandles className="ix-hero-art" />}
      </section>

      <section className="ix-totals" aria-label="Totals">
        <div><b>{num(totals.n, 0)}</b><span>Coins</span></div>
        <div><b>{usd(totals.vol, { compact: true })}</b><span>Volume 24h</span></div>
        <div><b>{usd(totals.paid, { compact: true })}</b><span>Paid to holders</span></div>
        {HAS_STOCKS ? <div><b>{stocks > 0 ? num(stocks, 0) : "—"}</b><span>Stocks</span></div> : <div><b>{num(totals.holders, 0)}</b><span>Holders</span></div>}
      </section>

      <section className="ix-board">
        {!DEPLOYED ? <div className="ix-empty">Launching on {env.chainName} soon.</div> : (
          <>
            <div className="ix-board-top">
              <h2>Coins</h2>
              {HAS_STOCKS && (
                <div className="ix-tabs" role="tablist">
                  {([["all", "All"], ["stock", "Stocks"], ["eth", "ETH"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={only === k} className={only === k ? "on" : ""} onClick={() => setOnly(k)}>{l}</button>)}
                </div>
              )}
            </div>
            <div className={"ix-table" + (HAS_STOCKS ? "" : " nopair")}>
              <div className="ix-row ix-head">
                <button className={"ix-th" + (col === "new" ? " on" : "")} onClick={() => sortBy("new")}>Coin<i>{col === "new" ? (desc ? "↓" : "↑") : ""}</i></button>
                <span className="ix-th ix-c-pair">Pair</span>
                <Th c="mcap">Market cap</Th>
                <Th c="chg">24h</Th>
                <span className="ix-c-vol"><Th c="vol">Volume</Th></span>
                <span className="ix-c-holders"><Th c="holders">Holders</Th></span>
                <span className="ix-c-paid"><Th c="paid">Paid</Th></span>
              </div>
              {isLoading && !tokens ? (
                [0, 1, 2, 3].map((i) => <div key={i} className="ix-row"><div className="skeleton" style={{ height: 34, gridColumn: "1 / -1", borderRadius: 8 }} /></div>)
              ) : list.length === 0 ? (
                <div className="ix-empty">No coins yet.</div>
              ) : list.map((t) => {
                const c = t.priceChange24hPct;
                return (
                  <Link key={t.address} to={`/t/${t.address}`} className="ix-row">
                    <span className="ix-coin"><Art src={t.metadata?.logo} name={t.name} className="ix-art" /><span className="ix-coin-name"><b>{t.name}</b>{isPinned(t.address) && <Check />}<small>{t.symbol}</small>{PAD2 && <span className="ix-mechs">{mechChips(t.fees).slice(0, 4).map((c) => <i key={c}>{c}</i>)}{mechChips(t.fees).length > 4 && <i>+{mechChips(t.fees).length - 4}</i>}</span>}</span></span>
                    <span className="ix-c-pair"><span className={"ix-pair" + (t.pair.isNative ? "" : " stock")}>{pairLabel(t)}</span></span>
                    <span className="num ix-strong">{usd(t.marketCapUsd, { compact: true })}</span>
                    <span className={"num " + (c == null ? "ix-dim" : c >= 0 ? "up" : "down")}>{c == null ? ago(t.createdAt) : pct(c)}</span>
                    <span className="num ix-c-vol">{usd(wei(t.volume24hWei) * t.pair.usd, { compact: true })}</span>
                    <span className="num ix-c-holders">{num(t.holderCount, 0)}</span>
                    <span className="num ix-c-paid">{usd(paidUsd(t), { compact: true })}</span>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
