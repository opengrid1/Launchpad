import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BRAND, FEES, LIVE, chain } from "../config";
import { Badge, CoinLogo, Empty, Skeleton } from "../components/ui";
import { chainNow } from "../lib/clock";
import { loadCoins, type Coin } from "../lib/coins";
import { ago, isAddress, num, usd } from "../lib/format";
import { loadVolumes } from "../lib/history";
import { M, modulesOf } from "../lib/modules";
import { useLoad } from "../lib/query";

type Sort = "mcap" | "new" | "volume";
type Filter = "all" | "new" | "rewards" | "protected";

const REWARDS = M.HOLDER_AIRDROP | M.BOSS_RAID | M.KING_OF_HILL | M.ATH_BREAKER | M.BACKED_FLOOR;
const PROTECTED = M.ANTI_SNIPE | M.ANTI_MEV | M.MAX_TX | M.POOL_ONLY | M.VELOCITY_FEE;

export function Explore() {
  const nav = useNavigate();
  const { data, loading, error } = useLoad(["coins"], () => loadCoins(0, 200), { every: 20_000 });
  const coins = data?.coins;
  const { data: vols } = useLoad(
    coins ? ["volumes", coins.length] : null,
    () => {
      const pools = new Map<string, { coin: `0x${string}`; quoteUsd: number; quoteDecimals: number }>();
      for (const c of coins!) for (const m of c.markets) pools.set(m.poolId.toLowerCase(), { coin: c.address, quoteUsd: m.quoteUsd, quoteDecimals: m.quoteDecimals });
      return loadVolumes(pools);
    },
    { every: 60_000 },
  );
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("mcap");
  const [filter, setFilter] = useState<Filter>("all");
  const volOf = (c: Coin) => vols?.get(c.address.toLowerCase())?.usd ?? 0;

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let l = (coins ?? []).filter((c) => !needle || `${c.name} ${c.symbol} ${c.address}`.toLowerCase().includes(needle));
    const now = chainNow();
    if (filter === "new") l = l.filter((c) => now - c.createdAt < 86400);
    if (filter === "rewards") l = l.filter((c) => (c.modules & REWARDS) !== 0);
    if (filter === "protected") l = l.filter((c) => (c.modules & PROTECTED) !== 0);
    const by: Record<Sort, (c: Coin) => number> = { mcap: (c) => c.fdvUsd, new: (c) => c.createdAt, volume: volOf };
    return l.slice().sort((a, b) => by[sort](b) - by[sort](a));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coins, q, sort, filter, vols]);

  const totals = useMemo(() => {
    let vol = 0, trades = 0;
    vols?.forEach((v) => { vol += v.usd; trades += v.trades; });
    return { vol, trades, mcap: (coins ?? []).reduce((s, c) => s + c.fdvUsd, 0) };
  }, [vols, coins]);

  const th = (key: Sort, label: string) => (
    <th className={`r ${sort === key ? "on" : ""}`}><button onClick={() => setSort(key)}>{label}{sort === key ? " ↓" : ""}</button></th>
  );

  return (
    <main className="page">
      <section className="hero">
        <div className="col gap-l">
          <h1 className="h1">Launch a coin on {chain.name}.<br /><em>Build it from modules.</em></h1>
          <p className="sub">
            Every coin gets its own Uniswap v4 pool. Pick what it does on every trade: burns, a floor, holder rewards, games, anti-snipe.
            The creator keeps {FEES.creatorPct}% of the 1% base fee, from the first trade.
          </p>
          <div className="row wrap">
            <Link to="/launch" className="btn primary lg">Launch a coin</Link>
            <Link to="/how" className="btn lg">How it works</Link>
          </div>
        </div>
        <div className="grid2">
          <div className="tile"><span>coins</span><b>{coins ? num(data!.total, 0) : "…"}</b></div>
          <div className="tile"><span>volume 24h</span><b>{vols ? usd(totals.vol) : "…"}</b></div>
          <div className="tile"><span>trades 24h</span><b>{vols ? num(totals.trades, 0) : "…"}</b></div>
          <div className="tile"><span>total market cap</span><b>{coins ? usd(totals.mcap) : "…"}</b></div>
        </div>
      </section>

      <section className="card flush">
        <div className="spread wrap" style={{ padding: "12px 14px", borderBottom: "1px solid var(--line)" }}>
          <form
            className="grow" style={{ maxWidth: 380 }}
            onSubmit={(e) => { e.preventDefault(); if (isAddress(q.trim())) nav(`/coin/${q.trim()}`); }}
          >
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a coin, ticker or address" aria-label="Find a coin" />
          </form>
          <div className="seg">
            {([["all", "All"], ["new", "New 24h"], ["rewards", "Rewards"], ["protected", "Protected"]] as [Filter, string][]).map(([v, l]) => (
              <button key={v} className={filter === v ? "on" : ""} onClick={() => setFilter(v)}>{l}</button>
            ))}
          </div>
        </div>
        {!LIVE ? (
          <Empty title={`Launching on ${chain.name} soon`}>{BRAND.name} opens as soon as its contracts are deployed.</Empty>
        ) : error && !coins ? (
          <Empty title="Could not reach the chain">{error}</Empty>
        ) : loading && !coins ? (
          <div className="col" style={{ padding: 14 }}><Skeleton height={44} /><Skeleton height={44} /><Skeleton height={44} /></div>
        ) : list.length === 0 ? (
          <Empty title={q ? `No coin matches "${q}"` : "No coins yet"}>{q ? "Try a ticker, or paste a coin address." : "Be the first to launch one."}</Empty>
        ) : (
          <div className="table">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 36 }}>#</th><th>Coin</th><th>Modules</th><th>Pair</th>
                  <th className="r">Price</th>{th("mcap", "Market cap")}{th("volume", "Volume 24h")}{th("new", "Age")}
                </tr>
              </thead>
              <tbody>
                {list.map((c, i) => {
                  const mods = modulesOf(c.modules).filter((m) => m.bit !== M.MULTI_PAIR);
                  return (
                    <tr key={c.address} className="link" onClick={() => nav(`/coin/${c.address}`)}>
                      <td className="faint num">{i + 1}</td>
                      <td>
                        <div className="coincell">
                          <CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} />
                          <div><b>{c.name}</b><small>${c.symbol}</small></div>
                        </div>
                      </td>
                      <td>
                        <div className="chips">
                          {mods.slice(0, 3).map((m) => <Badge key={m.key} title={m.blurb}>{m.name}</Badge>)}
                          {mods.length > 3 && <Badge title={mods.slice(3).map((m) => m.name).join(", ")}>+{mods.length - 3}</Badge>}
                          {mods.length === 0 && <span className="faint small">base fee only</span>}
                        </div>
                      </td>
                      <td className="muted">{c.markets.map((m) => m.quoteSymbol).join(" · ")}</td>
                      <td className="r num">{usd(c.priceUsd, false)}</td>
                      <td className="r num">{usd(c.fdvUsd)}</td>
                      <td className="r num">{vols ? usd(volOf(c)) : "…"}</td>
                      <td className="r num faint">{ago(c.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
