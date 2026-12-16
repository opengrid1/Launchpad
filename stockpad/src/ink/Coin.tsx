import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { CandleInterval } from "@launchpad/sdk";

import { Art } from "../components/Art";
import { Copy } from "../components/Copy";
import { env, isPinned } from "../lib/env";
import { cnum, dateShort, hype, num, pct, short, usd, wei } from "../lib/format";
import { useCandles, useEthUsd, useToken, useTrades, type Token } from "../lib/hooks";
import { Holders, Rewards, TradePanel, Trades } from "../pages/Token";
import { Check, pairLabel } from "./Markets";
import { TvChart } from "./TvChart";

const INTERVALS: CandleInterval[] = ["5m", "15m", "1h", "4h", "1d"];

/** Inkreum's coin page: the chart leads, the facts sit in one strip under it, trades and holders side by side. */
export default function CoinPage() {
  const { address } = useParams();
  const { data: t, isLoading } = useToken(address);
  if (isLoading) return <main className="ix-page"><div className="skeleton" style={{ height: 72, marginBottom: 20 }} /><div className="skeleton" style={{ height: 420 }} /></main>;
  if (!t) return <main className="ix-page"><div className="ix-empty">No coin at that address. <Link to="/" className="acc">Back to markets</Link></div></main>;
  return <Coin t={t} />;
}

function Coin({ t }: { t: Token }) {
  const { data: ethUsd = 0 } = useEthUsd();
  const pair = t.pair;
  const [interval, setInterval_] = useState<CandleInterval>("15m");
  const [view, setView] = useState<"mcap" | "price">("mcap");
  const [kind, setKind] = useState<"candles" | "line">("candles");
  const { data: candles } = useCandles(t.address, interval);
  const { data: tradeList } = useTrades(t.address);
  const [sheet, setSheet] = useState<"buy" | "sell" | null>(null);
  const chg = t.priceChange24hPct;
  const links = [t.metadata?.website && { l: "Website", u: t.metadata.website }, t.metadata?.twitter && { l: "X", u: t.metadata.twitter }, t.metadata?.telegram && { l: "Telegram", u: t.metadata.telegram }].filter(Boolean) as { l: string; u: string }[];
  // What holders have been paid; the platform's share is not part of it.
  const paid = t.rewards ? t.rewards.holders : 0n;
  const ticket = (initial?: "buy" | "sell") => <TradePanel token={t.address} symbol={t.symbol} priceWei={BigInt(t.priceWei || "0")} pair={pair} ethUsd={ethUsd} initial={initial} fees={t.fees} />;

  return (
    <main className="ix-page ix-coinpage">
      <nav className="ix-crumb"><Link to="/">Markets</Link><span>/</span><b>{t.symbol}</b></nav>

      <header className="ix-chead">
        <Art src={t.metadata?.logo} name={t.name} className="ix-chead-art" />
        <div className="ix-chead-id">
          <h1>{t.name}{isPinned(t.address) && <Check />}</h1>
          <div className="ix-chead-sub"><span>{t.symbol}</span><span className={"ix-pair" + (pair.isNative ? "" : " stock")}>{pairLabel(t)} pair</span><Copy value={t.address} label={short(t.address)} /></div>
        </div>
        <div className="ix-chead-px">
          <b>{usd(t.marketCapUsd, { compact: true })}</b>
          <span className={chg == null ? "ix-dim" : chg >= 0 ? "up" : "down"}>{chg == null ? "new" : pct(chg)}</span>
        </div>
      </header>

      <div className="ix-cgrid">
        <div className="ix-cmain">
          <section className="ix-chart">
            <div className="ix-chart-bar">
              <div className="ix-seg">{INTERVALS.map((i) => <button key={i} className={interval === i ? "on" : ""} onClick={() => setInterval_(i)}>{i}</button>)}</div>
              <div className="ix-chart-r">
                <div className="ix-seg"><button className={kind === "candles" ? "on" : ""} onClick={() => setKind("candles")}>Candles</button><button className={kind === "line" ? "on" : ""} onClick={() => setKind("line")}>Line</button></div>
                <div className="ix-seg"><button className={view === "mcap" ? "on" : ""} onClick={() => setView("mcap")}>Mcap</button><button className={view === "price" ? "on" : ""} onClick={() => setView("price")}>Price</button></div>
              </div>
            </div>
            <TvChart candles={candles ?? []} pairUsd={pair.usd} mode={view} kind={kind} fitKey={`${t.address}-${interval}-${view}`} />
          </section>

          <dl className="ix-facts">
            <div><dt>Price</dt><dd>{usd(t.priceUsd)}</dd></div>
            <div><dt>Volume 24h</dt><dd>{usd(wei(t.volume24hWei) * pair.usd, { compact: true })}</dd></div>
            <div><dt>Trades 24h</dt><dd>{num(t.txCount24h, 0)}</dd></div>
            <div><dt>Holders</dt><dd>{num(t.holderCount, 0)}</dd></div>
            <div><dt>In the pool</dt><dd>{t.reserves ? usd(wei(t.reserves.pair) * pair.usd, { compact: true }) : usd(wei(t.liquidityWei) * pair.usd, { compact: true })}</dd></div>
            <div><dt>Paid to holders</dt><dd>{usd(wei(paid) * pair.usd, { compact: true })}</dd></div>
          </dl>

          <div className="ix-two">
            <section><h2>Trades</h2><Trades address={t.address} symbol={t.symbol} pair={pair} /></section>
            <section><h2>Holders</h2><Holders address={t.address} creator={t.creator} /></section>
          </div>

          <section className="ix-about">
            <h2>About</h2>
            {t.metadata?.description && <p>{t.metadata.description}</p>}
            <dl className="ix-kv">
              <div><dt>Trade fee</dt><dd>{t.fees.taxPct}%</dd></div>
              {t.fees.holderPct > 0 && <div><dt>To holders</dt><dd>{t.fees.holderPct}% of the fee, sent automatically in {pair.isNative ? "ETH" : pair.symbol}</dd></div>}
              {t.fees.creatorPct > 0 && <div><dt>To the creator</dt><dd>{t.fees.creatorPct}% of the fee</dd></div>}
              {t.fees.burnPct > 0 && <div><dt>Buyback and burn</dt><dd>{t.fees.burnPct}% of the fee{t.burn && t.burn.coins > 0n ? ` · ${cnum(wei(t.burn.coins))} ${t.symbol} burned so far` : ""}</dd></div>}
              {t.fees.lpPct > 0 && <div><dt>Deeper liquidity</dt><dd>{t.fees.lpPct}% of the fee{t.lpAdded && t.lpAdded > 0n ? ` · ${hype(wei(t.lpAdded), 4)} ${pair.isNative ? "ETH" : pair.symbol} added so far` : ""}</dd></div>}
              <div><dt>To the platform</dt><dd>{t.fees.platformPct}% of the fee</dd></div>
              {t.fees.antiMev && <div><dt>Anti-MEV</dt><dd>On: a wallet cannot buy and sell in the same block</dd></div>}
              {t.fees.maxTxPct > 0 && <div><dt>Largest swap</dt><dd>{t.fees.maxTxPct}% of supply per trade</dd></div>}
              <div><dt>Liquidity</dt><dd>Held by the launchpad contract. The platform admin can remove it.</dd></div>
              <div><dt>Supply</dt><dd>1B fixed{t.reserves ? ` · ${cnum(wei(t.reserves.token))} in the pool` : ""}</dd></div>
              <div><dt>Launched</dt><dd>{dateShort(t.createdAt)} by <a className="acc" href={`${env.explorerUrl}/address/${t.creator}`} target="_blank" rel="noreferrer">{short(t.creator)}</a></dd></div>
              {!pair.isNative && <div><dt>Pair</dt><dd><Copy value={pair.address} label={pair.symbol} /></dd></div>}
              <div><dt>Links</dt><dd className="ix-links"><a href={`${env.explorerUrl}/token/${t.address}`} target="_blank" rel="noreferrer">{env.explorerName}</a><a href={`https://dexscreener.com/${env.dexscreenerChain}/${t.poolId}`} target="_blank" rel="noreferrer">DexScreener</a>{links.map((l) => <a key={l.l} href={l.u} target="_blank" rel="noreferrer">{l.l}</a>)}</dd></div>
            </dl>
          </section>
        </div>

        <aside className="ix-cside">
          <div className="ix-ticket">{ticket()}</div>
          <Rewards token={t.address} pair={pair} fees={t.fees} />
          {tradeList?.[0] && <div className="ix-last"><span>Last trade</span><b className={tradeList[0].isBuy ? "up" : "down"}>{tradeList[0].isBuy ? "Buy" : "Sell"} {usd(wei(tradeList[0].nativeAmountWei) * pair.usd)}</b><em>{hype(wei(tradeList[0].nativeAmountWei), 4)} {pair.symbol}</em></div>}
        </aside>
      </div>

      <div className="mobilebar">
        <button className="big up" onClick={() => setSheet("buy")}>Buy</button>
        <button className="big down" onClick={() => setSheet("sell")}>Sell</button>
      </div>
      {sheet && (<><div className="scrim" onClick={() => setSheet(null)} /><div className="sheet"><div className="grab" />{ticket(sheet)}</div></>)}
    </main>
  );
}
