import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChartLineDown, ClockCountdown, LockKey, Stairs } from "@phosphor-icons/react";

import { FEES, isHidden, LIQUIDITY_LOCKED } from "../lib/env";
import { useTokens } from "../lib/hooks";
import { MECHS, MECH_KEYS } from "./mech";

const NEXT = [
  { Icon: ChartLineDown, t: "Dynamic fees", d: "The fee rises with the size of the trade, so big dumps pay more." },
  { Icon: LockKey, t: "Gated buy", d: "For a window after launch, only chosen wallets or holders of a chosen coin can buy." },
  { Icon: ClockCountdown, t: "Creator vesting", d: "The creator's share unlocks over time, not all at once." },
  { Icon: Stairs, t: "Backed floor", d: "Part of the fee backs a floor price that holders can always redeem at." },
];

/** Every mechanic a creator can give a coin, in plain words, with how many coins use it. */
export default function Mechanics() {
  const { data: all } = useTokens();
  const tokens = useMemo(() => (all ?? []).filter((t) => !isHidden(t.address)), [all]);
  return (
    <main className="k-page k-narrow">
      <header className="k-phead">
        <h1>Mechanics</h1>
        <p>A creator picks these once, when the coin is launched. After that nobody can change them, the creator included.</p>
      </header>
      <div className="k-mgrid">
        {MECH_KEYS.map((k) => { const m = MECHS[k]; const n = tokens.filter((t) => m.has(t.fees)).length; return (
          <article key={k} className="k-mcard" style={{ ["--c" as string]: m.color }}>
            <div className="k-mcard-h"><i><m.Icon weight="fill" /></i><span>{n} {n === 1 ? "coin" : "coins"}</span></div>
            <h2>{m.title}</h2>
            <p>{m.say}</p>
            <p className="how">{m.how}</p>
            <Link to={`/?m=${k}`}>See coins<ArrowRight weight="bold" /></Link>
          </article>
        ); })}
      </div>
      <section className="k-fixed">
        <h2>The same for every coin</h2>
        <dl>
          <div><dt>Trade fee</dt><dd>1%, 2% or 3%, chosen by the creator</dd></div>
          <div><dt>Platform share</dt><dd>{FEES.platformPct}% of every fee</dd></div>
          <div><dt>First 20 seconds</dt><dd>The fee starts at 99% and falls to the coin's own fee. The extra goes to the platform</dd></div>
          <div><dt>Supply</dt><dd>1,000,000,000, all placed in the pool at launch</dd></div>
          <div><dt>Liquidity</dt><dd>{LIQUIDITY_LOCKED ? "Locked in the pool for good" : "Held by the launchpad contract. It is not locked: the platform admin can remove it"}</dd></div>
        </dl>
      </section>
      <section>
        <h2 className="k-h2">Coming next</h2>
        <div className="k-next">{NEXT.map(({ Icon, t, d }) => <div key={t}><Icon weight="fill" /><b>{t}</b><span>{d}</span></div>)}</div>
      </section>
    </main>
  );
}
