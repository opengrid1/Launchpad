import { pairName } from "./pairs";
import { formatUnits } from "viem";
import { useEffect, useMemo, useState } from "react";
import { A, FLOOR, NATIVE } from "../config";
import { PAD, floorBuy, floorQuote, floorSell } from "./floor";
import { erc20Abi, lensAbi, routerAbi } from "../abi";
import { pc } from "./chain";
import type { Account, Coin, Market } from "./coins";
import { errorText } from "./errors";
import { parseAmount, sameAddr, units } from "./format";
import { getSettings } from "./labSettings";
import { routeTo } from "./routes";
import { LAB } from "./skin";
import { allowanceSeen, connect, sendTx, useWallet } from "./wallet";

const MAX = 2n ** 256n - 1n;
/** What a trade would return. A trade along an ETH route only knows what comes out at the end. */
type Quote = { out: bigint; quoteAmount?: bigint; coinAmount?: bigint };

/**
 * Everything a trade form needs for one market of a coin: the side, the amount as typed, a live quote
 * that includes every fee, the least to accept, and the sending of it. The form only draws it.
 */
export function useTrade({ coin, market, account, initialSide = "buy" }: { coin: Coin; market: Market; account?: Account; initialSide?: "buy" | "sell" }) {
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
  const quoteSym = pairName(market.quoteSymbol);
  const paySymbol = side === "buy" ? (inEth ? NATIVE : quoteSym) : coin.symbol;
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
        if (FLOOR) {
          const q = await floorQuote(coin, side === "buy", amountIn, w.address, account?.coinAllowanceRouter ?? 0n);
          if (alive) setQuote({ out: q.out });
        } else if (routed) {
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
  const outSymbol = side === "buy" ? coin.symbol : inEth ? NATIVE : quoteSym;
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
    if (FLOOR) {
      if (side === "buy") {
        if (await sendTx(`Buy ${coin.symbol}`, floorBuy(coin.address, amountIn, minOut, to))) setText("");
        return;
      }
      // the contract holds no standing allowance: a sale approves what it sells, and no more
      if ((account?.coinAllowanceRouter ?? 0n) < amountIn) {
        if (!(await sendTx(`Approve ${coin.symbol}`, { address: coin.address, abi: erc20Abi, functionName: "approve", args: [PAD(), amountIn] }))) return;
        await allowanceSeen(coin.address, to, PAD(), amountIn);
      }
      // with the approval in place the sale can be run on the live pool: the least to accept comes from that
      const exact = await floorQuote(coin, false, amountIn, to, amountIn).catch(() => null);
      const least = exact?.exact ? (exact.out * BigInt(10_000 - slip)) / 10_000n : minOut;
      if (await sendTx(`Sell ${coin.symbol}`, floorSell(coin.address, amountIn, least, to))) setText("");
      return;
    }
    if (routed) {
      if (side === "buy") {
        if (await sendTx(`Buy ${coin.symbol}`, { address: A.router, abi: routerAbi, functionName: "buyVia", args: [coin.address, market.quote, route!, minOut, to], value: amountIn })) setText("");
        return;
      }
      if ((account?.coinAllowanceRouter ?? 0n) < amountIn) {
        if (!(await sendTx(`Approve ${coin.symbol}`, { address: coin.address, abi: erc20Abi, functionName: "approve", args: [A.router, MAX] }))) return;
        await allowanceSeen(coin.address, to, A.router, amountIn);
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
        await allowanceSeen(market.quote, to, A.router, amountIn);
      }
      if (await sendTx(`Buy ${coin.symbol}`, { address: A.router, abi: routerAbi, functionName: "buyOn", args: [coin.address, market.quote, amountIn, minOut, to] })) setText("");
      return;
    }
    if ((account?.coinAllowanceRouter ?? 0n) < amountIn) {
      if (!(await sendTx(`Approve ${coin.symbol}`, { address: coin.address, abi: erc20Abi, functionName: "approve", args: [A.router, MAX] }))) return;
      await allowanceSeen(coin.address, to, A.router, amountIn);
    }
    const req = isEth
      ? { address: A.router, abi: routerAbi, functionName: "sell", args: [coin.address, amountIn, minOut, to] }
      : { address: A.router, abi: routerAbi, functionName: "sellOn", args: [coin.address, market.quote, amountIn, minOut, to] };
    if (await sendTx(`Sell ${coin.symbol}`, req)) setText("");
  };

  const setShare = (share: number) => {
    if (balance == null) return;
    // leave a little ETH for gas when spending the whole native balance
    const reserve = side === "buy" && inEth ? 2n * 10n ** 14n : 0n;
    const v = (balance * BigInt(Math.round(share * 100))) / 100n;
    const use = share === 1 && v > reserve ? v - reserve : v;
    // the whole balance goes in exactly; a share of it is cut to a readable amount
    const exact = formatUnits(use, payDecimals);
    if (share === 1) return setText(exact);
    const [whole, frac = ""] = exact.split(".");
    const keep = whole.length > 3 ? 0 : whole === "0" ? 6 : 4;
    setText(keep ? `${whole}.${frac.slice(0, keep)}`.replace(/\.?0+$/, "") || "0" : whole);
  };

  return {
    w, side, setSide, text, setText, slip, setSlip, quote, quoteErr, quoting, route, payEth, setPayEth, routed, inEth, isEth,
    quoteSym, paySymbol, payDecimals, balance, amountIn, out, outDecimals, outSymbol, minOut, impact, tooMuch, fees, submit, setShare,
  };
}
