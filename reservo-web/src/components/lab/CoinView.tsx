import { pairName } from "../../lib/pairs";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { A, DEMO, FEES, FLOOR, LP, PERMANENT, dep, explorer } from "../../config";
import { LpPositions } from "./Positions";
import { PAD, floorAbi } from "../../lib/floor";
import { bankAbi } from "../../abi";
import { AdvancedChart } from "../AdvancedChart";
import { Chart } from "../Chart";
import { IconGlobe, IconTelegram, IconXLogo } from "../icons";
import { ModulePanels } from "../ModulePanels";
import { LabTradeDock } from "./TradeDock";
import { setToken, useToken, type TokenTab } from "../../lib/labStore";
import { AssetDot, Button, CoinLogo, Empty, Skeleton } from "../ui";
import type { Account, CoinDetail, Market } from "../../lib/coins";
import { ago, amount, num, pct, price, short, units, usd } from "../../lib/format";
import type { Trade } from "../../lib/history";
import { holdersFromTrades, loadHolders, type Holder } from "../../lib/holders";
import { useLoad } from "../../lib/query";
import { sendTx } from "../../lib/wallet";
import { LabArrowOut, LabCheck, LabCopy, LabLoop, LabRise, LabUsers } from "./icons";
import { LabFace } from "./Spark";
import { M } from "../../lib/modules";

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
const FRAMES = ["1m", "5m", "15m", "1h", "1D", "7D", "All"];
const LAST = 50; // how many of the latest trades the bought-and-sold bar adds up

/** Copies a value and shows a tick for a moment. */
function Copy({ value, children, label }: { value: string; children: ReactNode; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="lab-copy" aria-label={label} title={label} onClick={() => { void navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1400); }}>
      {children}{done ? <LabCheck size={14} /> : <LabCopy size={14} />}
    </button>
  );
}
const Who = ({ a }: { a: string }) => (explorer.address(a)
  ? <a className="lab-who" href={explorer.address(a)} target="_blank" rel="noreferrer"><LabFace address={a} size={16} />{short(a)}</a>
  : <span className="lab-who"><LabFace address={a} size={16} />{short(a)}</span>);

/** Whether the screen is a narrow one, kept in step as it is turned or resized. */
function useNarrow() {
  const q = "(max-width: 980px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q), on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

/**
 * A token on Launchlab, laid open: who it is and what it is worth, the chart across the page, four
 * figures, then its trades beside what there is to know about it. Trading is one button that stays
 * at the foot of the screen.
 */
export function LabCoinView(p: {
  d: CoinDetail; market: Market; account?: Account; trades?: Trade[]; loaded: boolean; chartData: Candle[];
  vol?: { quote: number; count: number }; change?: number; liquidityUsd: number; burned: bigint;
  meta: { description?: string; x?: string; website?: string; telegram?: string };
  mi: number; setMi: (i: number) => void; frame: string; setFrame: (f: string) => void;
  mode: "candles" | "line"; setMode: (m: "candles" | "line") => void; unit: "mcap" | "price"; setUnit: (u: "mcap" | "price") => void;
  view: number; resetView: () => void; advanced: boolean; noAdvanced: () => void; show?: "all" | number;
  sheet: "buy" | "sell" | null; setSheet: (s: "buy" | "sell" | null) => void;
}) {
  const { d, market, account } = p;
  const coin = d.coin;
  const tab = useToken()?.tab ?? "trades";
  const setTab = (t: TokenTab) => setToken({ tab: t });
  const [rows, setRows] = useState(16);
  const tall = useNarrow() ? 300 : 480;
  const quoteSym = pairName(market.quoteSymbol);
  const taxBps = market.hookTaxBps;
  const totalBps = FEES.baseBps + taxBps;
  const creatorBps = (FEES.baseBps * FEES.creatorPct) / 100, platformBps = FEES.baseBps - creatorBps;
  const toHolders = (coin.modules & M.HOLDER_AIRDROP) !== 0, buyback = (coin.modules & M.BUYBACK_VESTING) !== 0;
  const owed = coin.markets.filter((m) => m.creatorFees > 0n);
  const flat = p.change != null && Math.abs(p.change) < 0.00005, up = (p.change ?? 0) > 0;
  const latest = (p.trades ?? []).slice().reverse();
  const recent = latest.slice(0, LAST);
  const bought = recent.filter((t) => t.isBuy).reduce((n, t) => n + t.quote, 0) * market.quoteUsd;
  const sold = recent.filter((t) => !t.isBuy).reduce((n, t) => n + t.quote, 0) * market.quoteUsd;
  const capText = usd(market.fdvUsd);
  // the bar carries the token once its name has scrolled under it, then its market cap, then its tabs
  useEffect(() => {
    setToken({ address: coin.address, name: coin.name, symbol: coin.symbol, uri: coin.metadataURI, cap: capText, change: p.change ?? null });
  }, [coin.address, coin.name, coin.symbol, coin.metadataURI, capText, p.change]);
  useEffect(() => {
    const under = (q: string, line: number) => { const e = document.querySelector(q); return !!e && e.getBoundingClientRect().bottom < line; };
    const see = () => setToken({ address: coin.address, nameGone: under(".lt-name h1", 60), capGone: under(".lt-cap strong", 60), tabsGone: under(".lt-tabs", 70) });
    see();
    window.addEventListener("scroll", see, { passive: true });
    window.addEventListener("resize", see);
    return () => { window.removeEventListener("scroll", see); window.removeEventListener("resize", see); setToken(null); };
  }, [coin.address]);
  // who holds the token is read when its tab is opened, and again each minute while it stays open
  const { data: holders, error: holdersError } = useLoad(
    tab === "holders" ? ["holders", coin.address, DEMO ? (p.trades?.length ?? 0) : 0] : null,
    async () => (DEMO ? holdersFromTrades(coin, p.trades ?? []) : loadHolders(coin)),
    { every: 60_000 },
  );
  const [held, setHeld] = useState(20);
  const label = (h: Holder) => (h.kind === "pool" ? "Liquidity pool" : h.kind === "creator" ? "Creator" : h.kind === "burned" ? "Burned" : null);
  const hasChart = p.advanced || (p.loaded && p.chartData.length > 0);

  return (
    <main className="page lab-token">
      <header className="lt-top">
        <div className="lt-id">
          <CoinLogo address={coin.address} uri={coin.metadataURI} symbol={coin.symbol} size={112} />
          <div className="lt-name">
            <h1>{coin.name}</h1>
            <p>
              <b>{coin.symbol}</b>
              {explorer.address(coin.creator)
                ? <a href={explorer.address(coin.creator)} target="_blank" rel="noreferrer" title="Launched by"><LabFace address={coin.creator} size={14} />{short(coin.creator, 3)}</a>
                : <span title="Launched by"><LabFace address={coin.creator} size={14} />{short(coin.creator, 3)}</span>}
              <time>{ago(coin.createdAt)} ago</time>
              <span className="lt-pairs" title={`Priced in ${coin.markets.map((m) => pairName(m.quoteSymbol)).join(", ")}`}>{coin.markets.map((m) => <AssetDot key={m.poolId} symbol={m.quoteSymbol} />)}</span>
            </p>
          </div>
          <div className="lt-links">
            <Copy value={coin.address} label="Copy the token's address"><span>{short(coin.address)}</span></Copy>
            {explorer.address(coin.address) && <a href={explorer.address(coin.address)} target="_blank" rel="noreferrer" aria-label="See it on the explorer" title="Explorer"><LabArrowOut size={18} /></a>}
            {p.meta.x && <a href={p.meta.x} target="_blank" rel="noreferrer" aria-label="X" title="X"><IconXLogo size={17} /></a>}
            {p.meta.telegram && <a href={p.meta.telegram} target="_blank" rel="noreferrer" aria-label="Telegram" title="Telegram"><IconTelegram size={18} /></a>}
            {p.meta.website && <a href={p.meta.website} target="_blank" rel="noreferrer" aria-label="Website" title="Website"><IconGlobe size={18} /></a>}
          </div>
        </div>
        <div className="lt-cap">
          <small>Market cap</small>
          <strong>{usd(market.fdvUsd)}</strong>
          {p.change != null && (
            <span className={`lt-move ${flat ? "flat" : up ? "up" : "down"}`}>
              {!flat && <i aria-hidden><LabRise size={14} /></i>}
              <span className="sr-only">{flat ? "No change, " : up ? "Up " : "Down "}</span><b>{Math.abs(p.change * 100).toFixed(2)}%</b><small>24h</small>
            </span>
          )}
        </div>
      </header>

      <section className="lt-chart" aria-label="Chart">
        <div className="lt-chart-box">
          {p.advanced ? <AdvancedChart coin={coin} market={market} unit={p.unit} frame={p.frame} mode={p.mode} view={p.view} height={tall} onMissing={p.noAdvanced} />
            : !p.loaded ? <Skeleton height={420} />
              : p.chartData.length === 0 ? <Empty title="No trades yet">The chart starts with the first trade.</Empty>
                : <Chart data={p.chartData} mode={p.mode} show={p.show} view={p.view} height={tall} />}
        </div>
        <div className="lt-chart-bar">
          <div className="lt-pills" role="tablist" aria-label="Candle size">
            {FRAMES.map((f) => <button key={f} role="tab" aria-selected={p.frame === f} className={p.frame === f ? "on" : ""} onClick={() => p.setFrame(f)}>{f.toLowerCase() === "all" ? "All" : f.toLowerCase()}</button>)}
          </div>
          <span className="grow" />
          {coin.markets.length > 1 && (
            <select className="lt-pick" value={p.mi} onChange={(e) => p.setMi(Number(e.target.value))} aria-label="Market">
              {coin.markets.map((m, i) => <option key={m.poolId} value={i}>{coin.symbol}/{pairName(m.quoteSymbol)}</option>)}
            </select>
          )}
          <div className="lt-pills" role="radiogroup" aria-label="Show">
            <button role="radio" aria-checked={p.unit === "mcap"} className={p.unit === "mcap" ? "on" : ""} onClick={() => p.setUnit("mcap")}>Market cap</button>
            <button role="radio" aria-checked={p.unit === "price"} className={p.unit === "price" ? "on" : ""} onClick={() => p.setUnit("price")}>Price</button>
          </div>
          <div className="lt-pills" role="radiogroup" aria-label="Style">
            <button role="radio" aria-checked={p.mode === "line"} className={p.mode === "line" ? "on" : ""} onClick={() => p.setMode("line")}>Line</button>
            <button role="radio" aria-checked={p.mode === "candles"} className={p.mode === "candles" ? "on" : ""} onClick={() => p.setMode("candles")}>Candles</button>
          </div>
          {hasChart && <button type="button" className="lt-reset" aria-label="Reset the chart view" title="Reset view" onClick={p.resetView}><LabLoop size={16} /></button>}
        </div>
      </section>

      <dl className="lt-figures">
        <div><dt>Price</dt><dd>{price(market.priceUsd)}</dd></div>
        <div><dt>24h volume</dt><dd>{p.vol ? usd(p.vol.quote * market.quoteUsd) : "…"}</dd></div>
        <div><dt>Liquidity</dt><dd>{usd(p.liquidityUsd)}</dd></div>
        <div className="lt-flow">
          <dt>{recent.length === 0 ? "Trades" : recent.length === 1 ? "Last trade" : `Last ${Math.min(LAST, recent.length)} trades`}</dt>
          <dd>
            <span className="lt-flow-bar" aria-hidden><i className="in" style={{ flex: Math.max(bought, 0.0001) }} /><i className="out" style={{ flex: Math.max(sold, 0.0001) }} /></span>
            <span className="lt-flow-key"><span className="in"><i aria-hidden><LabRise size={12} /></i>{usd(bought)} bought</span><span className="out"><i aria-hidden><LabRise size={12} /></i>{usd(sold)} sold</span></span>
          </dd>
        </div>
      </dl>

      <div className="lt-cols">
        <section className="lt-main">
          <div className="lt-tabs" role="tablist">
            <button role="tab" aria-selected={tab === "trades"} className={tab === "trades" ? "on" : ""} onClick={() => setTab("trades")}>Trades</button>
            <button role="tab" aria-selected={tab === "holders"} className={tab === "holders" ? "on" : ""} onClick={() => setTab("holders")}>Holders</button>
          </div>
          {tab === "trades" && (
            !p.loaded ? <Skeleton height={220} />
              : latest.length === 0 ? <Empty title="No trades yet">Be the first to buy.</Empty> : (
                <>
                  <ol className="lt-trades">
                    {latest.slice(0, rows).map((t, i) => (
                      <li key={`${t.tx}-${i}`} className={t.isBuy ? "buy" : "sell"}>
                        <i aria-hidden><LabRise size={13} /></i><span className="sr-only">{t.isBuy ? "Bought" : "Sold"}</span>
                        {explorer.address(t.trader)
                          ? <a className="who" href={explorer.address(t.trader)} target="_blank" rel="noreferrer"><LabFace address={t.trader} size={14} />{short(t.trader, 3)}</a>
                          : <span className="who"><LabFace address={t.trader} size={14} />{short(t.trader, 3)}</span>}
                        <span className="amt">{num(t.coins)} {coin.symbol}</span>
                        <b>{usd(t.quote * market.quoteUsd)}</b>
                        <time>{ago(t.time)}</time>
                      </li>
                    ))}
                  </ol>
                  {latest.length > rows && <button type="button" className="lt-more" onClick={() => setRows((n) => n + 32)}>Earlier trades</button>}
                </>
              )
          )}
          {tab === "holders" && (
            holdersError && !holders ? <Empty title="Could not read the holders">{holdersError}</Empty>
              : !holders ? <Skeleton height={220} />
                : holders.list.length === 0 ? <Empty title="No holders yet">Nobody holds this token yet.</Empty> : (
                  <>
                    <p className="lt-held"><b>{num(holders.count, 0)}</b> {holders.count === 1 ? "holder" : "holders"}<i>·</i>Top 10 wallets hold <b>{(holders.top10 * 100).toFixed(1)}%</b></p>
                    <table className="lt-holders">
                      <thead><tr><th>#</th><th>Holder</th><th>Share</th><th className="r">{coin.symbol}</th></tr></thead>
                      <tbody>
                        {holders.list.slice(0, held).map((h, i) => (
                          <tr key={h.address}>
                            <td>{i + 1}</td>
                            <td>
                              {explorer.address(h.address)
                                ? <a className="who" href={explorer.address(h.address)} target="_blank" rel="noreferrer"><LabFace address={h.address} size={14} />{short(h.address, 3)}</a>
                                : <span className="who"><LabFace address={h.address} size={14} />{short(h.address, 3)}</span>}
                              {label(h) && <em>{label(h)}</em>}
                            </td>
                            <td><span className="bar" aria-hidden><i style={{ width: `${Math.max(2, Math.min(100, (h.share / (holders.list[0]?.share || 1)) * 100))}%` }} /></span>{h.share >= 0.0001 ? `${(h.share * 100).toFixed(2)}%` : "<0.01%"}</td>
                            <td className="r">{num(h.balance)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {holders.list.length > held && <button type="button" className="lt-more" onClick={() => setHeld((n) => n + 40)}>More holders</button>}
                  </>
                )
          )}
        </section>

        <aside className="lt-side">
          <h2>About</h2>
          <p className="lt-about">{p.meta.description || "The creator did not add a description."}</p>
          <dl className="lt-facts">
            <div><dt>24h volume</dt><dd>{p.vol ? usd(p.vol.quote * market.quoteUsd) : "…"}</dd></div>
            <div><dt>24h trades</dt><dd>{p.vol ? num(p.vol.count, 0) : "…"}</dd></div>
            <div><dt>In the pool</dt><dd>{num(units(market.quoteReserve, market.quoteDecimals))} {quoteSym}</dd></div>
            <div><dt>Trade fee</dt><dd>{pct(totalBps)}</dd></div>
            <div><dt>Creator</dt><dd><Who a={coin.creator} /></dd></div>
            <div><dt>Supply</dt><dd>{Math.round(units(coin.totalSupply)).toLocaleString("en-US")}</dd></div>
            {p.burned > 0n && <div><dt>Burned so far</dt><dd>{amount(p.burned, 18, 2)}</dd></div>}
            <div><dt>Launched</dt><dd>{new Date(coin.createdAt * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</dd></div>
          </dl>

          <div className="lt-fees lab-fees">
              <h3>What a trade pays<b>{pct(totalBps)}</b></h3>
              {LP ? <>
              {/* Reservo: a third of the fee to the token's liquidity positions, the rest to the platform */}
              <div className="lab-split" aria-hidden>
                <i style={{ flex: 1, background: "var(--up)" }} /><i className="b" style={{ flex: 2 }} />
              </div>
              <ul>
                <li><i style={{ background: "var(--up)" }} /><span>To liquidity positions</span><b>{pct(totalBps / 3)}</b></li>
                <li><i className="b" /><span>To the platform</span><b>{pct((totalBps * 2) / 3)}</b></li>
                {market.snipeBpsNow > 0 && <li className="warn"><i /><span>Opening tax on buys, right now</span><b>{pct(market.snipeBpsNow)}</b></li>}
              </ul>
              </> : FLOOR ? <>
              {/* the floor backend takes one flat pool fee and splits it in thirds */}
              <div className="lab-split" aria-hidden>
                <i style={{ flex: 1, background: "var(--up)" }} /><i className="a" style={{ flex: 1 }} /><i className="b" style={{ flex: 1 }} />
              </div>
              <ul>
                <li><i style={{ background: "var(--up)" }} /><span>To the floor</span><b>{pct(totalBps / 3)}</b></li>
                <li><i className="a" /><span>To the creator</span><b>{pct(totalBps / 3)}</b></li>
                <li><i className="b" /><span>To the platform</span><b>{pct(totalBps / 3)}</b></li>
              </ul>
              </> : <>
              <div className="lab-split" aria-hidden>
                <i className="a" style={{ flex: creatorBps + taxBps }} /><i className="b" style={{ flex: platformBps }} />
              </div>
              <ul>
                <li><i className="a" /><span>{toHolders ? "To holders" : "To the creator"}</span><b>{pct(creatorBps + taxBps)}</b></li>
                <li><i className="b" /><span>To the platform</span><b>{pct(platformBps)}</b></li>
                {market.snipeBpsNow > 0 && <li className="warn"><i /><span>Snipe tax on buys, right now</span><b>{pct(market.snipeBpsNow)}</b></li>}
              </ul>
              </>}
              {(toHolders || buyback) && (
                <div className="lab-fees-tags">
                  {toHolders && <span><LabUsers size={14} />Fees are shared with holders</span>}
                  {buyback && <span><LabLoop size={14} />The creator's fees buy the token back</span>}
                </div>
              )}
              <p>{FLOOR && !LP ? `A buy pays its fee in ${quoteSym}. A sell pays it in ${coin.symbol}.` : `Fees are taken in ${quoteSym}, never in ${coin.symbol}.`}</p>
              {LP && <p>A buy here gives you a liquidity position, not loose {coin.symbol}: about half of what you pay buys {coin.symbol} and the rest sits beside it in the pool. <Link to="/docs/positions">How positions work</Link></p>}
              {LP && dep.liquidity !== "unsaid" && (!PERMANENT || dep.draft) && <p>The launch liquidity is not locked: the platform can withdraw it. Buyers' positions and what they have earned are theirs alone. <Link to="/docs/pool-and-liquidity">What that means</Link></p>}
              {LP && PERMANENT && !dep.draft && <p>The launch liquidity cannot be withdrawn by anyone. <Link to="/docs/pool-and-liquidity">What that means</Link></p>}
              {FLOOR && !LP && !PERMANENT && dep.liquidity !== "unsaid" && <p>Liquidity is not locked: the platform can withdraw it. <Link to="/docs/pool-and-liquidity">What that means</Link></p>}
            </div>

          <ModulePanels detail={d} account={account} />

          {LP && <LpPositions coin={coin} />}

          {account?.isCreator && !LP && (
            <section className="lab-panel lab-claim">
              <h3>Your creator fees</h3>
              {owed.length === 0 ? <p>Nothing to claim right now.</p> : (
                <ul>{owed.map((m) => <li key={m.poolId}><span>Claimable</span><b>{amount(m.creatorFees, m.quoteDecimals, 6)} {pairName(m.quoteSymbol)}</b></li>)}</ul>
              )}
              <Button block kind="primary" disabled={owed.length === 0} onClick={() => sendTx("Claim creator fees", FLOOR ? { address: PAD(), abi: floorAbi, functionName: "withdrawTreasury", args: [coin.address, market.creatorFees, coin.creator] } : { address: A.bank, abi: bankAbi, functionName: "claimCreatorFees", args: [coin.address] })}>Claim fees</Button>
            </section>
          )}
        </aside>
      </div>

      <LabTradeDock coin={coin} market={market} account={account} sheet={p.sheet} setSheet={p.setSheet} />
    </main>
  );
}
