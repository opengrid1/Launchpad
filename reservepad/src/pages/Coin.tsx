import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Chart } from "../components/Chart";
import { Big, Disc, Feed, Legend, NextTick } from "../components/bits";
import { FootLinks } from "../components/Shell";
import { EthLogo } from "../components/logos";
import { coins, eth, ethUsd, pct, signedPct, usd } from "../format";
import { RULES, SUPPLY, type Ev } from "../sim/engine";
import { trade, useCoin } from "../sim/store";

const SPANS = [{ label: "5s", secs: 5 }, { label: "15s", secs: 15 }, { label: "1m", secs: 60 }, { label: "5m", secs: 300 }, { label: "15m", secs: 900 }, { label: "1h", secs: 3600 }];
const SIZES = [0.1, 0.5, 1.5];

/** What one of the visitor's trades did, in a sentence a person can check against the feed. */
function recap(evs: Ev[], symbol: string) {
  const mine = evs.find((e) => e.by === "You");
  if (!mine) return "";
  const after = evs.filter((e) => e.id > mine.id);
  const c = after.find((e) => e.kind === "catch"), b = after.find((e) => e.kind === "burn"), r = after.find((e) => e.kind === "release");
  const parts = [`Your ${mine.kind === "sell" ? "sale" : "buy"} moved the price ${signedPct(mine.move)}.`];
  if (c) parts.push(`The reserve bought back ${eth(c.eth, 4)} ETH of it (${pct(c.eth / mine.eth, 0)}).`);
  if (b) parts.push(`${coins(b.coins)} ${symbol} were bought and burned.`);
  if (r) parts.push(`The reserve sold ${eth(r.eth, 4)} ETH worth into it.`);
  if (!c && !b && !r) parts.push(mine.kind === "sell" ? "The reserve did not catch it." : "The reserve kept its stock.");
  return parts.join(" ");
}

/** One coin, one screen: the reserve's figures, the chart, and the trades as they happen. */
export function Coin({ id: fixed }: { id?: string }) {
  const params = useParams();
  const id = fixed ?? params.id ?? "";
  const coin = useCoin(id);
  const [secs, setSecs] = useState(60);
  const [only, setOnly] = useState(false);
  const [size, setSize] = useState(0.5);
  const [said, setSaid] = useState("");
  if (!coin) return <section className="page narrow"><h1 className="page-h">No such coin</h1><p className="lede"><Link to="/coins">See the coins</Link></p></section>;
  const { def, sim, version } = coin;
  const events = only ? sim.events.filter((e) => e.kind !== "buy" && e.kind !== "sell") : sim.events;
  const go = (side: "buy" | "sell") => () => { const evs = trade(def.id, side, size); if (evs.length) setSaid(recap(evs, def.symbol)); };

  return (
    <div className="screen">
      <header className="coin-h">
        <Link to="/coins" className="pill coin-pill" title="See all coins">
          <Disc def={def} size={22} /><b>${def.symbol}</b><span className="pill-name">{def.name}</span><span>{usd(sim.marketCapUsd)}</span><span className="tag">sample</span>
        </Link>
        <div className="pill reserve-pill" title={`The coin is never more than ${pct(RULES.maxCoinShare, 0)} of the reserve`}>
          <span className="pill-label">Reserve</span>
          <span><EthLogo size={15} /><b>{eth(sim.reserveEth)}</b> ETH <small>{ethUsd(sim.reserveEth)}</small></span>
          <i aria-hidden="true" />
          <span><b>{coins(sim.reserveCoins)}</b> {def.symbol} <small>{ethUsd(sim.reserveCoinValue)}</small></span>
        </div>
      </header>

      <dl className="counters four">
        <div><dt>Trade fees</dt><dd><Big v={sim.tot.fees} digits={5} dim={3} unit="ETH" /></dd><p>{ethUsd(sim.tot.fees)} · {def.taxBps / 100}% a trade</p></div>
        <div><dt>Volume by the reserve</dt><dd><Big v={sim.tot.volReserve} digits={3} dim={3} unit="ETH" /></dd><p>{ethUsd(sim.tot.volReserve)}</p></div>
        <div className="k-burn"><dt>Burned</dt><dd><Big v={(sim.burned / SUPPLY) * 100} digits={4} dim={2} unit="%" /></dd><p>{Math.round(sim.burned).toLocaleString("en-US")} {def.symbol}</p></div>
        <div><dt>Total supply</dt><dd><Big v={sim.supplyLeft / 1e6} digits={3} dim={3} unit="M" /></dd><p>−{coins(sim.burned)} burned</p></div>
      </dl>

      <div className="stage">
        <div className="stage-chart">
          <div className="seg" role="group" aria-label="Candle size">
            {SPANS.map((s) => <button key={s.secs} className={s.secs === secs ? "on" : ""} onClick={() => setSecs(s.secs)}>{s.label}</button>)}
          </div>
          <Chart sim={sim} version={version} secs={secs} />
        </div>

        <aside className="stage-side">
          <NextTick sim={sim} />

          <section className="try">
            <h2 className="label">Try it with pretend ETH</h2>
            <div className="try-row">
              <div className="seg wide" role="group" aria-label="Trade size in ETH">
                {SIZES.map((s) => <button key={s} className={s === size ? "on" : ""} onClick={() => setSize(s)}>{s}</button>)}
              </div>
              <button className="btn solid" onClick={go("sell")}>Sell</button>
              <button className="btn" onClick={go("buy")}>Buy</button>
            </div>
            {said && <p className="said" aria-live="polite">{said}</p>}
          </section>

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
