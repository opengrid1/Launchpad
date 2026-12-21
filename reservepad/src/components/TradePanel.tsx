import { useState } from "react";
import { coins, eth, ethUsd, pct, signedPct } from "../format";
import { RULES, type Ev, type Sim } from "../sim/engine";
import { trade, usePosition, type CoinDef } from "../sim/store";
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

/**
 * Buy or sell the coin. While the site is a preview the wallet is pretend: it starts with a few ETH,
 * and what it buys and sells moves this coin's simulated pool like anyone else's trade.
 */
export function TradePanel({ def, sim }: { def: CoinDef; sim: Sim }) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [text, setText] = useState("");
  const [said, setSaid] = useState("");
  const pos = usePosition(def.id);
  const buying = side === "buy";
  const amount = Number(text) > 0 ? Number(text) : 0;
  const have = buying ? pos.eth : pos.coins;
  const q = amount > 0 ? sim.quote(side, amount) : null;
  const short = amount > have + 1e-12;
  const pick = (s: "buy" | "sell") => { setSide(s); setText(""); };
  // Rounded down, so a chip never asks for more than the wallet holds: ETH to six places, coins to whole coins.
  const fill = (v: number) => { const r = buying ? Math.floor(v * 1e6) / 1e6 : Math.floor(v); setText(r > 0 ? String(r) : ""); };
  const go = () => {
    if (!q || short) return;
    const evs = trade(def.id, side, amount);
    if (evs.length) { setSaid(recap(evs, def.symbol)); setText(""); }
  };
  const value = pos.coins * sim.price, gain = pos.cost > 0 ? value / pos.cost - 1 : 0;
  const answer = !q ? "" : q.reserve.kind === "catch" ? `buys back about ${eth(q.reserve.eth, 4)} ETH`
    : q.reserve.kind === "release" ? `sells about ${eth(q.reserve.eth, 4)} ETH into it`
    : buying ? "stays out" : Math.abs(q.move) < RULES.catchTrigger ? `stays out under ${pct(RULES.catchTrigger, 1)}` : "has nothing to spend";

  return (
    <section className={`trade ${side}`} aria-label={`Trade ${def.symbol}`}>
      <div className="trade-tabs" role="tablist">
        <button role="tab" aria-selected={buying} className={buying ? "on" : ""} onClick={() => pick("buy")}>Buy</button>
        <button role="tab" aria-selected={!buying} className={!buying ? "on" : ""} onClick={() => pick("sell")}>Sell</button>
      </div>

      <label className={`trade-amt${short ? " bad" : ""}`}>
        <span className="trade-amt-h"><span>{buying ? "You pay" : "You sell"}</span><span>Balance <b>{buying ? `${eth(pos.eth, 4)} ETH` : `${coins(pos.coins)} ${def.symbol}`}</b></span></span>
        <span className="trade-amt-row">
          <input value={text} onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))} placeholder="0.0" inputMode="decimal" aria-label={buying ? "Amount of ETH to pay" : `Amount of ${def.symbol} to sell`} />
          <span className="trade-unit">{buying ? <><EthLogo size={20} />ETH</> : <><Disc def={def} size={20} />{def.symbol}</>}</span>
        </span>
      </label>

      <div className="trade-chips">
        {buying
          ? BUY_CHIPS.map((v) => <button key={v} type="button" onClick={() => fill(v)}>{v}</button>)
          : SELL_CHIPS.map((v) => <button key={v} type="button" disabled={pos.coins <= 0} onClick={() => fill(pos.coins * v)}>{v === 1 ? "Max" : pct(v, 0)}</button>)}
        {buying && <button type="button" onClick={() => fill(pos.eth)}>Max</button>}
      </div>

      <dl className="trade-quote">
        <div><dt>You receive</dt><dd className="trade-out">{q ? (buying ? `${coins(q.out)} ${def.symbol}` : `${eth(q.out, 5)} ETH`) : "—"}{q && <small>{ethUsd(buying ? q.out * sim.price : q.out)}</small>}</dd></div>
        <div><dt>Price impact</dt><dd className={q ? (q.move >= 0 ? "up" : "down") : ""}>{q ? signedPct(q.move) : "—"}</dd></div>
        <div><dt>Trade fee · {def.taxBps / 100}%</dt><dd>{q ? `${eth(q.fee, 5)} ETH` : "—"}</dd></div>
        <div><dt>The reserve</dt><dd className={q && q.reserve.kind !== "none" ? `k-${q.reserve.kind}` : ""}>{q ? answer : "—"}</dd></div>
      </dl>

      <button type="button" className="trade-go" disabled={!q || short} onClick={go}>
        {short ? `Not enough ${buying ? "ETH" : def.symbol}` : amount > 0 ? `${buying ? "Buy" : "Sell"} ${def.symbol}` : "Enter an amount"}
      </button>
      <p className="trade-note">Pretend wallet · nothing is sent</p>

      {said && <p className="trade-said" aria-live="polite">{said}</p>}

      {pos.coins > 0 && (
        <dl className="trade-pos">
          <div><dt>You hold</dt><dd>{coins(pos.coins)} {def.symbol}</dd></div>
          <div><dt>Worth</dt><dd>{eth(value, 4)} ETH <small>{ethUsd(value)}</small></dd></div>
          <div><dt>Since you bought</dt><dd className={gain >= 0 ? "up" : "down"}>{signedPct(gain)}</dd></div>
        </dl>
      )}
    </section>
  );
}
