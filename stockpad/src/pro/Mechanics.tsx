import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChartLineDown, ClockCountdown, LockKey, Stairs } from "@phosphor-icons/react";

import { BRAND, FEES, INK, isHidden, LIQUIDITY_LOCKED, PAD3 } from "../lib/env";
import { Flywheel } from "../inkpro/Flywheel";
import { useTokens } from "../lib/hooks";
import { MECHS, MECH_KEYS } from "./mech";

const NEXT = PAD3 ? [
  { Icon: Stairs, t: "Backed floor", d: "Part of the fee backs a floor price that holders can always redeem at." },
  { Icon: ChartLineDown, t: "Dynamic fees", d: "The fee rises with the size of the trade, so big dumps pay more." },
  { Icon: ClockCountdown, t: "Diamond hands", d: "The longer a wallet holds, the less its sells pay." },
  { Icon: LockKey, t: "Jackpot", d: "Every buy is a ticket; part of the fee is drawn to a buyer." },
] : [
  { Icon: ChartLineDown, t: "Dynamic fees", d: "The fee rises with the size of the trade, so big dumps pay more." },
  { Icon: LockKey, t: "Gated buy", d: "For a window after launch, only chosen wallets or holders of a chosen coin can buy." },
  { Icon: ClockCountdown, t: "Creator vesting", d: "The creator's share unlocks over time, not all at once." },
  { Icon: Stairs, t: "Backed floor", d: "Part of the fee backs a floor price that holders can always redeem at." },
];

/** Every mechanic a creator can give a coin, in plain words, with how many coins use it. */
export default function Mechanics() {
  const { data: all } = useTokens();
  const tokens = useMemo(() => (all ?? []).filter((t) => !isHidden(t.address)), [all]);
  if (INK) return (
    <main className="k-page k-narrow">
      <header className="k-phead">
        <h1>How the fee works</h1>
        <p>One rule for every coin on {BRAND.name}. The creator picks the fee at launch; nobody can change it after.</p>
      </header>
      <div className="k-mgrid">
        <article className="k-mcard" style={{ ["--c" as string]: "#8B5CF6" }}>
          <h2>{100 - FEES.platformPct}% to the creator</h2>
          <p>Every buy and sell pays the fee, in ETH or the paired stock. Most of it goes to whoever launched the coin.</p>
          <p className="how">It adds up in the coin and the creator claims it whenever they like.</p>
        </article>
        <article className="k-mcard" style={{ ["--c" as string]: "#52525B" }}>
          <h2>{FEES.platformPct}% to the platform</h2>
          <p>The same for every coin.</p>
          <p className="how">It feeds the flywheel: it buys the platform coin and burns it.</p>
        </article>
      </div>
      <Flywheel />
      <section className="k-fixed">
        <h2>The same for every coin</h2>
        <dl>
          <div><dt>Trade fee</dt><dd>1% or 3%, chosen by the creator</dd></div>
          <div><dt>Creator</dt><dd>{100 - FEES.platformPct}% of every fee</dd></div>
          <div><dt>Platform</dt><dd>{FEES.platformPct}% of every fee, into the flywheel</dd></div>
          <div><dt>First 20 seconds</dt><dd>The fee starts at 99% and falls to the coin's own fee. The extra goes to the platform</dd></div>
          <div><dt>Supply</dt><dd>1,000,000,000, all placed in the pool at launch</dd></div>
          <div><dt>Liquidity</dt><dd>{LIQUIDITY_LOCKED ? "Locked in the pool for good" : "Held by the launchpad contract. It is not locked: the platform admin can remove it"}</dd></div>
        </dl>
      </section>
    </main>
  );
  return (
    <main className="k-page k-narrow">
      <header className="k-phead">
        <h1>Mechanics</h1>
        <p>{PAD3 ? "Modules a creator can switch on when the coin is launched. After that nobody can change them, the creator included." : "A creator picks these once, when the coin is launched. After that nobody can change them, the creator included."}</p>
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
          {PAD3 ? (<>
          <div><dt>Base fee</dt><dd>1% of every buy and sell, in ETH or the paired stock</dd></div>
          <div><dt>Who gets it</dt><dd>{100 - FEES.platformPct}% the creator, {FEES.platformPct}% the platform</dd></div>
          <div><dt>Hook tax</dt><dd>Optional, up to 9% more. It fills the coin's pot, which goes to burn, Deepen LP, holders and the creator in the shares set at launch</dd></div>
          </>) : (<>
          <div><dt>Trade fee</dt><dd>1%, 2% or 3%, chosen by the creator</dd></div>
          <div><dt>Platform share</dt><dd>{FEES.platformPct}% of every fee</dd></div>
          <div><dt>First 20 seconds</dt><dd>The fee starts at 99% and falls to the coin's own fee. The extra goes to the platform</dd></div>
          </>)}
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
