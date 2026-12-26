import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FEES, LIVE } from "../config";
import { LabAreaChart, type Point } from "../components/lab/AreaChart";
import { LabArrow, LabCheck, LabChevron } from "../components/lab/icons";
import { LabFace } from "../components/lab/Spark";
import { AssetDot, CoinLogo, Empty, Skeleton } from "../components/ui";
import { chainNow } from "../lib/clock";
import { loadCoins, type Coin } from "../lib/coins";
import { ago, num, short, usd } from "../lib/format";
import { DAY_BLOCKS, loadActivity } from "../lib/history";
import { loadMeta } from "../lib/meta";
import { useLoad } from "../lib/query";

type Measure = "volume" | "trades" | "fees";
const MEASURES: { key: Measure; label: string }[] = [{ key: "volume", label: "Volume" }, { key: "trades", label: "Trades" }, { key: "fees", label: "Fees" }];
/** The stretches of time the page can show. All of them come from the one day of trades that is read. */
const SPANS = [{ key: "6h", hours: 6, slots: 12 }, { key: "12h", hours: 12, slots: 12 }, { key: "24h", hours: 24, slots: 24 }];
type Tab = "trading" | "new" | "creators";
const TABS: { key: Tab; label: string }[] = [{ key: "trading", label: "Trading" }, { key: "new", label: "New" }, { key: "creators", label: "Creators" }];
const sym = (s: string) => s.replace(/^WETH$/, "ETH");
const clock = (t: number, long?: boolean) => new Date(t * 1000).toLocaleString(undefined, long ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { hour: "numeric", minute: "2-digit" });

/** A share of a whole as a bar of parts with a line for each: a dot, a name, an amount and a percent. */
function Shares({ title, parts, value }: { title: string; parts: { name: string; asset?: string; v: number }[]; value: (v: number) => string }) {
  const total = parts.reduce((n, p) => n + p.v, 0);
  if (total <= 0) return null;
  return (
    <div className="ls-shares">
      <h4>{title}</h4>
      <div className="ls-bar" aria-hidden>{parts.map((p, i) => <i key={p.name} className={`c${p.name === "Other" ? "x" : i}`} style={{ flex: Math.max(p.v, total * 0.008) }} />)}</div>
      <ul>
        {parts.map((p, i) => (
          <li key={p.name}><i className={`c${p.name === "Other" ? "x" : i}`} />{p.asset && <AssetDot symbol={p.asset} />}<span>{p.name}</span><b>{value(p.v)}</b><em>{Math.round((p.v / total) * 100)}%</em></li>
        ))}
      </ul>
    </div>
  );
}

/** Launchlab in numbers: one measure over the last day across the page, then what traded, what is new and who launched. */
export function LabStats() {
  const nav = useNavigate();
  const { data, error } = useLoad(["coins"], () => loadCoins(0, 200), { every: 30_000 });
  const coins = data?.coins;
  const { data: act, error: actError } = useLoad(
    coins ? ["activity-timed", coins.length] : null,
    () => {
      const pools = new Map<string, { coin: `0x${string}`; quoteUsd: number; quoteDecimals: number }>();
      for (const c of coins!) for (const m of c.markets) pools.set(m.poolId.toLowerCase(), { coin: c.address, quoteUsd: m.quoteUsd, quoteDecimals: m.quoteDecimals });
      return loadActivity(pools, DAY_BLOCKS, true);
    },
    { every: 60_000 },
  );
  const [, setTick] = useState(0);
  useEffect(() => { if (coins) void Promise.all(coins.map((c) => loadMeta(c.metadataURI))).then(() => setTick((n) => n + 1)); }, [coins]);

  const [measure, setMeasure] = useState<Measure>("volume");
  const [span, setSpan] = useState("24h");
  const [mode, setMode] = useState<"line" | "bars">("line");
  const [tab, setTab] = useState<Tab>("trading");
  const [pair, setPair] = useState("");
  const [menu, setMenu] = useState(false);
  const pick = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const out = (e: PointerEvent) => { if (pick.current && !pick.current.contains(e.target as Node)) setMenu(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", key); };
  }, [menu]);

  const s = useMemo(() => {
    const all = coins ?? [];
    const sp = SPANS.find((x) => x.key === span) ?? SPANS[2];
    const now = chainNow(), from = now - sp.hours * 3600, width = (sp.hours * 3600) / sp.slots;
    const marks = (act?.marks ?? []).filter((m) => m.time >= from && m.time <= now + 60);
    const of = (m: { usd: number; feeUsd: number }) => (measure === "volume" ? m.usd : measure === "fees" ? m.feeUsd : 1);
    const points: Point[] = Array.from({ length: sp.slots }, (_, i) => ({ t: Math.round(from + (i + 1) * width), v: 0 }));
    for (const m of marks) points[Math.min(sp.slots - 1, Math.max(0, Math.floor((m.time - from) / width)))].v += of(m);
    const volume = marks.reduce((n, m) => n + m.usd, 0), fees = marks.reduce((n, m) => n + m.feeUsd, 0), trades = marks.length;
    // which pair a pool trades against, and each token's activity in the stretch
    const poolPair = new Map<string, string>();
    for (const c of all) for (const m of c.markets) poolPair.set(m.poolId.toLowerCase(), sym(m.quoteSymbol));
    const per = new Map<string, { usd: number; trades: number }>(), byPair = new Map<string, number>();
    for (const m of marks) {
      const p = poolPair.get(m.pool) ?? "Other";
      byPair.set(p, (byPair.get(p) ?? 0) + m.usd);
      if (pair && p !== pair) continue;
      const cur = per.get(m.coin) ?? { usd: 0, trades: 0 };
      cur.usd += m.usd; cur.trades++;
      per.set(m.coin, cur);
    }
    const top = all.map((c) => ({ c, ...(per.get(c.address.toLowerCase()) ?? { usd: 0, trades: 0 }) })).filter((r) => r.trades > 0).sort((a, b) => b.usd - a.usd).slice(0, 10);
    const launched = new Map<string, number>();
    for (const c of all) launched.set(sym(c.main.quoteSymbol), (launched.get(sym(c.main.quoteSymbol)) ?? 0) + 1);
    // the three largest named, the rest as one
    const parts = (m: Map<string, number>) => {
      const rows = [...m].sort((a, b) => b[1] - a[1]);
      const out = rows.slice(0, 3).map(([name, v]) => ({ name, asset: name === "Other" ? undefined : name, v }));
      const rest = rows.slice(3).reduce((n, [, v]) => n + v, 0);
      return rest > 0 ? [...out, { name: "Other", asset: undefined, v: rest }] : out;
    };
    const makers = new Map<string, { n: number; cap: number }>();
    for (const c of all) { const m = makers.get(c.creator) ?? { n: 0, cap: 0 }; m.n++; m.cap += c.fdvUsd; makers.set(c.creator, m); }
    return {
      sp, points, volume, fees, trades, top, pairs: [...byPair.keys()].filter((p) => p !== "Other").slice(0, 4),
      byPair: parts(byPair), launchedBy: parts(launched), mcap: all.reduce((n, c) => n + c.fdvUsd, 0),
      launches: all.filter((c) => c.createdAt >= from).length,
      newest: all.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 10),
      makers: [...makers].sort((a, b) => b[1].n - a[1].n || b[1].cap - a[1].cap).slice(0, 10),
    };
  }, [coins, act, span, measure, pair]);

  if (!LIVE) return <main className="page"><Empty title="No numbers yet">Stats start with the first launch.</Empty></main>;
  if (error && !coins) return <main className="page"><div className="lab-panel"><Empty title="Could not reach the chain">{error}</Empty></div></main>;
  const ready = !!coins && !!act;
  const show = (v: number, m: Measure = measure) => (m === "trades" ? num(v, 0) : usd(v));
  const total = measure === "volume" ? s.volume : measure === "fees" ? s.fees : s.trades;
  const figures: [string, string][] = [
    ...(MEASURES.filter((m) => m.key !== measure).map((m) => [m.label, ready ? show(m.key === "volume" ? s.volume : m.key === "fees" ? s.fees : s.trades, m.key) : "…"]) as [string, string][]),
    ["Launches", coins ? num(s.launches, 0) : "…"],
    ["Market cap", coins ? usd(s.mcap) : "…"],
  ];
  const open = (c: Coin) => nav(`/coin/${c.address}`);
  const token = (c: Coin) => (
    <span className="ls-token"><CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={36} /><span><b>{c.symbol}</b><em>{c.name}</em></span></span>
  );
  const pairOf = (c: Coin) => <span className="ls-pairof"><AssetDot symbol={c.main.quoteSymbol} />{sym(c.main.quoteSymbol)}</span>;

  return (
    <main className="page lab-stats2">
      <header className="ls-top">
        <h1>Stats</h1>
        <div className="ls-total">
          <div className="ls-measure" ref={pick}>
            <button type="button" aria-haspopup="listbox" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>{MEASURES.find((m) => m.key === measure)!.label}<LabChevron size={16} /></button>
            {menu && (
              <div role="listbox" aria-label="Measure">
                {MEASURES.map((m) => <button key={m.key} type="button" role="option" aria-selected={m.key === measure} className={m.key === measure ? "on" : ""} onClick={() => { setMeasure(m.key); setMenu(false); }}><span>{m.label}</span>{m.key === measure && <LabCheck size={15} />}</button>)}
              </div>
            )}
          </div>
          <strong>{ready ? show(total) : "…"}</strong>
          <small>Last {s.sp.hours} hours</small>
        </div>
      </header>

      <section className="ls-chart" aria-label={`${MEASURES.find((m) => m.key === measure)!.label} over the last ${s.sp.hours} hours`}>
        {actError && !act ? <Empty title="Could not read the trades">{actError}</Empty>
          : !ready ? <Skeleton height={300} />
            : <LabAreaChart points={s.points} mode={mode} format={(v) => show(v)} when={clock} height={300} whole={measure === "trades"} label={`${MEASURES.find((m) => m.key === measure)!.label} in each part of the last ${s.sp.hours} hours. Total ${show(total)}.`} />}
        <div className="ls-chart-bar">
          <div className="lt-pills" role="radiogroup" aria-label="Stretch of time">{SPANS.map((x) => <button key={x.key} role="radio" aria-checked={span === x.key} className={span === x.key ? "on" : ""} onClick={() => setSpan(x.key)}>{x.key}</button>)}</div>
          <span className="grow" />
          <div className="lt-pills" role="radiogroup" aria-label="Style">
            <button role="radio" aria-checked={mode === "line"} className={mode === "line" ? "on" : ""} onClick={() => setMode("line")}>Line</button>
            <button role="radio" aria-checked={mode === "bars"} className={mode === "bars" ? "on" : ""} onClick={() => setMode("bars")}>Bars</button>
          </div>
        </div>
      </section>

      <dl className="lt-figures ls-figures">{figures.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>

      <div className="lt-tabs ls-tabs" role="tablist">{TABS.map((t) => <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.label}</button>)}</div>

      {tab === "trading" && (
        <div className="lt-cols ls-cols">
          <section>
            <div className="ls-sub">
              <h3>Top tokens<small>{s.sp.key}</small></h3>
              {s.pairs.length > 1 && (
                <div className="lt-pills" role="radiogroup" aria-label="Pair">
                  <button role="radio" aria-checked={!pair} className={!pair ? "on" : ""} onClick={() => setPair("")}>All pairs</button>
                  {s.pairs.map((p) => <button key={p} role="radio" aria-checked={pair === p} className={pair === p ? "on" : ""} onClick={() => setPair(p)}>{p}</button>)}
                </div>
              )}
            </div>
            {!ready ? <Skeleton height={300} /> : s.top.length === 0 ? <Empty title="No trades in this stretch">Nothing traded in the last {s.sp.hours} hours{pair ? ` against ${pair}` : ""}.</Empty> : (
              <table className="ls-table">
                <thead><tr><th className="n">#</th><th>Token</th><th>Pair</th><th className="r hide-m">Trades</th><th className="r">Volume</th></tr></thead>
                <tbody>
                  {s.top.map((r, i) => (
                    <tr key={r.c.address} onClick={() => open(r.c)}>
                      <td className="n">{i + 1}</td>
                      <td><Link to={`/coin/${r.c.address}`} onClick={(e) => e.stopPropagation()}>{token(r.c)}</Link></td>
                      <td>{pairOf(r.c)}</td>
                      <td className="r hide-m">{num(r.trades, 0)}</td>
                      <td className="r"><b>{usd(r.usd)}</b><small className="show-m">{num(r.trades, 0)} trades</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <aside>
            <div className="ls-sub"><h3>Market<small>{s.sp.key}</small></h3></div>
            <dl className="lt-facts">
              <div><dt>Trades</dt><dd>{ready ? num(s.trades, 0) : "…"}</dd></div>
              <div><dt>Average trade</dt><dd>{ready ? (s.trades > 0 ? usd(s.volume / s.trades) : "—") : "…"}</dd></div>
              <div><dt>Fees to creators</dt><dd>{ready ? usd(s.fees * (FEES.creatorPct / 100)) : "…"}</dd></div>
            </dl>
            <Shares title="Volume by pair" parts={s.byPair} value={usd} />
            <Shares title="Launches by pair" parts={s.launchedBy} value={(v) => num(v, 0)} />
          </aside>
        </div>
      )}

      {tab === "new" && (
        !coins ? <Skeleton height={300} /> : s.newest.length === 0 ? <Empty title="Nothing launched yet" /> : (
          <table className="ls-table wide">
            <thead><tr><th className="n">#</th><th>Token</th><th>Pair</th><th className="r hide-m">Launched</th><th className="r">Market cap</th></tr></thead>
            <tbody>
              {s.newest.map((c, i) => (
                <tr key={c.address} onClick={() => open(c)}>
                  <td className="n">{i + 1}</td>
                  <td><Link to={`/coin/${c.address}`} onClick={(e) => e.stopPropagation()}>{token(c)}</Link></td>
                  <td>{pairOf(c)}</td>
                  <td className="r hide-m">{ago(c.createdAt, chainNow())} ago</td>
                  <td className="r"><b>{usd(c.fdvUsd)}</b><small className="show-m">{ago(c.createdAt, chainNow())} ago</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}

      {tab === "creators" && (
        !coins ? <Skeleton height={300} /> : s.makers.length === 0 ? <Empty title="Nobody has launched yet" /> : (
          <table className="ls-table wide still">
            <thead><tr><th className="n">#</th><th>Creator</th><th className="r">Tokens</th><th className="r">Market cap</th></tr></thead>
            <tbody>
              {s.makers.map(([a, m], i) => (
                <tr key={a}>
                  <td className="n">{i + 1}</td>
                  <td><span className="ls-token"><LabFace address={a} size={36} /><span><b>{short(a)}</b><em>{m.n === 1 ? "1 token" : `${m.n} tokens`}</em></span></span></td>
                  <td className="r">{num(m.n, 0)}</td>
                  <td className="r"><b>{usd(m.cap)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}

      <p className="ls-end">
        <span>Read from the chain{act ? `, ${clock(chainNow(), true)}` : ""}. The page reads one day of trades.</span>
        <Link to="/flywheel">Buyback and burn<LabArrow size={15} /></Link>
      </p>
    </main>
  );
}
