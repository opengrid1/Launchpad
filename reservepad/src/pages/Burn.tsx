import { memo, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Big } from "../components/bits";
import { ago, coins, eth, ethUsd } from "../format";
import { useLiveCoins } from "../coins";
import { SUPPLY } from "../sim/engine";

const DAY = 86400;

/** One square a minute for the last 24 hours, an hour to a row. The brighter the square, the more was burned in that minute. */
const Heat = memo(function Heat({ cells }: { cells: number[] }) {
  const max = Math.max(...cells, 1e-9);
  return (
    <div className="heat" role="img" aria-label="ETH spent on burns in each minute of the last 24 hours">
      {cells.map((v, i) => <i key={i} style={v > 0 ? { background: "var(--burn)", opacity: 0.25 + 0.75 * Math.sqrt(v / max) } : undefined} />)}
    </div>
  );
});

export function Burn() {
  const { coins: all } = useLiveCoins();
  // The page recounts every five seconds, not on every trade.
  const [beat, setBeat] = useState(0);
  useEffect(() => { const id = setInterval(() => setBeat((n) => n + 1), 5000); return () => clearInterval(id); }, []);
  const view = useMemo(() => {
    const now = Date.now() / 1000, cells = new Array<number>(1440).fill(0);
    const burns = all.flatMap(({ def, sim }) => sim.events.filter((e) => e.kind === "burn").map((e) => ({ ...e, symbol: def.symbol, coin: def.id })));
    let hour = 0, day = 0;
    for (const b of burns) {
      const back = now - b.t;
      if (back < 3600) hour += b.eth;
      if (back < DAY) { day += b.eth; cells[1439 - Math.min(1439, Math.floor(back / 60))] += b.eth; }
    }
    burns.sort((a, b) => b.t - a.t);
    return { now, cells, hour, day, last: burns[0], latest: burns.slice(0, 14) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beat, all.length]);
  const total = all.reduce((n, c) => n + c.sim.tot.burnSpent, 0), count = all.reduce((n, c) => n + c.sim.tot.burns, 0);

  return (
    <section className="page">
      <header>
        <h1 className="label">Burned by the reserves</h1>
        <p className="burn-n k-burn"><Big v={total} digits={4} dim={2} unit="ETH" /></p>
        <p className="burn-sub">{ethUsd(total)} spent buying coins that were destroyed, in {count.toLocaleString("en-US")} burns across {all.length} {all.length === 1 ? "coin" : "coins"} on Ink, over the last two days</p>
      </header>

      <dl className="counters">
        <div><dt>Last burn</dt><dd><Big v={view.last ? view.last.eth : 0} digits={4} dim={2} unit="ETH" /></dd><p>{view.last ? `${ago(view.last.t, view.now)} ago · ${coins(view.last.coins)} ${view.last.symbol}` : "none yet"}</p></div>
        <div><dt>Last hour</dt><dd><Big v={view.hour} digits={4} dim={2} unit="ETH" /></dd><p>{ethUsd(view.hour)}</p></div>
        <div><dt>Last 24 hours</dt><dd><Big v={view.day} digits={4} dim={2} unit="ETH" /></dd><p>{ethUsd(view.day)}</p></div>
        <div><dt>Pace</dt><dd><Big v={view.day / 24} digits={4} dim={2} unit="ETH" /></dd><p>an hour, over the last day</p></div>
      </dl>

      <h2 className="label">Out of supply for good, since each coin's launch</h2>
      <p className="burn-note">Read from the chain now: coins destroyed (taken out of the total supply by a reserve, a buyback or a holder) and coins at the dead address, which nobody can move. Each coin starts with {SUPPLY.toLocaleString("en-US")}.</p>
      <ul className="burn-coins">
        {[...all].sort((x, y) => y.sim.burned - x.sim.burned).map(({ def, sim }) => (
          <li key={def.id}>
            <Link to={`/c/${def.id}`}><b>${def.symbol}</b></Link>
            <span className="k-burn">{((sim.burned / SUPPLY) * 100).toFixed(4)}%</span>
            <span>{Math.round(sim.burned).toLocaleString("en-US")} {def.symbol}</span>
            <small>{Math.round(sim.destroyed).toLocaleString("en-US")} destroyed{sim.dead > 0 ? ` · ${Math.round(sim.dead).toLocaleString("en-US")} at the dead address` : ""}</small>
          </li>
        ))}
      </ul>

      <div className="burn-grid">
        <section>
          <h2 className="label">Every minute</h2>
          <p className="burn-note">One square a minute, the last 24 hours, newest at the end. The brighter the square, the more was burned.</p>
          <Heat cells={view.cells} />
        </section>
        <section>
          <h2 className="label">Latest burns</h2>
          {view.latest.length === 0 && <p className="empty">No burns yet.</p>}
          <ol className="feed burns">
            {view.latest.map((b) => (
              <li key={`${b.coin}:${b.id}`} className="k-burn in">
                <time>{new Date(b.t * 1000).toLocaleTimeString("en-GB", { hour12: false })}</time>
                <span className="feed-kind"><i aria-hidden="true">◆</i><Link to={`/c/${b.coin}`}>{coins(b.coins)} {b.symbol}</Link></span>
                <span className="feed-amt">{eth(b.eth, 4)} ETH</span>
                <span className="feed-cap">{ethUsd(b.eth)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </section>
  );
}
