import { useMemo } from "react";
import { Link } from "react-router-dom";
import { CheckCircle, MinusCircle, Warning } from "@phosphor-icons/react";

import { env, isHidden, INK } from "../lib/env";
import { usd } from "../lib/format";
import { useQuotes, useTokens } from "../lib/hooks";
import { STOCKS, stockByAddress } from "../lib/stocks";

/** The stocks a coin can be paired with, and how many coins already are. */
export default function Stocks() {
  const { data: quotes, isLoading } = useQuotes();
  const { data: all } = useTokens();
  const tokens = useMemo(() => (all ?? []).filter((t) => !isHidden(t.address)), [all]);
  const stocks = (quotes ?? []).filter((q) => q.approved && !q.isNative);
  const paired = (a: string) => tokens.filter((t) => t.pair.address.toLowerCase() === a.toLowerCase()).length;
  return (
    <main className="k-page k-narrow">
      <header className="k-phead">
        <h1>{STOCKS.some((s) => s.kind === "crypto") ? "Stocks and Bitcoin" : "Stocks"}</h1>
        <p>Pair a coin with {STOCKS.some((s) => s.kind === "crypto") ? "Bitcoin or " : ""}one of these tokenized stocks on {env.chainName}. Its pool is priced in that asset, and {INK ? "the creator\u2019s fees are paid in it" : "holder rewards are paid in it"}. A paired coin is not the asset itself.</p>
      </header>
      <div className="k-panel k-stocks">
        <div className="k-srow h"><span>Stock</span><span>Price</span><span>Pool</span><span>Buy with ETH</span><span>Coins</span><span /></div>
        {isLoading && !quotes ? <div className="k-none">Loading</div> : stocks.length === 0 ? <div className="k-none">No stocks listed yet.</div> : stocks.map((q) => (
          <div className="k-srow" key={q.address}>
            <span className="nm"><i>{(stockByAddress(q.address)?.ticker ?? q.symbol.replace(/^w/i, "").replace(/x$/i, "")).slice(0, 5)}</i><b>{q.name}</b></span>
            <span className="num">{usd(q.usd)}</span>
            <span className="num dim">{q.liqUsd > 0 ? usd(q.liqUsd, { compact: true }) : "—"}</span>
            {(() => { const f = (stockByAddress(q.address) as { fill?: number } | undefined)?.fill; const thin = f != null ? f < 99 : q.liqUsd > 0 && q.liqUsd < 5000; return (
              <span className={!q.ethRoute ? "no" : thin ? "thin" : "yes"} title={f != null ? `A 0.3 ETH buy fills at about ${f}% of the pool price` : undefined}>{!q.ethRoute ? <><MinusCircle weight="fill" />Needs the stock</> : thin ? <><Warning weight="fill" />Thin pool</> : <><CheckCircle weight="fill" />Yes</>}</span>
            ); })()}
            <span className="num">{paired(q.address)}</span>
            <span><Link to={`/launch?pair=${q.address}`} className="k-btn sm">Pair a coin</Link></span>
          </div>
        ))}
      </div>
    </main>
  );
}
