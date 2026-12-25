import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BRAND, DEMO, FEES, LIVE, chain } from "../config";
import { LabArrow, LabBars, LabBolt, LabCoin, LabFlask, LabGrid, LabList, LabLoop, LabPen, LabUsers } from "../components/lab/icons";
import { AssetDot, CoinArt, CoinLogo, Empty } from "../components/ui";
import { LabFace, LabSpark } from "../components/lab/Spark";
import { chainNow } from "../lib/clock";
import { loadCoins, type Coin } from "../lib/coins";
import { ago, num, pct, short, usd } from "../lib/format";
import { loadVolumes, type CoinActivity } from "../lib/history";
import { loadMeta } from "../lib/meta";
import { M } from "../lib/modules";
import { useLoad } from "../lib/query";
import { BOARD_TABS, setBoard, useBoard, type BoardTab } from "../lib/labStore";

type Tab = BoardTab;
const feeOf = (c: Coin) => 100 + c.main.hookTaxBps;

function Change({ v, pill }: { v: number | null | undefined; pill?: boolean }) {
  if (v == null) return pill ? <span className="lab-chg flat">—</span> : null;
  const text = `${v >= 0 ? "+" : ""}${(v * 100).toFixed(Math.abs(v) >= 1 ? 0 : 1)}%`;
  return <span className={`lab-chg ${v >= 0 ? "up" : "down"} ${pill ? "pill" : ""}`}>{text}</span>;
}

/** Launchlab's front page: a lead with the busiest coin beside it, a tape of prices, then every coin. */
export function LabBoard() {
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
  const q = (params.get("q") ?? "").trim();
  const { tab, view } = useBoard();
  const setTab = (t: Tab) => setBoard({ tab: t });
  const setView = (v: "grid" | "list") => setBoard({ view: v });
  // once the sorting row has scrolled under the top bar, the bar carries it
  const tools = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const see = () => { const el = tools.current; setBoard({ pinned: !!el && el.getBoundingClientRect().bottom < 70 }); };
    see();
    window.addEventListener("scroll", see, { passive: true });
    window.addEventListener("resize", see);
    return () => { window.removeEventListener("scroll", see); window.removeEventListener("resize", see); setBoard({ pinned: false }); };
  }, []);
  const [, setTick] = useState(0);
  const of = (c: Coin): CoinActivity | undefined => act?.get(c.address.toLowerCase());

  // pictures are kept off chain: each coin's loads once
  useEffect(() => {
    if (!coins) return;
    void Promise.all(coins.map((c) => loadMeta(c.metadataURI))).then(() => setTick((n) => n + 1));
  }, [coins]);

  const list = useMemo(() => {
    const needle = q.toLowerCase();
    const l = (coins ?? []).filter((c) => !needle || `${c.name} ${c.symbol} ${c.address}`.toLowerCase().includes(needle));
    const by: Record<Tab, (a: Coin, b: Coin) => number> = {
      trending: (a, b) => (of(b)?.usd ?? 0) - (of(a)?.usd ?? 0) || b.fdvUsd - a.fdvUsd,
      new: (a, b) => b.createdAt - a.createdAt,
      top: (a, b) => b.fdvUsd - a.fdvUsd,
    };
    return l.slice().sort(by[tab]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coins, q, tab, act]);
  const busiest = useMemo(
    () => (coins ?? []).slice().sort((a, b) => (of(b)?.usd ?? 0) - (of(a)?.usd ?? 0) || b.fdvUsd - a.fdvUsd),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coins, act],
  );
  const totals = useMemo(() => {
    let vol = 0, trades = 0;
    act?.forEach((v) => { vol += v.usd; trades += v.trades; });
    return { vol, trades, mcap: (coins ?? []).reduce((s, c) => s + c.fdvUsd, 0) };
  }, [act, coins]);

  if (!LIVE) {
    return (
      <main className="page">
        <div className="lab-soon">
          <LabFlask size={30} />
          <h1>Opening on {chain.name} soon</h1>
          <p>{BRAND.name} opens as soon as its contracts are deployed.</p>
          <Link to="/how" className="btn">How it works</Link>
        </div>
      </main>
    );
  }

  const star = busiest[0];
  const starAct = star && of(star);
  const tags = (c: Coin) => (
    <>
      {(c.modules & M.HOLDER_AIRDROP) !== 0 && <span className="lab-tagchip" title="The creator's fees are paid to holders"><LabUsers size={13} />Holders earn</span>}
      {(c.modules & M.BUYBACK_VESTING) !== 0 && <span className="lab-tagchip" title="The creator's fees buy the coin back"><LabLoop size={13} />Buyback</span>}
      {feeOf(c) > 100 && <span className="lab-tagchip plain" title="The trade fee plus this coin's creator fee">Fee {pct(feeOf(c))}</span>}
    </>
  );

  return (
    <main className="lab-board">
      {!q && (
        <>
          <section className="lab-hero">
            <div className="lab-hero-in">
              <div className="lab-hero-copy">
                <p className="lab-eyebrow"><i />{DEMO ? "Ink" : chain.name} · Uniswap v4</p>
                <h1>Launch a coin<br />in <em>one step</em>.</h1>
                <p className="lab-hero-sub">Name it, sign once, and it trades in its own pool from the same block. No curve to sell out, nothing to graduate.</p>
                <div className="lab-hero-cta">
                  <Link to="/launch" className="btn primary lg"><LabFlask size={19} />Launch a coin</Link>
                  <Link to="/how" className="btn lg">How it works<LabArrow size={18} /></Link>
                </div>
                <dl className="lab-hero-stats">
                  <div><dt>Coins</dt><dd>{coins ? num(coins.length, 0) : "…"}</dd></div>
                  <div><dt>Volume 24h</dt><dd>{act ? usd(totals.vol) : "…"}</dd></div>
                  <div><dt>Trades 24h</dt><dd>{act ? num(totals.trades, 0) : "…"}</dd></div>
                  <div><dt>Market cap</dt><dd>{coins ? usd(totals.mcap) : "…"}</dd></div>
                </dl>
              </div>

              {star ? (
                <Link to={`/coin/${star.address}`} className="lab-star">
                  <div className="lab-star-art"><CoinArt address={star.address} uri={star.metadataURI} symbol={star.symbol} /></div>
                  <div className="lab-star-body">
                    <p className="lab-star-kicker"><LabBolt size={14} />Most traded today</p>
                    <div className="lab-star-name"><b>{star.name}</b><span>${star.symbol}</span></div>
                    <div className="lab-star-cap"><strong>{usd(star.fdvUsd)}</strong><Change v={starAct?.change} pill /></div>
                    <div className="lab-star-spark"><LabSpark points={starAct?.spark ?? []} height={60} /></div>
                    <dl>
                      <div><dt>Volume 24h</dt><dd>{act ? usd(starAct?.usd ?? 0) : "…"}</dd></div>
                      <div><dt>Trades</dt><dd>{act ? num(starAct?.trades ?? 0, 0) : "…"}</dd></div>
                      <div><dt>Age</dt><dd>{ago(star.createdAt, chainNow())}</dd></div>
                    </dl>
                    <span className="lab-star-go">Open the market<LabArrow size={17} /></span>
                  </div>
                </Link>
              ) : (
                <div className="lab-star skeleton" style={{ minHeight: 340 }} />
              )}
            </div>
          </section>

          {busiest.length > 1 && (
            <div className="lab-tape" aria-label="Prices">
              <div className="lab-tape-run">
                {[0, 1].map((k) => (
                  <div key={k} aria-hidden={k === 1}>
                    {busiest.slice(0, 14).map((c) => (
                      <Link key={c.address} to={`/coin/${c.address}`} tabIndex={k === 1 ? -1 : undefined}>
                        <CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={22} />
                        <b>{c.symbol}</b><span>{usd(c.fdvUsd)}</span><Change v={of(c)?.change} />
                      </Link>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <section className="page lab-list">
        <div className="lab-list-head">
          <div>
            <h2>{q ? `Results for “${q}”` : "All coins"}</h2>
            <p>{q ? `${list.length} found` : BOARD_TABS.find((t) => t.key === tab)!.lead}</p>
          </div>
          <div className="lab-list-tools" ref={tools}>
            <div className="lab-tabs2" role="tablist">
              {BOARD_TABS.map((t) => <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.label}</button>)}
            </div>
            <div className="lab-view">
              <button className={view === "grid" ? "on" : ""} onClick={() => setView("grid")} aria-label="Cards"><LabGrid size={18} /></button>
              <button className={view === "list" ? "on" : ""} onClick={() => setView("list")} aria-label="Table"><LabList size={18} /></button>
            </div>
          </div>
        </div>

        {error && !coins ? (
          <div className="lab-panel"><Empty title="Could not reach the chain">{error}</Empty></div>
        ) : loading && !coins ? (
          <div className="lab-grid">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton" style={{ height: 236, borderRadius: 22 }} />)}</div>
        ) : list.length === 0 ? (
          <div className="lab-panel"><Empty title={q ? `No coin matches “${q}”` : "No coins here yet"}>{q ? "Try a ticker, or paste a coin address." : "Be the first to launch one."}</Empty></div>
        ) : view === "grid" ? (
          <div className="lab-grid">
            {list.map((c) => {
              const a = of(c);
              return (
                <article key={c.address} className="lab-coincard" onClick={() => nav(`/coin/${c.address}`)}>
                  <div className="lc-head">
                    <CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={46} />
                    <div className="lc-id"><b>{c.name}</b><span>{c.symbol}</span></div>
                    <span className="lc-pair"><AssetDot symbol={c.main.quoteSymbol} />{c.main.quoteSymbol.replace(/^WETH$/, "ETH")}</span>
                  </div>
                  <div className="lc-price"><strong>{usd(c.fdvUsd)}</strong><Change v={a?.change} pill /><small>24h</small></div>
                  <div className="lc-spark"><LabSpark points={a?.spark ?? []} height={58} /></div>
                  <div className="lc-foot">
                    <span className="lc-by"><LabFace address={c.creator} size={16} />{short(c.creator, 3)}</span>
                    {tags(c)}
                    <span className="lc-age">{ago(c.createdAt, chainNow())}</span>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="lab-panel flush">
            <div className="lab-table">
              <table>
                <thead><tr><th className="c">#</th><th>Coin</th><th className="r hide-m">Price</th><th className="r">Market cap</th><th className="r">24h</th><th className="r hide-m">Volume 24h</th><th className="r hide-m">Trades</th><th className="r hide-m">Age</th></tr></thead>
                <tbody>
                  {list.map((c, i) => {
                    const a = of(c);
                    return (
                      <tr key={c.address} onClick={() => nav(`/coin/${c.address}`)}>
                        <td className="c idx">{i + 1}</td>
                        <td><div className="lab-cell"><CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={36} /><div><b>{c.name}</b><small>${c.symbol}</small></div></div></td>
                        <td className="r n hide-m">{usd(c.priceUsd, false)}</td>
                        <td className="r n">{usd(c.fdvUsd)}</td>
                        <td className="r n"><Change v={a?.change} /></td>
                        <td className="r n hide-m">{act ? usd(a?.usd ?? 0) : "…"}</td>
                        <td className="r n hide-m">{act ? num(a?.trades ?? 0, 0) : "…"}</td>
                        <td className="r n dim hide-m">{ago(c.createdAt, chainNow())}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!q && (
          <div className="lab-how">
            <div className="lab-how-head"><h2>How a launch works</h2><Link to="/how">Read the docs<LabArrow size={16} /></Link></div>
            <ol>
              <li><span><LabPen size={22} /></span><b>Name it</b><p>Name, ticker, picture and links. That is the whole form.</p></li>
              <li><span><LabFlask size={22} /></span><b>Sign once</b><p>One transaction makes the coin and its pool, with the whole supply in it.</p></li>
              <li><span><LabBars size={22} /></span><b>It trades</b><p>Anyone can buy and sell from the same block. A snipe tax covers the first seconds.</p></li>
              <li><span><LabCoin size={22} /></span><b>You earn</b><p>Each trade pays {pct(FEES.baseBps)}. The creator keeps {FEES.creatorPct}% of it, for the life of the coin.</p></li>
            </ol>
          </div>
        )}
      </section>
    </main>
  );
}
