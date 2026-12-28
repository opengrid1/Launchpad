// SAMPLE DATA. Nothing here is read from a chain. It exists so the pages can be
// laid out and reviewed before the contracts are deployed. Every screen that
// shows these numbers carries a visible "Sample data" label.
import { RULES } from "../brand";

export type Point = { t: number; mcap: number; floor: number };
export type Trade = { kind: "buy" | "sell"; user: string; bnb: number; tokens: number; t: number };
export type Holder = { owner: string; share: number };

export type Token = {
  address: string;
  name: string;
  symbol: string;
  description: string;
  creator: string;
  createdAt: number;
  creatorFeePct: number;
  hue: number;
  official?: boolean;
  series: Point[];
  trades: Trade[];
  holders: Holder[];
  step: number;
  circ: number; // share of supply in circulation, 0..1
  reserve: number; // BNB behind the floor
  vol24: number; // BNB
  trades24: number;
  ath: number; // BNB market cap
};

/** Sample conversion rate, used only to show dollar figures in this preview. */
export const SAMPLE_BNB_USD = 600;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addr(r: () => number) {
  const hex = "0123456789abcdef";
  let s = "0x";
  for (let i = 0; i < 40; i++) s += hex[Math.floor(r() * 16)];
  return s;
}

const NOW = Date.now();
const HOUR = 3600_000;

type Seed = {
  name: string;
  symbol: string;
  description: string;
  seed: number;
  ageHours: number;
  drift: number;
  vol: number;
  creatorFeePct: number;
  hue: number;
  official?: boolean;
};

const SEEDS: Seed[] = [
  { name: "Launchlab", symbol: "LAB", description: "The platform token. Sample entry for the preview.", seed: 11, ageHours: 52, drift: 0.0085, vol: 0.05, creatorFeePct: 0, hue: 262, official: true },
  { name: "LabCat", symbol: "LABCAT", description: "A cat that lives in the lab.", seed: 23, ageHours: 47, drift: 0.004, vol: 0.06, creatorFeePct: 1, hue: 24 },
  { name: "Potion", symbol: "POTION", description: "Drink at your own risk.", seed: 37, ageHours: 40, drift: 0.0035, vol: 0.055, creatorFeePct: 1, hue: 286 },
  { name: "Bedrock", symbol: "ROCK", description: "Named after the floor it stands on.", seed: 41, ageHours: 31, drift: 0.006, vol: 0.045, creatorFeePct: 2, hue: 200 },
  { name: "Yellow Brick", symbol: "BRICK", description: "", seed: 53, ageHours: 22, drift: 0.001, vol: 0.07, creatorFeePct: 0, hue: 46 },
  { name: "Night Shift", symbol: "NIGHT", description: "For the ones still awake.", seed: 67, ageHours: 15, drift: 0.003, vol: 0.065, creatorFeePct: 3, hue: 232 },
  { name: "Staircase", symbol: "STEP", description: "One step at a time.", seed: 71, ageHours: 9, drift: 0.005, vol: 0.05, creatorFeePct: 1, hue: 158 },
  { name: "Fresh Mint", symbol: "MINT", description: "", seed: 89, ageHours: 2, drift: 0.002, vol: 0.035, creatorFeePct: 0, hue: 172 },
];

function build(s: Seed): Token {
  const r = rng(s.seed);
  const address = addr(r);
  const creator = addr(r);
  const createdAt = NOW - s.ageHours * HOUR;
  const n = 180;
  const dt = (NOW - createdAt) / (n - 1);
  const stepUp = 1 + RULES.floorStepPct / 100;

  let mcap = 4.2;
  let floor = 4.17;
  let step = 0;
  let held = 0;
  let ath = mcap;
  const series: Point[] = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const shock = (r() + r() + r() - 1.5) * 2 * s.vol;
      const early = i < 20 ? 0.015 : 0;
      mcap = Math.max(floor, mcap * (1 + s.drift + early + shock));
    }
    // The floor rises one step once the price has held well above the next level.
    if (mcap >= floor * stepUp * RULES.priceBufferX) held++;
    else held = 0;
    if (held >= 2) {
      floor *= stepUp;
      step++;
      held = 0;
    }
    ath = Math.max(ath, mcap);
    series.push({ t: createdAt + i * dt, mcap, floor });
  }

  const last = series[n - 1];
  const circ = Math.min(0.78, 0.3 + step * 0.035 + r() * 0.05);
  const reserve = circ * last.floor * (1.03 + r() * 0.1);

  const trades: Trade[] = [];
  let tt = NOW - r() * 4 * 60_000;
  for (let i = 0; i < 28; i++) {
    const bnb = Math.round((0.02 + r() * r() * 2.4) * 1000) / 1000;
    const kind = r() < 0.56 ? "buy" : "sell";
    const price = last.mcap / RULES.supply;
    trades.push({ kind, user: addr(r), bnb, tokens: bnb / price, t: tt });
    tt -= (1 + r() * 9) * 60_000 * (s.ageHours > 10 ? 1.6 : 0.5);
  }
  const live = trades.filter((t) => t.t > createdAt);
  const day = live.filter((t) => t.t > NOW - 24 * HOUR);
  const vol24 = day.reduce((a, t) => a + t.bnb, 0) * (6 + r() * 10);

  const holders: Holder[] = [];
  let left = circ;
  for (let i = 0; i < 10; i++) {
    const share = Math.min(left * 0.22, 0.004 + r() * 0.022);
    holders.push({ owner: addr(r), share });
    left -= share;
  }
  holders.sort((a, b) => b.share - a.share);

  return {
    address,
    name: s.name,
    symbol: s.symbol,
    description: s.description,
    creator,
    createdAt,
    creatorFeePct: s.creatorFeePct,
    hue: s.hue,
    official: s.official,
    series,
    trades: live,
    holders,
    step,
    circ,
    reserve,
    vol24,
    trades24: Math.round(day.length * (6 + r() * 10)),
    ath,
  };
}

export const TOKENS: Token[] = SEEDS.map(build);

export const now = () => NOW;
export const latest = (t: Token) => t.series[t.series.length - 1];
export const nextFloor = (t: Token) => latest(t).floor * (1 + RULES.floorStepPct / 100);
export const feePct = (t: Token) => RULES.baseFeePct + t.creatorFeePct;
export const dropToFloor = (t: Token) => 1 - latest(t).floor / latest(t).mcap;

export function change24(t: Token) {
  const cut = NOW - 24 * HOUR;
  const first = t.series.find((p) => p.t >= cut) ?? t.series[0];
  return latest(t).mcap / first.mcap - 1;
}

export function findToken(address: string | undefined) {
  if (!address) return undefined;
  return TOKENS.find((t) => t.address.toLowerCase() === address.toLowerCase());
}
