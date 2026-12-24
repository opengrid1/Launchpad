import { Link } from "react-router-dom";
import { ArrowRight, ArrowsLeftRight, Check, Coins, RocketLaunch, X as XIcon } from "@phosphor-icons/react";

import { Copy } from "../components/Copy";
import { ADDRESSES, BRAND, DEMO, DEPLOYED, env, FEES, INK, LIQUIDITY_LOCKED, PAD3 } from "../lib/env";
import { useQuotes } from "../lib/hooks";
import { STOCKS } from "../lib/stocks";
import { MECH_KEYS, MECHS } from "./mech";
import { Flywheel, FurnaceAddress } from "../inkpro/Flywheel";

const SECTIONS = [["start", "How a coin works"], ["fee", "The fee"], ["mechanics", "Mechanics"], ["payouts", "Holder payouts"], ["flywheel", "The flywheel"], ["open", "The first 20 seconds"], ["control", "Who controls what"], ["contracts", "Contracts"]] as const;

/** Inkreum's docs: what happens to a coin and its fee, and who can do what. */
export default function Docs() {
  const { data: quotes } = useQuotes();
  const stocks = quotes?.filter((q) => q.approved && !q.isNative).length ?? 0;
  const hasStocks = STOCKS.length > 0;
  const live = DEPLOYED && !DEMO;
  return (
    <main className="k-page k-narrow k-docs">
      <header className="k-phead">
        <h1>How it works</h1>
        <p>What happens when a coin is launched and traded on {BRAND.name}, where its fee goes, and what the platform can and cannot do.</p>
      </header>

      <div className="k-dgrid">
        <nav className="k-toc" aria-label="On this page">
          {SECTIONS.filter(([id]) => (id !== "contracts" || live) && !(PAD3 && id === "open") && !(INK && (id === "mechanics" || id === "payouts")) && !(!INK && id === "flywheel")).map(([id, t]) => <a key={id} href={`#${id}`}>{t}</a>)}
        </nav>

        <div className="k-dmain">
          <section id="start">
            <h2>How a coin works</h2>
            <div className="k-steps">
              <div><i><RocketLaunch weight="fill" /></i><b>Launch</b><p>One transaction creates a coin with a supply of 1,000,000,000 and its Uniswap V4 pool, paired with {hasStocks ? "ETH or a tokenized stock" : "ETH"}. The whole supply goes into the pool.</p></div>
              <div><i><ArrowsLeftRight weight="fill" /></i><b>Trade</b><p>Every buy and sell pays the coin's fee. It is taken inside the pool, in {hasStocks ? "ETH or the paired stock" : "ETH"}, never in the coin.</p></div>
              <div><i><Coins weight="fill" /></i><b>{INK ? "Where the fee goes" : "The fee does its job"}</b><p>{INK ? `Right after each trade the fee is divided: ${100 - FEES.platformPct}% to the creator, ${FEES.platformPct}% to the platform.` : "Right after each trade the fee is divided the way the creator set it: to holders, to the creator, into a buyback, into the pool."}</p></div>
            </div>
          </section>

          <section id="fee">
            <h2>The fee</h2>
            <dl className="k-dl">
              {PAD3 ? (<>
              <div><dt>Base fee</dt><dd>1% of every buy and sell, on every coin. {100 - FEES.platformPct}% of it goes to the coin's creator and {FEES.platformPct}% to the platform.</dd></div>
              <div><dt>Hook tax</dt><dd>Optional: the creator can add up to 9% on top, so a coin's whole fee is between 1% and 10%. The hook tax fills the coin's pot.</dd></div>
              <div><dt>The pot</dt><dd>Divided by the creator between buyback and burn, deeper liquidity, holders and the creator, in shares that add up to 100%. A creator can also send their own part of the base fee into the pot.</dd></div>
              <div><dt>What cannot be spent</dt><dd>A burn or liquidity amount the pool cannot take on the spot waits and is tried again on the coin's next trade. It is never given to anyone else.</dd></div>
              </>) : (<>
              <div><dt>Trade fee</dt><dd>{INK ? "1% or 3%" : "1%, 2% or 3%"}. The creator picks one at launch.</dd></div>
              <div><dt>Platform</dt><dd>{FEES.platformPct}% of every fee, the same for every coin.</dd></div>
              <div><dt>The other {100 - FEES.platformPct}%</dt><dd>{INK ? "To the creator, who claims it any time." : "Divided by the creator between holders, the creator, buyback and burn, and deeper liquidity, in steps of 5%."}</dd></div>
              </>)}
              <div><dt>After launch</dt><dd>Fixed. Neither the creator nor the platform can change a coin's fee or how it is divided.</dd></div>
            </dl>
          </section>

          {!INK && <section id="mechanics">
            <h2>Mechanics</h2>
            <p className="k-dp">A coin can have any mix of these. Its page lists which it has and what each has done so far.</p>
            <div className="k-dmechs">
              {MECH_KEYS.map((k) => { const m = MECHS[k]; return (
                <div key={k} style={{ ["--c" as string]: m.color }}><i><m.Icon weight="fill" /></i><div><b>{m.title}</b><span>{m.how}</span></div></div>
              ); })}
            </div>
            <Link to="/mechanics" className="k-more">See coins by mechanic<ArrowRight weight="bold" /></Link>
          </section>}

          {!INK && <section id="payouts">
            <h2>Holder payouts</h2>
            <dl className="k-dl">
              <div><dt>Paid in</dt><dd>{hasStocks ? "ETH, or the stock for a stock-paired coin" : "ETH"}. Smart-contract wallets receive wrapped ETH (WETH).</dd></div>
              <div><dt>Shared by</dt><dd>How much of the coin each wallet holds. Coins start earning from the block after they arrive, so nobody earns from their own buy.</dd></div>
              <div><dt>When</dt><dd>On your own trades and transfers, and in turn on every swap: up to {env.paidPerSwap} holders are paid per swap. There is nothing to claim.</dd></div>
              <div><dt>Smallest payout</dt><dd>About ${env.minSendUsd.toFixed(2)}. Less than that waits in the coin until it adds up.</dd></div>
            </dl>
          </section>}

          {INK && <section id="flywheel"><Flywheel /></section>}

          {!PAD3 && <section id="open">
            <h2>The first 20 seconds</h2>
            <p className="k-dp">For the first 20 seconds after launch the fee starts at 99% and falls steadily to the coin's own fee. The extra goes to the platform. It makes buying in the launch block expensive for bots; no buy is refused.</p>
          </section>}

          <section id="control">
            <h2>Who controls what</h2>
            {LIQUIDITY_LOCKED ? <p className="k-dp">A coin's liquidity is locked in its pool for good. Nobody can take it out: not the creator, not the platform.</p> : <p className="k-dp">Liquidity is held by the launchpad contract, not by the creator. <b>It is not locked:</b> the platform admin can remove a coin's launch liquidity.</p>}
            <div className="k-can">
              <div>
                <h3>The platform admin can</h3>
                <ul>
                  {!LIQUIDITY_LOCKED && <li><Check weight="bold" />Remove a coin's launch liquidity from its pool</li>}
                  <li><Check weight="bold" />Pause and resume new launches</li>
                  <li><Check weight="bold" />Choose the wallet the platform share is sent to</li>
                  {INK && <li><Check weight="bold" />Point the flywheel at a new launchpad router and coin, and set its pace within fixed limits</li>}
                  {hasStocks && <li><Check weight="bold" />Add or remove stocks that new coins can pair with</li>}
                </ul>
              </div>
              <div className="no">
                <h3>Nobody can</h3>
                <ul>
                  <li><XIcon weight="bold" />{INK ? "Change a coin's fee after launch" : "Change a coin's fee or its split after launch"}</li>
                  <li><XIcon weight="bold" />Create more of a coin</li>
                  {(LIQUIDITY_LOCKED || !INK) && <li><XIcon weight="bold" />{LIQUIDITY_LOCKED ? "Remove a coin's liquidity" : "Take out liquidity added by Deepen LP"}</li>}
                  <li><XIcon weight="bold" />Blacklist a wallet</li>
                </ul>
              </div>
            </div>
            {hasStocks && <p className="k-dp sm">{stocks > 0 ? `${stocks} stocks can be paired with today. ` : ""}A stock-paired coin is not the stock, and holding it gives no claim on the stock.</p>}
          </section>

          {live && (
            <section id="contracts">
              <h2>Contracts</h2>
              <dl className="k-dl">
                <div><dt>Factory</dt><dd><Copy value={ADDRESSES.factory} full /></dd></div>
                <div><dt>Hook</dt><dd><Copy value={ADDRESSES.hook} full /></dd></div>
                <div><dt>Router</dt><dd><Copy value={ADDRESSES.router} full /></dd></div>
                {INK && <FurnaceAddress />}
                <div><dt>Network</dt><dd>{env.chainName} · {env.chainId}</dd></div>
                {BRAND.x && <div><dt>X</dt><dd><a href={BRAND.x} target="_blank" rel="noreferrer">{BRAND.x.replace("https://x.com/", "@")}</a></dd></div>}
              </dl>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
