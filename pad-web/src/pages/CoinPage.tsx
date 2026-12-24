import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { A, FEES } from "../config";
import { bankAbi } from "../abi";
import { Chart } from "../components/Chart";
import { ModulePanels } from "../components/ModulePanels";
import { TradePanel } from "../components/TradePanel";
import { Addr, Badge, Bar, Button, Card, CoinLogo, Empty, KV, Seg, Skeleton } from "../components/ui";
import { loadAccount, loadDetail } from "../lib/coins";
import { ago, amount, isAddress, num, pct, short, units, usd } from "../lib/format";
import { candles, loadHistory, volume } from "../lib/history";
import { loadMeta, metaNow } from "../lib/meta";
import { M, modulesOf, SINK, SINK_NAME, MODULES } from "../lib/modules";
import { useLoad } from "../lib/query";
import { sendTx, useWallet } from "../lib/wallet";

const INTERVALS = [{ value: 60, label: "1m" }, { value: 300, label: "5m" }, { value: 900, label: "15m" }, { value: 3600, label: "1h" }];

export function CoinPage() {
  const { address = "" } = useParams();
  const ok = isAddress(address);
  const w = useWallet();
  const { data: d, error } = useLoad(ok ? ["detail", address] : null, () => loadDetail(address as `0x${string}`), { every: 12_000 });
  const { data: account } = useLoad(ok && w.address ? ["account", address, w.address] : null, () => loadAccount(address as `0x${string}`, w.address!), { every: 12_000 });
  const [mi, setMi] = useState(0);
  const [interval, setIntervalS] = useState(300);
  const coin = d?.coin;
  const market = coin?.markets[Math.min(mi, (coin?.markets.length ?? 1) - 1)];
  const { data: hist } = useLoad(market ? ["history", market.poolId] : null, () => loadHistory(market!), { every: 15_000 });
  const [, setMetaTick] = useState(0);
  useEffect(() => {
    if (coin?.metadataURI) void loadMeta(coin.metadataURI).then(() => setMetaTick((n) => n + 1));
  }, [coin?.metadataURI]);

  const chartData = useMemo(() => {
    if (!hist || !market) return [];
    // market cap in USD: price x live supply
    const k = market.quoteUsd * units(coin!.totalSupply);
    return candles(hist.prices, interval).map((c) => ({ time: c.time, open: c.open * k, high: c.high * k, low: c.low * k, close: c.close * k }));
  }, [hist, interval, market, coin]);

  if (!ok) return <main className="page"><Empty title="Not a coin address">Check the link.</Empty></main>;
  if (error && !d) return <main className="page"><Empty title="Could not load this coin">{error}</Empty></main>;
  if (!d || !coin || !market) return <main className="page"><div className="col"><Skeleton height={70} /><Skeleton height={380} /></div></main>;

  const meta = metaNow(coin.metadataURI);
  const mods = modulesOf(coin.modules);
  const vol = hist ? volume(hist.trades, 86400) : undefined;
  const burned = coin.markets.reduce((s, m) => s + m.burnedCoins, 0n);
  const creatorOwed = coin.markets.filter((m) => m.creatorFees > 0n);
  const potFunded = d.sinks.length > 0;
  const pluginName = (addr: string) => MODULES.find((m) => m.plugin && sameLower(pluginAddr(m.plugin), addr))?.name ?? short(addr);

  return (
    <main className="page">
      <header className="row top-align wrap gap-l" style={{ marginBottom: 18 }}>
        <CoinLogo address={coin.address} uri={coin.metadataURI} symbol={coin.symbol} size={56} />
        <div className="grow col gap-s">
          <div className="row wrap">
            <h1 className="h2" style={{ fontSize: 24 }}>{coin.name}</h1>
            <span className="muted num">${coin.symbol}</span>
            <Addr value={coin.address} />
          </div>
          <div className="chips">
            {mods.length === 0 && <Badge>Base fee only</Badge>}
            {mods.map((m) => <Badge key={m.key} title={m.blurb} kind={m.group === "Launch option" ? "accent" : undefined}>{m.name}</Badge>)}
          </div>
          {meta.description && <p className="muted" style={{ maxWidth: "80ch" }}>{meta.description}</p>}
          <div className="row wrap small faint">
            <span>by <Addr value={coin.creator} /></span>
            <span>launched {ago(coin.createdAt)} ago</span>
            {meta.website && <a className="acc" href={meta.website} target="_blank" rel="noreferrer">Website</a>}
            {meta.x && <a className="acc" href={meta.x} target="_blank" rel="noreferrer">X</a>}
            {meta.telegram && <a className="acc" href={meta.telegram} target="_blank" rel="noreferrer">Telegram</a>}
          </div>
        </div>
      </header>

      <div className="grid4" style={{ marginBottom: 16 }}>
        <div className="tile"><span>price</span><b>{usd(market.priceUsd, false)}</b></div>
        <div className="tile"><span>market cap</span><b>{usd(market.fdvUsd)}</b></div>
        <div className="tile"><span>volume 24h</span><b>{vol ? usd(vol.quote * market.quoteUsd) : "…"}</b></div>
        <div className="tile"><span>in the pool</span><b>{num(units(market.quoteReserve, market.quoteDecimals))} {market.quoteSymbol}</b></div>
      </div>

      <div className="split">
        <div className="stack">
          <section className="card m-1">
            <div className="spread wrap" style={{ marginBottom: 10 }}>
              <div className="row wrap">
                <h3 className="h3">Market cap</h3>
                {coin.markets.length > 1 && (
                  <Seg value={mi} onChange={setMi} options={coin.markets.map((m, i) => ({ value: i, label: `${coin.symbol} / ${m.quoteSymbol}` }))} />
                )}
              </div>
              <Seg value={interval} onChange={setIntervalS} options={INTERVALS} />
            </div>
            {!hist ? <Skeleton height={340} /> : chartData.length === 0 ? <Empty title="No trades yet">The chart starts with the first trade.</Empty> : <Chart data={chartData} />}
          </section>

          <section className="card flush m-3">
            <div className="card-h" style={{ padding: "14px 14px 0" }}><h3>Trades</h3><span className="faint small">{vol ? `${vol.count} in 24h` : ""}</span></div>
            {!hist ? <div style={{ padding: 14 }}><Skeleton height={120} /></div> : hist.trades.length === 0 ? <Empty title="No trades yet" /> : (
              <div className="table" style={{ maxHeight: 420, overflowY: "auto" }}>
                <table>
                  <thead><tr><th>Age</th><th>Side</th><th className="r">{market.quoteSymbol}</th><th className="r">{coin.symbol}</th><th className="r">Fee</th><th className="r">Wallet</th></tr></thead>
                  <tbody>
                    {hist.trades.slice(-60).reverse().map((t, i) => (
                      <tr key={`${t.tx}-${i}`}>
                        <td className="faint num">{ago(t.time)}</td>
                        <td className={t.isBuy ? "up" : "down"}>{t.isBuy ? "Buy" : "Sell"}</td>
                        <td className="r num">{num(t.quote)}</td>
                        <td className="r num">{num(t.coins)}</td>
                        <td className="r num faint" title={`base 1% + tax ${pct(t.taxBps)}${t.surchargeBps ? ` + surcharge ${pct(t.surchargeBps)}` : ""}${t.snipeBps ? ` + opening tax ${pct(t.snipeBps)}` : ""}`}>
                          {pct(100 + t.taxBps + t.surchargeBps + t.snipeBps)}
                        </td>
                        <td className="r"><Addr value={t.trader} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div className="stack m-rest">
          <div className="m-2"><TradePanel coin={coin} market={market} account={account} /></div>

          <Card title="Fees on every trade">
            <KV rows={[
              ["Base fee", <span className="num">1%</span>],
              ["of it to the creator", <span className="num">{FEES.creatorPct}%</span>],
              ["of it to the platform", <span className="num">{FEES.platformPct}%</span>],
              ["Hook tax", <span className="num">{market.dynMaxBps > 0 ? `${pct(market.hookTaxBps)} to ${pct(market.dynMaxBps)}` : pct(market.hookTaxBps)}</span>],
              d.cfg.snipeBps > 0 && ["Opening tax now", <span className="num">{pct(market.snipeBpsNow)}</span>],
              d.cfg.maxTxBps > 0 && ["Max size per trade", <span className="num">{pct(d.cfg.maxTxBps)} of supply</span>],
            ]} />
            {potFunded && (
              <>
                <hr className="divider" />
                <p className="caps" style={{ marginBottom: 8 }}>Where the hook pot goes</p>
                <div className="col gap-s">
                  {d.sinks.map((s, i) => (
                    <div key={i}>
                      <div className="spread small"><span>{s.kind === SINK.PLUGIN ? pluginName(s.target) : SINK_NAME[s.kind]}</span><span className="num">{pct(s.bps)}</span></div>
                      <Bar value={s.bps / 10_000} />
                    </div>
                  ))}
                </div>
              </>
            )}
          </Card>

          <Card title="Supply and liquidity">
            <KV rows={[
              ["Supply", <span className="num">{amount(coin.totalSupply, 18, 2)}</span>],
              burned > 0n && ["Burned so far", <span className="num">{amount(burned, 18, 2)}</span>],
              market.deepened > 0n && ["Added by Deepen LPs", <span className="num">{amount(market.deepened, market.quoteDecimals)} {market.quoteSymbol}</span>],
              ["Liquidity", <span>Held by the launchpad contract</span>],
            ]} />
            <p className="hint mt-s">
              It is not locked: the platform admin can remove a coin's launch liquidity. <Link className="acc" to="/how">Who controls what</Link>
              {(coin.modules & M.POOL_ONLY) !== 0 && (coin.poolOnly ? " This coin is pool only: it trades on this pool and nowhere else." : " Pool only was switched off for this coin.")}
            </p>
          </Card>

          <ModulePanels detail={d} account={account} />

          {account?.isCreator && (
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
          )}
        </div>
      </div>
    </main>
  );
}

import { PLUGINS } from "../config";
const pluginAddr = (name: string) => (PLUGINS as Record<string, string>)[name] ?? "";
const sameLower = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
