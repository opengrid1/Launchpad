import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { Art } from "../components/Art";
import { InkCandles } from "../components/InkCandles";
import { ADDRESSES, BRAND, DEMO, DEPLOYED, env, isHidden, isPinned } from "../lib/env";
import { ago, num, pct, usd, wei } from "../lib/format";
import { useQuotes, useTokens, type Token } from "../lib/hooks";

type Col = "new" | "mcap" | "chg" | "vol" | "holders" | "paid";
const paidUsd = (t: Token) => (t.rewards ? wei(t.rewards.holders + t.rewards.creator + t.rewards.platform) * t.pair.usd : 0);
const value = (t: Token, c: Col): number =>
  c === "mcap" ? Number(t.marketCapUsd) : c === "chg" ? t.priceChange24hPct ?? -1e9 : c === "vol" ? wei(t.volume24hWei) * t.pair.usd : c === "holders" ? t.holderCount ?? 0 : c === "paid" ? paidUsd(t) : t.createdAt;

/** Inkreum's home: a hero drawn in ink and the coins as one sortable board. Few words on purpose. */
export default function HomeInk() {
  const { data: all, isLoading } = useTokens();
  const { data: quotes } = useQuotes();
  const tokens = useMemo(() => all?.filter((t) => !isHidden(t.address)), [all]);
  const [col, setCol] = useState<Col>("new");
  const [desc, setDesc] = useState(true);
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"all" | "eth" | "stock">("all");
  const sortBy = (c: Col) => { if (c === col) setDesc((d) => !d); else { setCol(c); setDesc(true); } };

  const list = useMemo(() => {
    let l = (tokens ?? []).slice();
    const s = q.trim().toLowerCase();
    if (s) l = l.filter((t) => `${t.name} ${t.symbol} ${t.address} ${t.pair.symbol}`.toLowerCase().includes(s));
    if (only === "eth") l = l.filter((t) => t.pair.isNative);
    if (only === "stock") l = l.filter((t) => !t.pair.isNative);
    l.sort((a, b) => (desc ? value(b, col) - value(a, col) : value(a, col) - value(b, col)));
    // Official coins stay on top whatever the sort.
    l.sort((a, b) => Number(isPinned(b.address)) - Number(isPinned(a.address)));
    return l;
  }, [tokens, q, only, col, desc]);
  const totals = useMemo(() => {
    const t = tokens ?? [];
    return { n: t.length, vol: t.reduce((s, x) => s + wei(x.volume24hWei) * x.pair.usd, 0), paid: t.reduce((s, x) => s + paidUsd(x), 0) };
  }, [tokens]);
  const stocks = quotes ? quotes.filter((x) => x.approved && !x.isNative).length : 0;
  const Th = ({ c, children }: { c: Col; children: string }) => (
    <button className={"ik-th num" + (col === c ? " on" : "")} onClick={() => sortBy(c)} aria-sort={col === c ? (desc ? "descending" : "ascending") : "none"}>{children}<i>{col === c ? (desc ? "↓" : "↑") : ""}</i></button>
  );

  return (
    <main className="page ik-home">
      <section className="ik-hero">
        <div className="ik-hero-say">
          <h1>Memecoins, paired with <em>real stocks.</em></h1>
          <p>Every trade pays holders in ETH. Nothing to claim.</p>
          <div className="ik-cta"><Link to="/launch" className="btn acc">Launch a coin</Link><Link to="/docs" className="ik-link">How it works <span aria-hidden="true">→</span></Link></div>
        </div>
        <InkCandles className="ik-hero-art" />
      </section>

      <section className="ik-strip" aria-label="Totals">
        <div><b>{num(totals.n, 0)}</b><span>Coins</span></div>
        <div><b>{usd(totals.vol, { compact: true })}</b><span>Volume 24h</span></div>
        <div><b>{usd(totals.paid, { compact: true })}</b><span>Paid to holders</span></div>
        <div><b>{stocks > 0 ? num(stocks, 0) : "—"}</b><span>Stocks</span></div>
      </section>

      <section className="ik-board">
        {!DEPLOYED ? <div className="ik-empty">Launching on {env.chainName} soon.</div> : (
          <>
            <div className="ik-board-top">
              <div className="ik-tabs" role="tablist">
                {([["all", "All"], ["stock", "Stocks"], ["eth", "ETH"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={only === k} className={only === k ? "on" : ""} onClick={() => setOnly(k)}>{l}</button>)}
              </div>
              <input className="ik-search" placeholder="Search" aria-label="Search coins" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="ik-table">
              <div className="ik-row ik-head">
                <button className={"ik-th" + (col === "new" ? " on" : "")} onClick={() => sortBy("new")}>Coin<i>{col === "new" ? (desc ? "↓" : "↑") : ""}</i></button>
                <span className="ik-th ik-c-pair">Pair</span>
                <Th c="mcap">Market cap</Th>
                <Th c="chg">24h</Th>
                <span className="ik-c-vol"><Th c="vol">Volume</Th></span>
                <span className="ik-c-holders"><Th c="holders">Holders</Th></span>
                <span className="ik-c-paid"><Th c="paid">Paid</Th></span>
              </div>
              {isLoading && !tokens ? (
                [0, 1, 2, 3].map((i) => <div key={i} className="ik-row"><div className="skeleton" style={{ height: 34, gridColumn: "1 / -1", borderRadius: 8 }} /></div>)
              ) : list.length === 0 ? (
                <div className="ik-empty">{q ? "No match." : "No coins yet."}</div>
              ) : list.map((t) => {
                const c = t.priceChange24hPct;
                return (
                  <Link key={t.address} to={`/t/${t.address}`} className="ik-row">
                    <span className="ik-coin">
                      <Art src={t.metadata?.logo} name={t.name} className="ik-art" />
                      <span className="ik-coin-name">
                        <b>{t.name}</b>
                        {isPinned(t.address) && <span className="ik-official" title="Official"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 6.4 5 8.8l4.5-5.4" /></svg></span>}
                        <small>{t.symbol}</small>
                      </span>
                    </span>
                    <span className="ik-c-pair"><span className={"ik-pair" + (t.pair.isNative ? "" : " stock")}>{t.pair.isNative ? "ETH" : t.pair.symbol.replace(/^w/i, "").replace(/x$/i, "")}</span></span>
                    <span className="num ik-strong">{usd(t.marketCapUsd, { compact: true })}</span>
                    <span className={"num " + (c == null ? "ik-age" : c >= 0 ? "up" : "down")}>{c == null ? ago(t.createdAt) : pct(c)}</span>
                    <span className="num ik-c-vol">{usd(wei(t.volume24hWei) * t.pair.usd, { compact: true })}</span>
                    <span className="num ik-c-holders">{num(t.holderCount, 0)}</span>
                    <span className="num ik-c-paid">{usd(paidUsd(t), { compact: true })}</span>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </section>

      <footer className="ik-foot">
        <span className="brand">ink<em>reum</em></span>
        <nav>
          <Link to="/docs">Docs</Link>
          {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer">X</a>}
          {DEPLOYED && !DEMO && <a href={`${env.explorerUrl}/address/${ADDRESSES.factory}`} target="_blank" rel="noreferrer">Contract</a>}
        </nav>
      </footer>
    </main>
  );
}
