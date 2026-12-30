import type { Account, Coin, Market } from "../lib/coins";
import { amount, num, pct, units } from "../lib/format";
import { useTrade } from "../lib/useTrade";
import { Button, Input, Notice, Seg } from "./ui";

/** Buy and sell one market of a coin, with a live quote that includes every fee. */
export function TradePanel({ coin, market, account, initialSide = "buy" }: { coin: Coin; market: Market; account?: Account; initialSide?: "buy" | "sell" }) {
  const {
    w, side, setSide, text, setText, slip, setSlip, quoteErr, quoting, route, payEth, setPayEth, routed, isEth,
    quoteSym, paySymbol, payDecimals, balance, amountIn, out, outDecimals, outSymbol, minOut, impact, tooMuch, fees, submit, setShare,
  } = useTrade({ coin, market, account, initialSide });

  return (
    <section className="card">
      <Seg
        block className="trade" value={side} onChange={(s) => { setSide(s); setText(""); }}
        options={[{ value: "buy", label: "Buy", className: "buy" }, { value: "sell", label: "Sell", className: "sell" }]}
      />
      {route && (
        <div className="spread mt small">
          <span className="faint">{side === "buy" ? "Pay with" : "Receive"}</span>
          <Seg value={payEth ? "eth" : "pair"} onChange={(v) => { setPayEth(v === "eth"); setText(""); }} options={[{ value: "eth", label: "ETH" }, { value: "pair", label: quoteSym }]} />
        </div>
      )}
      <div className="spread mt small">
        <span className="muted">{side === "buy" ? "You pay" : "You sell"}</span>
        <span className="faint">Balance <span className="num">{balance != null ? amount(balance, payDecimals) : "—"}</span></span>
      </div>
      <div className="mt-s"><Input big numeric value={text} onChange={setText} placeholder="0.0" suffix={paySymbol} /></div>
      <div className="row gap-s mt-s">
        {[0.25, 0.5, 0.75, 1].map((s) => (
          <button key={s} className="btn sm ghost grow" disabled={balance == null || balance === 0n} onClick={() => setShare(s)}>{s === 1 ? "Max" : `${s * 100}%`}</button>
        ))}
      </div>

      <dl className="kv mt">
        <dt>You receive</dt>
        <dd className="num">{quoting ? "…" : out != null ? `${amount(out, outDecimals, 6)} ${outSymbol}` : "—"}</dd>
        <dt>Fees</dt>
        <dd className="num" title="1% base + hook tax + the opening anti-snipe tax on buys">
          {pct(fees)}{market.dynMaxBps > 0 ? ` to ${pct(100 + market.dynMaxBps)}` : ""}
        </dd>
        {impact != null && <><dt>Cost against the pool price</dt><dd className={`num ${impact > 0.1 ? "warn" : ""}`}>{(impact * 100).toFixed(2)}%</dd></>}
        <dt>Least you accept</dt>
        <dd className="num">{out != null ? `${amount(minOut, outDecimals, 6)} ${outSymbol}` : "—"}</dd>
      </dl>
      <div className="spread mt small">
        <span className="faint">Slippage</span>
        <Seg value={slip} onChange={setSlip} options={[{ value: 50, label: "0.5%" }, { value: 100, label: "1%" }, { value: 300, label: "3%" }, { value: 1000, label: "10%" }]} />
      </div>

      {quoteErr && <div className="mt"><Notice kind="warn">{quoteErr}</Notice></div>}
      {side === "buy" && market.snipeBpsNow > 0 && (
        <div className="mt"><Notice kind="warn">Opening tax: buys pay an extra {pct(market.snipeBpsNow)} right now. It fades to zero shortly after launch.</Notice></div>
      )}
      <div className="mt">
        <Button block large kind={side} onClick={submit} disabled={!!w.address && (!amountIn || !out || tooMuch || !!quoteErr)}>
          {!w.address ? "Connect wallet" : tooMuch ? `Not enough ${paySymbol}` : side === "buy" ? `Buy ${coin.symbol}` : `Sell ${coin.symbol}`}
        </Button>
      </div>
      <p className="hint mt-s center">
        Fees are charged in {isEth ? "ETH" : quoteSym} only, never in {coin.symbol}. {num(units(market.quoteReserve, market.quoteDecimals))} {quoteSym} in the pool.
        {routed && ` Your ETH is swapped to ${quoteSym} on the way ${side === "buy" ? "in" : "out"}, through other pools that take their own small fee.`}
      </p>
    </section>
  );
}
