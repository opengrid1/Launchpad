import { Link } from "react-router-dom";
import { Chart } from "../components/Chart";
import { Disc, Feed } from "../components/bits";
import { CHAIN } from "../brand";
import { coins, eth, pct, usd } from "../format";
import { RULES, SUPPLY } from "../sim/engine";
import { useCoin, useCoins } from "../sim/store";

const FEATURED = "boat";

export function Home() {
  const all = useCoins();
  const f = useCoin(FEATURED)!;
  const moves = f.sim.events.filter((e) => e.kind !== "buy" && e.kind !== "sell");
  const now = Date.now() / 1000;
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">A launchpad on {CHAIN}</p>
          <h1>Every coin carries <em>its own</em> reserve.</h1>
          <p className="lede">Part of every trade fee stays with the coin. When someone sells hard, the reserve buys some of it back and burns a share. When buyers return, it sells a little and refills.</p>
          <div className="cta">
            <Link className="btn solid" to={`/c/${FEATURED}`}>Dump on a coin and watch</Link>
            <Link className="btn" to="/how">How it works</Link>
          </div>
        </div>
        <Link className="hero-live" to={`/c/${FEATURED}`} aria-label={`Open ${f.def.name}`}>
          <div className="hero-live-h">
            <Disc def={f.def} size={30} />
            <b>{f.def.name}</b><span className="tag">sample</span>
            <span className="hero-cap">{usd(f.sim.marketCapUsd)}</span>
          </div>
          <Chart sim={f.sim} version={f.version} secs={300} compact />
          <div className="hero-live-f">
            <span><i className="dot d-catch" />{f.sim.tot.catches} catches</span>
            <span><i className="dot d-burn" />{pct(f.sim.burned / SUPPLY)} burned</span>
            <span><i className="dot d-release" />{f.sim.tot.releases} releases</span>
          </div>
        </Link>
      </section>

      <section className="moves" aria-label="What the reserve does">
        <article className="move k-catch">
          <h2>Catch</h2>
          <p>A sale that drops the price by {pct(RULES.catchTrigger, 1)} or more is met at once: the reserve buys back up to {pct(RULES.catchShare, 0)} of what was sold.</p>
        </article>
        <article className="move k-burn">
          <h2>Burn</h2>
          <p>{pct(RULES.burnShare, 0)} of what the reserve earns is set aside. It rides on the next catch, and the coins it buys are destroyed.</p>
        </article>
        <article className="move k-release">
          <h2>Release</h2>
          <p>When buyers lift the price by {pct(RULES.releaseTrigger, 1)} or more and the reserve is mostly coin, it sells up to {pct(RULES.releaseShare, 0)} of that buy and has ETH again.</p>
        </article>
      </section>

      <section className="block">
        <header className="block-h"><h2>Coins</h2><p>Six sample coins, trading against a simulated crowd right now.</p></header>
        <div className="table-wrap">
          <table className="coins">
            <thead><tr><th>Coin</th><th>Market cap</th><th className="wide-only">Fee</th><th className="wide-only">Reserve</th><th className="wide-only">Caught</th><th>Burned</th></tr></thead>
            <tbody>
              {all.map(({ def, sim }) => (
                <tr key={def.id}>
                  <td><Link to={`/c/${def.id}`} className="coin-cell"><Disc def={def} /><span><b>{def.name}</b><small>{def.symbol}</small></span></Link></td>
                  <td>{usd(sim.marketCapUsd)}</td>
                  <td className="wide-only">{def.taxBps / 100}%</td>
                  <td className="wide-only">{eth(sim.reserveTotal)} <small>ETH</small></td>
                  <td className="wide-only">{eth(sim.tot.caught, 2)} <small>ETH</small></td>
                  <td>{pct(sim.burned / SUPPLY)} <small className="wide-only">{coins(sim.burned)}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="block">
        <header className="block-h"><h2>The reserve at work</h2><p>The latest moves on {f.def.name}. People's trades are left out.</p></header>
        <Feed events={moves} symbol={f.def.symbol} limit={8} now={now} />
      </section>
    </>
  );
}
