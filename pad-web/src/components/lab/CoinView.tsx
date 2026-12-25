import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { A, FEES, explorer } from "../../config";
import { bankAbi } from "../../abi";
import { AdvancedChart } from "../AdvancedChart";
import { Chart } from "../Chart";
import { IconGlobe, IconTelegram, IconXLogo } from "../icons";
import { ModulePanels } from "../ModulePanels";
import { TradePanel } from "../TradePanel";
import { Button, CoinLogo, Empty, Skeleton } from "../ui";
import type { Account, CoinDetail, Market } from "../../lib/coins";
import { ago, amount, num, pct, price, short, units, usd } from "../../lib/format";
import type { Trade } from "../../lib/history";
import { sendTx } from "../../lib/wallet";
import { LabArrowOut, LabCheck, LabCopy, LabLoop, LabUsers } from "./icons";
import { LabFace } from "./Spark";
import { M } from "../../lib/modules";

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
const FRAMES = ["1m", "5m", "15m", "1h", "1D", "7D", "All"];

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

/**
 * A coin on Launchlab: its numbers in one bar, the chart with the trade ticket beside it, and the
 * trades, the description and the fine print in tabs under the chart.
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
  const [tab, setTab] = useState<"trades" | "about" | "details">("trades");
  const quoteSym = market.quoteSymbol.replace(/^WETH$/, "ETH");
  const taxBps = market.hookTaxBps;
  const totalBps = FEES.baseBps + taxBps;
  const creatorBps = (FEES.baseBps * FEES.creatorPct) / 100, platformBps = FEES.baseBps - creatorBps;
  const toHolders = (coin.modules & M.HOLDER_AIRDROP) !== 0, buyback = (coin.modules & M.BUYBACK_VESTING) !== 0;
  const owed = coin.markets.filter((m) => m.creatorFees > 0n);
  const up = (p.change ?? 0) >= 0;
  const stats: [string, ReactNode][] = [
    ["Price", price(market.priceUsd)],
    ["Volume 24h", p.vol ? usd(p.vol.quote * market.quoteUsd) : "…"],
    ["Liquidity", usd(p.liquidityUsd)],
    ["Trades 24h", p.vol ? num(p.vol.count, 0) : "…"],
  ];

  return (
    <main className="page lab-coin has-tradebar">
      <nav className="lab-crumb" aria-label="Breadcrumb"><Link to="/">Launches</Link><i>/</i><span>{coin.symbol}</span></nav>

      <header className="lab-ch">
        <div className="lab-ch-id">
          <CoinLogo address={coin.address} uri={coin.metadataURI} symbol={coin.symbol} size={60} />
          <div>
            <h1>{coin.name}<span>${coin.symbol}</span></h1>
            <div className="lab-ch-meta">
              <Copy value={coin.address} label="Copy the token's address"><span className="mono">{short(coin.address)}</span></Copy>
              <span>{coin.symbol}/{quoteSym}</span>
              <span>{ago(coin.createdAt)} old</span>
              <span>by <Who a={coin.creator} /></span>
              <span className="lab-ch-soc">
                {p.meta.x && <a href={p.meta.x} target="_blank" rel="noreferrer" aria-label="X"><IconXLogo size={14} /></a>}
                {p.meta.telegram && <a href={p.meta.telegram} target="_blank" rel="noreferrer" aria-label="Telegram"><IconTelegram size={15} /></a>}
                {p.meta.website && <a href={p.meta.website} target="_blank" rel="noreferrer" aria-label="Website"><IconGlobe size={15} /></a>}
                {explorer.address(coin.address) && <a href={explorer.address(coin.address)} target="_blank" rel="noreferrer" aria-label="Explorer"><LabArrowOut size={15} /></a>}
              </span>
            </div>
          </div>
        </div>
        <div className="lab-ch-price">
          <small>Market cap</small>
          <strong>{usd(market.fdvUsd)}</strong>
          {p.change != null && <span className={`lab-chg pill ${up ? "up" : "down"}`}>{up ? "+" : "−"}{Math.abs(p.change * 100).toFixed(1)}% <small>24h</small></span>}
        </div>
        <dl className="lab-ch-stats">{stats.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </header>

      <div className="lab-cgrid">
        <div className="lab-cmain">
          <section className="lab-chart">
            <div className="lab-chart-bar">
              <div className="lab-frames" role="tablist" aria-label="Candle size">
                {FRAMES.map((f) => <button key={f} role="tab" aria-selected={p.frame === f} className={p.frame === f ? "on" : ""} onClick={() => p.setFrame(f)}>{f}</button>)}
              </div>
              {coin.markets.length > 1 && (
                <select className="lab-pick" value={p.mi} onChange={(e) => p.setMi(Number(e.target.value))} aria-label="Market">
                  {coin.markets.map((m, i) => <option key={m.poolId} value={i}>{coin.symbol}/{m.quoteSymbol.replace(/^WETH$/, "ETH")}</option>)}
                </select>
              )}
              <span className="grow" />
              <div className="lab-two">
                <button className={p.unit === "mcap" ? "on" : ""} onClick={() => p.setUnit("mcap")}>MCap</button>
                <button className={p.unit === "price" ? "on" : ""} onClick={() => p.setUnit("price")}>Price</button>
              </div>
              <div className="lab-two">
                <button className={p.mode === "candles" ? "on" : ""} onClick={() => p.setMode("candles")} aria-label="Candles" title="Candles">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden><path d="M4.500 1.500v2M4.500 11v3.500M11.500 2.500v2.500M11.500 10v3" /><rect x="2.750" y="3.500" width="3.500" height="7.500" rx="1" fill="currentColor" /><rect x="9.750" y="5" width="3.500" height="5" rx="1" /></svg>
                </button>
                <button className={p.mode === "line" ? "on" : ""} onClick={() => p.setMode("line")} aria-label="Line" title="Line">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m1.500 11.500 3.500-4 3 2.500 3.500-6 3 3.500" /></svg>
                </button>
              </div>
              <button type="button" className="lab-reset" aria-label="Reset the chart view" title="Reset view" onClick={p.resetView}><LabLoop size={16} /></button>
            </div>
            <div className="lab-chart-box">
              {p.advanced ? <AdvancedChart coin={coin} market={market} unit={p.unit} frame={p.frame} mode={p.mode} view={p.view} height={470} onMissing={p.noAdvanced} />
                : !p.loaded ? <Skeleton height={420} />
                  : p.chartData.length === 0 ? <Empty title="No trades yet">The chart starts with the first trade.</Empty>
                    : <Chart data={p.chartData} mode={p.mode} show={p.show} view={p.view} height={470} />}
            </div>
          </section>

          <section className="lab-panel flush">
            <div className="lab-ptabs" role="tablist">
              <button role="tab" aria-selected={tab === "trades"} className={tab === "trades" ? "on" : ""} onClick={() => setTab("trades")}>Trades{p.vol ? <i>{p.vol.count}</i> : null}</button>
              <button role="tab" aria-selected={tab === "about"} className={tab === "about" ? "on" : ""} onClick={() => setTab("about")}>About</button>
              <button role="tab" aria-selected={tab === "details"} className={tab === "details" ? "on" : ""} onClick={() => setTab("details")}>Details</button>
            </div>
            {tab === "trades" && (
              !p.loaded ? <div style={{ padding: 18 }}><Skeleton height={140} /></div>
                : !p.trades || p.trades.length === 0 ? <Empty title="No trades yet">Be the first to buy.</Empty> : (
                  <div className="lab-trades">
                    <table>
                      <thead><tr><th>Time</th><th>Side</th><th className="r">{quoteSym}</th><th className="r hide-m">{coin.symbol}</th><th className="r hide-m">Fee</th><th className="r">Trader</th></tr></thead>
                      <tbody>
                        {p.trades.slice(-80).reverse().map((t, i) => (
                          <tr key={`${t.tx}-${i}`} className={t.isBuy ? "buy" : "sell"}>
                            <td className="dim">{ago(t.time)}</td>
                            <td><b>{t.isBuy ? "Buy" : "Sell"}</b></td>
                            <td className="r">{num(t.quote)}</td>
                            <td className="r hide-m">{num(t.coins)}</td>
                            <td className="r dim hide-m">{pct(100 + t.taxBps + t.surchargeBps + t.snipeBps)}</td>
                            <td className="r"><Who a={t.trader} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
            )}
            {tab === "about" && (
              <div className="lab-about">
                <p>{p.meta.description || "The creator did not add a description."}</p>
                <div className="lab-about-links">
                  {p.meta.x && <a href={p.meta.x} target="_blank" rel="noreferrer"><IconXLogo size={14} />X</a>}
                  {p.meta.telegram && <a href={p.meta.telegram} target="_blank" rel="noreferrer"><IconTelegram size={15} />Telegram</a>}
                  {p.meta.website && <a href={p.meta.website} target="_blank" rel="noreferrer"><IconGlobe size={15} />Website</a>}
                </div>
              </div>
            )}
            {tab === "details" && (
              <dl className="lab-details">
                <div><dt>Token address</dt><dd><Copy value={coin.address} label="Copy the token's address"><span className="mono">{short(coin.address, 6)}</span></Copy></dd></div>
                <div><dt>Creator</dt><dd><Who a={coin.creator} /></dd></div>
                <div><dt>Launched</dt><dd>{new Date(coin.createdAt * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</dd></div>
                <div><dt>Supply</dt><dd>{amount(coin.totalSupply, 18, 2)}</dd></div>
                {p.burned > 0n && <div><dt>Burned so far</dt><dd>{amount(p.burned, 18, 2)}</dd></div>}
                <div><dt>In the pool</dt><dd>{num(units(market.quoteReserve, market.quoteDecimals))} {quoteSym}</dd></div>
                <div><dt>Priced in</dt><dd>{coin.markets.map((m) => m.quoteSymbol.replace(/^WETH$/, "ETH")).join(", ")}</dd></div>
                <div><dt>Price</dt><dd>{price(market.priceUsd)}</dd></div>
              </dl>
            )}
          </section>
        </div>

        <aside className="lab-cside">
          <div className="lab-ticket"><TradePanel coin={coin} market={market} account={account} /></div>

          <section className="lab-panel lab-fees">
            <h3>What a trade pays<b>{pct(totalBps)}</b></h3>
            <div className="lab-split" aria-hidden>
              <i className="a" style={{ flex: creatorBps + taxBps }} /><i className="b" style={{ flex: platformBps }} />
            </div>
            <ul>
              <li><i className="a" /><span>{toHolders ? "To holders" : "To the creator"}</span><b>{pct(creatorBps + taxBps)}</b></li>
              <li><i className="b" /><span>To the platform</span><b>{pct(platformBps)}</b></li>
              {market.snipeBpsNow > 0 && <li className="warn"><i /><span>Snipe tax on buys, right now</span><b>{pct(market.snipeBpsNow)}</b></li>}
            </ul>
            {(toHolders || buyback) && (
              <div className="lab-fees-tags">
                {toHolders && <span><LabUsers size={14} />Fees are shared with holders</span>}
                {buyback && <span><LabLoop size={14} />The creator's fees buy the token back</span>}
              </div>
            )}
            <p>Fees are taken in {quoteSym}, never in {coin.symbol}.</p>
          </section>

          <ModulePanels detail={d} account={account} />

          {account?.isCreator && (
            <section className="lab-panel lab-claim">
              <h3>Your creator fees</h3>
              {owed.length === 0 ? <p>Nothing to claim right now.</p> : (
                <ul>{owed.map((m) => <li key={m.poolId}><span>Claimable</span><b>{amount(m.creatorFees, m.quoteDecimals, 6)} {m.quoteSymbol.replace(/^WETH$/, "ETH")}</b></li>)}</ul>
              )}
              <Button block kind="primary" disabled={owed.length === 0} onClick={() => sendTx("Claim creator fees", { address: A.bank, abi: bankAbi, functionName: "claimCreatorFees", args: [coin.address] })}>Claim fees</Button>
            </section>
          )}
        </aside>
      </div>

      {/* phones: trade from a bar pinned to the bottom */}
      <div className="tradebar">
        <button className="btn buy" onClick={() => p.setSheet("buy")}>Buy</button>
        <button className="btn sell" onClick={() => p.setSheet("sell")}>Sell</button>
      </div>
      {p.sheet && (
        <div className="sheet-back" onClick={() => p.setSheet(null)}>
          <div className="sheet lab-ticket" onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            <TradePanel key={p.sheet} coin={coin} market={market} account={account} initialSide={p.sheet} />
          </div>
        </div>
      )}
    </main>
  );
}
