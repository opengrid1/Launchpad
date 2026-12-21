import { useState } from "react";
import { Link } from "react-router-dom";
import { Big, Disc, Legend } from "../components/bits";
import { coins, eth, ethUsd, pct, usd } from "../format";
import { SUPPLY } from "../sim/engine";
import { useCoins } from "../sim/store";

const SORTS = {
  volume: { label: "Most volume by the reserve", cmp: (a: Row, b: Row) => b.sim.tot.volReserve - a.sim.tot.volReserve },
  newest: { label: "Newest", cmp: (a: Row, b: Row) => a.def.hours - b.def.hours },
  cap: { label: "Market cap", cmp: (a: Row, b: Row) => b.sim.marketCapUsd - a.sim.marketCapUsd },
  fees: { label: "Most fees", cmp: (a: Row, b: Row) => b.sim.tot.fees - a.sim.tot.fees },
};
type Row = ReturnType<typeof useCoins>[number];

export function Coins() {
  const all = useCoins();
  const sum = (pick: (s: (typeof all)[number]["sim"]) => number) => all.reduce((n, c) => n + pick(c.sim), 0);
  const held = sum((s) => s.reserveTotal), byReserve = sum((s) => s.tot.volReserve), burned = sum((s) => s.burned);
  const [by, setBy] = useState<keyof typeof SORTS>("volume");
  const rows = [...all].sort(SORTS[by].cmp);
  return (
    <section className="page">
      <h1 className="label">Sample coins, trading against a simulated crowd right now</h1>
      <dl className="counters">
        <div><dt>Reserves hold</dt><dd><Big v={held} digits={3} dim={1} unit="ETH" /></dd><p>{ethUsd(held)} across {all.length} coins</p></div>
        <div><dt>Volume by the reserves</dt><dd><Big v={byReserve} digits={3} dim={1} unit="ETH" /></dd><p>{ethUsd(byReserve)} of {ethUsd(byReserve + sum((s) => s.tot.volPeople))} in all</p></div>
        <div className="k-burn"><dt>Burned</dt><dd><Big v={burned / 1e6} digits={3} dim={1} unit="M" /></dd><p>coins, in {sum((s) => s.tot.burns).toLocaleString("en-US")} burns</p></div>
      </dl>
      <div className="seg sorts" role="group" aria-label="Sort by">
        {(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((k) => <button key={k} className={k === by ? "on" : ""} onClick={() => setBy(k)}>{SORTS[k].label}</button>)}
      </div>
      <div className="table-wrap">
        <table className="coins">
          <thead><tr><th>Coin</th><th>Market cap</th><th className="wide-only">Fees</th><th className="wide-only">Reserve</th><th className="wide-only">By the reserve</th><th>Burned</th></tr></thead>
          <tbody>
            {rows.map(({ def, sim }) => (
              <tr key={def.id}>
                <td><Link to={`/c/${def.id}`} className="coin-cell"><Disc def={def} size={32} /><span><b>{def.name}</b><small>{def.symbol}</small></span></Link></td>
                <td>{usd(sim.marketCapUsd)}</td>
                <td className="wide-only">{eth(sim.tot.fees)} <small>ETH</small></td>
                <td className="wide-only">{eth(sim.reserveTotal)} <small>ETH</small></td>
                <td className="wide-only">{eth(sim.tot.volReserve, 2)} <small>ETH</small></td>
                <td className="k-burn">{pct(sim.burned / SUPPLY)} <small className="wide-only">{coins(sim.burned)}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Legend />
    </section>
  );
}
