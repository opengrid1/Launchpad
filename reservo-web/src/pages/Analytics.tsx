import { say } from "../lib/skin";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { LIVE } from "../config";
import { ModuleIcon, moduleColor } from "../components/icons";
import { openModule } from "../components/ModuleSheet";
import { CoinLogo, Empty } from "../components/ui";
import { loadCoins } from "../lib/coins";
import { num, usd } from "../lib/format";
import { DAY_BLOCKS, loadActivity, type Mark } from "../lib/history";
import { has, MODULES } from "../lib/modules";
import { useLoad, useNow } from "../lib/query";

const DAY = 86_400;
const SIZES = [300, 600, 900, 1_800, 3_600]; // seconds one column may cover

const span = (seconds: number) => {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m}m` : m % 60 === 0 ? `${m / 60}h` : `${Math.floor(m / 60)}h ${m % 60}m`;
};

/** An axis label: whole dollars under a thousand. */
const axis = (v: number) => (v >= 1_000 ? usd(v) : `$${Math.round(v)}`);

type Bucket = { from: number; usd: number; trades: number };

/** Up to a day of trades in equal columns. A launchpad younger than a day gets narrower columns, not an empty chart. */
function bucketed(marks: Mark[], now: number): { buckets: Bucket[]; size: number; young: boolean } {
  const first = marks.length ? Math.min(...marks.map((m) => m.time)) : now - DAY;
  const window = Math.min(DAY, Math.max(3_600, now - first));
  const size = SIZES.find((s) => window / s <= 24) ?? 3_600;
  const count = Math.max(12, Math.ceil(window / size));
  const end = Math.ceil(now / size) * size;
  const buckets: Bucket[] = Array.from({ length: count }, (_, i) => ({ from: end - (count - i) * size, usd: 0, trades: 0 }));
  for (const m of marks) {
    const i = Math.floor((m.time - buckets[0].from) / size);
    if (i >= 0 && i < count) { buckets[i].usd += m.usd; buckets[i].trades++; }
  }
  return { buckets, size, young: now - first < DAY - size };
}

/** Volume over time: one column per stretch of time, with the figures of the column under the pointer. */
function Pulse({ buckets, size, now }: { buckets: Bucket[]; size: number; now: number }) {
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(0, ...buckets.map((b) => b.usd));
  const max = top || 1;
  const b = at === null ? null : buckets[at];
  const back = (t: number) => (now - t < 90 ? "now" : `${span(now - t)} ago`);
  return (
    <div className="pulse" onPointerLeave={() => setAt(null)}>
      <div className="pulse-read" aria-live="polite">
        {b ? <><b>{usd(b.usd)}</b><span>{b.trades} {b.trades === 1 ? "trade" : "trades"} · {back(b.from)} to {back(Math.min(now, b.from + size))}</span></> : <span>{top > 0 ? `Each column is ${span(size)}. Point at one to read it.` : "No trades in this window yet."}</span>}
      </div>
      <div className="pulse-plot">
        {top > 0 && <><i className="pulse-top"><em>{axis(max)}</em></i><i className="pulse-mid"><em>{axis(max / 2)}</em></i></>}
        <div className={`pulse-cols${at === null ? "" : " picking"}`} role="img" aria-label={`Volume in columns of ${span(size)}; the largest is ${usd(max)}.`}>
          {buckets.map((x, i) => (
            <button key={x.from} type="button" className={i === at ? "on" : ""} aria-label={`${back(x.from)}: ${usd(x.usd)}, ${x.trades} trades`}
              onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)}>
              <i className={x.usd > 0 ? "" : "none"} style={{ height: x.usd > 0 ? `max(3px, ${(x.usd / max) * 100}%)` : undefined }} />
            </button>
          ))}
        </div>
      </div>
      <div className="pulse-x"><span>{back(buckets[0].from)}</span><span>{back(buckets[Math.floor(buckets.length / 2)].from)}</span><span>now</span></div>
    </div>
  );
}

/** The launchpad in numbers: trading over the last day, the coins behind it, and the hooks coins run. */
export function Analytics() {
  const now = useNow(30_000);
  const { data, error } = useLoad(LIVE ? ["coins"] : null, () => loadCoins(0, 200), { every: 30_000 });
  const coins = data?.coins;
  const { data: act } = useLoad(
    coins ? ["activity-timed", coins.length] : null,
    () => {
      const pools = new Map<string, { coin: `0x${string}`; quoteUsd: number; quoteDecimals: number }>();
      for (const c of coins!) for (const m of c.markets) pools.set(m.poolId.toLowerCase(), { coin: c.address, quoteUsd: m.quoteUsd, quoteDecimals: m.quoteDecimals });
      return loadActivity(pools, DAY_BLOCKS, true);
    },
    { every: 60_000 },
  );

  const day = useMemo(() => (act?.marks ?? []).filter((m) => m.time >= now - DAY && m.time <= now + 60), [act, now]);
  const t = useMemo(() => {
    const per = new Map<string, { usd: number; trades: number }>();
    let vol = 0, buys = 0, buyN = 0, fees = 0;
    for (const m of day) {
      vol += m.usd; fees += m.feeUsd;
      if (m.isBuy) { buys += m.usd; buyN++; }
      const cur = per.get(m.coin) ?? { usd: 0, trades: 0 };
      cur.usd += m.usd; cur.trades++; per.set(m.coin, cur);
    }
    const list = coins ?? [];
    return {
      per, vol, fees, buys, buyN, sells: vol - buys, sellN: day.length - buyN, trades: day.length, active: per.size,
      mcap: list.reduce((s, c) => s + c.fdvUsd, 0),
      liquidity: list.reduce((s, c) => s + c.markets.reduce((x, m) => x + (Number(m.quoteReserve) / 10 ** m.quoteDecimals) * m.quoteUsd, 0), 0),
      withModules: list.filter((c) => c.modules !== 0).length,
    };
  }, [day, coins]);
  const chart = useMemo(() => bucketed(day, now), [day, now]);
  const uses = useMemo(() => MODULES.map((m) => ({ m, n: (coins ?? []).filter((c) => has(c.modules, m.bit)).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n), [coins]);
  const top = useMemo(() => (coins ?? []).map((c) => ({ c, v: t.per.get(c.address.toLowerCase())?.usd ?? 0, n: t.per.get(c.address.toLowerCase())?.trades ?? 0, change: act?.byCoin.get(c.address.toLowerCase())?.change ?? null }))
    .sort((a, b) => b.v - a.v || b.c.fdvUsd - a.c.fdvUsd).slice(0, 10), [coins, act, t]);
  const maxVol = top[0]?.v || 1;
  const buyShare = t.vol > 0 ? (t.buys / t.vol) * 100 : 50;
  const total = coins?.length ?? 0;

  return (
    <main className="page an">
      <h1 className="title">{say("Analytics", "Stats")}</h1>
      {!LIVE ? <Empty title="Not live yet">Numbers start with the first launch.</Empty> : error && !coins ? <Empty title="Could not reach the chain">{error}</Empty> : (
        <>
          <section className="an-hero">
            <div className="an-lead">
              <span className="an-k">Volume · {chart.young ? `since the first trade` : "last 24 hours"}</span>
              <b className="an-big">{act ? usd(t.vol) : "…"}</b>
              <dl className="an-facts">
                <div><dt>Trades</dt><dd>{act ? num(t.trades, 0) : "…"}</dd></div>
                <div><dt>Coins traded</dt><dd>{act ? `${t.active} of ${total}` : "…"}</dd></div>
                <div><dt>Fees paid</dt><dd>{act ? usd(t.fees) : "…"}</dd></div>
              </dl>
              <div className="an-sides">
                <div className="an-split" role="img" aria-label={`Buys ${usd(t.buys)}, sells ${usd(t.sells)}`}>
                  <i className="buy" style={{ width: `${buyShare}%` }} /><i className="sell" />
                </div>
                <div className="an-split-k">
                  <span><i className="buy" />Buys <b>{act ? usd(t.buys) : "…"}</b> <em>{act ? t.buyN : ""}</em></span>
                  <span><i className="sell" />Sells <b>{act ? usd(t.sells) : "…"}</b> <em>{act ? t.sellN : ""}</em></span>
                </div>
              </div>
            </div>
            {act ? <Pulse buckets={chart.buckets} size={chart.size} now={now} /> : <div className="pulse wait" />}
          </section>

          <dl className="an-strip">
            <div><dt>Coins launched</dt><dd>{coins ? num(data!.total, 0) : "…"}</dd><small>{coins ? `${t.withModules} with hooks` : ""}</small></div>
            <div><dt>Market cap</dt><dd>{coins ? usd(t.mcap) : "…"}</dd><small>all coins</small></div>
            <div><dt>Liquidity</dt><dd>{coins ? usd(t.liquidity) : "…"}</dd><small>in the pools</small></div>
            <div><dt>Average trade</dt><dd>{act ? usd(t.trades ? t.vol / t.trades : 0) : "…"}</dd><small>last 24 hours</small></div>
          </dl>

          <div className="an-two">
            <section className="an-card">
              <header><h3>Most traded</h3><span>volume, last 24 hours</span></header>
              <div className="an-board">
                <div className="an-row head"><span>#</span><span>Coin</span><span /><span className="r">Volume</span><span className="r hide-m">Trades</span><span className="r">24h</span><span className="r hide-m">Market cap</span></div>
                {top.map(({ c, v, n, change }, i) => (
                  <Link key={c.address} to={`/coin/${c.address}`} className="an-row">
                    <span className="no">{i + 1}</span>
                    <span className="who"><CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={30} /><span><b>{c.name}</b><em>${c.symbol}</em></span></span>
                    <span className="bar"><i style={{ width: v > 0 ? `max(3px, ${(v / maxVol) * 100}%)` : 0 }} /></span>
                    <span className="r num">{act ? usd(v) : "…"}</span>
                    <span className="r num dim hide-m">{act ? n : "…"}</span>
                    <span className={`r num ${change === null ? "dim" : change >= 0 ? "up" : "down"}`}>{change === null ? "—" : `${change >= 0 ? "+" : ""}${(change * 100).toFixed(1)}%`}</span>
                    <span className="r num dim hide-m">{usd(c.fdvUsd)}</span>
                  </Link>
                ))}
              </div>
            </section>

            <section className="an-card">
              <header><h3>Hooks in use</h3><span>{coins ? `${uses.length} of ${MODULES.length} hooks` : ""}</span></header>
              <div className="an-hooks">
                {uses.map(({ m, n }) => (
                  <button key={m.key} type="button" onClick={() => openModule(m.key)} style={{ ["--mc" as string]: moduleColor(m.bit) }} title={`${m.name}: ${n} of ${total} coins`}>
                    <span className="ico"><ModuleIcon bit={m.bit} size={18} /></span>
                    <span className="nm">{m.name}</span>
                    <b>{n}</b>
                    <span className="share"><i style={{ width: `${total ? (n / total) * 100 : 0}%` }} /></span>
                  </button>
                ))}
              </div>
              {coins && uses.length === 0 && <p className="muted small">No coin uses a hook yet.</p>}
              {coins && uses.length > 0 && <p className="an-note">The number is how many coins run the hook. The line is its share of all {total} coins.</p>}
            </section>
          </div>
        </>
      )}
    </main>
  );
}
