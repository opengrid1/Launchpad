import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Disc } from "../components/bits";
import { eth, pct, usd } from "../format";
import { useLiveCoins, useSampleCoins, type Shown } from "../coins";
import { candles, SUPPLY, type CoinView } from "../sim/engine";

type Row = Shown;
const SORTS = {
  volume: { label: "Most volume by the reserve", cmp: (a: Row, b: Row) => b.sim.tot.volReserve - a.sim.tot.volReserve },
  newest: { label: "Newest", cmp: (a: Row, b: Row) => a.def.hours - b.def.hours },
  cap: { label: "Market cap", cmp: (a: Row, b: Row) => b.sim.marketCapUsd - a.sim.marketCapUsd },
  fees: { label: "Most fees", cmp: (a: Row, b: Row) => b.sim.tot.fees - a.sim.tot.fees },
};

const BARS = 64, W = 320, H = 92;

/** A coin's whole life in 64 candles, with no axes: white up, grey down, as on its own chart. */
function Spark({ sim, beat }: { sim: CoinView; beat: number }) {
  const bars = useMemo(() => {
    const first = sim.ticks[0]?.t ?? 0, last = sim.ticks[sim.ticks.length - 1]?.t ?? 1;
    const all = candles(sim.ticks, Math.max(1, (last - first) / BARS), (p) => p);
    const lo = Math.min(...all.map((c) => c.low)), hi = Math.max(...all.map((c) => c.high)), span = hi - lo || 1;
    const y = (v: number) => 4 + (1 - (v - lo) / span) * (H - 8), step = W / Math.max(all.length, 1);
    return all.map((c, i) => ({ x: i * step + step * 0.18, w: step * 0.64, top: y(Math.max(c.open, c.close)), h: Math.max(1.2, Math.abs(y(c.open) - y(c.close))), up: c.close >= c.open }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim, beat]);
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {bars.map((b, i) => <rect key={i} x={b.x} y={b.top} width={b.w} height={b.h} className={b.up ? "up" : "dn"} />)}
    </svg>
  );
}

function Cards({ rows, beat, now }: { rows: Row[]; beat: number; now: number }) {
  return (
    <div className="cards">
      {rows.map(({ def, sim }) => {
        const level = sim.pace(now).level;
        return (
          <Link key={def.id} to={`/c/${def.id}`} className="card">
            <div className="card-h">
              <Disc def={def} size={44} />
              <span className="card-id"><b>{def.name}</b><small>${def.symbol}</small></span>
              <span className="card-cap"><b>{usd(sim.marketCapUsd)}</b><small>market cap</small></span>
            </div>
            <Spark sim={sim} beat={beat} />
            <p className="card-state">{level === "calm" || level === "idle" ? "Reserve resting" : "\u00a0"}</p>
            <dl className="card-facts">
              <div><dt>Volume by the reserve</dt><dd>{eth(sim.tot.volReserve, 2)} ETH</dd></div>
              <div><dt>Trade fees</dt><dd>{eth(sim.tot.fees, 3)} ETH</dd></div>
              <div className="k-burn"><dt>Burned</dt><dd>{pct(sim.burned / SUPPLY)}</dd></div>
            </dl>
          </Link>
        );
      })}
    </div>
  );
}

export function Coins() {
  const live = useLiveCoins(), samples = useSampleCoins();
  const [by, setBy] = useState<keyof typeof SORTS>("volume");
  const [q, setQ] = useState("");
  // The cards' charts and order are redrawn every two seconds, not on every trade.
  const [beat, setBeat] = useState(0);
  useEffect(() => { const id = setInterval(() => setBeat((n) => n + 1), 2000); return () => clearInterval(id); }, []);
  const pick = (all: Row[]) => { const s = q.trim().toLowerCase(); return all.filter(({ def }) => !s || `${def.name} ${def.symbol} ${def.address ?? ""}`.toLowerCase().includes(s)).sort(SORTS[by].cmp); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => pick(live.coins), [q, by, beat, live.coins.length]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const demo = useMemo(() => pick(samples), [q, by, beat]);
  const now = Date.now() / 1000;

  return (
    <section className="page">
      <h1 className="page-h">Coins</h1>
      <div className="coins-bar">
        <span className="coins-n">{live.status === "loading" ? "Reading Ink…" : `${live.coins.length} ${live.coins.length === 1 ? "coin" : "coins"} on Ink`}</span>
        <input className="coins-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, ticker or address" aria-label="Search the coins" />
        <select className="coins-sort" value={by} onChange={(e) => setBy(e.target.value as keyof typeof SORTS)} aria-label="Sort the coins">
          {(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((k) => <option key={k} value={k}>{SORTS[k].label}</option>)}
        </select>
      </div>

      {live.status === "failed" ? <p className="empty">Ink could not be reached. The coins will appear when it answers.</p>
        : live.status === "ready" && live.coins.length === 0 ? <p className="empty">No coin has been launched yet. <Link to="/launch">Launch the first one.</Link></p>
        : rows.length === 0 && live.status === "ready" ? <p className="empty">No coin on Ink matches "{q}".</p>
        : <Cards rows={rows} beat={beat} now={now} />}

      {demo.length > 0 && (
        <>
          <h2 className="label samples-h">Samples</h2>
          <p className="samples-say">These coins are not on Ink. A simulation in your browser runs them by the same rules, so you can watch a reserve at work and try it with pretend ETH.</p>
          <Cards rows={demo} beat={beat} now={now} />
        </>
      )}
    </section>
  );
}
