import { useSyncExternalStore } from "react";
import { Crowd, history, rng, Sim, type Ev, type Fees } from "./engine";

/** The sample coins of the preview. None of them exists anywhere. */
export interface CoinDef extends Fees {
  id: string; name: string; symbol: string; seed: number; hue: number; hours: number; trades: number; about: string;
  /** Set for a coin on chain: its address, picture, pair, creator and links. A sample has none of these. */
  live?: boolean; official?: boolean; address?: string; router?: string; factory?: string; lpLocked?: boolean; image?: string; pairTicker?: string; pair?: string; creator?: string; x?: string; site?: string; tg?: string; createdAt?: number;
}

export const COINS: CoinDef[] = [
  { id: "boat", name: "Paper Boat", symbol: "BOAT", seed: 4127, hue: 268, hours: 9, trades: 640, taxBps: 200, about: "Folded from a receipt. Floats longer than it should." },
  { id: "tide", name: "Low Tide", symbol: "TIDE", seed: 9051, hue: 190, hours: 20, trades: 780, taxBps: 300, about: "Shows you who was swimming without a reserve." },
  { id: "wind", name: "Second Wind", symbol: "WIND", seed: 2718, hue: 32, hours: 5, trades: 420, taxBps: 200, about: "Gets up after every dump. So far." },
  { id: "moss", name: "Slow Moss", symbol: "MOSS", seed: 6630, hue: 140, hours: 31, trades: 560, taxBps: 100, about: "Grows on anything that holds still." },
  { id: "kiln", name: "Kiln", symbol: "KILN", seed: 1583, hue: 14, hours: 14, trades: 690, taxBps: 300, about: "Fired at a 3% fee." },
  { id: "noon", name: "High Noon", symbol: "NOON", seed: 7742, hue: 60, hours: 2.5, trades: 300, taxBps: 200, about: "Launched two and a half hours ago." },
];

interface Live { def: CoinDef; sim: Sim; crowd: Crowd; version: number; listeners: Set<() => void>; crowdTimer?: ReturnType<typeof setTimeout>; clock?: ReturnType<typeof setInterval> }
const lives = new Map<string, Live>();
const now = () => Date.now() / 1000;
/** The fixed moment every sample coin's history is run at, before it is moved to end now. */
const EPOCH = 1_800_000_000;

function live(id: string): Live | undefined {
  let l = lives.get(id);
  if (l) return l;
  const def = COINS.find((c) => c.id === id);
  if (!def) return undefined;
  const r = rng(def.seed), sim = new Sim(def, r, EPOCH - def.hours * 3600), crowd = new Crowd(r);
  history(sim, crowd, r, def.hours, def.trades, EPOCH);
  sim.shift(now() - EPOCH);
  l = { def, sim, crowd, version: 0, listeners: new Set() };
  lives.set(id, l);
  return l;
}

function bump(l: Live) { l.version++; l.listeners.forEach((f) => f()); }

/** While a page shows a coin, people keep trading it and its reserve keeps its own time. */
function crowdLoop(l: Live) {
  l.crowdTimer = setTimeout(() => { l.crowd.step(l.sim, now()); bump(l); crowdLoop(l); }, l.crowd.gap() * 1000);
}

function subscribe(l: Live, f: () => void) {
  l.listeners.add(f);
  if (!l.clock) {
    l.sim.advance(now());
    crowdLoop(l);
    l.clock = setInterval(() => { const before = l.sim.tot.ticks + l.sim.tot.burns; l.sim.advance(now()); if (l.sim.tot.ticks + l.sim.tot.burns !== before) bump(l); }, 200);
  }
  return () => {
    l.listeners.delete(f);
    if (!l.listeners.size) { clearTimeout(l.crowdTimer); clearInterval(l.clock); l.crowdTimer = l.clock = undefined; }
  };
}

/** A coin and its running simulation; re-renders the caller on every trade. */
export function useSample(id: string) {
  const l = live(id);
  useSyncExternalStore((f) => (l ? subscribe(l, f) : () => {}), () => l?.version ?? 0);
  return l ? { def: l.def, sim: l.sim, version: l.version } : undefined;
}

/** Every sample coin, live. */
export function useSamples() {
  const all = COINS.map((c) => live(c.id)!);
  useSyncExternalStore((f) => { const off = all.map((l) => subscribe(l, f)); return () => off.forEach((o) => o()); }, () => all.reduce((n, l) => n + l.version, 0));
  return all.map((l) => ({ def: l.def, sim: l.sim }));
}

/** The visitor's pretend wallet: ETH to start with, and what it holds of each sample coin and paid for it. Gone on reload. */
const wallet = { eth: 5, held: new Map<string, { coins: number; cost: number }>() };

/** The pretend wallet's ETH and its holding of one coin. Read it inside a component that already follows that coin. */
export function usePosition(id: string) {
  const h = wallet.held.get(id);
  return { eth: wallet.eth, coins: h?.coins ?? 0, cost: h?.cost ?? 0 };
}

/** The visitor's own trade on a sample coin, from the pretend wallet. `amount` is ETH for a buy and coins for a sell. */
export function trade(id: string, side: "buy" | "sell", amount: number): Ev[] {
  const l = live(id);
  if (!l || !(amount > 0)) return [];
  const h = wallet.held.get(id) ?? { coins: 0, cost: 0 };
  let evs: Ev[];
  if (side === "buy") {
    if (amount > wallet.eth + 1e-12) return [];
    evs = l.sim.buy(amount, "You", now());
    const mine = evs.find((e) => e.by === "You");
    wallet.eth = Math.max(0, wallet.eth - amount);
    h.coins += mine?.coins ?? 0; h.cost += amount;
  } else {
    // Selling all but a whole coin's worth of rounding sells all of it.
    const coins = amount >= h.coins - 1 ? h.coins : amount;
    if (!(coins > 0)) return [];
    evs = l.sim.sell(coins, "You", now());
    const gross = evs.find((e) => e.by === "You")?.eth ?? 0;
    wallet.eth += gross * (1 - l.def.taxBps / 10_000);
    h.cost *= 1 - coins / h.coins; h.coins -= coins;
    if (h.coins < 1) { h.coins = 0; h.cost = 0; }
  }
  wallet.held.set(id, h);
  bump(l);
  return evs;
}
