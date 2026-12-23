import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Chart } from "../components/Chart";
import { Big, Disc, Feed, Legend, NextTick } from "../components/bits";
import { FootLinks } from "../components/Shell";
import { TradePanel } from "../components/TradePanel";
import { EthLogo } from "../components/logos";
import { coins, eth, ethUsd, pct, usd } from "../format";
import { RULES, SUPPLY } from "../sim/engine";
import { ADDR, EXPLORER } from "../chain/coin";
import { FeePanel } from "../components/FeePanel";
import { useCoin } from "../coins";
import { short } from "../wallet";

/** The coin's contract address, copied whole at a press. */
function CopyCa({ address }: { address: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(address); }
    catch {
      // A browser that refuses the clipboard still lets a selected field be copied.
      const el = document.createElement("textarea");
      el.value = address; el.setAttribute("readonly", ""); el.style.position = "fixed"; el.style.opacity = "0";
      document.body.appendChild(el); el.select(); document.execCommand("copy"); el.remove();
    }
    setDone(true); setTimeout(() => setDone(false), 1600);
  };
  return (
    <button type="button" className={`copy-ca${done ? " done" : ""}`} onClick={() => void copy()} title={address} aria-label={`Copy the contract address ${address}`}>
      <span>CA</span><b>{short(address)}</b><i aria-live="polite">{done ? "Copied" : "Copy"}</i>
    </button>
  );
}

const SPANS = [{ label: "5s", secs: 5 }, { label: "15s", secs: 15 }, { label: "1m", secs: 60 }, { label: "5m", secs: 300 }, { label: "15m", secs: 900 }, { label: "1h", secs: 3600 }];

/** One coin, one screen: the reserve's figures, the chart, the trading panel, and the trades as they happen. */
export function Coin({ id: fixed }: { id?: string }) {
  const params = useParams();
  const id = fixed ?? params.id ?? "";
  const { coin, status } = useCoin(id);
  const [secs, setSecs] = useState(60);
  const [only, setOnly] = useState(false);
  if (!coin && status === "loading") return <section className="page narrow"><p className="empty">Reading the coin from Ink…</p></section>;
  if (!coin) return <section className="page narrow"><h1 className="page-h">{status === "failed" ? "Ink could not be reached" : "No such coin"}</h1><p className="lede"><Link to="/coins">See the coins</Link></p></section>;
  const { def, sim, version } = coin;
  const events = only ? sim.events.filter((e) => e.kind !== "buy" && e.kind !== "sell") : sim.events;

  return (
    <div className="screen">
      <header className="coin-h">
        <Link to="/coins" className="pill coin-pill" title="See all coins">
          <Disc def={def} size={22} /><b>${def.symbol}</b><span className="pill-name">{def.name}</span><span>{usd(sim.marketCapUsd)}</span>{def.official && <span className="tag official">official</span>}
        </Link>
        {def.live && (
          <p className="coin-links">
            <CopyCa address={def.address ?? ""} />
            <a href={`${EXPLORER}/token/${def.address}`} target="_blank" rel="noreferrer" title="The coin's contract on the Ink explorer">Explorer</a>
            <span>{def.symbol}/{def.pairTicker}</span>
            <span title={def.lpLocked ? "This coin's launch liquidity cannot be taken out of its pool by anyone" : "This coin's launch liquidity is held by the launchpad, and its admin can take it out"}>{def.lpLocked ? "liquidity locked" : "liquidity not locked"}</span>
            {def.x && <a href={def.x} target="_blank" rel="noreferrer nofollow">X</a>}
            {def.site && <a href={def.site} target="_blank" rel="noreferrer nofollow">Website</a>}
            {def.tg && <a href={def.tg} target="_blank" rel="noreferrer nofollow">Telegram</a>}
          </p>
        )}
        <div className="pill reserve-pill" title={`The coin is never more than ${pct(RULES.maxCoinShare, 0)} of the reserve`}>
          <span className="pill-label">Reserve</span>
          <span><EthLogo size={15} /><b>{eth(sim.reserveEth)}</b> ETH <small>{ethUsd(sim.reserveEth)}</small></span>
          <i aria-hidden="true" />
          <span><b>{coins(sim.reserveCoins)}</b> {def.symbol} <small>{ethUsd(sim.reserveCoinValue)}</small></span>
        </div>
      </header>

      <dl className="counters four">
        <div><dt>Trade fees</dt><dd><Big v={sim.tot.fees} digits={5} dim={3} unit="ETH" /></dd><p>{ethUsd(sim.tot.fees)} · {def.taxBps / 100}% a trade</p></div>
        <div><dt>Volume by the reserve</dt><dd><Big v={sim.tot.volReserve} digits={3} dim={3} unit="ETH" /></dd><p>{ethUsd(sim.tot.volReserve)}{sim.whole === false ? " · last 2 days" : ""}</p></div>
        <div className="k-burn"><dt>Burned</dt><dd><Big v={(sim.burned / SUPPLY) * 100} digits={4} dim={2} unit="%" /></dd><p>{Math.round(sim.burned).toLocaleString("en-US")} {def.symbol}</p></div>
        <div><dt>Total supply</dt><dd><Big v={sim.supplyLeft / 1e6} digits={3} dim={3} unit="M" /></dd><p>−{coins(sim.burned)} burned</p></div>
      </dl>

      <div className="stage">
        <div className="stage-chart">
          <div className="stage-bar">
            <div className="seg" role="group" aria-label="Candle size">
              {SPANS.map((s) => <button key={s.secs} className={s.secs === secs ? "on" : ""} onClick={() => setSecs(s.secs)}>{s.label}</button>)}
            </div>
            <NextTick sim={sim} />
          </div>
          <Chart sim={sim} version={version} secs={secs} />
        </div>

        <aside className="stage-side">
          <TradePanel def={def} sim={sim} version={version} />
          {!!ADDR.fees && def.creator?.toLowerCase() === ADDR.fees.toLowerCase() && <FeePanel def={def} version={version} />}

          <section className="trades">
            <div className="trades-h">
              <h2 className="label">Trades</h2>
              <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Reserve only</label>
            </div>
            <Feed events={events} limit={40} />
          </section>
        </aside>
      </div>

      <footer className="screen-foot">
        <Legend />
        <FootLinks />
      </footer>
    </div>
  );
}
