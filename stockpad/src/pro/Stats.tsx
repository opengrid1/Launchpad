import { useMemo } from "react";
import { Link } from "react-router-dom";

import { INK, isHidden } from "../lib/env";
import { cnum, num, usd, wei } from "../lib/format";
import { useTokens, type Token } from "../lib/hooks";
import { STOCKS } from "../lib/stocks";
import { Cover } from "./Cover";
import { MECHS, MECH_KEYS } from "./mech";

const paid = (t: Token) => (t.rewards ? wei(t.rewards.holders) * t.pair.usd : 0);
const vol = (t: Token) => wei(t.volume24hWei) * t.pair.usd;
const earned = (t: Token) => (t.rewards ? wei(t.rewards.creator) * t.pair.usd : 0);

function Top({ title, list, value }: { title: string; list: Token[]; value: (t: Token) => string }) {
  return (
    <section className="k-panel k-top5">
      <h2>{title}</h2>
      {list.length === 0 ? <div className="k-none">Nothing yet</div> : list.map((t, i) => (
        <Link key={t.address} to={`/t/${t.address}`}>
          <span className="n">{i + 1}</span><Cover src={t.metadata?.logo} name={t.name} symbol={t.symbol} /><span className="nm"><b>{t.name}</b><small>${t.symbol}</small></span><em>{value(t)}</em>
        </Link>
      ))}
    </section>
  );
}

/** The launchpad in numbers, read from the chain. */
export default function Stats() {
  const { data: all } = useTokens();
  const tokens = useMemo(() => (all ?? []).filter((t) => !isHidden(t.address)), [all]);
  const sum = (f: (t: Token) => number) => tokens.reduce((s, t) => s + f(t), 0);
  const by = (f: (t: Token) => number) => tokens.slice().sort((a, b) => f(b) - f(a)).filter((t) => f(t) > 0).slice(0, 5);
  const cards: [string, string][] = INK ? [
    ["Coins launched", num(tokens.length, 0)],
    ["Volume 24h", usd(sum(vol), { compact: true })],
    ["Total volume", usd(sum((t) => wei(t.volumeTotalWei) * t.pair.usd), { compact: true })],
    ["Earned by creators", usd(sum(earned), { compact: true })],
    ["Creators", num(new Set(tokens.map((t) => t.creator.toLowerCase())).size, 0)],
    ["Holders", num(sum((t) => t.holderCount ?? 0), 0)],
    ["Trades 24h", num(sum((t) => t.txCount24h ?? 0), 0)],
    STOCKS.length > 0 ? ["Stock-paired coins", num(tokens.filter((t) => !t.pair.isNative).length, 0)] : ["Launched in 24h", num(tokens.filter((t) => Date.now() / 1000 - t.createdAt < 86_400).length, 0)],
  ] : [
    ["Coins launched", num(tokens.length, 0)],
    ["Volume 24h", usd(sum(vol), { compact: true })],
    ["Total volume", usd(sum((t) => wei(t.volumeTotalWei) * t.pair.usd), { compact: true })],
    ["Paid to holders", usd(sum(paid), { compact: true })],
    ["Coins burned", cnum(sum((t) => (t.burn ? wei(t.burn.coins) : 0)))],
    ["Added to liquidity", usd(sum((t) => (t.lpAdded ? wei(t.lpAdded) * t.pair.usd : 0)), { compact: true })],
    ["Holders", num(sum((t) => t.holderCount ?? 0), 0)],
    STOCKS.length > 0 ? ["Stock-paired coins", num(tokens.filter((t) => !t.pair.isNative).length, 0)] : ["Launched in 24h", num(tokens.filter((t) => Date.now() / 1000 - t.createdAt < 86_400).length, 0)],
  ];
  const most = Math.max(1, ...MECH_KEYS.map((k) => tokens.filter((t) => MECHS[k].has(t.fees)).length));
  return (
    <main className="k-page k-narrow">
      <header className="k-phead"><h1>Stats</h1><p>Every number here is read from the contracts. Nothing is estimated.</p></header>
      <div className="k-nums">{cards.map(([l, v]) => <div key={l}><span>{l}</span><b>{v}</b></div>)}</div>
      <div className="k-cols">
        <Top title="Top by market cap" list={by((t) => Number(t.marketCapUsd))} value={(t) => usd(t.marketCapUsd, { compact: true })} />
        <Top title="Most volume today" list={by(vol)} value={(t) => usd(vol(t), { compact: true })} />
        {INK ? <Top title="Most earned by creators" list={by(earned)} value={(t) => usd(earned(t), { compact: true })} /> : <Top title="Most paid to holders" list={by(paid)} value={(t) => usd(paid(t), { compact: true })} />}
      </div>
      {!INK && <section className="k-panel k-usage">
        <h2>Mechanics in use</h2>
        {MECH_KEYS.map((k) => { const m = MECHS[k]; const n = tokens.filter((t) => m.has(t.fees)).length; return (
          <Link key={k} to={`/?m=${k}`} style={{ ["--c" as string]: m.color }}><span><m.Icon weight="fill" />{m.title}</span><i><u style={{ width: `${(n / most) * 100}%` }} /></i><em>{n}</em></Link>
        ); })}
      </section>}
    </main>
  );
}
