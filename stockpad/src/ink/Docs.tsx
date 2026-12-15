import { Copy } from "../components/Copy";
import { ADDRESSES, BRAND, DEMO, DEPLOYED, env, FEES } from "../lib/env";
import { useQuotes } from "../lib/hooks";

/** Inkreum's docs: what happens, what it costs, where the contracts are. */
export default function Docs() {
  const { data: quotes } = useQuotes();
  const stocks = quotes?.filter((q) => q.approved && !q.isNative).length ?? 0;
  const steps: [string, string][] = [
    ["Launch", "One transaction creates a 1B supply coin and its Uniswap V4 pool, paired with ETH or a stock."],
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
          <div><dt>Trade fee</dt><dd>{FEES.taxPct}%</dd></div>
          <div><dt>To holders</dt><dd>{FEES.holderPct}%</dd></div>
          <div><dt>To the platform</dt><dd>{FEES.platformPct}%</dd></div>
          <div><dt>Paid in</dt><dd>ETH, or the stock for a stock pair</dd></div>
          <div><dt>When</dt><dd>On your own trades and transfers, and in turn on every swap</dd></div>
          <div><dt>Smallest payout</dt><dd>About $0.10; less waits until it adds up</dd></div>
          <div><dt>First 20 seconds</dt><dd>Fee starts at 99% and falls to {FEES.taxPct}%; 3% of supply per wallet for three blocks</dd></div>
          <div><dt>Stocks</dt><dd>{stocks > 0 ? `${stocks} to pair with` : "Listed at launch"}</dd></div>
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
