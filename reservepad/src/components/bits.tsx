import { useEffect, useState } from "react";
import { ETH_USD, SUPPLY, type CoinView, type Ev, type Kind, type Level } from "../sim/engine";
import type { CoinDef } from "../sim/store";
import { eth, pct, usd } from "../format";

/** People's trades are hollow and grey. Only the reserve's own trades are filled and coloured. */
export const KIND: Record<Kind, { label: string; glyph: string; cls: string }> = {
  buy: { label: "Buy", glyph: "△", cls: "k-buy" },
  sell: { label: "Sell", glyph: "▽", cls: "k-sell" },
  tick: { label: "Tick", glyph: "•", cls: "k-tick" },
  catch: { label: "Catch", glyph: "▲", cls: "k-catch" },
  burn: { label: "Burn", glyph: "◆", cls: "k-burn" },
  release: { label: "Release", glyph: "▼", cls: "k-release" },
};

/** A coin's picture; without one (every sample, and a coin launched without), a disc in its own hue with its first letter. */
export function Disc({ def, size = 36 }: { def: CoinDef; size?: number }) {
  if (def.image) return <img className="disc" src={def.image} alt="" width={size} height={size} style={{ width: size, height: size }} />;
  return <span className="disc" style={{ width: size, height: size, fontSize: size * 0.42, background: `oklch(0.3 0.07 ${def.hue})`, color: `oklch(0.88 0.09 ${def.hue})` }} aria-hidden="true">{def.symbol[0]}</span>;
}

/** A large figure. Its last `dim` digits are greyed, so the eye reads the part that matters first. */
export function Big({ v, digits = 3, dim = 1, unit }: { v: number; digits?: number; dim?: number; unit?: string }) {
  const s = v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const cut = Math.max(0, s.length - Math.min(dim, digits));
  return <span className="big">{s.slice(0, cut)}<i>{s.slice(cut)}</i>{unit && <small>{unit}</small>}</span>;
}

const LEVEL: Record<Level, string> = { active: "Active", slowed: "Slowed", recent: "Easing", calm: "Calm", idle: "Idle" };
const every = (s: number) => (s >= 60 ? `every ${Math.round(s / 60)} min` : `every ${s} s`);

/** The countdown to the reserve's next tick, its pace, and what sets that pace. */
export function NextTick({ sim }: { sim: CoinView }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => { const id = setInterval(() => setNow(Date.now() / 1000), 100); return () => clearInterval(id); }, []);
  const pace = sim.pace(now), left = Math.max(0, sim.nextTick() - now);
  const lit = Math.min(5, Math.max(0, Math.ceil((1 - left / pace.every) * 5)));
  const share = Number.isFinite(pace.share) ? pct(pace.share, 0) : "all";
  const why = pace.level === "active" ? `People traded in ${pace.activeSeconds} of the last 60 seconds.`
    : pace.level === "slowed" ? `Ticks reached ${share} of people's volume of the last 10 minutes.`
    : pace.level === "recent" ? "People traded in the last minute."
    : pace.level === "calm" ? "Nobody has traded for a minute."
    : "Nobody has traded for an hour.";
  return (
    <section className="next" title={`${why} Ticks are ${share} of people's volume (10 min).`}>
      <h2 className="label">Next tick</h2>
      <p className="next-n">{left >= 100 ? Math.round(left) : left.toFixed(1)}<small>s</small></p>
      <p className="next-bar" aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <i key={i} className={i < lit ? "on" : ""} />)}</p>
      <p className="next-pace">{LEVEL[pace.level]} · {every(pace.every)}</p>
    </section>
  );
}

const clock = (t: number) => new Date(t * 1000).toLocaleTimeString("en-GB", { hour12: false });

export function Feed({ events, limit = 40 }: { events: Ev[]; limit?: number }) {
  const rows = events.slice(-limit).reverse();
  if (!rows.length) return <p className="empty">No trades yet.</p>;
  return (
    <ol className="feed">
      {rows.map((e) => {
        const k = KIND[e.kind];
        const label = e.kind === "tick" ? `Tick ${e.dir > 0 ? "buy" : "sell"}` : e.by === "You" ? `Your ${k.label.toLowerCase()}` : k.label;
        return (
          <li key={e.id} className={`${k.cls}${e.dir > 0 ? " in" : " out"}`}>
            <time>{clock(e.t)}</time>
            <span className="feed-kind"><i aria-hidden="true">{k.glyph}</i>{label}</span>
            <span className="feed-amt">{e.dir > 0 ? "+" : "−"}{eth(e.eth, 4)} ETH</span>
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
      {(["buy", "sell", "tick", "catch", "burn", "release"] as const).map((k) => <span key={k} className={KIND[k].cls}><i aria-hidden="true">{KIND[k].glyph}</i>{KIND[k].label}</span>)}
    </p>
  );
}
