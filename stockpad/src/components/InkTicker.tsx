import { useQuotes } from "../lib/hooks";
import { usd } from "../lib/format";
import { STOCKS } from "../lib/stocks";

/** The tape under Inkreum's header: every stock a coin can be paired with, at its current price. */
export function InkTicker() {
  const { data: quotes } = useQuotes();
  const live = new Map((quotes ?? []).map((q) => [q.address.toLowerCase(), q.usd]));
  const items = STOCKS.map((s) => ({ ticker: s.ticker, name: s.name, usd: live.get(s.address) || s.usd }));
  if (items.length === 0) return null;
  const row = (hidden: boolean) => (
    <div className="ik-tape-row" aria-hidden={hidden}>
      {items.map((s) => <span key={s.ticker} className="ik-tape-item"><b>{s.ticker}</b><i>{s.name}</i><em>{usd(s.usd)}</em></span>)}
    </div>
  );
  return <div className="ik-tape" aria-label="Stocks you can pair a coin with">{row(false)}{row(true)}</div>;
}
