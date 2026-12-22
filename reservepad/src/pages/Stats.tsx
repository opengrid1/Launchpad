import { Big } from "../components/bits";
import { BRAND } from "../brand";
import { ethUsd, pct } from "../format";
import { RULES } from "../sim/engine";
import { useLiveCoins } from "../coins";

export function Stats() {
  const { coins: all, status } = useLiveCoins();
  const sum = (pick: (s: (typeof all)[number]["sim"]) => number) => all.reduce((n, c) => n + pick(c.sim), 0);
  const people = sum((s) => s.tot.volPeople), reserve = sum((s) => s.tot.volReserve), fees = sum((s) => s.tot.fees);
  const own = sum((s) => s.tot.ticks + s.tot.catches + s.tot.burns + s.tot.releases), trades = sum((s) => s.tot.trades);
  return (
    <section className="page">
      <header>
        <h1 className="label">Launchpad stats</h1>
        <p className="lede">Every coin launched on {BRAND} has its own reserve, paid by its own trade fees. These are the figures of the coins on Ink, added up{status === "loading" ? " (reading Ink…)" : ""}. Volumes and trade counts go back two days at most for each coin; fees go back to its launch.</p>
      </header>
      <dl className="counters stats">
        <div><dt>Coins launched</dt><dd><Big v={all.length} digits={0} dim={0} /></dd><p>on Ink</p></div>
        <div><dt>Their total volume</dt><dd><Big v={people + reserve} digits={3} dim={1} unit="ETH" /></dd><p>{ethUsd(people + reserve)} · {pct(people + reserve > 0 ? reserve / (people + reserve) : 0, 0)} of it by the reserves</p></div>
        <div><dt>Trades on them</dt><dd><Big v={trades + own} digits={0} dim={0} /></dd><p>{trades.toLocaleString("en-US")} by people · {own.toLocaleString("en-US")} by the reserves</p></div>
        <div><dt>Trade fees they generated</dt><dd><Big v={fees} digits={4} dim={2} unit="ETH" /></dd><p>{ethUsd(fees)}</p></div>
        <div className="k-catch"><dt>Went to the coins' reserves</dt><dd><Big v={sum((s) => s.tot.toReserve)} digits={4} dim={2} unit="ETH" /></dd><p>{pct(RULES.split.reserve, 0)} of the fees</p></div>
        <div><dt>The platform's share</dt><dd><Big v={sum((s) => s.tot.platform)} digits={4} dim={2} unit="ETH" /></dd><p>{pct(RULES.split.platform, 0)} of the fees · creators {pct(RULES.split.creator, 0)}</p></div>
      </dl>
    </section>
  );
}
