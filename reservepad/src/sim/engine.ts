/**
 * The reserve, simulated. There are no contracts yet: this file is the whole "chain" the preview
 * runs on. A coin trades in a constant-product pool against ETH; every trade by people pays the
 * coin's fee, and the coin's share of that fee funds its reserve, which makes three moves:
 *
 *   catch    a sale that drops the price by RULES.catchTrigger or more: the reserve buys part of it back
 *   burn     part of every fee waits in a burn budget and rides on the next catch; what it buys is destroyed
 *   release  a buy that lifts the price by RULES.releaseTrigger or more, while most of the reserve sits
 *            in the coin: the reserve sells part of that buy from its own stock, refilling its ETH
 *
 * The How it works page prints RULES as they are here, so the two cannot drift apart.
 */

export const SUPPLY = 1_000_000_000;
/** A fixed ETH price for the preview's dollar figures. */
export const ETH_USD = 1500;

export const RULES = {
  /** A sale must drop the price by this much to be caught. */
  catchTrigger: 0.015,
  /** The reserve buys back up to this share of what was sold. */
  catchShare: 0.5,
  /** One catch spends at most this share of the reserve's ETH. */
  catchMaxCash: 0.6,
  /** The coin never makes up more than this share of the reserve. */
  maxCoinShare: 0.7,
  /** This share of the reserve's fee income is set aside to burn. */
  burnShare: 0.2,
  /** One catch carries at most this share of the sale as burn. */
  burnPerCatch: 0.25,
  /** A buy must lift the price by this much to be sold into. */
  releaseTrigger: 0.015,
  /** The reserve sells up to this share of that buy. */
  releaseShare: 0.5,
  /** It only sells while the coin is more than this share of the reserve. */
  releaseMinCoinShare: 0.5,
} as const;

export type Kind = "buy" | "sell" | "catch" | "release" | "burn";
export interface Ev { id: number; t: number; kind: Kind; eth: number; coins: number; price: number; move: number; by: string }
export interface Tick { t: number; p: number }
export interface Fees { taxBps: number; reserveBps: number; creatorBps: number }

/** Small seeded generator (mulberry32), so a sample coin's history is the same on every visit. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Sim {
  poolEth = 1.2;
  poolCoins = SUPPLY;
  burned = 0;
  reserveEth = 0;
  reserveCoins = 0;
  burnBudget = 0;
  tot = { fees: 0, toReserve: 0, creator: 0, platform: 0, caught: 0, released: 0, burnSpent: 0, volPeople: 0, volReserve: 0, catches: 0, releases: 0, burns: 0 };
  events: Ev[] = [];
  ticks: Tick[] = [];
  private nextId = 1;

  constructor(readonly fees: Fees) {}

  /** ETH per coin. */
  get price() { return this.poolEth / this.poolCoins; }
  get supplyLeft() { return SUPPLY - this.burned; }
  get marketCapUsd() { return this.price * this.supplyLeft * ETH_USD; }
  /** Coins in people's wallets: everything not in the pool, the reserve or burned. */
  get held() { return Math.max(0, SUPPLY - this.burned - this.poolCoins - this.reserveCoins); }
  get reserveCoinValue() { return this.reserveCoins * this.price; }
  get reserveTotal() { return this.reserveEth + this.reserveCoinValue; }
  get reserveCoinShare() { const t = this.reserveTotal; return t > 0 ? this.reserveCoinValue / t : 0; }

  private swapIn(eth: number) { const k = this.poolEth * this.poolCoins; this.poolEth += eth; const c = k / this.poolEth; const out = this.poolCoins - c; this.poolCoins = c; return out; }
  private swapOut(coins: number) { const k = this.poolEth * this.poolCoins; this.poolCoins += coins; const e = k / this.poolCoins; const out = this.poolEth - e; this.poolEth = e; return out; }

  private log(t: number, kind: Kind, eth: number, coins: number, move: number, by: string) {
    this.events.push({ id: this.nextId++, t, kind, eth, coins, price: this.price, move, by });
    this.ticks.push({ t, p: this.price });
    if (this.events.length > 4000) this.events.splice(0, this.events.length - 4000);
  }

  private takeFee(fee: number) {
    const r = (fee * this.fees.reserveBps) / 10_000, c = (fee * this.fees.creatorBps) / 10_000;
    this.burnBudget += r * RULES.burnShare;
    this.reserveEth += r * (1 - RULES.burnShare);
    this.tot.fees += fee; this.tot.toReserve += r; this.tot.creator += c; this.tot.platform += fee - r - c;
  }

  /** Someone buys with `ethIn`. Returns the events this caused, the reserve's answer included. */
  buy(ethIn: number, by: string, t: number): Ev[] {
    const from = this.events.length, p0 = this.price;
    const fee = (ethIn * this.fees.taxBps) / 10_000;
    const coins = this.swapIn(ethIn - fee);
    this.takeFee(fee);
    this.tot.volPeople += ethIn;
    const move = this.price / p0 - 1;
    this.log(t, "buy", ethIn, coins, move, by);
    this.release(ethIn, move, t);
    return this.events.slice(from);
  }

  /** Someone sells `coins`. Returns the events this caused, the reserve's answer included. */
  sell(coins: number, by: string, t: number): Ev[] {
    const from = this.events.length, p0 = this.price;
    const gross = this.swapOut(coins);
    this.takeFee((gross * this.fees.taxBps) / 10_000);
    this.tot.volPeople += gross;
    const move = this.price / p0 - 1;
    this.log(t, "sell", gross, coins, move, by);
    this.catch(gross, -move, t);
    return this.events.slice(from);
  }

  private catch(soldEth: number, drop: number, t: number) {
    if (drop < RULES.catchTrigger) return;
    const room = RULES.maxCoinShare * this.reserveTotal - this.reserveCoinValue;
    const spend = Math.max(0, Math.min(soldEth * RULES.catchShare, this.reserveEth * RULES.catchMaxCash, room));
    const burn = Math.min(this.burnBudget, soldEth * RULES.burnPerCatch);
    if (spend > 1e-7) {
      const p0 = this.price, coins = this.swapIn(spend);
      this.reserveEth -= spend; this.reserveCoins += coins;
      this.tot.caught += spend; this.tot.volReserve += spend; this.tot.catches++;
      this.log(t, "catch", spend, coins, this.price / p0 - 1, "Reserve");
    }
    if (burn > 1e-7) {
      const p0 = this.price, coins = this.swapIn(burn);
      this.burnBudget -= burn; this.burned += coins;
      this.tot.burnSpent += burn; this.tot.volReserve += burn; this.tot.burns++;
      this.log(t, "burn", burn, coins, this.price / p0 - 1, "Reserve");
    }
  }

  private release(boughtEth: number, rise: number, t: number) {
    if (rise < RULES.releaseTrigger || this.reserveCoinShare <= RULES.releaseMinCoinShare) return;
    const coins = Math.min(this.reserveCoins, (boughtEth * RULES.releaseShare) / this.price);
    if (coins * this.price < 1e-7) return;
    const p0 = this.price, eth = this.swapOut(coins);
    this.reserveCoins -= coins; this.reserveEth += eth;
    this.tot.released += eth; this.tot.volReserve += eth; this.tot.releases++;
    this.log(t, "release", eth, coins, this.price / p0 - 1, "Reserve");
  }
}

/** The crowd: who trades next, which way and how much. `mood` drifts, so a coin has runs and dumps. */
export class Crowd {
  mood: number;
  constructor(private r: () => number, mood = 0.24) { this.mood = mood; }

  private normal() { const u = Math.max(this.r(), 1e-9), v = this.r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  private wallet() { const h = () => Math.floor(this.r() * 0xffff).toString(16).padStart(4, "0"); return `0x${h()}…${h()}`; }

  step(sim: Sim, t: number) {
    this.mood = Math.max(-0.24, Math.min(0.26, this.mood * 0.992 + (this.r() - 0.5) * 0.085));
    let size = Math.exp(-3.5 + this.normal() * 0.95);
    if (this.r() < 0.05) size *= 6 + this.r() * 8;
    size = Math.min(size, sim.poolEth * 0.22);
    const heldValue = sim.held * sim.price;
    if (this.r() < 0.5 + this.mood || heldValue < 0.02) return sim.buy(size, this.wallet(), t);
    return sim.sell(Math.min(size, heldValue * 0.35) / sim.price, this.wallet(), t);
  }
}

/** Run a coin from launch to `now`: `count` trades spread over `hours`, busier at the start. */
export function history(sim: Sim, crowd: Crowd, r: () => number, hours: number, count: number, now: number) {
  const span = hours * 3600;
  const at = Array.from({ length: count }, () => Math.pow(r(), 1.25) * span).sort((a, b) => a - b);
  for (const s of at) crowd.step(sim, now - span + s);
}

export interface Candle { time: number; open: number; high: number; low: number; close: number }

/** Price ticks to candles of `secs` seconds, in whatever unit `scale` turns a price into. */
export function candles(ticks: Tick[], secs: number, scale: (p: number) => number): Candle[] {
  const out: Candle[] = [];
  for (const k of ticks) {
    const time = Math.floor(k.t / secs) * secs, v = scale(k.p), last = out[out.length - 1];
    if (last && last.time === time) { last.high = Math.max(last.high, v); last.low = Math.min(last.low, v); last.close = v; }
    else { const open = last ? last.close : v; out.push({ time, open, high: Math.max(open, v), low: Math.min(open, v), close: v }); }
  }
  return out;
}
