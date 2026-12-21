import { RULES, ETH_USD, SUPPLY, type Ev, type Kind, type Sim } from "../sim/engine";
import type { CoinDef } from "../sim/store";
import { coins, eth, pct, usd } from "../format";

/** People's trades are hollow and black. Only the reserve's three moves are filled and coloured. */
export const KIND: Record<Kind, { label: string; glyph: string; cls: string; sign: string }> = {
  buy: { label: "Buy", glyph: "△", cls: "k-buy", sign: "+" },
  sell: { label: "Sell", glyph: "▽", cls: "k-sell", sign: "−" },
  catch: { label: "Catch", glyph: "▲", cls: "k-catch", sign: "+" },
  burn: { label: "Burn", glyph: "◆", cls: "k-burn", sign: "+" },
  release: { label: "Release", glyph: "▼", cls: "k-release", sign: "−" },
};

/** A sample coin has no image: a disc in its own hue with its first letter. */
export function Disc({ def, size = 36 }: { def: CoinDef; size?: number }) {
  return <span className="disc" style={{ width: size, height: size, fontSize: size * 0.42, background: `oklch(0.93 0.05 ${def.hue})`, color: `oklch(0.42 0.12 ${def.hue})` }} aria-hidden="true">{def.symbol[0]}</span>;
}

/** A large figure. Its last `dim` digits are greyed, so the eye reads the part that matters first. */
export function Big({ v, digits = 3, dim = 1, unit }: { v: number; digits?: number; dim?: number; unit?: string }) {
  const s = v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const cut = Math.max(0, s.length - Math.min(dim, digits));
  return <span className="big">{s.slice(0, cut)}<i>{s.slice(cut)}</i>{unit && <small>{unit}</small>}</span>;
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
        <span>{eth(sim.reserveEth)} ETH <em>{pct(1 - share, 0)}</em></span>
        <span>{coins(sim.reserveCoins)} coins <em>{pct(share, 0)}</em></span>
      </div>
    </div>
  );
}

const clock = (t: number) => new Date(t * 1000).toLocaleTimeString("en-GB", { hour12: false });

export function Feed({ events, limit = 40 }: { events: Ev[]; limit?: number }) {
  const rows = events.slice(-limit).reverse();
  if (!rows.length) return <p className="empty">No moves yet.</p>;
  return (
    <ol className="feed">
      {rows.map((e) => {
        const k = KIND[e.kind];
        return (
          <li key={e.id} className={k.cls}>
            <time>{clock(e.t)}</time>
            <span className="feed-kind"><i aria-hidden="true">{k.glyph}</i>{e.by === "You" ? `Your ${k.label.toLowerCase()}` : k.label}</span>
            <span className="feed-amt">{k.sign}{eth(e.eth, 4)} ETH</span>
            <span className="feed-cap">{usd(e.price * SUPPLY * ETH_USD)}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function Legend() {
  return (
    <p className="legend">
      {(["buy", "sell", "catch", "burn", "release"] as const).map((k) => <span key={k} className={KIND[k].cls}><i aria-hidden="true">{KIND[k].glyph}</i>{KIND[k].label}</span>)}
      <span className="legend-note">Hollow marks are people. Filled marks are the reserve.</span>
    </p>
  );
}
