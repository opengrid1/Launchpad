import { useMemo } from "react";
import { Link } from "react-router-dom";
import { CheckCircle, MinusCircle } from "@phosphor-icons/react";

import { env, isHidden } from "../lib/env";
import { usd } from "../lib/format";
import { useQuotes, useTokens } from "../lib/hooks";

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
        <h1>Stocks</h1>
        <p>Pair a coin with one of these tokenized stocks on {env.chainName}. Its pool is priced in the stock, and holder rewards are paid in it. A stock-paired coin is not the stock itself.</p>
      </header>
      <div className="k-panel k-stocks">
        <div className="k-srow h"><span>Stock</span><span>Price</span><span>Pool</span><span>Buy with ETH</span><span>Coins</span><span /></div>
        {isLoading && !quotes ? <div className="k-none">Loading</div> : stocks.length === 0 ? <div className="k-none">No stocks listed yet.</div> : stocks.map((q) => (
          <div className="k-srow" key={q.address}>
            <span className="nm"><i>{q.symbol.replace(/^w/i, "").replace(/x$/i, "").slice(0, 4).toUpperCase()}</i><b>{q.name}</b></span>
            <span className="num">{usd(q.usd)}</span>
            <span className="num dim">{q.liqUsd > 0 ? usd(q.liqUsd, { compact: true }) : "—"}</span>
            <span className={q.ethRoute ? "yes" : "no"}>{q.ethRoute ? <><CheckCircle weight="fill" />Yes</> : <><MinusCircle weight="fill" />Needs the stock</>}</span>
            <span className="num">{paired(q.address)}</span>
            <span><Link to="/launch" className="k-btn sm">Pair a coin</Link></span>
          </div>
        ))}
      </div>
    </main>
  );
}
