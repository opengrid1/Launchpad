import { useEffect, useState } from "react";
import { formatEther, parseEther, type Address } from "viem";
import { useAccount } from "wagmi";
import { balances, buy, reason, sell } from "../chain/actions";
import { routeFor } from "../chain/coin";
import { refreshCoin, type CoinDef } from "../coins";
import { coins, eth, ethUsd, pct, signedPct } from "../format";
import { RULES, type CoinView, type Ev } from "../sim/engine";
import { trade, usePosition } from "../sim/store";
import { openWalletModal } from "../wallet";
import { Disc } from "./bits";
import { EthLogo } from "./logos";

const BUY_CHIPS = [0.01, 0.05, 0.1, 0.5];
const SELL_CHIPS = [0.25, 0.5, 0.75, 1];

/** What a trade did, in a sentence a person can check against the trades list. */
function recap(evs: Ev[], symbol: string) {
  const mine = evs.find((e) => e.by === "You");
  if (!mine) return "";
  const after = evs.filter((e) => e.id > mine.id);
  const c = after.find((e) => e.kind === "catch"), b = after.find((e) => e.kind === "burn"), r = after.find((e) => e.kind === "release");
  const parts = [`Your ${mine.kind === "sell" ? "sale" : "buy"} moved the price ${signedPct(mine.move)}.`];
  if (c) parts.push(`The reserve bought back ${eth(c.eth, 4)} ETH of it.`);
  if (b) parts.push(`${coins(b.coins)} ${symbol} were bought and burned.`);
  if (r) parts.push(`The reserve sold ${eth(r.eth, 4)} ETH worth into it.`);
  return parts.join(" ");
}

interface Wallet { eth: number; coins: number; cost: number; note: string; ready: boolean; action?: { label: string; go: () => void } }

/**
 * Buy or sell the coin. A coin on chain trades from the connected wallet, through the router. A sample coin
 * trades from a pretend wallet, and what it buys and sells moves that coin's simulated pool like anyone's trade.
 */
export function TradePanel({ def, sim, version }: { def: CoinDef; sim: CoinView; version: number }) {
  return def.live ? <LiveTrade def={def} sim={sim} version={version} /> : <SampleTrade def={def} sim={sim} />;
}

function SampleTrade({ def, sim }: { def: CoinDef; sim: CoinView }) {
  const pos = usePosition(def.id);
  const [said, setSaid] = useState("");
  return (
    <Panel def={def} sim={sim} said={said} busy="" wallet={{ ...pos, note: "Pretend wallet · nothing is sent", ready: true }}
      onTrade={async (side, amount) => { const evs = trade(def.id, side, amount); if (evs.length) setSaid(recap(evs, def.symbol)); return evs.length > 0; }} />
  );
}

function LiveTrade({ def, sim, version }: { def: CoinDef; sim: CoinView; version: number }) {
  const { address, isConnected } = useAccount();
  const [bal, setBal] = useState<{ eth: bigint; coins: bigint } | null>(null);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState("");
  const [nonce, setNonce] = useState(0);
  const coin = def.address as Address, pair = def.pair as Address, router = def.router as Address;
  useEffect(() => {
    if (!address) { setBal(null); return; }
    let on = true;
    balances(address, coin).then((b) => { if (on) setBal(b); }).catch(() => {});
    return () => { on = false; };
  }, [address, coin, version, nonce]);
  const routed = routeFor(pair) !== null;
  const wallet: Wallet = {
    eth: bal ? Number(formatEther(bal.eth)) : 0, coins: bal ? Number(formatEther(bal.coins)) : 0, cost: 0, ready: isConnected && routed,
    note: !routed ? `Trading this coin from here needs a way from ETH to ${def.pairTicker} on Ink, and there is none yet.` : isConnected ? "From your wallet, through the Inkbeat router · 3% slippage at most" : "Connect a wallet to trade",
    action: isConnected ? undefined : { label: "Connect wallet", go: () => void openWalletModal() },
  };
  const onTrade = async (side: "buy" | "sell", amount: number, all: boolean) => {
    setSaid(""); setBusy("Confirm in your wallet");
    try {
      if (side === "buy") await buy(router, coin, pair, parseEther(amount.toFixed(18)));
      // Selling all of it sells the exact balance, not the rounded figure in the box.
      else await sell(router, coin, pair, all && bal ? bal.coins : parseEther(amount.toFixed(18)), setBusy);
      setSaid(side === "buy" ? `Bought ${def.symbol} with ${eth(amount, 5)} ETH.` : `Sold ${coins(amount)} ${def.symbol}.`);
      setNonce((n) => n + 1);
      void refreshCoin(def.id);
      return true;
    } catch (e) { setSaid(reason(e)); return false; } finally { setBusy(""); }
  };
  return <Panel def={def} sim={sim} said={said} busy={busy} wallet={wallet} onTrade={onTrade} gas={0.00002} />;
}

function Panel({ def, sim, wallet, said, busy, onTrade, gas = 0 }: {
  def: CoinDef; sim: CoinView; wallet: Wallet; said: string; busy: string; gas?: number;
  onTrade: (side: "buy" | "sell", amount: number, all: boolean) => Promise<boolean>;
}) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [text, setText] = useState("");
  const buying = side === "buy";
  const amount = Number(text) > 0 ? Number(text) : 0;
  const have = buying ? wallet.eth : wallet.coins;
  const q = amount > 0 ? sim.quote(side, amount) : null;
  const short = wallet.ready && amount > have + 1e-12;
  const pick = (s: "buy" | "sell") => { setSide(s); setText(""); };
  // Rounded down, so a chip never asks for more than the wallet holds: ETH to six places, coins to whole coins.
  const fill = (v: number) => { const r = buying ? Math.floor(v * 1e6) / 1e6 : Math.floor(v); setText(r > 0 ? String(r) : ""); };
  const go = async () => {
    if (!q || short || busy) return;
    const all = !buying && amount >= Math.floor(wallet.coins) && wallet.coins > 0;
    if (await onTrade(side, amount, all)) setText("");
  };
  const value = wallet.coins * sim.price, gain = wallet.cost > 0 ? value / wallet.cost - 1 : 0;
  const answer = !q ? "" : q.reserve.kind === "catch" ? `buys back about ${eth(q.reserve.eth, 4)} ETH`
    : q.reserve.kind === "release" ? `sells about ${eth(q.reserve.eth, 4)} ETH into it`
    : buying ? "stays out" : Math.abs(q.move) < RULES.catchTrigger ? `stays out under ${pct(RULES.catchTrigger, 1)}` : "stays out";

  return (
    <section className={`trade ${side}`} aria-label={`Trade ${def.symbol}`}>
      <div className="trade-tabs" role="tablist">
        <button role="tab" aria-selected={buying} className={buying ? "on" : ""} onClick={() => pick("buy")}>Buy</button>
        <button role="tab" aria-selected={!buying} className={!buying ? "on" : ""} onClick={() => pick("sell")}>Sell</button>
      </div>

      <label className={`trade-amt${short ? " bad" : ""}`}>
        <span className="trade-amt-h"><span>{buying ? "You pay" : "You sell"}</span><span>Balance <b>{buying ? `${eth(wallet.eth, 4)} ETH` : `${coins(wallet.coins)} ${def.symbol}`}</b></span></span>
        <span className="trade-amt-row">
          <input value={text} onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))} placeholder="0.0" inputMode="decimal" aria-label={buying ? "Amount of ETH to pay" : `Amount of ${def.symbol} to sell`} />
          <span className="trade-unit">{buying ? <><EthLogo size={20} />ETH</> : <><Disc def={def} size={20} />{def.symbol}</>}</span>
        </span>
      </label>

      <div className="trade-chips">
        {buying
          ? BUY_CHIPS.map((v) => <button key={v} type="button" onClick={() => fill(v)}>{v}</button>)
          : SELL_CHIPS.map((v) => <button key={v} type="button" disabled={wallet.coins <= 0} onClick={() => fill(wallet.coins * v)}>{v === 1 ? "Max" : pct(v, 0)}</button>)}
        {buying && <button type="button" disabled={wallet.eth <= gas} onClick={() => fill(wallet.eth - gas)}>Max</button>}
      </div>

      <dl className="trade-quote">
        <div><dt>You receive</dt><dd className="trade-out">{q ? (buying ? `${coins(q.out)} ${def.symbol}` : `${eth(q.out, 5)} ETH`) : "—"}{q && <small>{ethUsd(buying ? q.out * sim.price : q.out)}</small>}</dd></div>
        <div><dt>Price impact</dt><dd className={q ? (q.move >= 0 ? "up" : "down") : ""}>{q ? signedPct(q.move) : "—"}</dd></div>
        <div><dt>Trade fee · {q && amount > 0 && def.live ? pct(q.fee / (buying ? amount : q.out + q.fee), 0) : `${def.taxBps / 100}%`}</dt><dd>{q ? `${eth(q.fee, 5)} ETH` : "—"}</dd></div>
        <div><dt>The reserve</dt><dd className={q && q.reserve.kind !== "none" ? `k-${q.reserve.kind}` : ""}>{q ? answer : "—"}</dd></div>
      </dl>

      {wallet.action
        ? <button type="button" className="trade-go" onClick={wallet.action.go}>{wallet.action.label}</button>
        : <button type="button" className="trade-go" disabled={!q || short || !wallet.ready || !!busy} onClick={() => void go()}>
            {busy || (short ? `Not enough ${buying ? "ETH" : def.symbol}` : amount > 0 ? `${buying ? "Buy" : "Sell"} ${def.symbol}` : "Enter an amount")}
          </button>}
      <p className="trade-note">{wallet.note}</p>

      {said && <p className="trade-said" aria-live="polite">{said}</p>}

      {wallet.coins > 0 && (
        <dl className="trade-pos">
          <div><dt>You hold</dt><dd>{coins(wallet.coins)} {def.symbol}</dd></div>
          <div><dt>Worth</dt><dd>{eth(value, 4)} ETH <small>{ethUsd(value)}</small></dd></div>
          {wallet.cost > 0 && <div><dt>Since you bought</dt><dd className={gain >= 0 ? "up" : "down"}>{signedPct(gain)}</dd></div>}
        </dl>
      )}
    </section>
  );
}
