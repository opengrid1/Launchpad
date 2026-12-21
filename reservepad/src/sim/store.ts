import { useSyncExternalStore } from "react";
import { Crowd, history, rng, Sim, type Ev, type Fees } from "./engine";

/** The sample coins of the preview. None of them exists anywhere. */
export interface CoinDef extends Fees { id: string; name: string; symbol: string; seed: number; hue: number; hours: number; trades: number; about: string }

export const COINS: CoinDef[] = [
  { id: "boat", name: "Paper Boat", symbol: "BOAT", seed: 4127, hue: 208, hours: 9, trades: 640, taxBps: 200, reserveBps: 6000, creatorBps: 2000, about: "Folded from a receipt. Floats longer than it should." },
  { id: "tide", name: "Low Tide", symbol: "TIDE", seed: 9051, hue: 168, hours: 20, trades: 780, taxBps: 300, reserveBps: 7000, creatorBps: 1000, about: "Shows you who was swimming without a reserve." },
  { id: "wind", name: "Second Wind", symbol: "WIND", seed: 2718, hue: 32, hours: 5, trades: 420, taxBps: 200, reserveBps: 5000, creatorBps: 3000, about: "Gets up after every dump. So far." },
  { id: "moss", name: "Slow Moss", symbol: "MOSS", seed: 6630, hue: 112, hours: 31, trades: 560, taxBps: 100, reserveBps: 6000, creatorBps: 2000, about: "Grows on anything that holds still." },
  { id: "kiln", name: "Kiln", symbol: "KILN", seed: 1583, hue: 14, hours: 14, trades: 690, taxBps: 300, reserveBps: 8000, creatorBps: 0, about: "Everything the creator would earn goes to the reserve." },
  { id: "noon", name: "High Noon", symbol: "NOON", seed: 7742, hue: 48, hours: 2.5, trades: 300, taxBps: 200, reserveBps: 6000, creatorBps: 2000, about: "Launched two and a half hours ago." },
];

interface Live { def: CoinDef; sim: Sim; crowd: Crowd; r: () => number; version: number; listeners: Set<() => void>; timer?: ReturnType<typeof setTimeout> }
const lives = new Map<string, Live>();
const now = () => Date.now() / 1000;

function live(id: string): Live | undefined {
  let l = lives.get(id);
  if (l) return l;
  const def = COINS.find((c) => c.id === id);
  if (!def) return undefined;
  const r = rng(def.seed), sim = new Sim(def), crowd = new Crowd(r);
  history(sim, crowd, r, def.hours, def.trades, now());
  l = { def, sim, crowd, r, version: 0, listeners: new Set() };
  lives.set(id, l);
  return l;
}

function bump(l: Live) { l.version++; l.listeners.forEach((f) => f()); }

/** While a page shows a coin, the crowd keeps trading it: one trade every one to four seconds. */
function run(l: Live) {
  l.timer = setTimeout(() => { l.crowd.step(l.sim, now()); bump(l); run(l); }, 1000 + l.r() * 3000);
}

function subscribe(l: Live, f: () => void) {
  l.listeners.add(f);
  if (!l.timer) run(l);
  return () => { l.listeners.delete(f); if (!l.listeners.size && l.timer) { clearTimeout(l.timer); l.timer = undefined; } };
}

/** A coin and its running simulation; re-renders the caller on every trade. */
export function useCoin(id: string) {
  const l = live(id);
  useSyncExternalStore((f) => (l ? subscribe(l, f) : () => {}), () => l?.version ?? 0);
  return l ? { def: l.def, sim: l.sim, version: l.version } : undefined;
}

/** Every sample coin, live. */
export function useCoins() {
  const all = COINS.map((c) => live(c.id)!);
  useSyncExternalStore((f) => { const off = all.map((l) => subscribe(l, f)); return () => off.forEach((o) => o()); }, () => all.reduce((n, l) => n + l.version, 0));
  return all.map((l) => ({ def: l.def, sim: l.sim }));
}

/** The visitor's own trade on a sample coin. `eth` is the size either way. */
export function trade(id: string, side: "buy" | "sell", eth: number): Ev[] {
  const l = live(id);
  if (!l) return [];
  const evs = side === "buy" ? l.sim.buy(eth, "You", now()) : l.sim.sell(eth / l.sim.price, "You", now());
  bump(l);
  return evs;
}
