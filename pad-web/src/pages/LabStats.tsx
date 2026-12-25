import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DEMO, FEES, LIVE, chain } from "../config";
import { LabArrow, LabFlame } from "../components/lab/icons";
import { LabFace } from "../components/lab/Spark";
import { CoinLogo, Empty } from "../components/ui";
import { chainNow } from "../lib/clock";
import { loadCoins, type Coin } from "../lib/coins";
import { ago, num, short, usd } from "../lib/format";
import { loadVolumes, type CoinActivity } from "../lib/history";
import { loadMeta } from "../lib/meta";
import { useLoad } from "../lib/query";

/** One ranked list: a coin, a bar for its share of the largest value, and the value itself. */
function Ranked({ title, lead, rows, max, onOpen }: { title: string; lead: string; rows: { c: Coin; value: number; text: string; sub: string }[]; max: number; onOpen: (c: Coin) => void }) {
  return (
    <section className="lab-panel lab-rank">
      <header><h2>{title}</h2><p>{lead}</p></header>
      {rows.length === 0 ? <Empty title="Nothing yet" /> : (
        <ol>
          {rows.map(({ c, value, text, sub }, i) => (
            <li key={c.address} onClick={() => onOpen(c)}>
              <span className="n">{i + 1}</span>
              <CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={34} />
              <div className="who"><b>{c.name}</b><small>{sub}</small></div>
              <div className="bar" aria-hidden><i style={{ width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%` }} /></div>
              <strong>{text}</strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Launchlab in numbers: what traded in the last day, what is largest, what is newest, who launched most. */
export function LabStats() {
  const nav = useNavigate();
  const { data, error } = useLoad(["coins"], () => loadCoins(0, 200), { every: 30_000 });
  const coins = data?.coins;
  const { data: act } = useLoad(
    coins ? ["activity", coins.length] : null,
    () => {
      const pools = new Map<string, { coin: `0x${string}`; quoteUsd: number; quoteDecimals: number }>();
      for (const c of coins!) for (const m of c.markets) pools.set(m.poolId.toLowerCase(), { coin: c.address, quoteUsd: m.quoteUsd, quoteDecimals: m.quoteDecimals });
      return loadVolumes(pools);
    },
    { every: 60_000 },
  );
  const [, setTick] = useState(0);
  useEffect(() => { if (coins) void Promise.all(coins.map((c) => loadMeta(c.metadataURI))).then(() => setTick((n) => n + 1)); }, [coins]);
  const of = (c: Coin): CoinActivity | undefined => act?.get(c.address.toLowerCase());

  const s = useMemo(() => {
    const all = coins ?? [];
    let vol = 0, trades = 0, fees = 0;
    for (const c of all) { const a = of(c); if (!a) continue; vol += a.usd; trades += a.trades; fees += a.usd * (100 + c.main.hookTaxBps) / 10_000; }
    const byVol = all.slice().sort((a, b) => (of(b)?.usd ?? 0) - (of(a)?.usd ?? 0)).slice(0, 8);
    const byCap = all.slice().sort((a, b) => b.fdvUsd - a.fdvUsd).slice(0, 8);
    const newest = all.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);
    const makers = new Map<string, { n: number; cap: number }>();
    for (const c of all) { const m = makers.get(c.creator) ?? { n: 0, cap: 0 }; m.n++; m.cap += c.fdvUsd; makers.set(c.creator, m); }
    const day = chainNow() - 86_400;
    return { vol, trades, fees, mcap: all.reduce((x, c) => x + c.fdvUsd, 0), byVol, byCap, newest, today: all.filter((c) => c.createdAt >= day).length, makers: [...makers].sort((a, b) => b[1].n - a[1].n || b[1].cap - a[1].cap).slice(0, 5) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coins, act]);

  if (!LIVE) return <main className="page"><Empty title="No numbers yet">Stats start with the first launch.</Empty></main>;
  if (error && !coins) return <main className="page"><div className="lab-panel"><Empty title="Could not reach the chain">{error}</Empty></div></main>;
  const wait = (v: string) => (coins && act ? v : "…");
  const tiles: [string, string, string][] = [
    ["Volume 24h", wait(usd(s.vol)), "bought and sold"],
    ["Trades 24h", wait(num(s.trades, 0)), "buys and sells"],
    ["Fees 24h", wait(usd(s.fees)), `${FEES.creatorPct}% of the trade fee to creators`],
    ["Tokens", coins ? num(coins.length, 0) : "…", coins ? `${s.today} in the last day` : ""],
    ["Market cap", coins ? usd(s.mcap) : "…", "all tokens together"],
  ];

  return (
    <main className="page lab-stats">
      <header className="lab-stats-head">
        <p className="lab-eyebrow"><i />{DEMO ? "Ink" : chain.name} · last 24 hours</p>
        <h1>Stats</h1>
        <p>What traded, what is largest, and what is new on Launchlab.</p>
      </header>

      <dl className="lab-tiles">
        {tiles.map(([k, v, note]) => <div key={k}><dt>{k}</dt><dd>{v}</dd><small>{note}</small></div>)}
      </dl>

      <div className="lab-stats-cols">
        <Ranked
          title="Most traded" lead="Volume in the last 24 hours" onOpen={(c) => nav(`/coin/${c.address}`)}
          max={of(s.byVol[0] ?? ({} as Coin))?.usd ?? 0}
          rows={act ? s.byVol.map((c) => ({ c, value: of(c)?.usd ?? 0, text: usd(of(c)?.usd ?? 0), sub: `${num(of(c)?.trades ?? 0, 0)} trades` })) : []}
        />
        <Ranked
          title="Largest" lead="Market cap right now" onOpen={(c) => nav(`/coin/${c.address}`)}
          max={s.byCap[0]?.fdvUsd ?? 0}
          rows={s.byCap.map((c) => ({ c, value: c.fdvUsd, text: usd(c.fdvUsd), sub: `$${c.symbol}` }))}
        />
      </div>

      <div className="lab-stats-cols">
        <section className="lab-panel lab-rank">
          <header><h2>Newest</h2><p>The latest launches</p></header>
          <ol className="plain">
            {s.newest.map((c) => (
              <li key={c.address} onClick={() => nav(`/coin/${c.address}`)}>
                <CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={34} />
                <div className="who"><b>{c.name}</b><small>${c.symbol}</small></div>
                <span className="when">{ago(c.createdAt, chainNow())} ago</span>
                <strong>{usd(c.fdvUsd)}</strong>
              </li>
            ))}
          </ol>
        </section>
        <section className="lab-panel lab-rank">
          <header><h2>Creators</h2><p>Wallets with the most launches</p></header>
          <ol className="plain">
            {s.makers.map(([a, m]) => (
              <li key={a} className="still">
                <LabFace address={a} size={34} />
                <div className="who"><b className="mono">{short(a)}</b><small>{m.n} {m.n === 1 ? "token" : "tokens"}</small></div>
                <span className="when">market cap</span>
                <strong>{usd(m.cap)}</strong>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <Link to="/flywheel" className="lab-burnlink">
        <span><LabFlame size={22} /></span>
        <div><b>Buyback and burn</b><p>The platform's {FEES.platformPct}% of the trade fee buys the platform token and burns it. See every burn.</p></div>
        <LabArrow size={20} />
      </Link>
    </main>
  );
}
