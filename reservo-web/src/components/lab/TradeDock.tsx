import { pairInfo } from "../../lib/pairs";
import { LP, NATIVE } from "../../config";
import { SIGN_IN } from "../../lib/wallet";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatUnits } from "viem";
import { AssetDot, Notice } from "../ui";
import type { Account, Coin, Market } from "../../lib/coins";
import { amount, num, pct, units, usd } from "../../lib/format";
import { SLIPPAGES } from "../../lib/labSettings";
import { useTrade } from "../../lib/useTrade";
import { LabClose } from "./icons";

/** Sums in dollars a buyer can put in with one press, when the asset's dollar price is known. */
const SUMS = [10, 50, 100];
const SHARES = [0.25, 0.5, 0.75];

/** A dollar sum as an amount of an asset, cut to a readable length. */
function inAsset(sum: number, assetUsd: number) {
  const v = sum / assetUsd;
  return v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toPrecision(3).replace(/\.?0+$/, "");
}

/** The form for one trade: a large amount, what it returns, a few sums to press, and the terms. */
function TradeForm({ coin, market, account, side, onClose }: { coin: Coin; market: Market; account?: Account; side: "buy" | "sell"; onClose: () => void }) {
  const t = useTrade({ coin, market, account, initialSide: side });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
  // a long amount is set smaller, so the whole of it stays in the row beside its unit
  const row = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const see = () => setRoom(el.clientWidth - (el.querySelector("span")?.clientWidth ?? 50) - 16);
    see();
    const ro = new ResizeObserver(see);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the dollar price of what is paid in: the pair's own, or ETH's from this token's ETH market
  const ethMarket = coin.markets.find((m) => pairInfo(m.quoteSymbol).kind === "native");
  const payUsd = t.side === "sell" ? market.priceUsd : t.inEth ? (t.isEth ? market.quoteUsd : ethMarket?.quoteUsd ?? 0) : market.quoteUsd;
  const typed = t.amountIn ? units(t.amountIn, t.payDecimals) : 0;
  const worth = payUsd > 0 && typed > 0 ? usd(typed * payUsd) : null;
  const has = t.balance != null && t.balance > 0n;
  const all = () => {
    if (t.balance == null) return;
    // the whole balance, less a little ETH for gas when ETH is what is spent
    const reserve = t.side === "buy" && t.inEth ? 2n * 10n ** 15n : 0n;
    t.setText(formatUnits(t.balance > reserve ? t.balance - reserve : t.balance, t.payDecimals));
  };

  const base = room > 380 ? 64 : 54;
  const fit = room > 0 && t.text.length * base * 0.6 > room ? Math.max(16, Math.floor(room / (t.text.length * 0.6))) : undefined;

  return (
    <>
      <header className="lt-head">
        <h2>{t.side === "buy" ? "Buy" : "Sell"} {coin.symbol}</h2>
        <button type="button" className="lt-close" aria-label="Close" onClick={onClose}><LabClose size={20} /></button>
      </header>

      <div className="lt-amount" ref={row} onClick={() => input.current?.focus()}>
        {/* the field is as wide as what is typed: a hidden copy of the text sets the width, in every browser */}
        <div className="lt-size" data-value={t.text || "0"} style={{ fontSize: fit }}>
          <input ref={input} value={t.text} placeholder="0" inputMode="decimal" spellCheck={false} autoComplete="off" autoCorrect="off" aria-label={`Amount in ${t.paySymbol}`} onChange={(e) => t.setText(e.target.value.replace(/[^0-9.]/g, ""))} />
        </div>
        <span>{t.paySymbol}</span>
      </div>
      <p className="lt-get">
        {worth && <><b>{worth}</b><i>·</i></>}
        {LP && t.side === "buy" ? "Your position holds about" : "You get"} <b>{t.quoting ? "…" : t.out != null ? amount(t.out, t.outDecimals, 6) : "0"}</b> {t.outSymbol}
      </p>
      {LP && t.side === "buy" && <p className="lt-lp">A buy gives you a liquidity position: these {t.outSymbol}, with about as much again in {NATIVE} beside them in the pool. It earns 1% of every trade, and you can close it at any time.</p>}

      <div className="lt-sums">
        {t.side === "buy" && payUsd > 0
          ? SUMS.map((s) => <button key={s} type="button" onClick={() => t.setText(inAsset(s, payUsd))}>${s}</button>)
          : SHARES.map((s) => <button key={s} type="button" disabled={!has} onClick={() => t.setShare(s)}>{s * 100}%</button>)}
        <button type="button" disabled={!has} onClick={all}>Max</button>
      </div>

      <dl className="lt-rows">
        <div>
          <dt>{t.side === "buy" ? "Pay with" : "Receive"}</dt>
          <dd>
            {t.route ? (
              <span className="lt-seg" role="radiogroup" aria-label={t.side === "buy" ? "Pay with" : "Receive"}>
                <button type="button" role="radio" aria-checked={t.payEth} className={t.payEth ? "on" : ""} onClick={() => { t.setPayEth(true); t.setText(""); }}>{NATIVE}</button>
                <button type="button" role="radio" aria-checked={!t.payEth} className={!t.payEth ? "on" : ""} onClick={() => { t.setPayEth(false); t.setText(""); }}>{t.quoteSym}</button>
              </span>
            ) : <span className="lt-asset"><AssetDot symbol={t.isEth ? NATIVE : t.quoteSym} />{t.isEth ? NATIVE : t.quoteSym}</span>}
          </dd>
        </div>
        <div>
          <dt>Slippage</dt>
          <dd>
            <span className="lt-seg" role="radiogroup" aria-label="Slippage">
              {SLIPPAGES.map((b) => <button key={b} type="button" role="radio" aria-checked={t.slip === b} className={t.slip === b ? "on" : ""} onClick={() => t.setSlip(b)}>{b / 100}%</button>)}
            </span>
          </dd>
        </div>
      </dl>

      <ul className="lt-terms">
        <li title="The base fee, this token's creator fee, and the opening tax on buys while it lasts"><span>Fee</span><b>{pct(t.fees)}{market.dynMaxBps > 0 ? ` to ${pct(100 + market.dynMaxBps)}` : ""}</b></li>
        {t.out != null && <li><span>Least you accept</span><b>{amount(t.minOut, t.outDecimals, 6)} {t.outSymbol}</b></li>}
        {t.impact != null && <li className={t.impact > 0.1 ? "warn" : ""}><span>Cost against the pool price</span><b>{(t.impact * 100).toFixed(2)}%</b></li>}
        <li><span>Balance</span><b>{t.balance != null ? `${amount(t.balance, t.payDecimals)} ${t.paySymbol}` : "—"}</b></li>
      </ul>

      {t.quoteErr && <Notice kind="warn">{t.quoteErr}</Notice>}
      {t.side === "buy" && market.snipeBpsNow > 0 && <Notice kind="warn">Opening tax: buys pay an extra {pct(market.snipeBpsNow)} right now. It fades to zero shortly after launch.</Notice>}

      <button type="button" className={`lt-go ${t.side}`} onClick={() => void t.submit()} disabled={!!t.w.address && (!t.amountIn || !t.out || t.tooMuch || !!t.quoteErr)}>
        {!t.w.address ? (SIGN_IN ? "Sign in to trade" : "Connect wallet") : t.tooMuch ? `Not enough ${t.paySymbol}` : t.side === "buy" ? `Buy ${coin.symbol}` : `Sell ${coin.symbol}`}
      </button>
      <p className="lt-note">
        Fees are charged in {t.isEth ? NATIVE : t.quoteSym} only, never in {coin.symbol}. {num(units(market.quoteReserve, market.quoteDecimals))} {t.quoteSym} in the pool.
        {t.routed && ` Your ${NATIVE} is swapped to ${t.quoteSym} on the way ${t.side === "buy" ? "in" : "out"}, through other pools that take their own small fee.`}
      </p>
    </>
  );
}

/**
 * Trading on a token's page: a button that stays at the foot of the screen, and the form it opens
 * in its place. Sell is offered once the wallet holds the token.
 */
export function LabTradeDock({ coin, market, account, sheet, setSheet }: { coin: Coin; market: Market; account?: Account; sheet: "buy" | "sell" | null; setSheet: (s: "buy" | "sell" | null) => void }) {
  const holds = (account?.coinBalance ?? 0n) > 0n;
  // the page behind does not scroll while the form is open
  useEffect(() => {
    if (!sheet) return;
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = was; };
  }, [sheet]);
  // drawn on the page itself, outside the token's own layer, so nothing on the page can come over it
  return createPortal(
    <>
      <div className={`lab-dock ${sheet ? "away" : ""}`}>
        <button type="button" className="buy" onClick={() => setSheet("buy")}>Buy</button>
        {holds && <button type="button" className="sell" onClick={() => setSheet("sell")}>Sell</button>}
      </div>
      {sheet && (
        <div className="lab-trade-back" onClick={() => setSheet(null)}>
          <section className="lab-trade" role="dialog" aria-modal aria-label={`${sheet === "buy" ? "Buy" : "Sell"} ${coin.symbol}`} onClick={(e) => e.stopPropagation()}>
            <TradeForm key={sheet} coin={coin} market={market} account={account} side={sheet} onClose={() => setSheet(null)} />
          </section>
        </div>
      )}
    </>,
    document.body,
  );
}
