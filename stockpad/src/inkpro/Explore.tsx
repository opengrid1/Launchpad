import { useFurnace } from "./Flywheel";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { SealCheck } from "@phosphor-icons/react";

import { DEPLOYED, env, isHidden, isPinned } from "../lib/env";
import { ago, num, pct, usd, wei } from "../lib/format";
import { useTokens, type Token } from "../lib/hooks";
import { STOCKS } from "../lib/stocks";
import { Cover } from "../pro/Cover";
import { pairName } from "../pro/Explore";

type Col = "mcap" | "chg" | "vol" | "earned" | "age";
const volUsd = (t: Token) => wei(t.volume24hWei) * t.pair.usd;
const earned = (t: Token) => (t.rewards ? wei(t.rewards.creator) * t.pair.usd : 0);
const val: Record<Col, (t: Token) => number> = {
  mcap: (t) => Number(t.marketCapUsd),
  chg: (t) => t.priceChange24hPct ?? -Infinity,
  vol: volUsd,
  earned,
  age: (t) => t.createdAt,
};

/** Inkreum's home: every coin in one screener, sortable by any column. */
export default function InkExplore() {
  const { data: fly } = useFurnace();
  const { data: all, isLoading } = useTokens();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [find, setFind] = useState(params.get("q") ?? "");
  const q = find.trim().toLowerCase();
  const [col, setCol] = useState<Col>("mcap");
  const [tab, setTab] = useState<"all" | "new" | "stocks">("all");
  const tokens = useMemo(() => (all ?? []).filter((t) => !isHidden(t.address)), [all]);
  const rows = useMemo(() => {
    let l = tokens.slice();
    if (q) l = l.filter((t) => `${t.name} ${t.symbol} ${t.address}`.toLowerCase().includes(q));
    if (tab === "new") l = l.filter((t) => Date.now() / 1000 - t.createdAt < 86_400);
    if (tab === "stocks") l = l.filter((t) => !t.pair.isNative);
    l.sort((a, b) => val[col](b) - val[col](a));
    l.sort((a, b) => Number(isPinned(b.address)) - Number(isPinned(a.address)));
    return l;
  }, [tokens, q, tab, col]);
  const tot = useMemo(() => ({
    n: tokens.length,
    vol: tokens.reduce((s, t) => s + volUsd(t), 0),
    earned: tokens.reduce((s, t) => s + earned(t), 0),
    trades: tokens.reduce((s, t) => s + (t.txCount24h ?? 0), 0),
  }), [tokens]);
  const H = ({ c, children, cls = "num" }: { c: Col; children: string; cls?: string }) => (
    <th className={cls + (col === c ? " on" : "")}><button onClick={() => setCol(c)}>{children}{col === c ? " ↓" : ""}</button></th>
  );

  return (
    <main className="ir-wrap">
      <section className="ir-hero">
        <div className="ir-hero-l">
          <h1>Launch on Ink.<em>Keep 80% of every fee.</em></h1>
          <p>Every coin pays a 1% or 3% trade fee. Four fifths of it go to whoever launched the coin, from the first trade.</p>
          <div className="ir-hero-cta">
            <Link to="/launch" className="ir-btn p lg">Launch a coin</Link>
            <Link to="/mechanics" className="ir-btn lg">How the fee works</Link>
          </div>
        </div>
        <div className="ir-split" aria-label="Where every fee goes">
          <div className="ir-split-h"><span>where every fee goes</span><span>1% or 3%</span></div>
          <div className="ir-split-bar"><i style={{ width: "80%" }} /><i style={{ width: "20%" }} /></div>
          <div className="ir-split-r"><b>80%</b><span>creator</span><em>claims any time</em></div>
          <div className="ir-split-r dim"><b>20%</b><span>platform</span><em>{fly?.running ? <Link to="/mechanics" className="acc">buys back and burns the platform coin</Link> : "same for every coin"}</em></div>
        </div>
      </section>

      <section className="ir-tiles">
        <div><span>coins</span><b>{num(tot.n, 0)}</b></div>
        <div><span>volume 24h</span><b>{usd(tot.vol, { compact: true })}</b></div>
        <div><span>trades 24h</span><b>{num(tot.trades, 0)}</b></div>
        <div><span>earned by creators</span><b>{usd(tot.earned, { compact: true })}</b></div>
      </section>

      <section className="ir-win">
        <div className="ir-win-bar">
          <span className="ir-win-t">coins</span>
          <form className="ir-find" onSubmit={(e) => { e.preventDefault(); if (/^0x[0-9a-fA-F]{40}$/.test(find.trim())) nav(`/t/${find.trim()}`); }}>
            <span>›</span>
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="find a coin, ticker or address" aria-label="Find a coin" />
          </form>
          <div className="ir-tabs">
            <button className={tab === "all" ? "on" : ""} onClick={() => setTab("all")}>all</button>
            <button className={tab === "new" ? "on" : ""} onClick={() => setTab("new")}>new 24h</button>
            {STOCKS.length > 0 && <button className={tab === "stocks" ? "on" : ""} onClick={() => setTab("stocks")}>stock pairs</button>}
          </div>
        </div>
        {!DEPLOYED ? <div className="ir-empty"><b>Launching on {env.chainName} soon.</b><span>The screener fills up as soon as the first coin is launched.</span></div>
          : isLoading && !all ? <div className="ir-empty"><span>loading…</span></div>
          : rows.length === 0 ? <div className="ir-empty"><b>{q ? `No coin matches "${q}".` : "No coins yet."}</b><span>{q ? "Try a ticker or paste an address." : "Be the first to launch one."}</span></div>
          : (
            <div className="ir-tbl"><table>
              <thead><tr>
                <th className="rk">#</th><th>coin</th><th>pair</th>
                <H c="mcap">market cap</H><H c="chg">24h</H><H c="vol">volume</H><H c="earned">creator earned</H><H c="age">age</H>
              </tr></thead>
              <tbody>{rows.map((t, i) => { const c = t.priceChange24hPct; return (
                <tr key={t.address} onClick={() => nav(`/t/${t.address}`)}>
                  <td className="rk">{i + 1}</td>
                  <td><div className="ir-coin"><Cover src={t.metadata?.logo} name={t.name} symbol={t.symbol} /><div><b>{t.name}{isPinned(t.address) && <SealCheck weight="fill" />}</b><span>${t.symbol} · {t.fees.taxPct}%</span></div></div></td>
                  <td><span className="ir-pair">{pairName(t)}</span></td>
                  <td className="num">{usd(t.marketCapUsd, { compact: true })}</td>
                  <td className={"num " + (c == null ? "dim" : c >= 0 ? "up" : "down")}>{c == null ? "new" : pct(c)}</td>
                  <td className="num">{usd(volUsd(t), { compact: true })}</td>
                  <td className="num acc">{usd(earned(t), { compact: true })}</td>
                  <td className="num dim">{ago(t.createdAt)}</td>
                </tr>
              ); })}</tbody>
            </table></div>
          )}
      </section>
    </main>
  );
}
