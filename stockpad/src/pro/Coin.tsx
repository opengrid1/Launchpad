import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { CandleInterval } from "@launchpad/sdk";
import { ArrowLeft, ArrowSquareOut, SealCheck } from "@phosphor-icons/react";

import { Copy } from "../components/Copy";
import { COIN_LIQUIDITY_LOCKED, env, INK, isPinned } from "../lib/env";
import { cnum, dateShort, hype, num, pct, short, usd, wei } from "../lib/format";
import { useCandles, useEthUsd, useToken, useTrades, type Token } from "../lib/hooks";
import { Holders, Rewards, TradePanel, Trades } from "../pages/Token";
import { TvChart } from "../ink/TvChart";
import { Cover } from "./Cover";
import { PairDot, pairName } from "./Explore";
import { MECHS, MechChips, mechsOf } from "./mech";
import { CreatorPanel } from "./CreatorPanel";

const INTERVALS: CandleInterval[] = ["5m", "15m", "1h", "4h", "1d"];

/** A coin's page: its chart and trades on the left, the ticket and what the coin does on the right. */
export default function CoinPage() {
  const { address } = useParams();
  const { data: t, isLoading } = useToken(address);
  if (isLoading) return <main className="k-page k-coin"><div className="skeleton" style={{ height: 96, margin: "28px 0 20px", borderRadius: 16 }} /><div className="skeleton" style={{ height: 460, borderRadius: 16 }} /></main>;
  if (!t) return <main className="k-page k-coin"><div className="k-empty" style={{ marginTop: 40 }}>No coin at that address. <Link to="/" className="acc">Back to Explore</Link></div></main>;
  return <Coin t={t} />;
}

function Coin({ t }: { t: Token }) {
  const { data: ethUsd = 0 } = useEthUsd();
  const pair = t.pair;
  const unit = pair.isNative ? "ETH" : pair.symbol;
  const [interval, setInterval_] = useState<CandleInterval>("15m");
  const [view, setView] = useState<"mcap" | "price">("mcap");
  const [kind, setKind] = useState<"candles" | "line">("candles");
  const [tab, setTab] = useState<"trades" | "holders">("trades");
  const { data: candles } = useCandles(t.address, interval);
  const { data: tradeList } = useTrades(t.address);
  const [sheet, setSheet] = useState<"buy" | "sell" | null>(null);
  const chg = t.priceChange24hPct;
  const links = [t.metadata?.website && { l: "Website", u: t.metadata.website }, t.metadata?.twitter && { l: "X", u: t.metadata.twitter }, t.metadata?.telegram && { l: "Telegram", u: t.metadata.telegram }].filter(Boolean) as { l: string; u: string }[];
  const paid = t.rewards ? t.rewards.holders : 0n;
  const ticket = (initial?: "buy" | "sell") => <TradePanel token={t.address} symbol={t.symbol} priceWei={BigInt(t.priceWei || "0")} pair={pair} ethUsd={ethUsd} initial={initial} fees={t.fees} />;
  /** What each of the coin's mechanics has done so far, where there is a number for it. */
  const done: Record<string, string | undefined> = {
    holders: `${usd(wei(paid) * pair.usd, { compact: true })} paid so far`,
    burn: t.burn ? `${cnum(wei(t.burn.coins))} ${t.symbol} burned so far${t.burn.dead ? ` (${cnum(wei(t.burn.byFees ?? 0n))} by fees, ${cnum(wei(t.burn.dead))} sent to the dead address)` : ""}` : undefined,
    lp: t.lpAdded !== undefined ? `${hype(wei(t.lpAdded), 4)} ${unit} added so far` : undefined,
    creator: t.rewards ? `${hype(wei(t.rewards.creator), 4)} ${unit} earned so far` : undefined,
  };

  return (
    <main className="k-page k-coin">
      <Link to="/" className="k-back"><ArrowLeft weight="bold" />Explore</Link>
      <header className="k-chead">
        <Cover src={t.metadata?.logo} name={t.name} symbol={t.symbol} />
        <div className="k-chead-id">
          <h1>{t.name}{isPinned(t.address) && <SealCheck weight="fill" />}</h1>
          <div className="k-chead-sub">
            <span className="k-tick">${t.symbol}</span>
            <span className="k-pairtag">Paired with <PairDot t={t} /><b>{pairName(t)}</b></span>
            <Copy value={t.address} label={short(t.address)} />
          </div>
          <MechChips fees={t.fees} />
        </div>
        <div className="k-chead-px">
          <span>Market cap</span>
          <b>{usd(t.marketCapUsd, { compact: true })}</b>
          <em className={chg == null ? "new" : chg >= 0 ? "up" : "down"}>{chg == null ? "new" : `${pct(chg)} today`}</em>
        </div>
      </header>

      <div className="k-cgrid">
        <div className="k-cmain">
          <section className="k-panel k-chart">
            <div className="k-chart-bar">
              <div className="k-seg">{INTERVALS.map((i) => <button key={i} className={interval === i ? "on" : ""} onClick={() => setInterval_(i)}>{i}</button>)}</div>
              <div className="k-chart-r">
                <div className="k-seg"><button className={kind === "candles" ? "on" : ""} onClick={() => setKind("candles")}>Candles</button><button className={kind === "line" ? "on" : ""} onClick={() => setKind("line")}>Line</button></div>
                <div className="k-seg"><button className={view === "mcap" ? "on" : ""} onClick={() => setView("mcap")}>Mcap</button><button className={view === "price" ? "on" : ""} onClick={() => setView("price")}>Price</button></div>
              </div>
            </div>
            <TvChart candles={candles ?? []} pairUsd={pair.usd} mode={view} kind={kind} fitKey={`${t.address}-${interval}-${view}`} supply={Number(t.priceUsd) > 0 && Number(t.marketCapUsd) > 0 ? Number(t.marketCapUsd) / Number(t.priceUsd) : undefined} />
          </section>

          <dl className="k-facts">
            <div><dt>Price</dt><dd>{usd(t.priceUsd)}</dd></div>
            <div><dt>Volume 24h</dt><dd>{usd(wei(t.volume24hWei) * pair.usd, { compact: true })}</dd></div>
            <div><dt>Trades 24h</dt><dd>{num(t.txCount24h, 0)}</dd></div>
            <div><dt>Holders</dt><dd>{num(t.holderCount, 0)}</dd></div>
            <div><dt>In the pool</dt><dd>{t.reserves ? usd(wei(t.reserves.pair) * pair.usd, { compact: true }) : usd(wei(t.liquidityWei) * pair.usd, { compact: true })}</dd></div>
            {t.fees.holderPct === 0 && t.burn && t.burn.coins > 0n
              ? <div><dt>Burned</dt><dd>{cnum(wei(t.burn.coins))} · {(Number(wei(t.burn.coins)) / 1e7).toFixed(2)}%</dd></div>
              : INK ? <div><dt>Creator earned</dt><dd>{usd(wei(t.rewards?.creator ?? 0n) * pair.usd, { compact: true })}</dd></div> : <div><dt>Paid to holders</dt><dd>{usd(wei(paid) * pair.usd, { compact: true })}</dd></div>}
          </dl>

          <section className="k-panel k-lists">
            <div className="k-seg lg"><button className={tab === "trades" ? "on" : ""} onClick={() => setTab("trades")}>Trades</button><button className={tab === "holders" ? "on" : ""} onClick={() => setTab("holders")}>Holders</button></div>
            {tab === "trades" ? <Trades address={t.address} symbol={t.symbol} pair={pair} /> : <Holders address={t.address} creator={t.creator} />}
          </section>
        </div>

        <aside className="k-cside">
          <div className="k-panel k-ticket">{ticket()}</div>
          {INK ? (t.fees.creatorPct > 0 ? <CreatorPanel token={t.address} pair={pair} creator={t.creator} /> : null) : <Rewards token={t.address} pair={pair} fees={t.fees} />}
          {tradeList?.[0] && <div className="k-last"><span>Last trade</span><b className={tradeList[0].isBuy ? "up" : "down"}>{tradeList[0].isBuy ? "Buy" : "Sell"} {usd(wei(tradeList[0].nativeAmountWei) * pair.usd)}</b></div>}

          <section className="k-panel k-what">
            <h2>What this coin does</h2>
            <div className="k-what-fee"><b>{t.fees.taxPct}%</b><span>fee on every buy and sell, taken in {unit} inside the pool{t.fees.mods && t.fees.mods.hookTaxPct > 0 ? `: ${t.fees.mods.basePct}% base fee plus ${t.fees.mods.hookTaxPct}% hook tax` : ""}</span></div>
            {mechsOf(t.fees).map((k) => { const m = MECHS[k]; return (
              <div className="k-what-row" key={k} style={{ ["--c" as string]: m.color }}>
                <i><m.Icon weight="fill" /></i>
                <div><b>{m.title}</b><span>{m.detail(t.fees)}{k === "holders" ? `, sent in ${unit}` : ""}</span>{done[k] && <em>{done[k]}</em>}</div>
              </div>
            ); })}
            <div className="k-what-note">The platform keeps {t.fees.platformPct}% of the fee. All of this was fixed when the coin launched.</div>
          </section>

          <section className="k-panel k-about">
            <h2>About</h2>
            {t.metadata?.description && <p>{t.metadata.description}</p>}
            <dl>
              <div><dt>Supply</dt><dd>1B at launch{t.burn && t.burn.coins > 0n ? `, ${cnum(wei(t.burn.coins))} burned (${(Number(wei(t.burn.coins)) / 1e7).toFixed(2)}%)` : ""}</dd></div>
              <div><dt>Launched</dt><dd>{dateShort(t.createdAt)} by <a href={`${env.explorerUrl}/address/${t.creator}`} target="_blank" rel="noreferrer">{short(t.creator)}</a></dd></div>
              <div><dt>Liquidity</dt><dd>{COIN_LIQUIDITY_LOCKED ? "Locked in the pool for good" : "Held by the launchpad contract; the platform admin can remove it"}</dd></div>
            </dl>
            <div className="k-links-row">
              <a href={`${env.explorerUrl}/token/${t.address}`} target="_blank" rel="noreferrer">{env.explorerName}<ArrowSquareOut weight="bold" /></a>
              <a href={`https://dexscreener.com/${env.dexscreenerChain}/${t.poolId}`} target="_blank" rel="noreferrer">DexScreener<ArrowSquareOut weight="bold" /></a>
              {links.map((x) => <a key={x.l} href={x.u} target="_blank" rel="noreferrer">{x.l}<ArrowSquareOut weight="bold" /></a>)}
            </div>
          </section>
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
