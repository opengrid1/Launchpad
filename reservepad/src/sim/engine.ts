/**
 * The reserve, simulated. There are no contracts yet: this file is the whole "chain" the preview
 * runs on. A coin trades in a constant-product pool against ETH. Every trade by people pays the
 * coin's fee; RULES.split of it funds the coin's reserve, and the reserve trades its own coin:
 *
 *   tick     small trades, both ways, that keep the coin trading; how often depends on people
 *   catch    people's sales that drop the price by RULES.catchTrigger: the reserve buys part back
 *   burn     part of the reserve's income waits in a burn budget and rides on the next catch;
 *            what it buys is destroyed. A budget that waits too long is burned in trades of its own
 *   release  a buy that lifts the price while most of the reserve sits in the coin: the reserve
 *            sells part of that buy from its own stock, refilling its ETH
 *
 * The How it works page prints RULES as they are here, so the two cannot drift apart.
 */

export const SUPPLY = 1_000_000_000;
/** The ETH price behind the dollar figures: the factory's own once it has been read, a round number before that. */
export let ETH_USD = 1500;
export function setEthUsd(v: number) { if (v > 0) ETH_USD = v; }

export const RULES = {
  /** Where a coin's trade fee goes. */
  split: { reserve: 0.75, platform: 0.2, creator: 0.05 },

  /** Sales must drop the price by this much, within `catchWindow` seconds, to be caught. */
  catchTrigger: 0.015,
  catchWindow: 15,
  /** The reserve buys back up to this share of what was sold. */
  catchShare: 0.5,
  /** One catch spends at most this share of the reserve's ETH. */
  catchMaxCash: 0.6,
  /** The coin never makes up more than this share of the reserve. */
  maxCoinShare: 0.7,
  /** After a catch the reserve mostly buys: this many seconds for every 1% the price fell, up to the cap. */
  buyWindowPerPct: 10,
  buyWindowMax: 120,
  /** In that window this share of its ticks are buys, and it makes no release. */
  buyWindowBuys: 0.8,

  /** This share of the reserve's fee income is set aside to burn. */
  burnShare: 0.2,
  /** The budget rides on the reserve's buys, and makes up at most this share of a buy it rides on. */
  burnRide: 0.5,
  /**
   * What the reserve keeps for trading: this much ETH (2 SOL at the time of writing) plus 48 hours of what its own
   * trades cost it. Idle ETH above that moves to the burn budget. Idle ETH is the least it held over the last
   * `idleEvery` seconds, and after a move it waits that long again. The preview's reserve has no costs.
   */
  idleCap: 0.08,
  idleEvery: 1800,
  /** A budget that has waited this long is burned in trades of its own: */
  burnWait: 600,
  /** at most this much ETH each, moving the price at most this much, */
  burnTradeMax: 0.02,
  burnTradeMove: 0.01,
  /** only when nobody has traded for this long, and this far apart (seconds, least and most). */
  burnQuiet: 30,
  burnGap: [30, 300],

  /** A buy must lift the price by this much, or spend at least this much ETH, to be sold into. */
  /** Each coin keeps a low and a high reference price, which follow its price slowly: the low one falls with a
   *  time constant of `refFast` seconds and rises with `refSlow`; the high one the other way round. The reserve
   *  buys only at or under the low one and sells only at or over the high one. Ticks and burn trades get a band. */
  refSlow: 600,
  refFast: 60,
  refBand: 0.01,
  releaseTrigger: 0.015,
  releaseMinBuy: 0.004,
  /** The reserve sells up to this share of that buy, */
  releaseShare: 0.5,
  /** and only while the coin is more than this share of the reserve. */
  releaseMinCoinShare: 0.5,

  /** Seconds between ticks: while people trade in `activeSeconds` or more of the last 60 seconds, */
  tickActive: 1,
  activeSeconds: 3,
  /** while people traded in the last minute, in the last hour, and after that. */
  tickRecent: 5,
  tickHour: 30,
  tickIdle: 1800,
  /** At the every-second pace, ticks that reach this share of people's volume of the last 10 minutes slow to `tickSlowed`. */
  tickVolumeCap: 0.35,
  tickSlowed: 5,
  /** A tick's size, as a share of the reserve (least and most), and the most it may move the price. */
  tickSize: [0.004, 0.016],
  tickMove: 0.004,
  /** Quiet sizes: when nobody has traded for `quietAfter` seconds, or the reserve is under `quietReserve` ETH. */
  quietAfter: 30,
  quietReserve: 0.012,
  quietSize: [0.001, 0.01],
  quietMove: 0.001,
} as const;

export type Kind = "buy" | "sell" | "tick" | "catch" | "release" | "burn";
/** `dir` is +1 when ETH went into the pool (a buy) and -1 when it came out (a sell). */
export interface Ev { id: number; t: number; kind: Kind; dir: 1 | -1; eth: number; coins: number; price: number; move: number; by: string }
export interface Tick { t: number; p: number }
export interface Fees { taxBps: number }
/** What the pages read of a coin, whether it is a sample run by the simulation or a coin on chain. */
export interface CoinView {
  price: number; burned: number; supplyLeft: number; marketCapUsd: number;
  /** Of `burned`: coins destroyed (out of the total supply), and coins sent to the dead address, which nobody can move. */
  destroyed: number; dead: number;
  reserveEth: number; reserveCoins: number; reserveCoinValue: number;
  tot: { fees: number; toReserve: number; creator: number; platform: number; burnSpent: number; volPeople: number; volReserve: number; trades: number; catches: number; releases: number; burns: number; ticks: number };
  events: Ev[]; ticks: Tick[];
  /** False when the trades read do not go back to the coin's launch. */
  whole?: boolean;
  pace(t: number): Pace;
  nextTick(): number;
  quote(side: "buy" | "sell", amount: number): { out: number; fee: number; move: number; reserve: { kind: "catch" | "release" | "none"; eth: number } };
}
export type Level = "active" | "slowed" | "recent" | "calm" | "idle";
export interface Pace { every: number; level: Level; activeSeconds: number; share: number }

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

const isReserve = (k: Kind) => k !== "buy" && k !== "sell";

export class Sim {
  poolEth = 1.2;
  poolCoins = SUPPLY;
  burned = 0;
  reserveEth = 0;
  reserveCoins = 0;
  burnBudget = 0;
  tot = { fees: 0, toReserve: 0, creator: 0, platform: 0, caught: 0, released: 0, burnSpent: 0, volPeople: 0, volReserve: 0, volTicks: 0, trades: 0, catches: 0, releases: 0, burns: 0, ticks: 0 };
  events: Ev[] = [];
  ticks: Tick[] = [];

  private nextId = 1;
  /** When the reserve last ticked, and when people last traded. */
  private lastTick: number;
  private lastPeople = -Infinity;
  /** People's trades of the last minute (times) and both sides' volume of the last 10 minutes. */
  private recent: number[] = [];
  private vol10: { t: number; eth: number; mine: boolean }[] = [];
  private buyWindowUntil = -Infinity;
  /** The run of sales being measured for a catch: where the price stood before it, and what was sold. */
  private drop = { t: -Infinity, price: 0, sold: 0 };
  /** The reference prices, when they last moved, and when a catch last fired. */
  private refLo = 0;
  private refHi = 0;
  private refAt = -Infinity;
  private caughtAt = -Infinity;
  /** When a catch last carried the burn budget (or the coin launched). */
  private lastBurn: number;
  private nextBurnTrade = -Infinity;
  private lastIdleMove: number;
  /** The least ETH the reserve has held since `lastIdleMove`. */
  private idleMin = 0;
  /** The latest moment this simulation has been run to. */
  private clock: number;

  constructor(readonly fees: Fees, private r: () => number, start: number) {
    this.lastTick = this.lastBurn = this.lastIdleMove = this.clock = start;
  }

  /** ETH per coin. */
  get price() { return this.poolEth / this.poolCoins; }
  get supplyLeft() { return SUPPLY - this.burned; }
  get destroyed() { return this.burned; }
  dead = 0;
  get marketCapUsd() { return this.price * this.supplyLeft * ETH_USD; }
  /** Coins in people's wallets: everything not in the pool, the reserve or burned. */
  get held() { return Math.max(0, SUPPLY - this.burned - this.poolCoins - this.reserveCoins); }
  get reserveCoinValue() { return this.reserveCoins * this.price; }
  get reserveTotal() { return this.reserveEth + this.reserveCoinValue; }
  get reserveCoinShare() { const t = this.reserveTotal; return t > 0 ? this.reserveCoinValue / t : 0; }

  private swapIn(eth: number) { const k = this.poolEth * this.poolCoins; this.poolEth += eth; const c = k / this.poolEth; const out = this.poolCoins - c; this.poolCoins = c; return out; }
  private swapOut(coins: number) { const k = this.poolEth * this.poolCoins; this.poolCoins += coins; const e = k / this.poolCoins; const out = this.poolEth - e; this.poolEth = e; return out; }

  private log(t: number, kind: Kind, dir: 1 | -1, eth: number, coins: number, move: number, by: string) {
    this.events.push({ id: this.nextId++, t, kind, dir, eth, coins, price: this.price, move, by });
    this.ticks.push({ t, p: this.price });
    if (!isReserve(kind) || kind === "tick") this.vol10.push({ t, eth, mine: kind === "tick" });
    if (isReserve(kind)) this.tot.volReserve += eth;
    if (this.events.length > 14000) this.events.splice(0, 2000);
    if (this.ticks.length > 30000) this.ticks.splice(0, 4000);
  }

  private takeFee(fee: number) {
    const r = fee * RULES.split.reserve, c = fee * RULES.split.creator;
    this.burnBudget += r * RULES.burnShare;
    this.reserveEth += r * (1 - RULES.burnShare);
    this.tot.fees += fee; this.tot.toReserve += r; this.tot.creator += c; this.tot.platform += fee - r - c;
  }

  private people(t: number) {
    this.lastPeople = t;
    this.recent.push(t);
  }

  /** Move every time this simulation remembers by `dt` seconds. A sample coin's history is run at a fixed
   *  moment, so it is the same on every visit, and then moved to end now. */
  shift(dt: number) {
    for (const e of this.events) e.t += dt;
    for (const k of this.ticks) k.t += dt;
    for (const v of this.vol10) v.t += dt;
    this.recent = this.recent.map((t) => t + dt);
    this.lastTick += dt; this.lastPeople += dt; this.buyWindowUntil += dt; this.drop.t += dt;
    this.lastBurn += dt; this.nextBurnTrade += dt; this.lastIdleMove += dt; this.clock += dt;
    this.refAt += dt; this.caughtAt += dt;
  }

  /** How often the reserve ticks at time `t`, and why. */
  pace(t: number): Pace {
    while (this.recent.length && this.recent[0] <= t - 60) this.recent.shift();
    while (this.vol10.length && this.vol10[0].t <= t - 600) this.vol10.shift();
    const activeSeconds = new Set(this.recent.map(Math.floor)).size;
    let mine = 0, theirs = 0;
    for (const v of this.vol10) if (v.mine) mine += v.eth; else theirs += v.eth;
    const share = theirs > 0 ? mine / theirs : mine > 0 ? Infinity : 0;
    const since = t - this.lastPeople;
    if (activeSeconds >= RULES.activeSeconds) return share >= RULES.tickVolumeCap ? { every: RULES.tickSlowed, level: "slowed", activeSeconds, share } : { every: RULES.tickActive, level: "active", activeSeconds, share };
    if (since <= 60) return { every: RULES.tickRecent, level: "recent", activeSeconds, share };
    if (since <= 3600) return { every: RULES.tickHour, level: "calm", activeSeconds, share };
    return { every: RULES.tickIdle, level: "idle", activeSeconds, share };
  }

  /** When the next tick is due. */
  nextTick() {
    const ref = Math.max(this.lastTick, this.lastPeople);
    return Math.max(ref, this.lastTick + this.pace(ref).every);
  }

  /** Let time pass to `to`: the reserve makes every tick that came due, and keeps its books. */
  advance(to: number) {
    this.clock = Math.max(this.clock, to);
    for (let guard = 0; guard < 200000; guard++) {
      const due = this.nextTick();
      if (due > to) break;
      this.tick(due);
      this.lastTick = due;
      this.upkeep(due);
    }
  }

  private tick(t: number) {
    const money = this.reserveTotal;
    if (money < 1e-5) return;
    const quiet = t - this.lastPeople > RULES.quietAfter || money < RULES.quietReserve;
    const [lo, hi] = quiet ? RULES.quietSize : RULES.tickSize;
    const eth = Math.min(money * (lo + this.r() * (hi - lo)), (this.poolEth * (quiet ? RULES.quietMove : RULES.tickMove)) / 2);
    const share = this.reserveCoinShare;
    let buy = this.r() < (t < this.buyWindowUntil ? RULES.buyWindowBuys : share < 0.3 ? 0.72 : share > 0.5 ? 0.28 : 0.5);
    const canBuy = this.reserveEth >= eth && this.reserveCoinValue + eth <= RULES.maxCoinShare * money;
    const canSell = this.reserveCoinValue >= eth;
    if (buy && !canBuy) buy = false;
    if (!buy && !canSell) { if (!canBuy) return; buy = true; }
    const p0 = this.price;
    if (buy) {
      const coins = this.swapIn(eth); this.reserveEth -= eth; this.reserveCoins += coins; this.log(t, "tick", 1, eth, coins, this.price / p0 - 1, "Reserve"); this.tot.volTicks += eth;
      // A budget that has waited rides on this buy, as much again at most, so that it is no more than half of the whole.
      if (t - this.lastBurn > RULES.burnWait) this.burn(Math.min(this.burnBudget, (eth * RULES.burnRide) / (1 - RULES.burnRide)), t);
    }
    else { const coins = eth / this.price, got = this.swapOut(coins); this.reserveCoins -= coins; this.reserveEth += got; this.log(t, "tick", -1, got, coins, this.price / p0 - 1, "Reserve"); this.tot.volTicks += got; }
    this.tot.ticks++;
  }

  /** Idle ETH above what the reserve keeps goes to the burn budget; a budget that has waited is burned by itself. */
  private upkeep(t: number) {
    this.idleMin = Math.min(this.idleMin, this.reserveEth);
    if (t - this.lastIdleMove >= RULES.idleEvery) {
      const idle = Math.min(this.idleMin, this.reserveEth) - RULES.idleCap;
      if (idle > 0) { this.burnBudget += idle; this.reserveEth -= idle; }
      this.lastIdleMove = t; this.idleMin = this.reserveEth;
    }
    if (this.burnBudget > 1e-6 && t - this.lastBurn > RULES.burnWait && t - this.lastPeople >= RULES.burnQuiet && t >= this.nextBurnTrade) {
      this.burn(Math.min(this.burnBudget, RULES.burnTradeMax, (this.poolEth * RULES.burnTradeMove) / 2), t);
      this.nextBurnTrade = t + RULES.burnGap[0] + this.r() * (RULES.burnGap[1] - RULES.burnGap[0]);
    }
  }

  private burn(eth: number, t: number) {
    if (eth < 1e-7) return;
    const p0 = this.price, coins = this.swapIn(eth);
    this.burnBudget -= eth; this.burned += coins;
    this.tot.burnSpent += eth; this.tot.burns++;
    this.log(t, "burn", 1, eth, coins, this.price / p0 - 1, "Reserve");
  }

  /**
   * What a trade by a person would do right now, without making it. `amount` is ETH for a buy and
   * coins for a sell. `out` is what the trader gets (coins, or ETH after the fee), `move` the change
   * in price, and `reserve` what the reserve would answer with by the rules above.
   */
  quote(side: "buy" | "sell", amount: number): { out: number; fee: number; move: number; reserve: { kind: "catch" | "release" | "none"; eth: number } } {
    const k = this.poolEth * this.poolCoins, p0 = this.price, none = { kind: "none" as const, eth: 0 };
    if (side === "buy") {
      const fee = (amount * this.fees.taxBps) / 10_000, poolEth = this.poolEth + amount - fee, poolCoins = k / poolEth;
      const move = poolEth / poolCoins / p0 - 1, out = this.poolCoins - poolCoins;
      const sells = this.clock >= this.buyWindowUntil && this.reserveCoinShare > RULES.releaseMinCoinShare && (move >= RULES.releaseTrigger || amount >= RULES.releaseMinBuy);
      const worth = Math.min(this.reserveCoinValue, amount * RULES.releaseShare);
      return { out, fee, move, reserve: sells && worth > 1e-7 ? { kind: "release", eth: worth } : none };
    }
    const poolCoins = this.poolCoins + amount, poolEth = k / poolCoins, gross = this.poolEth - poolEth;
    const fee = (gross * this.fees.taxBps) / 10_000, move = poolEth / poolCoins / p0 - 1;
    const room = RULES.maxCoinShare * this.reserveTotal - this.reserveCoinValue;
    const spend = Math.max(0, Math.min(gross * RULES.catchShare, this.reserveEth * RULES.catchMaxCash, room));
    const after = poolEth / poolCoins, fell = 1 - after / Math.min(p0, this.refLo || p0);
    return { out: gross - fee, fee, move, reserve: fell >= RULES.catchTrigger && this.clock - this.caughtAt >= RULES.catchWindow && spend > 1e-7 ? { kind: "catch", eth: spend } : none };
  }

  /** Someone buys with `ethIn`. Returns the events this caused, the reserve's answer included. */
  buy(ethIn: number, by: string, t: number): Ev[] {
    this.advance(t);
    this.observe(t);
    const from = this.nextId, p0 = this.price;
    const fee = (ethIn * this.fees.taxBps) / 10_000;
    const coins = this.swapIn(ethIn - fee);
    this.takeFee(fee);
    this.tot.volPeople += ethIn;
    const move = this.price / p0 - 1;
    this.log(t, "buy", 1, ethIn, coins, move, by);
    this.tot.trades++;
    this.people(t);
    this.release(ethIn, move, t, p0);
    return this.events.filter((e) => e.id >= from);
  }

  /** Move the reference prices toward the price that stood until `t`. */
  private observe(t: number) {
    const p = this.price;
    if (!(this.refLo > 0)) { this.refLo = this.refHi = p; this.refAt = t; return; }
    const dt = t - this.refAt;
    if (!(dt > 0)) return;
    const toward = (ref: number, tau: number) => { const x = dt / tau; return p + (ref - p) / (1 + x + (x * x) / 2); };
    this.refLo = toward(this.refLo, p < this.refLo ? RULES.refFast : RULES.refSlow);
    this.refHi = toward(this.refHi, p < this.refHi ? RULES.refSlow : RULES.refFast);
    this.refAt = t;
  }

  /** Someone sells `coins`. Returns the events this caused, the reserve's answer included. */
  sell(coins: number, by: string, t: number): Ev[] {
    this.advance(t);
    this.observe(t);
    const from = this.nextId, p0 = this.price;
    if (t - this.drop.t > RULES.catchWindow) this.drop = { t, price: p0, sold: 0 };
    const gross = this.swapOut(coins);
    this.takeFee((gross * this.fees.taxBps) / 10_000);
    this.tot.volPeople += gross;
    this.drop.sold += gross;
    this.log(t, "sell", -1, gross, coins, this.price / p0 - 1, by);
    this.tot.trades++;
    this.people(t);
    // A fall is measured from the lower of the price before these sales and the low reference, and a coin is
    // caught once in a window at most.
    const start = Math.min(this.drop.price, this.refLo), fell = 1 - this.price / start;
    if (fell >= RULES.catchTrigger && t - this.caughtAt >= RULES.catchWindow) {
      this.caughtAt = t;
      this.catch(this.drop.sold, fell, t, start);
      this.drop = { t, price: this.price, sold: 0 };
    }
    return this.events.filter((e) => e.id >= from);
  }

  /** The ETH that would take the pool's price up to `price`. */
  private upTo(price: number) { return Math.max(0, Math.sqrt(this.poolEth * this.poolCoins * price) - this.poolEth); }

  private catch(soldEth: number, fell: number, t: number, start: number) {
    this.buyWindowUntil = t + Math.min(RULES.buyWindowMax, fell * 100 * RULES.buyWindowPerPct);
    const room = RULES.maxCoinShare * this.reserveTotal - this.reserveCoinValue;
    // Never past the price the fall was measured from; the budget's ride shares that limit.
    const reach = this.upTo(start) * (1 - RULES.burnRide);
    const spend = Math.max(0, Math.min(soldEth * RULES.catchShare, this.reserveEth * RULES.catchMaxCash, room, reach));
    if (spend > 1e-7) {
      const p0 = this.price, coins = this.swapIn(spend);
      this.reserveEth -= spend; this.reserveCoins += coins;
      this.idleMin = Math.min(this.idleMin, this.reserveEth);
      this.tot.caught += spend; this.tot.catches++;
      this.log(t, "catch", 1, spend, coins, this.price / p0 - 1, "Reserve");
    }
    // The budget rides on the catch, as much again at most: the reserve never buys back more than was sold.
    const ride = Math.min(this.burnBudget, (spend * RULES.burnRide) / (1 - RULES.burnRide));
    if (ride > 1e-7) this.lastBurn = t;
    this.burn(ride, t);
  }

  private release(boughtEth: number, rise: number, t: number, before: number) {
    if (t < this.buyWindowUntil || this.reserveCoinShare <= RULES.releaseMinCoinShare) return;
    if (rise < RULES.releaseTrigger && boughtEth < RULES.releaseMinBuy) return;
    // Not under the price before the buy, nor under the high reference.
    const floor = Math.max(before, this.refHi);
    if (this.price <= floor) return;
    const most = Math.sqrt((this.poolEth * this.poolCoins) / floor) - this.poolCoins;
    const coins = Math.min(this.reserveCoins, (boughtEth * RULES.releaseShare) / this.price, most);
    if (coins * this.price < 1e-7) return;
    const p0 = this.price, eth = this.swapOut(coins);
    this.reserveCoins -= coins; this.reserveEth += eth;
    this.tot.released += eth; this.tot.releases++;
    this.log(t, "release", -1, eth, coins, this.price / p0 - 1, "Reserve");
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

  /** Seconds until the next person trades, live: bursts, pauses, and now and then a lull. */
  gap() { const x = this.r(); return x < 0.68 ? 0.7 + this.r() * 2.3 : x < 0.94 ? 4 + this.r() * 9 : 25 + this.r() * 50; }
}

/** Run a coin from launch to `now`: `count` trades by people spread over `hours`, busier at the start. */
export function history(sim: Sim, crowd: Crowd, r: () => number, hours: number, count: number, now: number) {
  const span = hours * 3600;
  const at = Array.from({ length: count }, () => Math.pow(r(), 1.25) * span).sort((a, b) => a - b);
  for (const s of at) crowd.step(sim, now - span + s);
  sim.advance(now);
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
