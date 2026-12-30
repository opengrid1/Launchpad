import { pairName } from "../lib/pairs";
import { LAB, say } from "../lib/skin";
import { LabCoinView } from "../components/lab/CoinView";
import { getSettings } from "../lib/labSettings";
import { liftUsdOf } from "../lib/launch";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { A, FEES, PLUGINS } from "../config";
import { bankAbi } from "../abi";
import { ADVANCED, AdvancedChart } from "../components/AdvancedChart";
import { Chart } from "../components/Chart";
import { IconBack, IconCheck, IconCopy, IconExternal, IconGlobe, IconReset, IconTelegram, IconXLogo, ModuleIcon } from "../components/icons";
import { ModuleList } from "../components/ModuleList";
import { openModule } from "../components/ModuleSheet";
import { ModulePanels } from "../components/ModulePanels";
import { TradePanel } from "../components/TradePanel";
import { Addr, AssetDot, Bar, Button, Card, CoinLogo, Empty, KV, Seg, Skeleton, useEscape } from "../components/ui";
import { loadAccount, loadDetail } from "../lib/coins";
import { ago, amount, isAddress, num, pct, price, short, units, usd } from "../lib/format";
import { candles, drawable, loadHistory, volume } from "../lib/history";
import { chainNow } from "../lib/clock";
import { loadMeta, metaNow } from "../lib/meta";
import { M, MODULES, modulesOf, SINK, SINK_NAME } from "../lib/modules";
import { useLoad } from "../lib/query";
import { explorer } from "../config";
import { sendTx, useWallet } from "../lib/wallet";
import { PATHS } from "../lib/paths";

// candle sizes, then two ranges: the last week in hourly candles, and everything
const FRAMES = [{ value: "1m", label: "1m" }, { value: "5m", label: "5m" }, { value: "15m", label: "15m" }, { value: "1h", label: "1h" }, { value: "1D", label: "1D" }, { value: "7D", label: "7D" }, { value: "All", label: "All" }];
const FRAME_SECONDS: Record<string, number> = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "1D": 86400, "7D": 3600 };
/** The smallest candle that shows a whole history in a few hundred candles. */
const sizeFor = (span: number) => [60, 300, 900, 3600, 14400, 86400].find((sec) => span / sec <= 400) ?? 86400;
const pluginName = (addr: string) =>
  MODULES.find((m) => m.plugin && (PLUGINS as Record<string, string>)[m.plugin]?.toLowerCase() === addr.toLowerCase())?.name ?? short(addr);

export function CoinPage() {
  const { address = "" } = useParams();
  const ok = isAddress(address);
  const w = useWallet();
  const { data: d, error } = useLoad(ok ? ["detail", address] : null, () => loadDetail(address as `0x${string}`), { every: 12_000 });
  const { data: account } = useLoad(ok && w.address ? ["account", address, w.address] : null, () => loadAccount(address as `0x${string}`, w.address!), { every: 12_000 });
  const [mi, setMi] = useState(0);
  const [frame, setFrame] = useState("5m");
  const [mode, setMode] = useState<"candles" | "line">(LAB ? getSettings().chartMode : "candles");
  const [view, setView] = useState(0);
  // the licensed TradingView chart when this build has it, our own chart otherwise
  const [advanced, setAdvanced] = useState(ADVANCED);
  const [unit, setUnit] = useState<"mcap" | "price">(LAB ? getSettings().chartUnit : "mcap");
  const [sheet, setSheet] = useState<"buy" | "sell" | null>(null);
  useEscape(sheet !== null, () => setSheet(null));
  const [copied, setCopied] = useState(false);
  const coin = d?.coin;
  const market = coin?.markets[Math.min(mi, (coin?.markets.length ?? 1) - 1)];
  const { data: hist } = useLoad(market ? ["history", market.poolId] : null, () => loadHistory(market!, undefined, coin?.createdAt), { every: 15_000 });
  const [, setMetaTick] = useState(0);
  useEffect(() => {
    if (coin?.metadataURI) void loadMeta(coin.metadataURI).then(() => setMetaTick((n) => n + 1));
  }, [coin?.metadataURI]);
  useEffect(() => { window.scrollTo(0, 0); }, [address]);

  const chartData = useMemo(() => {
    if (!hist || !market || !coin) return [];
    const prices = drawable(hist.prices, coin.createdAt, market.price);
    if (prices.length === 0) return [];
    const now = chainNow();
    const seconds = frame === "All" ? sizeFor(now - prices[0].time) : FRAME_SECONDS[frame];
    // market cap is the price times the live supply; volume is shown in USD either way
    const k = market.quoteUsd * (unit === "mcap" ? units(coin!.totalSupply) : 1);
    return candles(prices, seconds, { trades: hist.trades, fill: true, until: now })
      .map((c) => ({ time: c.time, open: c.open * k, high: c.high * k, low: c.low * k, close: c.close * k, volume: (c.volume ?? 0) * market.quoteUsd }));
  }, [hist, frame, market, coin, unit]);
  const show = frame === "All" ? "all" as const : frame === "7D" ? 7 * 86400 : undefined;

  if (!ok) return <main className="page"><Empty title="Not a coin address">Check the link.</Empty></main>;
  if (error && !d) return <main className="page"><Empty title="Could not load this coin">{error}</Empty></main>;
  if (!d || !coin || !market) return <main className="page"><div className="col"><Skeleton height={150} /><Skeleton height={380} /></div></main>;

  const meta = metaNow(coin.metadataURI);
  const mods = modulesOf(coin.modules).filter((m) => m.bit !== M.HOOK_TO_CREATOR);
  const vol = hist ? volume(hist.trades, 86400) : undefined;
  const first = hist?.prices.find((p) => p.time >= (hist.prices[hist.prices.length - 1]?.time ?? 0) - 86400);
  const change = first && first.price > 0 ? market.price / first.price - 1 : undefined;
  const burned = coin.markets.reduce((s, m) => s + m.burnedCoins, 0n);
  const creatorOwed = coin.markets.filter((m) => m.creatorFees > 0n);
  const liquidityUsd = units(market.quoteReserve, market.quoteDecimals) * market.quoteUsd;
  const href = explorer.address(coin.address);

  const quoteSym = pairName(market.quoteSymbol);
  const feeText = market.dynMaxBps > 0 ? `${pct(100 + market.hookTaxBps)}–${pct(100 + market.dynMaxBps)}` : pct(100 + market.hookTaxBps);
  const changeEl = change != null && <i className={change >= 0 ? "up" : "down"}>{change >= 0 ? "▲" : "▼"} {Math.abs(change * 100).toFixed(1)}%</i>;

  if (LAB) {
    return (
      <LabCoinView
        d={d} market={market} account={account} trades={hist?.trades} loaded={!!hist} chartData={chartData} vol={vol} change={change}
        liquidityUsd={liquidityUsd} burned={burned} meta={meta} mi={mi} setMi={setMi} frame={frame} setFrame={setFrame} mode={mode} setMode={setMode}
        unit={unit} setUnit={setUnit} view={view} resetView={() => setView((n) => n + 1)} advanced={advanced} noAdvanced={() => setAdvanced(false)} show={show}
        sheet={sheet} setSheet={setSheet}
      />
    );
  }

  return (
    <main className="page coinpage has-tradebar">
      <Link to={PATHS.home} className="backlink"><IconBack size={18} />{say("Explore", "Markets", "Board")}</Link>

      <section className="card coinhero">
        <div className="coinhead">
          <CoinLogo address={coin.address} uri={coin.metadataURI} symbol={coin.symbol} size={76} />
          <div className="grow col" style={{ gap: 10, minWidth: 0 }}>
            <div className="row wrap" style={{ gap: "4px 12px", alignItems: "baseline" }}>
              <h1>{coin.name}</h1>
              <span className="muted num" style={{ fontSize: 17 }}>${coin.symbol}</span>
            </div>
            <div className="socials">
              {meta.x && <a className="iconbtn sm" href={meta.x} target="_blank" rel="noreferrer" aria-label="X"><IconXLogo size={16} /></a>}
              {meta.website && <a className="iconbtn sm" href={meta.website} target="_blank" rel="noreferrer" aria-label="Website"><IconGlobe size={17} /></a>}
              {meta.telegram && <a className="iconbtn sm" href={meta.telegram} target="_blank" rel="noreferrer" aria-label="Telegram"><IconTelegram size={17} /></a>}
              <span className="chip mono">
                {short(coin.address)}
                <button aria-label="Copy address" onClick={() => { void navigator.clipboard?.writeText(coin.address); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
                  {copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
                </button>
                {href && <a href={href} target="_blank" rel="noreferrer" aria-label="Open in the explorer" style={{ display: "inline-flex", color: "var(--ink-3)" }}><IconExternal size={15} /></a>}
              </span>
              <span className="chip live">Launched {ago(coin.createdAt)} ago</span>
              <span className="chip plain desk">paired with <AssetDot symbol={market.quoteSymbol} /> <b>{coin.markets.map((m) => pairName(m.quoteSymbol)).join(" + ")}</b></span>
              <span className="chip plain desk">by <Addr value={coin.creator} /></span>
            </div>
          </div>
          <div className="herocap desk">
            <span>Market cap</span>
            <b>{usd(market.fdvUsd)}</b>
            {changeEl}
          </div>
        </div>
        {meta.description && <p className="muted hero-desc" style={{ marginTop: 14, maxWidth: "80ch" }}>{meta.description}</p>}
        <div className="chips hero-chips" style={{ marginTop: 12 }}>
          {mods.length === 0 && <span className="chip">Base fee only</span>}
          {mods.map((m) => <button key={m.key} type="button" className="chip tap" title={m.blurb} onClick={() => openModule(m.key)}><ModuleIcon bit={m.bit} size={16} />{m.name}</button>)}
        </div>
        <div className="hero-stats">
          <hr className="divider bleed" />
          <div className="statgrid">
            <div className="stat"><span>market cap</span><b>{usd(market.fdvUsd)}</b>{changeEl}</div>
            <div className="stat"><span>price</span><b>{price(market.priceUsd)}</b></div>
            <div className="stat"><span>24h vol</span><b>{vol ? usd(vol.quote * market.quoteUsd) : "…"}</b></div>
            <div className="stat"><span>liquidity</span><b>{usd(liquidityUsd)}</b></div>
            <div className="stat"><span>trades 24h</span><b>{vol ? num(vol.count, 0) : "…"}</b></div>
            <div className="stat"><span>fees</span><b>{feeText}</b></div>
          </div>
        </div>
      </section>

      <div className="coin3">
        <div className="c-left">
          <ModuleList detail={d} />
          <div className="stack o6"><ModulePanels detail={d} account={account} /></div>
          {account?.isCreator && (
            <div className="o7">
              <Card title="Creator" hint="Your share of the fees, in the pair asset.">
                {creatorOwed.length === 0 ? <p className="muted small">Nothing to claim right now.</p> : (
                  <KV rows={creatorOwed.map((m) => [`Claimable in ${m.quoteSymbol}`, <span className="num">{amount(m.creatorFees, m.quoteDecimals, 6)}</span>])} />
                )}
                <div className="mt">
                  <Button block kind="primary" disabled={creatorOwed.length === 0}
                    onClick={() => sendTx("Claim creator fees", { address: A.bank, abi: bankAbi, functionName: "claimCreatorFees", args: [coin.address] })}>
                    Claim creator fees
                  </Button>
                </div>
              </Card>
            </div>
          )}
        </div>

        <div className="c-mid">
          <section className="card chartcard o1">
            <div className="row wrap chartbar" style={{ gap: 8, marginBottom: 12 }}>
              <Seg value={frame} onChange={setFrame} options={FRAMES} />
              {coin.markets.length > 1 && (
                <Seg value={mi} onChange={setMi} options={coin.markets.map((m, i) => ({ value: i, label: `${coin.symbol} / ${pairName(m.quoteSymbol)}` }))} />
              )}
              <span className="grow" />
              <Seg value={mode} onChange={setMode} options={[{ value: "line", label: "Line" }, { value: "candles", label: "Candles" }]} />
              <Seg value={unit} onChange={setUnit} options={[{ value: "price", label: "Price" }, { value: "mcap", label: "Market cap" }]} />
              <button type="button" className="chartreset" aria-label="Reset the chart view" title="Reset view" onClick={() => setView((n) => n + 1)}><IconReset size={15} /></button>
            </div>
            {advanced ? <AdvancedChart coin={coin} market={market} unit={unit} frame={frame} mode={mode} view={view} height={440} onMissing={() => setAdvanced(false)} /> : !hist ? <Skeleton height={360} /> : chartData.length === 0 ? <Empty title="No trades yet">The chart starts with the first trade.</Empty> : <Chart data={chartData} mode={mode} show={show} view={view} height={440} />}
          </section>

          <div className="statstrip desk">
            <div><span>Price</span><b>{price(market.priceUsd)}</b>{changeEl}</div>
            <div><span>24h vol</span><b>{vol ? usd(vol.quote * market.quoteUsd) : "…"}</b></div>
            <div><span>Liquidity</span><b>{usd(liquidityUsd)}</b></div>
            <div><span>Trades 24h</span><b>{vol ? num(vol.count, 0) : "…"}</b></div>
            <div><span>Fees</span><b>{feeText}</b></div>
          </div>
          {meta.description && <div className="card about desk"><span>About</span><p>{meta.description}</p></div>}

          <section className="card flush o3">
            <div className="card-h" style={{ padding: "16px 16px 0" }}><h3>Trades</h3><span className="faint small">{vol ? `${vol.count} in 24h` : ""}</span></div>
            {!hist ? <div style={{ padding: 16 }}><Skeleton height={120} /></div> : hist.trades.length === 0 ? <Empty title="No trades yet" /> : (
              <div className="tradelist" style={{ maxHeight: 520, overflowY: "auto" }}>
                {hist.trades.slice(-60).reverse().map((t, i) => (
                  <div key={`${t.tx}-${i}`}>
                    <span className={`side ${t.isBuy ? "buy" : "sell"}`}>{t.isBuy ? "BUY" : "SELL"}</span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="num" style={{ fontWeight: 600 }}>{num(t.quote)} {quoteSym}</div>
                      <div className="faint small num nowrap">{num(t.coins)} {coin.symbol} · {pct(100 + t.taxBps + t.surchargeBps + t.snipeBps)} fee</div>
                    </div>
                    <div className="right">
                      <Addr value={t.trader} />
                      <div className="faint small num">{ago(t.time)} ago</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="c-right">
          <div className="o-trade"><TradePanel coin={coin} market={market} account={account} /></div>

          <div className="o4">
            <Card title="Fees on every trade">
              <KV rows={[
                ["Base fee", <span className="num">1%</span>],
                ["of it to the creator", <span className="num">{FEES.creatorPct}%</span>],
                ["of it to the platform", <span className="num">{FEES.platformPct}%</span>],
                ["Hook tax", <span className="num">{market.dynMaxBps > 0 ? `${pct(market.hookTaxBps)} to ${pct(market.dynMaxBps)}` : pct(market.hookTaxBps)}</span>],
                d.cfg.snipeBps > 0 && ["Opening tax now", <span className="num">{pct(market.snipeBpsNow)}</span>],
                d.cfg.maxTxBps > 0 && ["Max size per trade", <span className="num">{d.maxTxLifted ? "lifted" : `${pct(d.cfg.maxTxBps)} of supply`}</span>],
                d.cfg.maxTxBps > 0 && d.cfg.maxTxLiftTicks > 0 && !d.maxTxLifted && ["Lifts at a market cap of", <span className="num">{usd(liftUsdOf(d.cfg.maxTxLiftTicks, d.startMcapUsd))}</span>],
              ]} />
              {d.sinks.length > 0 && (
                <>
                  <hr className="divider" />
                  <p className="caps" style={{ marginBottom: 10 }}>Where the hook pot goes</p>
                  <div className="col gap-s">
                    {d.sinks.map((s, i) => (
                      <div key={i}>
                        <div className="spread small" style={{ marginBottom: 4 }}><span>{s.kind === SINK.PLUGIN ? pluginName(s.target) : SINK_NAME[s.kind]}</span><span className="num">{pct(s.bps)}</span></div>
                        <Bar value={s.bps / 10_000} />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </Card>
          </div>

          <div className="o5">
            <Card title="Supply and liquidity">
              <KV rows={[
                ["Supply", <span className="num">{amount(coin.totalSupply, 18, 2)}</span>],
                burned > 0n && ["Burned so far", <span className="num">{amount(burned, 18, 2)}</span>],
                market.deepened > 0n && ["Added by Deepen LPs", <span className="num">{amount(market.deepened, market.quoteDecimals)} {market.quoteSymbol}</span>],
                ["In the pool", <span className="num">{num(units(market.quoteReserve, market.quoteDecimals))} {market.quoteSymbol}</span>],
                ["Creator", <Addr value={coin.creator} />],
              ]} />
              {(coin.modules & M.POOL_ONLY) !== 0 && (
                <p className="hint mt-s">{coin.poolOnly ? "This coin is pool only: it trades on this pool and nowhere else." : "Pool only was switched off for this coin."}</p>
              )}
            </Card>
          </div>
        </div>
      </div>

      {/* phones: trade from a bar pinned to the bottom */}
      <div className="tradebar">
        <button className="btn buy" onClick={() => setSheet("buy")}>Buy</button>
        <button className="btn danger" onClick={() => setSheet("sell")}>Sell</button>
      </div>
      {sheet && (
        <div className="sheet-back" onClick={() => setSheet(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            <TradePanel key={sheet} coin={coin} market={market} account={account} initialSide={sheet} />
          </div>
        </div>
      )}
    </main>
  );
}
