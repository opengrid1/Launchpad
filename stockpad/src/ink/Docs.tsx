import { Copy } from "../components/Copy";
import { ADDRESSES, BRAND, DEMO, DEPLOYED, env, FEES } from "../lib/env";
import { PAD2 } from "../lib/contracts";
import { useQuotes } from "../lib/hooks";
import { STOCKS } from "../lib/stocks";

/** The second design's docs: what happens, what it costs, where the contracts are. */
export default function Docs() {
  const { data: quotes } = useQuotes();
  const stocks = quotes?.filter((q) => q.approved && !q.isNative).length ?? 0;
  const hasStocks = STOCKS.length > 0;
  const steps: [string, string][] = PAD2 ? [
    ["Launch", `One transaction creates a 1B supply coin and its Uniswap V4 pool, paired with ${hasStocks ? "ETH or a stock" : "ETH"}. The creator picks the trade fee and where it goes.`],
    ["Trade", "Every buy and sell pays the coin's fee, taken inside the pool."],
    ["Earn", "Depending on the coin, the fee pays its holders, pays its creator, buys the coin back and burns it, or a mix of the three."],
  ] : [
    ["Launch", `One transaction creates a 1B supply coin and its Uniswap V4 pool, paired with ${hasStocks ? "ETH or a stock" : "ETH"}.`],
    ["Trade", `Every buy and sell pays ${FEES.taxPct}%, taken inside the pool.`],
    ["Earn", `${FEES.holderPct}% of that fee goes to holders, sent to their wallets as trades happen.`],
  ];
  return (
    <main className="ix-page ix-docs">
      <h1>How it <em>works.</em></h1>
      <ol className="ix-steps">{steps.map(([t, p], i) => <li key={t}><span>{String(i + 1).padStart(2, "0")}</span><h2>{t}</h2><p>{p}</p></li>)}</ol>

      <section>
        <h2>Terms</h2>
        <dl className="ix-kv">
          {PAD2 ? <>
            <div><dt>Trade fee</dt><dd>1%, 2% or 3%, chosen by the creator at launch</dd></div>
            <div><dt>To the platform</dt><dd>{FEES.platformPct}% of every fee</dd></div>
            <div><dt>The rest</dt><dd>Divided by the creator between holders, the creator and buyback-and-burn. Fixed at launch and shown on each coin's page</dd></div>
            <div><dt>Buyback and burn</dt><dd>That share of the fee buys the coin from its own pool right after each trade, and the coins bought are destroyed</dd></div>
          </> : <>
            <div><dt>Trade fee</dt><dd>{FEES.taxPct}%</dd></div>
            <div><dt>To holders</dt><dd>{FEES.holderPct}%</dd></div>
            <div><dt>To the platform</dt><dd>{FEES.platformPct}%</dd></div>
          </>}
          <div><dt>Holder rewards paid in</dt><dd>{hasStocks ? "ETH, or the stock for a stock pair" : "ETH"}. Smart-contract wallets receive wrapped ETH (WETH)</dd></div>
          <div><dt>When</dt><dd>On your own trades and transfers, and in turn on every swap (up to {env.paidPerSwap} holders per swap)</dd></div>
          <div><dt>Smallest payout</dt><dd>About ${env.minSendUsd.toFixed(2)}; less waits until it adds up</dd></div>
          <div><dt>First 20 seconds</dt><dd>Fee starts at 99% and falls to {PAD2 ? "the coin's own fee" : `${FEES.taxPct}%`}; the extra goes to the platform. No buy is ever refused</dd></div>
          {hasStocks && <div><dt>Stocks</dt><dd>{stocks > 0 ? `${stocks} to pair with` : "Listed at launch"}</dd></div>}
          <div><dt>Liquidity</dt><dd>Held by the launchpad contract, not by the creator. It is not locked: the platform admin can remove it</dd></div>
        </dl>
      </section>

      {DEPLOYED && !DEMO && (
        <section>
          <h2>Contracts</h2>
          <dl className="ix-kv">
            <div><dt>Factory</dt><dd><Copy value={ADDRESSES.factory} full /></dd></div>
            <div><dt>Hook</dt><dd><Copy value={ADDRESSES.hook} full /></dd></div>
            <div><dt>Router</dt><dd><Copy value={ADDRESSES.router} full /></dd></div>
            <div><dt>Network</dt><dd>{env.chainName} · {env.chainId}</dd></div>
            {BRAND.x && <div><dt>X</dt><dd><a className="acc" href={BRAND.x} target="_blank" rel="noreferrer">{BRAND.x.replace("https://x.com/", "@")}</a></dd></div>}
          </dl>
        </section>
      )}
    </main>
  );
}
