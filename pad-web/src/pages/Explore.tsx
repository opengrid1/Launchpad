import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BRAND, FEES, LIVE, chain } from "../config";
import { IconClock, IconGrid, IconList, IconRocket, IconShield, IconSpark, IconTrend, IconTrophy } from "../components/icons";
import { ModuleIcon } from "../components/icons";
import { AssetDot, CoinArt, CoinLogo, Empty, Skeleton, Spark } from "../components/ui";
import { chainNow } from "../lib/clock";
import { loadCoins, type Coin } from "../lib/coins";
import { ago, isAddress, num, pct, usd } from "../lib/format";
import { loadVolumes, type CoinActivity } from "../lib/history";
import { loadMeta } from "../lib/meta";
import { M, modulesOf } from "../lib/modules";
import { useLoad } from "../lib/query";

type Sort = "top" | "rising" | "new";
type Filter = "all" | "rewards" | "protected" | "multi";

const REWARDS = M.HOLDER_AIRDROP | M.BOSS_RAID | M.KING_OF_HILL | M.ATH_BREAKER | M.BACKED_FLOOR;
const PROTECTED = M.ANTI_SNIPE | M.ANTI_MEV | M.MAX_TX | M.POOL_ONLY | M.VELOCITY_FEE | M.GATED_BUY;

const shown = (c: Coin) => modulesOf(c.modules).filter((m) => m.bit !== M.MULTI_PAIR && m.bit !== M.HOOK_TO_CREATOR);
const feeOf = (c: Coin) => 100 + c.main.hookTaxBps;
const Change = ({ v }: { v: number | null | undefined }) =>
  v == null ? null : <span className={v >= 0 ? "up" : "down"}>{v >= 0 ? "+" : ""}{(v * 100).toFixed(Math.abs(v) >= 1 ? 0 : 1)}%</span>;

export function Explore() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { data, loading, error } = useLoad(["coins"], () => loadCoins(0, 200), { every: 20_000 });
  const coins = data?.coins;
  const { data: act } = useLoad(
    coins ? ["activity", coins.length] : null,
    () => {
      const pools = new Map<string, { coin: `0x${string}`; quoteUsd: number; quoteDecimals: number }>();
      for (const c of coins!) for (const m of c.markets) pools.set(m.poolId.toLowerCase(), { coin: c.address, quoteUsd: m.quoteUsd, quoteDecimals: m.quoteDecimals });
      return loadVolumes(pools);
    },
    { every: 60_000 },
  );
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("top");
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [, setTick] = useState(0);
  const finding = params.get("find") === "1" || q !== "";
  const of = (c: Coin): CoinActivity | undefined => act?.get(c.address.toLowerCase());

  // metadata kept off chain (images by URL) loads once per coin
  useEffect(() => {
    if (!coins) return;
    void Promise.all(coins.map((c) => loadMeta(c.metadataURI))).then(() => setTick((n) => n + 1));
  }, [coins]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let l = (coins ?? []).filter((c) => !needle || `${c.name} ${c.symbol} ${c.address}`.toLowerCase().includes(needle));
    if (filter === "rewards") l = l.filter((c) => (c.modules & REWARDS) !== 0);
    if (filter === "protected") l = l.filter((c) => (c.modules & PROTECTED) !== 0);
    if (filter === "multi") l = l.filter((c) => c.markets.length > 1);
    const by: Record<Sort, (c: Coin) => number> = {
      top: (c) => c.fdvUsd,
      rising: (c) => of(c)?.change ?? -Infinity,
      new: (c) => c.createdAt,
    };
    return l.slice().sort((a, b) => by[sort](b) - by[sort](a));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coins, q, sort, filter, act]);

  const trending = useMemo(
    () => (coins ?? []).slice().sort((a, b) => (of(b)?.usd ?? 0) - (of(a)?.usd ?? 0) || b.fdvUsd - a.fdvUsd).slice(0, 8),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coins, act],
  );
  const totals = useMemo(() => {
    let vol = 0, trades = 0;
    act?.forEach((v) => { vol += v.usd; trades += v.trades; });
    return { vol, trades, mcap: (coins ?? []).reduce((s, c) => s + c.fdvUsd, 0) };
  }, [act, coins]);

  const pill = <T extends string>(cur: T, set: (v: T) => void, v: T, label: string, icon: React.ReactNode) => (
    <button key={v} className={`pill ${cur === v ? "on" : ""}`} onClick={() => set(v)}>{icon}{label}</button>
  );

  if (!LIVE) {
    return (
      <main className="page">
        <div className="cta">
          <div><h2>Launching on {chain.name} soon</h2><p>{BRAND.name} opens as soon as its contracts are deployed.</p></div>
          <Link to="/how" className="btn lg">How it works</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      {finding && (
        <form style={{ marginBottom: 18 }} onSubmit={(e) => { e.preventDefault(); if (isAddress(q.trim())) nav(`/coin/${q.trim()}`); }}>
          <input id="find" className="input" style={{ height: 52, fontSize: 16 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a coin, ticker or address" aria-label="Find a coin" autoFocus />
        </form>
      )}

      {!q && (
        <>
          <h1 className="title">Trending</h1>
          {!coins ? (
            <div className="trend">{[0, 1, 2].map((i) => <div key={i} className="trend-card"><div className="art skeleton" style={{ borderRadius: 22 }} /></div>)}</div>
          ) : trending.length === 0 ? null : (
            <div className="trend">
              {trending.map((c, i) => (
                <div key={c.address} className="trend-card" onClick={() => nav(`/coin/${c.address}`)}>
                  <CoinArt address={c.address} uri={c.metadataURI} symbol={c.symbol} />
                  <div className="trend-meta"><span className="rank">{i + 1}</span><b>{c.name}</b><small>{c.symbol}</small></div>
                  <div className="trend-val"><b>{usd(c.fdvUsd)}</b><Change v={of(c)?.change} /></div>
                </div>
              ))}
            </div>
          )}

          <div className="cta hide-m" style={{ margin: "26px 0" }}>
            <div>
              <h2>Launch a coin. <span className="acc">Build it from modules.</span></h2>
              <p>Burns, a floor, holder rewards, games, anti-snipe: pick what your coin does on every trade. You keep {FEES.creatorPct}% of the 1% base fee.</p>
            </div>
            <Link to="/launch" className="btn primary lg"><IconRocket size={20} />Launch a coin</Link>
          </div>

          <div className="grid4 hide-m" style={{ marginBottom: 26 }}>
            <div className="tile"><span>coins</span><b>{coins ? num(data!.total, 0) : "…"}</b></div>
            <div className="tile"><span>volume 24h</span><b>{act ? usd(totals.vol) : "…"}</b></div>
            <div className="tile"><span>trades 24h</span><b>{act ? num(totals.trades, 0) : "…"}</b></div>
            <div className="tile"><span>market cap</span><b>{coins ? usd(totals.mcap) : "…"}</b></div>
          </div>
        </>
      )}

      <div className="pills filters" style={{ marginBottom: 10 }}>
        {pill(filter, setFilter, "all", "All", <IconSpark size={18} />)}
        {pill(filter, setFilter, "rewards", "Rewards", <IconTrophy size={18} />)}
        {pill(filter, setFilter, "protected", "Protected", <IconShield size={18} />)}
        {pill(filter, setFilter, "multi", "Multi-pair", <ModuleIcon bit={M.MULTI_PAIR} />)}
      </div>
      <div className="spread" style={{ marginBottom: 16 }}>
        <div className="pills">
          {pill(sort, setSort, "top", "Top", <IconTrophy size={18} />)}
          {pill(sort, setSort, "rising", "Rising", <IconTrend size={18} />)}
          {pill(sort, setSort, "new", "New", <IconClock size={18} />)}
        </div>
        <div className="seg" style={{ flex: "none" }}>
          <button className={view === "grid" ? "on" : ""} onClick={() => setView("grid")} aria-label="Cards"><IconGrid size={18} /></button>
          <button className={view === "list" ? "on" : ""} onClick={() => setView("list")} aria-label="List"><IconList size={18} /></button>
        </div>
      </div>

      {error && !coins ? (
        <div className="card"><Empty title="Could not reach the chain">{error}</Empty></div>
      ) : loading && !coins ? (
        <div className="coingrid">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 320, borderRadius: 20 }} />)}</div>
      ) : list.length === 0 ? (
        <div className="card"><Empty title={q ? `No coin matches "${q}"` : "No coins here yet"}>{q ? "Try a ticker, or paste a coin address." : "Be the first to launch one."}</Empty></div>
      ) : view === "grid" ? (
        <div className="coingrid">
          {list.map((c) => {
            const a = of(c);
            const mods = shown(c);
            return (
              <article key={c.address} className="coincard" onClick={() => nav(`/coin/${c.address}`)}>
                <CoinArt address={c.address} uri={c.metadataURI} symbol={c.symbol} />
                <div className="body">
                  <div className="name">{c.name}</div>
                  <div className="tick">${c.symbol}</div>
                  <div className="pair">{c.markets.length > 1 ? "Pairs" : "Paired with"} <b>{c.markets.map((m) => m.quoteSymbol.replace(/^WETH$/, "ETH")).join(" + ")}</b><AssetDot symbol={c.main.quoteSymbol} /></div>
                  <Spark points={a?.spark ?? []} />
                  <span className="lab">MARKET CAP</span>
                  <div className="cap"><b>{usd(c.fdvUsd)}</b><Change v={a?.change} /></div>
                  <div className="foot2">
                    <div className="mods" title={mods.map((m) => m.name).join(", ")}>
                      {mods.slice(0, 5).map((m) => <ModuleIcon key={m.key} bit={m.bit} />)}
                      {mods.length > 5 && <span className="faint tiny">+{mods.length - 5}</span>}
                    </div>
                    <span className="fee">Fees {pct(feeOf(c))}</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="card flush">
          <div className="table">
            <table>
              <thead><tr><th>Coin</th><th>Modules</th><th className="r">Price</th><th className="r">Market cap</th><th className="r">24h</th><th className="r">Volume 24h</th><th className="r">Age</th></tr></thead>
              <tbody>
                {list.map((c) => {
                  const a = of(c);
                  const mods = shown(c);
                  return (
                    <tr key={c.address} className="link" onClick={() => nav(`/coin/${c.address}`)}>
                      <td><div className="coincell"><CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={38} /><div><b>{c.name}</b><small>${c.symbol}</small></div></div></td>
                      <td><div className="row gap-s">{mods.slice(0, 6).map((m) => <span key={m.key} title={m.name}><ModuleIcon bit={m.bit} /></span>)}{mods.length === 0 && <span className="faint small">base fee only</span>}</div></td>
                      <td className="r num">{usd(c.priceUsd, false)}</td>
                      <td className="r num">{usd(c.fdvUsd)}</td>
                      <td className="r num"><Change v={a?.change} /></td>
                      <td className="r num">{act ? usd(a?.usd ?? 0) : "…"}</td>
                      <td className="r num faint">{ago(c.createdAt, chainNow())}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
