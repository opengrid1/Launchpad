import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BRAND, FEES, LIVE, chain } from "../config";
import { LabArrow, LabBars, LabCoin, LabFlask, LabLoop, LabPen, LabRise, LabUsers } from "../components/lab/icons";
import { AssetDot, CoinArt, CoinLogo, Empty } from "../components/ui";
import { LabFace, LabSpark } from "../components/lab/Spark";
import { LabTrending } from "../components/lab/Trending";
import { LabBoardTools } from "../components/lab/BoardTools";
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

/** How far a token moved, on a card: a small round arrow, then the size of the move in its colour. */
function Trend({ v }: { v: number | null | undefined }) {
  if (v == null) return null;
  const flat = Math.abs(v) < 0.0005;
  return (
    <span className={`lc-chg ${flat ? "flat" : v > 0 ? "up" : "down"}`}>
      {!flat && <i aria-hidden><LabRise size={12} /></i>}
      <span className="sr-only">{flat ? "No change, " : v > 0 ? "Up " : "Down "}</span>{(Math.abs(v) * 100).toFixed(Math.abs(v) >= 1 ? 0 : 1)}%
    </span>
  );
}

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
  const { tab, view, pair } = useBoard();
  const setTab = (t: Tab) => setBoard({ tab: t });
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

  // the assets there are to filter by: every one a listed token is paired with, the most used first
  useEffect(() => {
    if (!coins) return;
    const n = new Map<string, number>();
    for (const c of coins) for (const m of c.markets) n.set(m.quoteSymbol, (n.get(m.quoteSymbol) ?? 0) + 1);
    setBoard({ pairs: [...n.entries()].sort((a, b) => b[1] - a[1]).map(([sym]) => sym) });
  }, [coins]);

  // pictures are kept off chain: each coin's loads once
  useEffect(() => {
    if (!coins) return;
    void Promise.all(coins.map((c) => loadMeta(c.metadataURI))).then(() => setTick((n) => n + 1));
  }, [coins]);

  const list = useMemo(() => {
    const needle = q.toLowerCase();
    const l = (coins ?? []).filter((c) => (!needle || `${c.name} ${c.symbol} ${c.address}`.toLowerCase().includes(needle)) && (!pair || c.markets.some((m) => m.quoteSymbol === pair)));
    const by: Record<Tab, (a: Coin, b: Coin) => number> = {
      trending: (a, b) => (of(b)?.usd ?? 0) - (of(a)?.usd ?? 0) || b.fdvUsd - a.fdvUsd,
      new: (a, b) => b.createdAt - a.createdAt,
      top: (a, b) => b.fdvUsd - a.fdvUsd,
    };
    return l.slice().sort(by[tab]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coins, q, tab, act, pair]);
  const busiest = useMemo(
    () => (coins ?? []).slice().sort((a, b) => (of(b)?.usd ?? 0) - (of(a)?.usd ?? 0) || b.fdvUsd - a.fdvUsd),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coins, act],
  );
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

  // on a card, what a token does with its fees is a small round mark; its words are one press away
  const marks = (c: Coin) => (
    <>
      {(c.modules & M.HOLDER_AIRDROP) !== 0 && <span className="lc-mark" title="The creator's fees are paid to holders" aria-label="The creator's fees are paid to holders"><LabUsers size={12} /></span>}
      {(c.modules & M.BUYBACK_VESTING) !== 0 && <span className="lc-mark" title="The creator's fees buy the token back" aria-label="The creator's fees buy the token back"><LabLoop size={12} /></span>}
      {feeOf(c) > 100 && <span className="lc-mark fee" title="The trade fee plus this token's creator fee">{pct(feeOf(c))} fee</span>}
    </>
  );
  const tags = (c: Coin) => (
    <>
      {(c.modules & M.HOLDER_AIRDROP) !== 0 && <span className="lab-tagchip" title="The creator's fees are paid to holders"><LabUsers size={13} />Holders earn</span>}
      {(c.modules & M.BUYBACK_VESTING) !== 0 && <span className="lab-tagchip" title="The creator's fees buy the token back"><LabLoop size={13} />Buyback</span>}
      {feeOf(c) > 100 && <span className="lab-tagchip plain" title="The trade fee plus this token's creator fee">Fee {pct(feeOf(c))}</span>}
    </>
  );

  return (
    <main className="lab-board">
      {!q && (
        <>
          <section className="lab-hero">
            <div className="lab-hero-in">
              <div className="lab-hero-top">
                <h1>Launches</h1>
                <Link to="/launch" className="lab-hero-cta">Create a token</Link>
              </div>
              <LabTrending coins={coins ? busiest.slice(0, 12) : undefined} change={(c) => of(c)?.change} span="Last 24 hours" />
            </div>
          </section>
        </>
      )}

      <section className="page lab-list">
        <div className="lab-list-head">
          <div>
            <h2>{q ? `Results for “${q}”` : "All tokens"}</h2>
            <p>{q ? `${list.length} found` : BOARD_TABS.find((t) => t.key === tab)!.lead}</p>
          </div>
          <div className="lab-list-tools" ref={tools}>
            <div className="lab-tabs2" role="tablist">
              {BOARD_TABS.map((t) => <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.label}</button>)}
            </div>
            <LabBoardTools />
          </div>
        </div>

        {error && !coins ? (
          <div className="lab-panel"><Empty title="Could not reach the chain">{error}</Empty></div>
        ) : loading && !coins ? (
          <div className="lab-grid">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton" style={{ height: 236, borderRadius: 22 }} />)}</div>
        ) : list.length === 0 ? (
          <div className="lab-panel"><Empty title={q ? `No token matches “${q}”` : "No tokens here yet"}>{q ? "Try a ticker, or paste a token address." : pair ? `No token is paired with ${pair} yet.` : "Be the first to launch one."}</Empty></div>
        ) : view === "grid" ? (
          <div className="lab-grid">
            {list.map((c) => {
              const a = of(c);
              return (
<article key={c.address} className="lab-coincard" onClick={() => nav(`/coin/${c.address}`)}>
                  <div className="lc-head">
                    <CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={44} />
                    <div className="lc-id"><Link to={`/coin/${c.address}`} onClick={(e) => e.stopPropagation()}>{c.name}</Link><span>{c.symbol}</span></div>
                    <span className="lc-pair"><AssetDot symbol={c.main.quoteSymbol} />{c.main.quoteSymbol.replace(/^WETH$/, "ETH")}</span>
                  </div>
                  <div className="lc-price"><strong>{usd(c.fdvUsd)}</strong><Trend v={a?.change} /><small>24h</small></div>
                  <LabSpark points={a?.spark ?? []} height={48} />
                  <div className="lc-foot">
                    <span className="lc-by"><LabFace address={c.creator} size={14} />{short(c.creator, 3)}</span>
                    {marks(c)}
                    <time className="lc-age">{ago(c.createdAt, chainNow())}</time>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="lab-panel flush">
            <div className="lab-table">
              <table>
                <thead><tr><th className="c">#</th><th>Token</th><th className="r hide-m">Price</th><th className="r">Market cap</th><th className="r">24h</th><th className="r hide-m">Volume 24h</th><th className="r hide-m">Trades</th><th className="r hide-m">Age</th></tr></thead>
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
              <li><span><LabFlask size={22} /></span><b>Sign once</b><p>One transaction makes the token and its pool, with the whole supply in it.</p></li>
              <li><span><LabBars size={22} /></span><b>It trades</b><p>Anyone can buy and sell from the same block. A snipe tax covers the first seconds.</p></li>
              <li><span><LabCoin size={22} /></span><b>You earn</b><p>Each trade pays {pct(FEES.baseBps)}. The creator keeps {FEES.creatorPct}% of it, for the life of the coin.</p></li>
            </ol>
          </div>
        )}
      </section>
    </main>
  );
}
