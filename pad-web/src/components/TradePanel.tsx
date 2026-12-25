import { LAB } from "../lib/skin";
import { getSettings } from "../lib/labSettings";
import { formatUnits } from "viem";
import { useEffect, useMemo, useState } from "react";
import { A } from "../config";
import { erc20Abi, lensAbi, routerAbi } from "../abi";
import { pc } from "../lib/chain";
import type { Account, Coin, Market } from "../lib/coins";
import { errorText } from "../lib/errors";
import { amount, num, parseAmount, pct, sameAddr, units } from "../lib/format";
import { routeTo } from "../lib/routes";
import { connect, sendTx, useWallet } from "../lib/wallet";
import { Button, Input, Notice, Seg } from "./ui";

const MAX = 2n ** 256n - 1n;
/** What a trade would return. A trade along an ETH route only knows what comes out at the end. */
type Quote = { out: bigint; quoteAmount?: bigint; coinAmount?: bigint };

/** Buy and sell one market of a coin, with a live quote that includes every fee. */
export function TradePanel({ coin, market, account, initialSide = "buy" }: { coin: Coin; market: Market; account?: Account; initialSide?: "buy" | "sell" }) {
  const w = useWallet();
  const [side, setSide] = useState<"buy" | "sell">(initialSide);
  const [text, setText] = useState("");
  const [slip, setSlip] = useState(LAB ? getSettings().slippage : 100); // bps
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);

  const mi = coin.markets.findIndex((m) => m.poolId === market.poolId);
  const isEth = sameAddr(market.quote, A.weth);
  // a pair that is not ETH can still trade in ETH when there is a route to its asset
  const route = useMemo(() => (isEth ? null : routeTo(market.quote)), [isEth, market.quote]);
  const [payEth, setPayEth] = useState(true);
  const routed = !!route && payEth;
  const inEth = isEth || routed;
  const quoteSym = market.quoteSymbol.replace(/^WETH$/, "ETH");
  const paySymbol = side === "buy" ? (inEth ? "ETH" : quoteSym) : coin.symbol;
  const payDecimals = side === "buy" ? (inEth ? 18 : market.quoteDecimals) : 18;
  const balance = !account ? undefined : side === "sell" ? account.coinBalance : inEth ? account.nativeBalance : account.quoteBalances[mi];
  const amountIn = parseAmount(text, payDecimals);

  // a fresh quote a moment after the amount settles
  useEffect(() => {
    setQuote(null);
    setQuoteErr(null);
    if (!amountIn || amountIn === 0n) return;
    let alive = true;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        if (routed) {
          // the router runs the whole path and undoes it: ETH in to coins out, or coins in to ETH out
          const { result } = await pc.simulateContract({
            address: A.router, abi: routerAbi, functionName: "previewVia", args: [coin.address, market.quote, route!, side === "buy", amountIn], account: w.address,
          });
          if (alive) setQuote({ out: result });
        } else {
          const { result } = await pc.simulateContract({
            address: A.lens, abi: lensAbi, functionName: "quote", args: [coin.address, market.quote, side === "buy", -amountIn], account: w.address,
          });
          if (alive) setQuote({ out: side === "buy" ? result[1] : result[0], quoteAmount: result[0], coinAmount: result[1] });
        }
      } catch (err) {
        if (alive) setQuoteErr(errorText(err));
      } finally {
        if (alive) setQuoting(false);
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [text, side, market.poolId, coin.address, w.address, payDecimals, routed]); // eslint-disable-line react-hooks/exhaustive-deps

  const out = quote?.out;
  const outDecimals = side === "buy" ? 18 : inEth ? 18 : market.quoteDecimals;
  const outSymbol = side === "buy" ? coin.symbol : inEth ? "ETH" : quoteSym;
  const minOut = out != null ? (out * BigInt(10_000 - slip)) / 10_000n : 0n;
  const impact = useMemo(() => {
    if (!quote || quote.quoteAmount == null || !quote.coinAmount || market.price === 0) return undefined;
    const exec = units(quote.quoteAmount, market.quoteDecimals) / units(quote.coinAmount);
    return side === "buy" ? exec / market.price - 1 : 1 - exec / market.price;
  }, [quote, market, side]);

  const tooMuch = balance != null && amountIn != null && amountIn > balance;
  const fees = 100 + market.hookTaxBps + (side === "buy" ? market.snipeBpsNow : 0);

  const submit = async () => {
    if (!w.address) return connect();
    if (!amountIn || !out) return;
    const to = w.address;
    if (routed) {
      if (side === "buy") {
        if (await sendTx(`Buy ${coin.symbol}`, { address: A.router, abi: routerAbi, functionName: "buyVia", args: [coin.address, market.quote, route!, minOut, to], value: amountIn })) setText("");
        return;
      }
      if ((account?.coinAllowanceRouter ?? 0n) < amountIn) {
        if (!(await sendTx(`Approve ${coin.symbol}`, { address: coin.address, abi: erc20Abi, functionName: "approve", args: [A.router, MAX] }))) return;
      }
      if (await sendTx(`Sell ${coin.symbol}`, { address: A.router, abi: routerAbi, functionName: "sellVia", args: [coin.address, market.quote, amountIn, route!, minOut, to] })) setText("");
      return;
    }
    if (side === "buy") {
      if (isEth) {
        if (await sendTx(`Buy ${coin.symbol}`, { address: A.router, abi: routerAbi, functionName: "buy", args: [coin.address, minOut, to], value: amountIn })) setText("");
        return;
      }
      if ((account?.quoteAllowancesRouter[mi] ?? 0n) < amountIn) {
        if (!(await sendTx(`Approve ${market.quoteSymbol}`, { address: market.quote, abi: erc20Abi, functionName: "approve", args: [A.router, MAX] }))) return;
      }
      if (await sendTx(`Buy ${coin.symbol}`, { address: A.router, abi: routerAbi, functionName: "buyOn", args: [coin.address, market.quote, amountIn, minOut, to] })) setText("");
      return;
    }
    if ((account?.coinAllowanceRouter ?? 0n) < amountIn) {
      if (!(await sendTx(`Approve ${coin.symbol}`, { address: coin.address, abi: erc20Abi, functionName: "approve", args: [A.router, MAX] }))) return;
    }
    const req = isEth
      ? { address: A.router, abi: routerAbi, functionName: "sell", args: [coin.address, amountIn, minOut, to] }
      : { address: A.router, abi: routerAbi, functionName: "sellOn", args: [coin.address, market.quote, amountIn, minOut, to] };
    if (await sendTx(`Sell ${coin.symbol}`, req)) setText("");
  };

  const setShare = (share: number) => {
    if (balance == null) return;
    // leave a little ETH for gas when spending the whole native balance
    const reserve = side === "buy" && inEth ? 2n * 10n ** 15n : 0n;
    const v = (balance * BigInt(Math.round(share * 100))) / 100n;
    const use = share === 1 && v > reserve ? v - reserve : v;
    // the whole balance goes in exactly; a share of it is cut to a readable amount
    const exact = formatUnits(use, payDecimals);
    if (share === 1) return setText(exact);
    const [whole, frac = ""] = exact.split(".");
    const keep = whole.length > 3 ? 0 : whole === "0" ? 6 : 4;
    setText(keep ? `${whole}.${frac.slice(0, keep)}`.replace(/\.?0+$/, "") || "0" : whole);
  };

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
