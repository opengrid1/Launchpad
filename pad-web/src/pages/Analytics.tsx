import { useMemo } from "react";
import { Link } from "react-router-dom";
import { LIVE } from "../config";
import { IconBars, ModuleIcon } from "../components/icons";
import { openModule } from "../components/ModuleSheet";
import { Card, CoinLogo, Empty } from "../components/ui";
import { loadCoins } from "../lib/coins";
import { num, usd } from "../lib/format";
import { loadVolumes } from "../lib/history";
import { has, MODULES } from "../lib/modules";
import { useLoad } from "../lib/query";

/** The launchpad in numbers: activity, the coins that trade most, and which modules coins use. */
export function Analytics() {
  const { data, error } = useLoad(LIVE ? ["coins"] : null, () => loadCoins(0, 200), { every: 30_000 });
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
  const t = useMemo(() => {
    let vol = 0, trades = 0, active = 0;
    act?.forEach((v) => { vol += v.usd; trades += v.trades; if (v.trades > 0) active++; });
    const list = coins ?? [];
    return {
      vol, trades, active,
      mcap: list.reduce((s, c) => s + c.fdvUsd, 0),
      liquidity: list.reduce((s, c) => s + c.markets.reduce((x, m) => x + (Number(m.quoteReserve) / 10 ** m.quoteDecimals) * m.quoteUsd, 0), 0),
      withModules: list.filter((c) => c.modules !== 0).length,
    };
  }, [act, coins]);
  const uses = useMemo(() => MODULES.map((m) => ({ m, n: (coins ?? []).filter((c) => has(c.modules, m.bit)).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n), [coins]);
  const top = useMemo(() => (coins ?? []).map((c) => ({ c, v: act?.get(c.address.toLowerCase())?.usd ?? 0 })).sort((a, b) => b.v - a.v).slice(0, 8), [coins, act]);
  const maxUse = uses[0]?.n ?? 1;
  const maxVol = top[0]?.v || 1;

  return (
    <main className="page">
      <span className="lbadge"><IconBars size={13} />Analytics</span>
      <h1 className="title" style={{ marginTop: 8 }}>The launchpad in numbers</h1>
      <p className="sub" style={{ margin: "10px 0 22px" }}>Read straight from the chain. Activity covers the last 24 hours.</p>
      {!LIVE ? <Empty title="Not live yet">Numbers start with the first launch.</Empty> : error && !coins ? <Empty title="Could not reach the chain">{error}</Empty> : (
        <>
          <div className="figs">
            <div className="fig"><span>coins launched</span><b>{coins ? num(data!.total, 0) : "…"}</b><small>{coins ? `${t.withModules} with modules` : ""}</small></div>
            <div className="fig"><span>volume 24h</span><b>{act ? usd(t.vol) : "…"}</b><small>{act ? `${num(t.trades, 0)} trades` : ""}</small></div>
            <div className="fig"><span>market cap</span><b>{coins ? usd(t.mcap) : "…"}</b><small>all coins</small></div>
            <div className="fig"><span>liquidity</span><b>{coins ? usd(t.liquidity) : "…"}</b><small>{act ? `${t.active} coins traded` : ""}</small></div>
          </div>
          <div className="grid2" style={{ marginTop: 14, alignItems: "start" }}>
            <Card title="Most traded" hint="By volume in the last 24 hours.">
              <div className="rank">
                {top.map(({ c, v }) => (
                  <Link key={c.address} to={`/coin/${c.address}`}>
                    <CoinLogo address={c.address} uri={c.metadataURI} symbol={c.symbol} size={28} />
                    <span className="nm">{c.name} <span className="faint">${c.symbol}</span></span>
                    <span className="val">{usd(v)}</span>
                    <span className="track"><i style={{ width: `${Math.max(2, (v / maxVol) * 100)}%` }} /></span>
                  </Link>
                ))}
              </div>
            </Card>
            <Card title="Modules in use" hint="How many live coins run each module.">
              <div className="rank">
                {uses.map(({ m, n }) => (
                  <button key={m.key} type="button" onClick={() => openModule(m.key)}>
                    <span className="ico"><ModuleIcon bit={m.bit} size={15} /></span>
                    <span className="nm">{m.name}</span>
                    <span className="val">{n} {n === 1 ? "coin" : "coins"}</span>
                    <span className="track"><i style={{ width: `${(n / maxUse) * 100}%` }} /></span>
                  </button>
                ))}
                {coins && uses.length === 0 && <p className="muted small">No coin uses a module yet.</p>}
              </div>
            </Card>
          </div>
        </>
      )}
    </main>
  );
}
