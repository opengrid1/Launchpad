import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChartLineUp, Fire, Clock, Copy as CopyIcon, Crown, CurrencyEth, Lightning, MagnifyingGlass, SealCheck, Sparkle, SquaresFour, X } from "@phosphor-icons/react";

import { DEPLOYED, env, INK, isHidden, isPinned } from "../lib/env";
import { ago, cnum, num, pct, usd, wei } from "../lib/format";
import { useTokens, type Token } from "../lib/hooks";
import { STOCKS } from "../lib/stocks";
import { Cover } from "./Cover";
import { MECHS, MechChips, type MechKey } from "./mech";

const SHOWN: MechKey[] = ["holders", "burn", "lp", "mev"];
export const pairName = (t: Token) => (t.pair.isNative ? "ETH" : t.pair.symbol.replace(/^w/i, "").replace(/x$/i, "").toUpperCase());
export const PairDot = ({ t }: { t: Token }) => (t.pair.isNative ? <i className="k-pd eth"><CurrencyEth weight="fill" /></i> : <i className="k-pd">{pairName(t)[0]}</i>);
const volUsd = (t: Token) => wei(t.volume24hWei) * t.pair.usd;

/** One coin on the grid: a strip of its artwork, then what it is worth and what it does. */
export function CoinCard({ t }: { t: Token }) {
  const c = t.priceChange24hPct;
  return (
    <Link to={`/t/${t.address}`} className="k-card">
      <div className="k-card-art">
        <Cover src={t.metadata?.logo} name={t.name} symbol={t.symbol} wide />
        {isPinned(t.address) && <span className="k-badge"><SealCheck weight="fill" />Official</span>}
        <span className="k-fee">{t.fees.taxPct}%</span>
      </div>
      <div className="k-card-b">
        <div className="k-card-n"><b>{t.name}</b><span>${t.symbol}</span></div>
        <div className="k-card-mc"><b>{usd(t.marketCapUsd, { compact: true })}</b><em className={c == null ? "new" : c >= 0 ? "up" : "down"}>{c == null ? ago(t.createdAt) : pct(c)}</em></div>
        <div className="k-card-sub"><span><PairDot t={t} />{pairName(t)}</span><span>Vol {usd(volUsd(t), { compact: true })}</span></div>
        <MechChips fees={t.fees} max={2} />
      </div>
    </Link>
  );
}

type Sort = "top" | "new" | "vol";

/** Inkreum's home: what the launchpad does, then every coin as a card. */
export default function Explore() {
  const { data: all, isLoading } = useTokens();
  const tokens = useMemo(() => all?.filter((t) => !isHidden(t.address)), [all]);
  const [params, setParams] = useSearchParams();
  const filter = params.get("m") ?? "all";
  const setFilter = (m: string) => setParams(m === "all" ? {} : { m }, { replace: true });
  const [sort, setSort] = useState<Sort>("top");
  const [q, setQ] = useState("");
  const find = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") { e.preventDefault(); find.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const list = useMemo(() => {
    let l = (tokens ?? []).slice();
    const s = q.trim().toLowerCase();
    if (s) l = l.filter((t) => `${t.name} ${t.symbol} ${t.address}`.toLowerCase().includes(s));
    if (filter === "stocks") l = l.filter((t) => !t.pair.isNative);
    else if (filter === "new") l = l.filter((t) => Date.now() / 1000 - t.createdAt < 86_400);
    else if (filter in MECHS) l = l.filter((t) => MECHS[filter as MechKey].has(t.fees));
    l.sort((a, b) => (sort === "new" ? b.createdAt - a.createdAt : sort === "vol" ? volUsd(b) - volUsd(a) : Number(b.marketCapUsd) - Number(a.marketCapUsd)));
    l.sort((a, b) => Number(isPinned(b.address)) - Number(isPinned(a.address)));
    return l;
  }, [tokens, filter, sort, q]);
  const totals = useMemo(() => {
    const t = tokens ?? [];
    return {
      n: t.length, vol: t.reduce((s, x) => s + volUsd(x), 0),
      paid: t.reduce((s, x) => s + (x.rewards ? wei(x.rewards.holders) * x.pair.usd : 0), 0),
      burned: t.reduce((s, x) => s + (x.burn ? wei(x.burn.coins) : 0), 0),
      lp: t.reduce((s, x) => s + (x.lpAdded ? wei(x.lpAdded) * x.pair.usd : 0), 0),
      creators: t.reduce((s, x) => s + (x.rewards ? wei(x.rewards.creator) * x.pair.usd : 0), 0),
    };
  }, [tokens]);
  const trending = useMemo(() => (tokens ?? []).filter((t) => volUsd(t) > 0).sort((a, b) => volUsd(b) - volUsd(a)).slice(0, 4), [tokens]);

  return (
    <main className="k-page">
      {trending.length > 0 && (
        <section className="k-trend">
          <h2><Fire weight="fill" />Trending</h2>
          <div className="k-trend-row">
            {trending.map((t, i) => { const c = t.priceChange24hPct; return (
              <Link key={t.address} to={`/t/${t.address}`} className="k-tcard">
                <span className="k-tcard-n">{i + 1}</span>
                <Cover src={t.metadata?.logo} name={t.name} symbol={t.symbol} />
                <div>
                  <b>{t.name}</b>
                  <small>${t.symbol}</small>
                  <span><em>{usd(t.marketCapUsd, { compact: true })}</em><i className={c == null ? "new" : c >= 0 ? "up" : "down"}>{c == null ? ago(t.createdAt) : pct(c)}</i></span>
                </div>
              </Link>
            ); })}
          </div>
        </section>
      )}

      <section className="k-strip" aria-label="Totals">
        <span>Coins<b>{num(totals.n, 0)}</b></span>
        <span>Volume 24h<b>{usd(totals.vol, { compact: true })}</b></span>
        {INK ? <span>Earned by creators<b>{usd(totals.creators, { compact: true })}</b></span> : (<>
        <span>Paid to holders<b>{usd(totals.paid, { compact: true })}</b></span>
        <span>Burned<b>{cnum(totals.burned)} coins</b></span>
        <span>Added to liquidity<b>{usd(totals.lp, { compact: true })}</b></span>
        </>)}
      </section>

      <section>
        <div className="k-bar">
          <label className="k-find">
            <MagnifyingGlass weight="bold" />
            <input ref={find} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, ticker or address" aria-label="Search coins" onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); find.current?.blur(); } }} />
            {q ? <button type="button" aria-label="Clear search" onClick={() => setQ("")}><X weight="bold" /></button> : <kbd>/</kbd>}
          </label>
          <div className="k-seg">
            <button className={sort === "top" ? "on" : ""} onClick={() => setSort("top")}><Crown weight="fill" />Top</button>
            <button className={sort === "new" ? "on" : ""} onClick={() => setSort("new")}><Clock weight="fill" />Newest</button>
            <button className={sort === "vol" ? "on" : ""} onClick={() => setSort("vol")}><Lightning weight="fill" />Volume</button>
          </div>
        </div>
        <div className="k-bar k-bar2">
          <div className="k-tabs">
            <button className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}><SquaresFour weight="fill" />All</button>
            {!INK && SHOWN.map((k) => { const m = MECHS[k]; return <button key={k} className={filter === k ? "on" : ""} style={{ ["--c" as string]: m.color }} onClick={() => setFilter(k)}><m.Icon weight="fill" />{m.label}</button>; })}
            {STOCKS.length > 0 && <button className={filter === "stocks" ? "on" : ""} style={{ ["--c" as string]: "#FACC15" }} onClick={() => setFilter("stocks")}><ChartLineUp weight="fill" />Stock pairs</button>}
            <button className={filter === "new" ? "on" : ""} style={{ ["--c" as string]: "#F472B6" }} onClick={() => setFilter("new")}><Sparkle weight="fill" />New</button>
          </div>
        </div>
        {!DEPLOYED ? <div className="k-empty">Launching on {env.chainName} soon.</div>
          : isLoading && !tokens ? <div className="k-grid">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="k-card skel" />)}</div>
          : list.length === 0 ? <div className="k-empty">{q.trim() ? `No coin matches "${q.trim()}".` : filter === "all" ? "No coins yet. Be the first to launch one." : "No coin matches this filter yet."}</div>
          : <div className="k-grid">{list.map((t) => <CoinCard key={t.address} t={t} />)}</div>}
      </section>
    </main>
  );
}
