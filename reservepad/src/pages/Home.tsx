import { Link } from "react-router-dom";
import { Chart } from "../components/Chart";
import { Big, Disc, Feed, KIND, Legend } from "../components/bits";
import { CHAIN } from "../brand";
import { coins, eth, ethUsd, pct, usd } from "../format";
import { RULES, SUPPLY } from "../sim/engine";
import { useCoin, useCoins } from "../sim/store";

const FEATURED = "boat";

export function Home() {
  const all = useCoins();
  const f = useCoin(FEATURED)!;
  const moves = f.sim.events.filter((e) => e.kind !== "buy" && e.kind !== "sell");
  const sum = (pick: (s: (typeof all)[number]["sim"]) => number) => all.reduce((n, c) => n + pick(c.sim), 0);
  const held = sum((s) => s.reserveTotal), caught = sum((s) => s.tot.caught), burned = sum((s) => s.burned);
  return (
    <>
      <section className="hero">
        <p className="eyebrow">A launchpad on {CHAIN}</p>
        <h1>Every coin carries <em>its own reserve.</em></h1>
        <p className="lede">Part of every trade fee stays with the coin. When someone sells hard, the reserve buys some of it back and burns a share. When buyers return, it sells a little and refills.</p>
        <div className="cta">
          <Link className="btn solid" to={`/c/${FEATURED}`}>Dump on a coin and watch</Link>
          <Link className="btn" to="/how">How it works</Link>
        </div>
      </section>

      <dl className="counters">
        <div><dt>Reserves hold</dt><dd><Big v={held} digits={3} dim={1} unit="ETH" /></dd><p>{ethUsd(held)} across {all.length} sample coins</p></div>
        <div className="k-catch"><dt>Caught</dt><dd><Big v={caught} digits={3} dim={1} unit="ETH" /></dd><p>{sum((s) => s.tot.catches).toLocaleString("en-US")} sells met</p></div>
        <div className="k-burn"><dt>Burned</dt><dd><Big v={burned / 1e6} digits={3} dim={1} unit="M" /></dd><p>coins, in {sum((s) => s.tot.burns).toLocaleString("en-US")} burns</p></div>
      </dl>

      <section className="live">
        <div className="live-chart">
          <Link to={`/c/${FEATURED}`} className="live-h">
            <Disc def={f.def} size={28} /><b>{f.def.name}</b><span className="tag">sample</span><span className="live-cap">{usd(f.sim.marketCapUsd)}</span>
          </Link>
          <Chart sim={f.sim} version={f.version} secs={300} compact />
        </div>
        <div className="live-feed">
          <h2 className="label">Its reserve, lately</h2>
          <Feed events={moves} limit={9} />
        </div>
      </section>

      <section className="moves" aria-label="What the reserve does">
        <article className="k-catch">
          <h2><i aria-hidden="true">{KIND.catch.glyph}</i>Catch</h2>
          <p>A sale that drops the price by {pct(RULES.catchTrigger, 1)} or more is met at once: the reserve buys back up to {pct(RULES.catchShare, 0)} of what was sold.</p>
        </article>
        <article className="k-burn">
          <h2><i aria-hidden="true">{KIND.burn.glyph}</i>Burn</h2>
          <p>{pct(RULES.burnShare, 0)} of what the reserve earns is set aside. It rides on the next catch, and the coins it buys are destroyed.</p>
        </article>
        <article className="k-release">
          <h2><i aria-hidden="true">{KIND.release.glyph}</i>Release</h2>
          <p>When buyers lift the price by {pct(RULES.releaseTrigger, 1)} or more and the reserve is mostly coin, it sells up to {pct(RULES.releaseShare, 0)} of that buy and has ETH again.</p>
        </article>
      </section>

      <section className="block">
        <h2 className="label">Coins</h2>
        <div className="table-wrap">
          <table className="coins">
            <thead><tr><th>Coin</th><th>Market cap</th><th className="wide-only">Fee</th><th className="wide-only">Reserve</th><th className="wide-only">Caught</th><th>Burned</th></tr></thead>
            <tbody>
              {all.map(({ def, sim }) => (
                <tr key={def.id}>
                  <td><Link to={`/c/${def.id}`} className="coin-cell"><Disc def={def} size={32} /><span><b>{def.name}</b><small>{def.symbol}</small></span></Link></td>
                  <td>{usd(sim.marketCapUsd)}</td>
                  <td className="wide-only">{def.taxBps / 100}%</td>
                  <td className="wide-only">{eth(sim.reserveTotal)} <small>ETH</small></td>
                  <td className="wide-only">{eth(sim.tot.caught, 2)} <small>ETH</small></td>
                  <td className="k-burn">{pct(sim.burned / SUPPLY)} <small className="wide-only">{coins(sim.burned)}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Legend />
      </section>
    </>
  );
}
