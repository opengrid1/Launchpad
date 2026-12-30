import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { A, DEMO, FEES, FLOOR, LIVE, LP, ZERO, dep, explorer, NATIVE } from "../config";
import { loadBurns, loadBuybacks, loadFly } from "../components/admin/data";
import { LabAreaChart, type Point } from "../components/lab/AreaChart";
import { LabArrow, LabArrowOut, LabCheck, LabChevron } from "../components/lab/icons";
import { LabFace } from "../components/lab/Spark";
import { AssetDot, CoinLogo, Empty, Skeleton } from "../components/ui";
import { chainNow } from "../lib/clock";
import { loadCoins, type Coin } from "../lib/coins";
import { ago, amount, isAddress, num, sameAddr, short, units, usd } from "../lib/format";
import { DAY_BLOCKS, loadActivity, type Mark } from "../lib/history";
import { loadMeta } from "../lib/meta";
import { pairInfo, pairName } from "../lib/pairs";
import { useLoad } from "../lib/query";
import { PATHS } from "../lib/paths";

type Measure = "volume" | "traders" | "launches" | "fees" | "revenue" | "stockVolume" | "stockLaunches" | "buybacks" | "burned" | "creators" | "trades";
const MEASURES = [
  { key: "volume", label: "Volume", money: true }, { key: "traders", label: "Traders", money: false }, { key: "launches", label: "Launches", money: false },
  { key: "fees", label: "Fees", money: true }, { key: "revenue", label: "Revenue", money: true },
  { key: "stockVolume", label: "Stock volume", money: true }, { key: "stockLaunches", label: "Stock launches", money: false },
  { key: "buybacks", label: "Buybacks", money: true }, { key: "burned", label: "Burned", money: false },
  { key: "creators", label: "Creator fees", money: true }, { key: "trades", label: "Trades", money: false },
// the floor backend has no buyback contract: nothing to measure there
].filter((m) => !FLOOR || (m.key !== "buybacks" && m.key !== "burned")) as { key: Measure; label: string; money: boolean }[];
const isStock = (symbol: string) => pairInfo(symbol).kind === "stock";
/** The group a pair asset counts under in the shares by pair. Each group keeps its own colour. */
const GROUPS = [{ name: NATIVE, tone: "c0" }, { name: "Stablecoins", tone: "c1" }, { name: "Stocks", tone: "c2" }, { name: "Other", tone: "cx" }];
const groupOf = (symbol: string) => { const k = pairInfo(symbol).kind; return k === "native" ? NATIVE : k === "stable" ? "Stablecoins" : k === "stock" ? "Stocks" : "Other"; };
/** The stretches of time the page can show: how many days of trades to read, and how they are cut up. */
const SPANS = [
  { key: "24h", days: 1, slots: 24, each: 3600 }, { key: "7d", days: 7, slots: 7, each: 86_400 },
  { key: "30d", days: 30, slots: 30, each: 86_400 }, { key: "All", days: 0, slots: 0, each: 86_400 },
] as const;
type Tab = "trading" | "stocks" | "fees" | "buybacks" | "all";
// the floor backend has no buyback contract: no buybacks tab
const TABS: { key: Tab; label: string }[] = ([{ key: "trading", label: "Trading" }, { key: "stocks", label: "Stocks" }, { key: "fees", label: "Fees" }, { key: "buybacks", label: "Buybacks" }, { key: "all", label: "All time" }] as { key: Tab; label: string }[]).filter((t) => !FLOOR || t.key !== "buybacks");
const sym = (s: string) => pairName(s);
const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const hour = (t: number) => new Date(t * 1000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const stamp = (t: number) => new Date(t * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
/** The platform's part of a trade: its share of the base fee. Everything else in the fee goes to the creator's side. */
// the floor backend splits its one fee in thirds: the floor, the creator, the platform
// Reservo: 2% of a trade to the platform and 1% to the token's liquidity positions
const platformOf = (m: Mark) => (LP ? (m.feeUsd * 2) / 3 : FLOOR ? m.feeUsd / 3 : Math.min(m.feeUsd, m.usd * (FEES.baseBps / 10_000) * (FEES.platformPct / 100)));
/** The other end of the fees: creators, and on the floor backend the floor too. */
const OTHERS = LP ? "Liquidity positions" : FLOOR ? "Creators and the floor" : "Creators";

/** A share of a whole as a bar of parts with a line for each: a dot, a name, an amount and a percent. */
function Shares({ title, parts, value }: { title: string; parts: { name: string; asset?: string; v: number; tone?: string }[]; value: (v: number) => string }) {
  const total = parts.reduce((n, p) => n + p.v, 0);
  if (total <= 0) return null;
  const tone = (p: { name: string; tone?: string }, i: number) => p.tone ?? `c${p.name === "Other" ? "x" : i}`;
  return (
    <div className="ls-shares">
      <h4>{title}</h4>
      <div className="ls-bar" aria-hidden>{parts.map((p, i) => <i key={p.name} className={tone(p, i)} style={{ flex: Math.max(p.v, total * 0.008) }} />)}</div>
      <ul>
        {parts.map((p, i) => (
          <li key={p.name}><i className={tone(p, i)} />{p.asset && <AssetDot symbol={p.asset} />}<span>{p.name}</span><b>{value(p.v)}</b><em>{Math.round((p.v / total) * 100)}%</em></li>
        ))}
      </ul>
    </div>
  );
}

/** Where the fees came from and where they went: two sources on the left, two ends on the right, and a band for each path between them. */
function FeeFlow({ base, extra }: { base: number; extra: number }) {
  const total = base + extra;
  if (total <= 0) return <Empty title="No fees in this stretch">Fees show here once there are trades.</Empty>;
  const toPlatform = LP ? (total * 2) / 3 : FLOOR ? total / 3 : base * (FEES.platformPct / 100), baseToCreators = base - toPlatform, creators = baseToCreators + extra;
  const gap = extra > 0 ? 4 : 0, k = (100 - gap) / total;
  const band = (a0: number, a1: number, b0: number, b1: number) => `M0 ${a0} C50 ${a0} 50 ${b0} 100 ${b0} V${b1} C50 ${b1} 50 ${a1} 0 ${a1} Z`;
  // left: the base fee (its creator part, then its platform part), then the taxes. right: creators, then the platform.
  const l1 = baseToCreators * k, l2 = l1 + toPlatform * k, l3 = l2 + gap, l4 = l3 + extra * k;
  const r1 = baseToCreators * k, r2 = r1 + extra * k, r3 = r2 + gap, r4 = r3 + toPlatform * k;
  const pct = (v: number) => `${Math.round((v / total) * 100)}%`;
  return (
    <>
      <div className="ls-flow">
        <ul className="l">
          <li style={{ flex: base }}><b>Base fee</b><span>{usd(base)} · {pct(base)}</span></li>
          {extra > 0 && <li style={{ flex: Math.max(extra, total * 0.18) }}><b>Token taxes</b><span>{usd(extra)} · {pct(extra)}</span></li>}
        </ul>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path className="to-c" d={band(0, l1, 0, r1)} />
          {extra > 0 && <path className="to-c" d={band(l3, l4, r1, r2)} />}
          <path className="to-p" d={band(l1, l2, r3, r4)} />
          <rect className="node" x="0" y="0" width="1.6" height={l2} /><rect className="node" x="0" y={l3} width="1.6" height={Math.max(0, l4 - l3)} />
          <rect className="node c" x="98.4" y="0" width="1.6" height={r2} /><rect className="node p" x="98.4" y={r3} width="1.6" height={Math.max(0, r4 - r3)} />
        </svg>
        <ul className="r">
          <li style={{ flex: creators }}><b><i className="c0" />{OTHERS}</b><span>{usd(creators)} · {pct(creators)}</span></li>
          <li style={{ flex: Math.max(toPlatform, total * 0.18) }}><b><i className="ci" />Platform</b><span>{usd(toPlatform)} · {pct(toPlatform)}</span></li>
        </ul>
      </div>
      <dl className="lt-facts ls-flow-sum"><div><dt>Total fees</dt><dd>{usd(total)}</dd></div></dl>
    </>
  );
}

/** Launchlab in numbers: one measure over a stretch of time across the page, four figures, then trading, fees, buybacks and all time. */
export function LabStats() {
  const nav = useNavigate();
  const { data, error } = useLoad(["coins"], () => loadCoins(0, 200), { every: 30_000 });
  const coins = data?.coins;
  const [measure, setMeasure] = useState<Measure>("volume");
  const [span, setSpan] = useState<(typeof SPANS)[number]["key"]>("24h");
  const [mode, setMode] = useState<"line" | "bars">("line");
  const [tab, setTab] = useState<Tab>("trading");
  // the list of top tokens shows every pair, or only tokens paired with a tokenized stock
  const [pair, setPair] = useState<"" | "stocks">("");
  const [menu, setMenu] = useState(false);
  const [notes, setNotes] = useState(false);
  const [read, setRead] = useState<number | null>(null);
  const sp = SPANS.find((x) => x.key === span)!;

  // one read of the chain's trades covers a stretch; the preview only has its one sample day
  const pools = useMemo(() => {
    const m = new Map<string, { coin: `0x${string}`; quoteUsd: number; quoteDecimals: number }>();
    for (const c of coins ?? []) for (const k of c.markets) m.set(k.poolId.toLowerCase(), { coin: c.address, quoteUsd: k.quoteUsd, quoteDecimals: k.quoteDecimals });
    return m;
  }, [coins]);
  const reach = (days: number) => (DEMO ? 1 : days);
  const blocksFor = (days: number) => (days === 0 ? 1e12 : DAY_BLOCKS * days);
  const { data: act, error: actError } = useLoad(
    coins ? ["activity-timed", coins.length, reach(sp.days)] : null,
    () => loadActivity(pools, blocksFor(reach(sp.days)), true), { every: 60_000 },
  );
  const { data: ever } = useLoad(
    coins && tab === "all" ? ["activity-timed", coins.length, reach(0)] : null,
    () => loadActivity(pools, blocksFor(reach(0)), true), { every: 120_000 },
  );
  const wantsBurns = tab === "buybacks" || measure === "buybacks" || measure === "burned";
  const { data: fly } = useLoad(LIVE && wantsBurns ? ["fly"] : null, loadFly, { every: 60_000 });
  const { data: buys, error: buysError } = useLoad(LIVE && wantsBurns ? ["buybacks"] : null, loadBuybacks, { every: 120_000 });
  const burnCoin = fly && !sameAddr(fly.coin, ZERO) ? fly.coin : isAddress(dep.officialCoin) && !sameAddr(dep.officialCoin, ZERO) ? dep.officialCoin : undefined;
  const { data: burns, error: burnsError } = useLoad(tab === "buybacks" && burnCoin ? ["burns", burnCoin] : null, () => loadBurns(burnCoin!), { every: 60_000 });

  const [, setTick] = useState(0);
  useEffect(() => { if (coins) void Promise.all(coins.map((c) => loadMeta(c.metadataURI))).then(() => setTick((n) => n + 1)); }, [coins]);
  useEffect(() => {
    if (!notes) return;
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = was; };
  }, [notes]);
  const pick = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu && !notes) return;
    const out = (e: PointerEvent) => { if (menu && pick.current && !pick.current.contains(e.target as Node)) setMenu(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setMenu(false); setNotes(false); } };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", key); };
  }, [menu, notes]);

  const s = useMemo(() => {
    const all = coins ?? [];
    const now = chainNow();
    const marksAll = act?.marks ?? [];
    const first = Math.min(now, ...marksAll.map((m) => m.time).filter((t) => t > 0), ...all.map((c) => c.createdAt));
    // the whole history is cut by the day, or by the week once it is long
    const days = sp.days || Math.max(1, Math.ceil((now - first) / 86_400));
    const each = sp.days ? sp.each : days > 60 ? 7 * 86_400 : 86_400;
    const slots = sp.days ? sp.slots : Math.max(2, Math.ceil((days * 86_400) / each));
    const from = now - slots * each;
    const marks = marksAll.filter((m) => m.time >= from && m.time <= now + 60);
    const slot = (t: number) => Math.min(slots - 1, Math.max(0, Math.floor((t - from) / each)));
    // which pair a pool trades against; a pair that is a tokenized stock counts for the stock measures
    const poolPair = new Map<string, string>(), poolGroup = new Map<string, string>(), poolStock = new Set<string>();
    for (const c of all) for (const k of c.markets) { poolPair.set(k.poolId.toLowerCase(), sym(k.quoteSymbol)); poolGroup.set(k.poolId.toLowerCase(), groupOf(k.quoteSymbol)); if (isStock(k.quoteSymbol)) poolStock.add(k.poolId.toLowerCase()); }
    const ethUsd = all.flatMap((c) => c.markets).find((k) => pairInfo(k.quoteSymbol).kind === "native")?.quoteUsd ?? 0;
    const sums = Array.from({ length: slots }, () => ({ volume: 0, fees: 0, revenue: 0, trades: 0, launches: 0, stockVolume: 0, stockLaunches: 0, buybacks: 0, burned: 0, who: new Set<string>() }));
    for (const m of marks) { const b = sums[slot(m.time)]; b.volume += m.usd; b.fees += m.feeUsd; b.revenue += platformOf(m); b.trades++; if (m.trader) b.who.add(m.trader); if (poolStock.has(m.pool)) b.stockVolume += m.usd; }
    const born = all.filter((c) => c.createdAt >= from);
    for (const c of born) { const b = sums[slot(c.createdAt)]; b.launches++; if (isStock(c.main.quoteSymbol)) b.stockLaunches++; }
    const bought = (buys ?? []).filter((x) => x.time >= from && x.time <= now + 60);
    for (const x of bought) { const b = sums[slot(x.time)]; b.buybacks += x.eth * ethUsd; b.burned += x.coins; }
    const val = (b: (typeof sums)[number], k: Measure) => (k === "traders" ? b.who.size : k === "creators" ? (LP ? 0 : FLOOR ? b.fees / 3 : b.fees - b.revenue) : b[k]);
    const points: Point[] = sums.map((b, i) => ({ t: Math.round(from + (i + 1) * each), v: val(b, measure) }));
    const tot = { volume: 0, fees: 0, revenue: 0, trades: marks.length, launches: born.length, traders: new Set(marks.map((m) => m.trader).filter(Boolean)).size, creators: 0, stockVolume: 0, stockLaunches: born.filter((c) => isStock(c.main.quoteSymbol)).length, buybacks: bought.reduce((n, x) => n + x.eth * ethUsd, 0), burned: bought.reduce((n, x) => n + x.coins, 0) };
    for (const m of marks) { tot.volume += m.usd; tot.fees += m.feeUsd; tot.revenue += platformOf(m); if (poolStock.has(m.pool)) tot.stockVolume += m.usd; }
    tot.creators = LP ? 0 : FLOOR ? tot.fees / 3 : tot.fees - tot.revenue;
    const base = marks.reduce((n, m) => n + Math.min(m.feeUsd, m.usd * (FEES.baseBps / 10_000)), 0);
    // each token's activity in the stretch
    const per = new Map<string, { usd: number; trades: number }>(), byPair = new Map<string, number>();
    for (const m of marks) {
      const p = poolGroup.get(m.pool) ?? "Other";
      byPair.set(p, (byPair.get(p) ?? 0) + m.usd);
      if (pair === "stocks" && !poolStock.has(m.pool)) continue;
      const cur = per.get(m.coin) ?? { usd: 0, trades: 0 };
      cur.usd += m.usd; cur.trades++;
      per.set(m.coin, cur);
    }
    const top = all.map((c) => ({ c, ...(per.get(c.address.toLowerCase()) ?? { usd: 0, trades: 0 }) })).filter((r) => r.trades > 0).sort((a, b) => b.usd - a.usd).slice(0, 10);
    const launched = new Map<string, number>();
    for (const c of born) launched.set(groupOf(c.main.quoteSymbol), (launched.get(groupOf(c.main.quoteSymbol)) ?? 0) + 1);
    // the groups in their fixed order, less the empty ones
    const parts = (m: Map<string, number>) => GROUPS.map((g) => ({ name: g.name, tone: g.tone, v: m.get(g.name) ?? 0 })).filter((g) => g.v > 0);
    const stockVol = new Map<string, number>(), stockTokens = new Map<string, number>();
    for (const m of marks) if (poolStock.has(m.pool)) { const p = poolPair.get(m.pool)!; stockVol.set(p, (stockVol.get(p) ?? 0) + m.usd); }
    for (const c of all) for (const k of c.markets) if (isStock(k.quoteSymbol)) stockTokens.set(sym(k.quoteSymbol), (stockTokens.get(sym(k.quoteSymbol)) ?? 0) + 1);
    const stocks = [...new Set([...stockVol.keys(), ...stockTokens.keys()])].map((p) => ({ p, usd: stockVol.get(p) ?? 0, tokens: stockTokens.get(p) ?? 0 })).sort((a, b) => b.usd - a.usd || b.tokens - a.tokens);
    // fees by the day, newest first
    const byDay = new Map<number, { fees: number; revenue: number }>();
    for (const m of marks) { const d = Math.floor(m.time / 86_400) * 86_400; const cur = byDay.get(d) ?? { fees: 0, revenue: 0 }; cur.fees += m.feeUsd; cur.revenue += platformOf(m); byDay.set(d, cur); }
    return {
      points, tot, base, extra: Math.max(0, tot.fees - base), top, hourly: each < 86_400, from, now, stocks,
      byPair: parts(byPair), launchedBy: parts(launched),
      feeDays: [...byDay].sort((a, b) => b[0] - a[0]).slice(0, 12),
    };
  }, [coins, act, sp, measure, pair, buys]);

  const e = useMemo(() => {
    const all = coins ?? [], marks = ever?.marks ?? [];
    const tot = { volume: 0, fees: 0, revenue: 0 };
    for (const m of marks) { tot.volume += m.usd; tot.fees += m.feeUsd; tot.revenue += platformOf(m); }
    const makers = new Map<string, { n: number; cap: number }>();
    for (const c of all) { const m = makers.get(c.creator) ?? { n: 0, cap: 0 }; m.n++; m.cap += c.fdvUsd; makers.set(c.creator, m); }
    return { ...tot, trades: marks.length, traders: new Set(marks.map((m) => m.trader).filter(Boolean)).size, tokens: all.length, makers: [...makers].sort((a, b) => b[1].n - a[1].n || b[1].cap - a[1].cap), mcap: all.reduce((n, c) => n + c.fdvUsd, 0) };
  }, [coins, ever]);

  if (!LIVE) return <main className="page"><Empty title="No numbers yet">Stats start with the first launch.</Empty></main>;
  if (error && !coins) return <main className="page"><div className="lab-panel"><Empty title="Could not reach the chain">{error}</Empty></div></main>;
  const ready = !!coins && !!act;
  const burnLabel = fly?.coinSymbol ? `${fly.coinSymbol} burned` : "Burned";
  const named = (x: { key: Measure; label: string }) => (x.key === "burned" ? burnLabel : x.label);
  const m = { ...MEASURES.find((x) => x.key === measure)! };
  m.label = named(m);
  const burnMeasure = measure === "buybacks" || measure === "burned";
  const waits = burnMeasure && !buys && !(buysError && fly);
  // when the list of buybacks cannot be read, the contract's own running totals still can
  const fromContract = burnMeasure && !buys && !!buysError && !!fly;
  const ethNow = (coins ?? []).flatMap((c) => c.markets).find((k) => pairInfo(k.quoteSymbol).kind === "native")?.quoteUsd ?? 0;
  const contractTotal = fly ? (measure === "buybacks" ? units(fly.spent) * ethNow : units(fly.burned)) : 0;
  const show = (v: number, money = m.money) => (money ? usd(v) : num(v, 0));
  // "Dec 19 – 25" within a month, "Nov 27 – Dec 26" across two
  const sameMonth = new Date((s.from + 1) * 1000).getMonth() === new Date(s.now * 1000).getMonth();
  const stretch = sp.key === "24h" ? "Last 24 hours" : `${day(s.from + 1)} – ${sameMonth ? new Date(s.now * 1000).getDate() : day(s.now)}`;
  const on = read != null && read < s.points.length ? s.points[read] : null;
  // four of the five main measures: the one in the large figure gives its place to volume
  const volumeFig: [string, string] = ["Volume", ready ? usd(s.tot.volume) : "…"];
  const figures = ([
    ["traders", "Traders", ready ? num(s.tot.traders, 0) : "…"], ["launches", "Launches", coins ? num(s.tot.launches, 0) : "…"],
    ["fees", "Fees", ready ? usd(s.tot.fees) : "…"], ["revenue", "Revenue", ready ? usd(s.tot.revenue) : "…"],
  ] as [Measure, string, string][]).map(([k, label, v]): [string, string] => (k === measure ? volumeFig : [label, v]));
  const open = (c: Coin) => nav(PATHS.coin(c.address));
  const token = (c: Coin) => (
    <span className="ls-token"><CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={36} /><span><b>{c.symbol}</b><em>{c.name}</em></span></span>
  );
  const burned = burns ? units(burns.burned) : fly ? units(fly.burned) : 0;
  const before = burns ? units(burns.supply) + units(burns.burned) : 1e9;
  const over = sp.key === "All" ? "All time" : sp.key;

  return (
    <main className="page lab-stats2">
      <header className="ls-top">
        <h1>Analytics</h1>
        <div className="ls-total">
          <div className="ls-measure" ref={pick}>
            <button type="button" aria-haspopup="listbox" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>{m.label}<LabChevron size={16} /></button>
            {menu && (
              <div role="listbox" aria-label="Measure">
                {MEASURES.map((x) => <button key={x.key} type="button" role="option" aria-selected={x.key === measure} className={x.key === measure ? "on" : ""} onClick={() => { setMeasure(x.key); setMenu(false); }}><span>{named(x)}</span>{x.key === measure && <LabCheck size={16} />}</button>)}
              </div>
            )}
          </div>
          <strong>{ready && !waits ? show(fromContract ? contractTotal : on ? on.v : s.tot[measure]) : "…"}</strong>
          <small>{fromContract ? "All time, from the contract" : on ? (s.hourly ? stamp(on.t) : day(on.t - 1)) : stretch}</small>
        </div>
      </header>

      <section className="ls-chart" aria-label={`${m.label}, ${stretch}`}>
        {actError && !act ? <Empty title="Could not read the trades">{actError}</Empty>
          : !ready ? <Skeleton height={300} />
            : <LabAreaChart points={s.points} mode={mode} format={(v) => show(v)} when={(t) => (s.hourly ? hour(t) : day(t - 1))} height={300} whole={!m.money} onRead={setRead} label={`${m.label}, ${stretch}. Total ${show(s.tot[measure])}.`} />}
        <div className="ls-chart-bar">
          <div className="lt-pills" role="radiogroup" aria-label="Stretch of time">{SPANS.map((x) => <button key={x.key} role="radio" aria-checked={span === x.key} className={span === x.key ? "on" : ""} onClick={() => { setSpan(x.key); setRead(null); }}>{x.key}</button>)}</div>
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
              <h3>Top tokens<small>{over}</small></h3>
              <div className="lt-pills" role="radiogroup" aria-label="Pair">
                <button role="radio" aria-checked={!pair} className={!pair ? "on" : ""} onClick={() => setPair("")}>All pairs</button>
                <button role="radio" aria-checked={pair === "stocks"} className={pair === "stocks" ? "on" : ""} onClick={() => setPair("stocks")}>Stocks</button>
              </div>
            </div>
            {!ready ? <Skeleton height={300} /> : s.top.length === 0 ? <Empty title="No trades in this stretch">Nothing traded{pair ? " against a tokenized stock" : ""} in this stretch.</Empty> : (
              <table className="ls-table">
                <thead><tr><th className="n">#</th><th>Token</th><th>Pair</th><th className="r hide-m">Trades</th><th className="r">Volume</th></tr></thead>
                <tbody>
                  {s.top.map((r, i) => (
                    <tr key={r.c.address} onClick={() => open(r.c)}>
                      <td className="n">{i + 1}</td>
                      <td><Link to={PATHS.coin(r.c.address)} onClick={(ev) => ev.stopPropagation()}>{token(r.c)}</Link></td>
                      <td><span className="ls-pairof"><AssetDot symbol={r.c.main.quoteSymbol} />{sym(r.c.main.quoteSymbol)}</span></td>
                      <td className="r hide-m">{num(r.trades, 0)}</td>
                      <td className="r"><b>{usd(r.usd)}</b><small className="show-m">{num(r.trades, 0)} trades</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <aside>
            <div className="ls-sub"><h3>Market<small>{over}</small></h3></div>
            <dl className="lt-facts">
              <div><dt>Trades</dt><dd>{ready ? num(s.tot.trades, 0) : "…"}</dd></div>
              <div><dt>Average trade</dt><dd>{ready ? (s.tot.trades > 0 ? usd(s.tot.volume / s.tot.trades) : "—") : "…"}</dd></div>
            </dl>
            <Shares title="Volume by pair" parts={s.byPair} value={usd} />
            <Shares title="Launches by pair" parts={s.launchedBy} value={(v) => num(v, 0)} />
          </aside>
        </div>
      )}

      {tab === "stocks" && (
        <div className="lt-cols ls-cols">
          <section>
            <div className="ls-sub"><h3>Tokenized stocks<small>{over}</small></h3></div>
            {!ready ? <Skeleton height={240} /> : s.stocks.length === 0 ? <Empty title="No token is paired with a stock yet">A token can be priced in a tokenized stock in place of {NATIVE}. The first one shows here.</Empty> : (
              <table className="ls-table">
                <thead><tr><th>Stock</th><th className="r hide-m">Tokens</th><th className="r">Share of volume</th><th className="r">Volume</th></tr></thead>
                <tbody>
                  {s.stocks.map((r) => (
                    <tr key={r.p} className="plain">
                      <td><span className="ls-token"><AssetDot symbol={r.p} wide /><span><b>{pairInfo(r.p).ticker}</b><em>{pairInfo(r.p).label}</em></span></span></td>
                      <td className="r hide-m">{num(r.tokens, 0)}</td>
                      <td className="r"><span className="ls-mini" aria-hidden><i style={{ width: `${s.tot.volume > 0 ? Math.max(2, Math.min(100, (r.usd / s.tot.volume) * 100)) : 0}%` }} /></span>{s.tot.volume > 0 ? `${((r.usd / s.tot.volume) * 100).toFixed(1)}%` : "—"}</td>
                      <td className="r"><b>{usd(r.usd)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <aside>
            <div className="ls-sub"><h3>Stock pairs<small>{over}</small></h3></div>
            <dl className="lt-facts">
              <div><dt>Volume</dt><dd>{ready ? usd(s.tot.stockVolume) : "…"}</dd></div>
              <div><dt>Of total volume</dt><dd>{ready ? (s.tot.volume > 0 ? `${((s.tot.stockVolume / s.tot.volume) * 100).toFixed(2)}%` : "—") : "…"}</dd></div>
              <div><dt>Launches</dt><dd>{coins ? num(s.tot.stockLaunches, 0) : "…"}</dd></div>
            </dl>
            <Shares title="Paired tokens, all time" parts={s.stocks.filter((r) => r.tokens > 0).slice(0, 3).map((r) => ({ name: pairInfo(r.p).ticker, asset: r.p, v: r.tokens }))} value={(v) => num(v, 0)} />
          </aside>
        </div>
      )}

      {tab === "fees" && (
        <div className="lt-cols ls-cols even">
          <section>
            <div className="ls-sub"><h3>Fee flow<small>{over}</small></h3></div>
            {!ready ? <Skeleton height={240} /> : <FeeFlow base={s.base} extra={s.extra} />}
          </section>
          <aside>
            <div className="ls-sub"><h3>Daily fees<small>{over}</small></h3></div>
            {!ready ? <Skeleton height={240} /> : s.feeDays.length === 0 ? <Empty title="No fees in this stretch" /> : (
              <table className="ls-table still tight">
                <thead><tr><th>Day</th><th className="r">Fees</th><th className="r">{OTHERS}</th><th className="r">Platform</th></tr></thead>
                <tbody>{s.feeDays.map(([d, v]) => <tr key={d}><td>{day(d)}</td><td className="r">{usd(v.fees)}</td><td className="r">{usd(v.fees - v.revenue)}</td><td className="r">{usd(v.revenue)}</td></tr>)}</tbody>
              </table>
            )}
          </aside>
        </div>
      )}

      {tab === "buybacks" && (
        <div className="lt-cols ls-cols even">
          <section>
            <div className="ls-sub"><h3>Buyback &amp; burn</h3><Link className="ls-link" to="/flywheel">The contract<LabArrow size={15} /></Link></div>
            {!fly ? <Skeleton height={220} /> : !burnCoin ? <Empty title="Not set yet">The platform's {FEES.platformPct}% of the base fee is set aside to buy the platform token and burn it. The token is not set yet.</Empty> : (
              <dl className="lt-facts">
                <div><dt>Burned so far</dt><dd>{num(burned)}{fly.coinSymbol ? ` ${fly.coinSymbol}` : ""}</dd></div>
                <div><dt>Share of supply</dt><dd>{before > 0 ? `${((burned / before) * 100).toFixed(2)}%` : "—"}</dd></div>
                <div><dt>Spent on buybacks</dt><dd>{amount(fly.spent, 18, 4)} {NATIVE}</dd></div>
                <div><dt>Waiting in the contract</dt><dd>{amount(fly.pending, 18, 4)} {NATIVE}</dd></div>
                <div><dt>Burns</dt><dd>{burns ? num(burns.burns.length, 0) : num(Number(fly.burns), 0)}</dd></div>
              </dl>
            )}
          </section>
          <aside>
            <div className="ls-sub"><h3>{burnsError && !burns ? "The contract" : "Latest burns"}</h3></div>
            {!fly ? <Skeleton height={220} /> : !burnCoin ? <Empty title="No burns yet" /> : burnsError && !burns ? (
              // the list of burns could not be read: what the contract itself reports still can be
              <dl className="lt-facts">
                <div><dt>Burns</dt><dd>{num(Number(fly.burns), 0)}</dd></div>
                <div><dt>Last burn</dt><dd>{fly.lastBurn ? `${ago(fly.lastBurn, chainNow())} ago` : "never"}</dd></div>
                <div><dt>Most it spends in one buy</dt><dd>{amount(fly.maxPerBurn, 18, 4)} {NATIVE}</dd></div>
                <div><dt>Shortest wait between buys</dt><dd>{Math.round(fly.minInterval / 60)} min</dd></div>
              </dl>
            ) : !burns ? <Skeleton height={220} /> : burns.burns.length === 0 ? <Empty title="No burns yet">The first burn shows here.</Empty> : (
              <table className="ls-table still tight">
                <thead><tr><th>When</th><th>From</th><th className="r">Burned</th></tr></thead>
                <tbody>
                  {burns.burns.slice(0, 8).map((b) => (
                    <tr key={b.tx}>
                      <td>{ago(b.time, chainNow())} ago</td>
                      <td>{explorer.tx(b.tx) ? <a className="ls-tx" href={explorer.tx(b.tx)} target="_blank" rel="noreferrer">{sameAddr(b.from, A.furnace) ? "Buyback" : short(b.from, 3)}<LabArrowOut size={12} /></a> : (sameAddr(b.from, A.furnace) ? "Buyback" : short(b.from, 3))}</td>
                      <td className="r">{num(units(b.amount))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </aside>
        </div>
      )}

      {tab === "all" && (
        <div className="lt-cols ls-cols even">
          <section>
            <div className="ls-sub"><h3>Protocol</h3></div>
            <dl className="lt-facts">
              <div><dt>Volume</dt><dd>{ever ? usd(e.volume) : "…"}</dd></div>
              <div><dt>Fees</dt><dd>{ever ? usd(e.fees) : "…"}</dd></div>
              <div><dt>Revenue</dt><dd>{ever ? usd(e.revenue) : "…"}</dd></div>
              <div><dt>Tokens launched</dt><dd>{coins ? num(e.tokens, 0) : "…"}</dd></div>
              <div><dt>Creators</dt><dd>{coins ? num(e.makers.length, 0) : "…"}</dd></div>
              <div><dt>Traders</dt><dd>{ever ? num(e.traders, 0) : "…"}</dd></div>
              <div><dt>Trades</dt><dd>{ever ? num(e.trades, 0) : "…"}</dd></div>
              <div><dt>Market cap of all tokens</dt><dd>{coins ? usd(e.mcap) : "…"}</dd></div>
            </dl>
          </section>
          <aside>
            <div className="ls-sub"><h3>Fees paid out</h3></div>
            {!ever ? <Skeleton height={120} /> : e.fees > 0 ? <Shares title="" parts={[{ name: OTHERS, v: e.fees - e.revenue, tone: "c0" }, { name: "Platform", v: e.revenue, tone: "ci" }]} value={usd} /> : <Empty title="No fees yet" />}
            <div className="ls-sub mt"><h3>Creators<small>most launches</small></h3></div>
            <dl className="lt-facts">
              {e.makers.slice(0, 5).map(([a, v]) => <div key={a}><dt className="ls-maker"><LabFace address={a} size={16} />{short(a, 3)}</dt><dd>{v.n === 1 ? "1 token" : `${v.n} tokens`}</dd></div>)}
            </dl>
          </aside>
        </div>
      )}

      <p className="ls-end">
        <span>Updated {act ? stamp(chainNow()) : "…"}</span>
        <button type="button" onClick={() => setNotes(true)}>Data notes</button>
      </p>

      {notes && createPortal(
        <div className="ls-notes-back" onClick={() => setNotes(false)}>
          <section className="ls-notes" role="dialog" aria-modal aria-label="Data notes" onClick={(ev) => ev.stopPropagation()}>
            <h2>Data notes</h2>
            <h3>Source</h3><p>Every number is read from the chain when the page opens: the launchpad's trade events and each token's markets. There is no separate database.</p>
            <h3>Periods</h3><p>24h is the last twenty-four hours, cut by the hour. 7d and 30d are cut by the day, counted back from now. Longer stretches take longer to read.</p>
            <h3>Traders</h3><p>Each wallet counts once in a stretch, however often it traded.</p>
            <h3>Pairs</h3><p>A trade counts for the asset its pool is paired with. A launch counts for the token's first pair. The shares by pair group the assets: {NATIVE}, stablecoins, tokenized stocks, and every other asset.</p>
            <h3>Fees</h3><p>Fees are what trades paid. Revenue is the platform's {FEES.platformPct}% of the {FEES.baseBps / 100}% base fee. Everything else, a token's own taxes included, is on the creators' side.</p>
            <h3>Dollars</h3><p>Amounts are priced at each pair asset's price now, not its price at the time of the trade.</p>
            <button type="button" onClick={() => setNotes(false)}>Done</button>
          </section>
        </div>
      , document.body)}
    </main>
  );
}
