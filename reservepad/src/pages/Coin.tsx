import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Chart } from "../components/Chart";
import { Disc, Feed, KIND, Meter } from "../components/bits";
import { coins, eth, ethUsd, pct, signedPct, usd } from "../format";
import { RULES, SUPPLY, type Ev } from "../sim/engine";
import { trade, useCoin } from "../sim/store";

const SPANS = [{ label: "1m", secs: 60 }, { label: "5m", secs: 300 }, { label: "15m", secs: 900 }, { label: "1h", secs: 3600 }];
const SIZES = [0.1, 0.5, 1.5];

/** What one of the visitor's trades did, in a sentence a person can check against the feed. */
function recap(evs: Ev[], symbol: string) {
  const mine = evs[0], c = evs.find((e) => e.kind === "catch"), b = evs.find((e) => e.kind === "burn"), r = evs.find((e) => e.kind === "release");
  const parts = [`Your ${mine.kind === "sell" ? "sale" : "buy"} moved the price ${signedPct(mine.move)}.`];
  if (c) parts.push(`The reserve bought back ${eth(c.eth, 4)} ETH of it (${pct(c.eth / mine.eth, 0)}).`);
  if (b) parts.push(`${coins(b.coins)} ${symbol} were bought and burned.`);
  if (r) parts.push(`The reserve sold ${eth(r.eth, 4)} ETH worth into it.`);
  if (!c && !b && !r) parts.push(mine.kind === "sell"
    ? (Math.abs(mine.move) < RULES.catchTrigger ? `That is under ${pct(RULES.catchTrigger, 1)}, so the reserve did nothing.` : "The reserve had nothing to spend.")
    : (mine.move < RULES.releaseTrigger ? `That is under ${pct(RULES.releaseTrigger, 1)}, so the reserve did nothing.` : `The reserve is not above ${pct(RULES.releaseMinCoinShare, 0)} coin, so it kept its stock.`));
  return parts.join(" ");
}

export function Coin() {
  const { id = "" } = useParams();
  const coin = useCoin(id);
  const [secs, setSecs] = useState(300);
  const [only, setOnly] = useState(false);
  const [size, setSize] = useState(0.5);
  const [said, setSaid] = useState("");
  if (!coin) return <section className="page narrow"><h1 className="page-h">No such coin</h1><p className="lede"><Link to="/">Back to the coins</Link></p></section>;
  const { def, sim, version } = coin;
  const first = sim.ticks[0]?.p ?? sim.price;
  const events = only ? sim.events.filter((e) => e.kind !== "buy" && e.kind !== "sell") : sim.events;
  const go = (side: "buy" | "sell") => () => { const evs = trade(def.id, side, size); if (evs.length) setSaid(recap(evs, def.symbol)); };
  const split = { reserve: def.reserveBps / 100, creator: def.creatorBps / 100, platform: 100 - def.reserveBps / 100 - def.creatorBps / 100 };

  return (
    <section className="page coin">
      <header className="coin-h">
        <Disc def={def} size={52} />
        <div className="coin-id">
          <h1>{def.name} <span className="tag">sample</span></h1>
          <p>{def.symbol} · {def.about}</p>
        </div>
        <div className="coin-px">
          <b>{usd(sim.marketCapUsd)}</b>
          <span className={sim.price >= first ? "up" : "down"}>{signedPct(sim.price / first - 1, 0)} since launch</span>
        </div>
      </header>

      <dl className="stats">
        <div><dt>Reserve</dt><dd>{eth(sim.reserveTotal)} <small>ETH</small></dd><p>{ethUsd(sim.reserveTotal)}</p></div>
        <div className="k-catch"><dt>Caught</dt><dd>{eth(sim.tot.caught, 2)} <small>ETH</small></dd><p>{sim.tot.catches} sells met</p></div>
        <div className="k-burn"><dt>Burned</dt><dd>{pct(sim.burned / SUPPLY)}</dd><p>{coins(sim.burned)} {def.symbol}</p></div>
        <div className="k-release"><dt>Released</dt><dd>{eth(sim.tot.released, 2)} <small>ETH</small></dd><p>{sim.tot.releases} buys sold into</p></div>
      </dl>

      <div className="coin-grid">
        <div className="panel chart-panel">
          <div className="panel-h">
            <h2>Market cap</h2>
            <div className="seg" role="group" aria-label="Candle size">
              {SPANS.map((s) => <button key={s.secs} className={s.secs === secs ? "on" : ""} onClick={() => setSecs(s.secs)}>{s.label}</button>)}
            </div>
          </div>
          <Chart sim={sim} version={version} secs={secs} />
          <p className="key"><span><i className="sw sw-people" />People</span><span><i className="dot d-catch" />Largest catches</span><span><i className="dot d-release" />Largest releases</span></p>
        </div>

        <aside className="side">
          <div className="panel try">
            <h2>Try it</h2>
            <p className="hint">Trade against this coin with pretend ETH and see what its reserve does.</p>
            <div className="seg wide" role="group" aria-label="Trade size">
              {SIZES.map((s) => <button key={s} className={s === size ? "on" : ""} onClick={() => setSize(s)}>{s} ETH</button>)}
            </div>
            <div className="try-go">
              <button className="btn solid" onClick={go("sell")}>Sell</button>
              <button className="btn" onClick={go("buy")}>Buy</button>
            </div>
            <p className="said" aria-live="polite">{said || `A sale has to drop the price ${pct(RULES.catchTrigger, 1)} to be caught. On this pool ${eth(sim.poolEth * RULES.catchTrigger / 2, 3)} ETH is enough.`}</p>
          </div>

          <div className="panel">
            <h2>What the reserve holds</h2>
            <Meter sim={sim} />
            <dl className="facts">
              <div><dt>Waiting to burn</dt><dd>{eth(sim.burnBudget, 4)} ETH</dd></div>
              <div><dt>Fees paid so far</dt><dd>{eth(sim.tot.fees, 3)} ETH</dd></div>
              <div><dt>Trade fee</dt><dd>{def.taxBps / 100}%</dd></div>
              <div className="stack"><dt>Where the fee goes</dt><dd>{split.reserve}% reserve · {split.creator}% creator · {split.platform}% platform</dd></div>
            </dl>
          </div>
        </aside>
      </div>

      <div className="panel">
        <div className="panel-h">
          <h2>Trades</h2>
          <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Reserve only</label>
        </div>
        <Feed events={events} symbol={def.symbol} limit={30} now={Date.now() / 1000} />
        <p className="key small">{(["buy", "sell"] as const).map((k) => <span key={k} className={KIND[k].cls}><span className="chip">{KIND[k].label}</span></span>)} are people. The rest is the reserve.</p>
      </div>
    </section>
  );
}
