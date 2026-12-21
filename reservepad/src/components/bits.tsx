import { RULES, type Ev, type Kind, type Sim } from "../sim/engine";
import type { CoinDef } from "../sim/store";
import { ago, coins, eth, ethUsd, pct, signedPct } from "../format";

export const KIND: Record<Kind, { label: string; cls: string }> = {
  buy: { label: "Buy", cls: "k-buy" },
  sell: { label: "Sell", cls: "k-sell" },
  catch: { label: "Catch", cls: "k-catch" },
  release: { label: "Release", cls: "k-release" },
  burn: { label: "Burn", cls: "k-burn" },
};

/** A sample coin has no image: a disc in its own hue with its first letter. */
export function Disc({ def, size = 36 }: { def: CoinDef; size?: number }) {
  return <span className="disc" style={{ width: size, height: size, fontSize: size * 0.44, background: `oklch(0.9 0.07 ${def.hue})`, color: `oklch(0.33 0.09 ${def.hue})` }} aria-hidden="true">{def.symbol[0]}</span>;
}

/** What the reserve holds, ETH against coin, with the limit the coin's side may not pass. */
export function Meter({ sim }: { sim: Sim }) {
  const share = sim.reserveCoinShare;
  return (
    <div className="meter">
      <div className="meter-bar" role="img" aria-label={`${pct(1 - share, 0)} of the reserve is ETH, ${pct(share, 0)} is the coin`}>
        <span className="meter-eth" style={{ width: `${(1 - share) * 100}%` }} />
        <span className="meter-coin" style={{ width: `${share * 100}%` }} />
        <i className="meter-cap" style={{ left: `${(1 - RULES.maxCoinShare) * 100}%` }} title={`The coin is never more than ${pct(RULES.maxCoinShare, 0)} of the reserve`} />
      </div>
      <div className="meter-legend">
        <span><i className="dot d-eth" />{eth(sim.reserveEth)} ETH <em>{pct(1 - share, 0)}</em></span>
        <span><i className="dot d-coin" />{coins(sim.reserveCoins)} coins <em>{pct(share, 0)}</em></span>
      </div>
    </div>
  );
}

export function Feed({ events, symbol, limit = 40, now }: { events: Ev[]; symbol: string; limit?: number; now: number }) {
  const rows = events.slice(-limit).reverse();
  if (!rows.length) return <p className="empty">No moves yet.</p>;
  return (
    <ol className="feed">
      {rows.map((e) => (
        <li key={e.id} className={KIND[e.kind].cls}>
          <span className="chip">{KIND[e.kind].label}</span>
          <span className="feed-amt"><b>{eth(e.eth, 4)}</b> ETH <small>{ethUsd(e.eth)}</small></span>
          <span className="feed-coins">{coins(e.coins)} {symbol}</span>
          <span className={`feed-move ${e.move >= 0 ? "up" : "down"}`}>{signedPct(e.move)}</span>
          <span className="feed-by">{e.by}</span>
          <time>{ago(e.t, now)}</time>
        </li>
      ))}
    </ol>
  );
}
