import type { Address, Hex } from "viem";
import { A, blocksIn, dep, FLOOR } from "../config";
import { FLOOR_FEE_BPS, floorSenders, floorSwapOf, floorSwaps } from "./floor";
import { hookAbi, poolManagerAbi } from "../abi";
import { blockNear, lc, pc, ranged } from "./chain";
import { chainNow } from "./clock";
import { priceFromSqrt, type Market } from "./coins";

/** One trade on a coin's pool, as the hook reported it. */
export type Trade = {
  block: number; time: number; tx: Hex; trader: Address; isBuy: boolean;
  quote: number; // pair asset paid (buy) or received before fees (sell)
  coins: number; fee: number; taxBps: number; surchargeBps: number; snipeBps: number;
};
/** The pool price after one swap. */
export type PricePoint = { block: number; time: number; price: number };

const blockTimes = new Map<bigint, number>();

/** Some chains put the block's time on each log (X Layer does): kept as it is read, so it is not asked for again. */
function noteTimes(logs: readonly { blockNumber: bigint | null }[]) {
  for (const l of logs) {
    const t = (l as { blockTimestamp?: string | bigint | number }).blockTimestamp;
    if (l.blockNumber != null && t != null && !blockTimes.has(l.blockNumber)) blockTimes.set(l.blockNumber, Number(BigInt(t)));
  }
}

async function timesOf(blocks: bigint[]): Promise<void> {
  const need = [...new Set(blocks)].filter((b) => !blockTimes.has(b));
  for (let i = 0; i < need.length; i += 25) {
    await Promise.all(need.slice(i, i + 25).map(async (b) => {
      const block = await pc.getBlock({ blockNumber: b });
      blockTimes.set(b, Number(block.timestamp));
    }));
  }
}

type Cached = { upTo: bigint; trades: Trade[]; prices: PricePoint[] };
const memory = new Map<string, Cached>();

/**
 * Trades and price history of one market, read from chain events. Each call
 * only fetches blocks it has not seen; `maxBlocks` bounds how far back the
 * first call looks.
 */
/** How far back a coin's chart and trade list reach on first load: about four and a half days. */
const HISTORY_BLOCKS = blocksIn(400_000);
/** A day of blocks, with a little slack so the edge of the window is not cut. */
export const DAY_BLOCKS = blocksIn(90_000);

export async function loadHistory(m: Market, maxBlocks = HISTORY_BLOCKS, since?: number): Promise<{ trades: Trade[]; prices: PricePoint[] }> {
  const latest = await pc.getBlockNumber();
  const key = m.poolId;
  const prev = memory.get(key);
  const floor = latest > BigInt(maxBlocks) ? latest - BigInt(maxBlocks) : 0n;
  let start = BigInt(dep.startBlock) > floor ? BigInt(dep.startBlock) : floor;
  // `since` is when the token was made: nothing of its history is older, so the read begins there
  if (since) { const born = blockNear(since, latest); if (born > start) start = born; }
  const from = prev ? prev.upTo + 1n : start;
  if (from > latest) return prev ?? { trades: [], prices: [] };

  const swapsOf = () => ranged(from, latest, (a, b) => lc.getContractEvents({ address: A.poolManager, abi: poolManagerAbi, eventName: "Swap", args: { id: m.poolId }, fromBlock: a, toBlock: b }));
  if (FLOOR) {
    // every swap in the pool is a trade, whichever router it came through; the last few hundred get their wallet
    const swaps = await floorSwaps(from, latest, [m.poolId]);
    noteTimes(swaps);
    await timesOf(swaps.map((l) => l.blockNumber));
    const who = await floorSenders(swaps.slice(-300).map((l) => l.transactionHash));
    const next: Cached = {
      upTo: latest,
      trades: [...(prev?.trades ?? []), ...swaps.map((l) => ({
        block: Number(l.blockNumber), time: blockTimes.get(l.blockNumber) ?? 0, tx: l.transactionHash, trader: who(l.transactionHash) ?? l.args.sender!,
        ...floorSwapOf(l.args.amount0!, l.args.amount1!), taxBps: FLOOR_FEE_BPS - 100, surchargeBps: 0, snipeBps: 0,
      }))],
      prices: [...(prev?.prices ?? []), ...swaps.map((l) => ({ block: Number(l.blockNumber), time: blockTimes.get(l.blockNumber) ?? 0, price: priceFromSqrt(l.args.sqrtPriceX96!, m.coinIs0, m.quoteDecimals) }))],
    };
    memory.set(key, next);
    return next;
  }
  const [tradeLogs, swapLogs] = await Promise.all([
    ranged(from, latest, (a, b) => lc.getContractEvents({ address: A.hook, abi: hookAbi, eventName: "Traded", args: { id: m.poolId }, fromBlock: a, toBlock: b })),
    swapsOf(),
  ]);
  noteTimes(tradeLogs); noteTimes(swapLogs);
  await timesOf([...tradeLogs, ...swapLogs].map((l) => l.blockNumber));

  const q = 10 ** m.quoteDecimals;
  const trades: Trade[] = tradeLogs.map((l) => ({
    block: Number(l.blockNumber), time: blockTimes.get(l.blockNumber) ?? 0, tx: l.transactionHash, trader: l.args.trader!,
    isBuy: l.args.isBuy!, quote: Number(l.args.grossQuote!) / q, coins: Number(l.args.coinAmount!) / 1e18, fee: Number(l.args.fee!) / q,
    taxBps: Number(l.args.taxBps!), surchargeBps: Number(l.args.surchargeBps!), snipeBps: Number(l.args.snipeBps!),
  }));
  const prices: PricePoint[] = swapLogs.map((l) => ({
    block: Number(l.blockNumber), time: blockTimes.get(l.blockNumber) ?? 0,
    price: priceFromSqrt(l.args.sqrtPriceX96!, m.coinIs0, m.quoteDecimals),
  }));
  const next: Cached = {
    upTo: latest,
    trades: [...(prev?.trades ?? []), ...trades],
    prices: [...(prev?.prices ?? []), ...prices],
  };
  memory.set(key, next);
  return next;
}

/**
 * The price history to draw. A coin nobody has traded yet still has a price, the one it opened at:
 * it is drawn as one point at the launch, so the chart shows a level line and not "no data".
 */
export function drawable(prices: PricePoint[], openedAt: number, priceNow: number): PricePoint[] {
  return prices.length > 0 || !(priceNow > 0) ? prices : [{ block: 0, time: openedAt, price: priceNow }];
}

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number };

/**
 * Buckets price points into candles. With `fill`, a bucket with no trade becomes a flat candle at the last
 * price, up to `until`, so the chart reads as one continuous line of candles; only the most recent `maxBars`
 * are filled, so years of one-minute candles are never built. `trades` adds each bucket's volume in the pair asset.
 */
export function candles(prices: PricePoint[], seconds: number, opts: { trades?: Trade[]; fill?: boolean; until?: number; maxBars?: number } = {}): Candle[] {
  const out: Candle[] = [];
  let last: number | undefined;
  for (const p of prices) {
    const t = Math.floor(p.time / seconds) * seconds;
    const cur = out[out.length - 1];
    if (cur && cur.time === t) {
      cur.high = Math.max(cur.high, p.price);
      cur.low = Math.min(cur.low, p.price);
      cur.close = p.price;
    } else {
      const open = last ?? p.price;
      out.push({ time: t, open, high: Math.max(open, p.price), low: Math.min(open, p.price), close: p.price, volume: 0 });
    }
    last = p.price;
  }
  if (opts.trades && out.length > 0) {
    const at = new Map(out.map((c) => [c.time, c]));
    for (const t of opts.trades) { const c = at.get(Math.floor(t.time / seconds) * seconds); if (c) c.volume = (c.volume ?? 0) + t.quote; }
  }
  if (!opts.fill || out.length === 0) return out;

  const end = Math.max(out[out.length - 1].time, Math.floor((opts.until ?? out[out.length - 1].time) / seconds) * seconds);
  const from = Math.max(out[0].time, end - ((opts.maxBars ?? 1500) - 1) * seconds);
  const filled: Candle[] = [];
  let i = 0, prev: Candle | undefined;
  while (i < out.length && out[i].time < from) prev = out[i++];
  for (let t = from; t <= end; t += seconds) {
    if (i < out.length && out[i].time === t) { prev = out[i++]; filled.push(prev); }
    else if (prev) filled.push({ time: t, open: prev.close, high: prev.close, low: prev.close, close: prev.close, volume: 0 });
  }
  return filled;
}

/** Quote volume and trade count over the last `seconds`. */
export function volume(trades: Trade[], seconds: number, now = chainNow()) {
  let quote = 0, count = 0;
  for (const t of trades) {
    if (t.time >= now - seconds) {
      quote += t.quote;
      count++;
    }
  }
  return { quote, count };
}

export type CoinActivity = { usd: number; trades: number; spark: number[]; change: number | null };

/**
 * 24 h activity per coin from one sweep of the hook's trade events: volume in
 * USD, trade count, a price series for the card sparkline and the change over
 * the window. `pools` maps a pool id to its coin and its pair asset's price.
 */
export async function loadVolumes(pools: Map<string, { coin: Address; quoteUsd: number; quoteDecimals: number }>, blocks = DAY_BLOCKS) {
  return (await loadActivity(pools, blocks)).byCoin;
}

/** One trade anywhere on the launchpad, priced in dollars. */
export type Mark = { time: number; coin: string; pool: string; trader: string; usd: number; feeUsd: number; isBuy: boolean };

/** Block times for many logs. A few hundred blocks are read exactly; past that, 60 are read and the rest fall between them. */
async function timesFor(blocks: bigint[]): Promise<(b: bigint) => number> {
  const uniq = [...new Set(blocks)].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  if (uniq.length <= 300) {
    await timesOf(uniq);
    return (b) => blockTimes.get(b) ?? 0;
  }
  const anchors = Array.from({ length: 60 }, (_, i) => uniq[Math.round((i * (uniq.length - 1)) / 59)]);
  await timesOf(anchors);
  return (b) => {
    const known = blockTimes.get(b);
    if (known !== undefined) return known;
    let lo = anchors[0], hi = anchors[anchors.length - 1];
    for (const x of anchors) { if (x <= b) lo = x; if (x >= b) { hi = x; break; } }
    const t0 = blockTimes.get(lo) ?? 0, t1 = blockTimes.get(hi) ?? t0;
    return hi === lo ? t0 : Math.round(t0 + ((t1 - t0) * Number(b - lo)) / Number(hi - lo));
  };
}

/** Recent trades on every pool: totals per coin, and each trade with its time when `timed` is set. */
export async function loadActivity(pools: Map<string, { coin: Address; quoteUsd: number; quoteDecimals: number }>, blocks = DAY_BLOCKS, timed = false) {
  const latest = await pc.getBlockNumber();
  const floor = latest > BigInt(blocks) ? latest - BigInt(blocks) : 0n;
  const from = BigInt(dep.startBlock) > floor ? BigInt(dep.startBlock) : floor;
  // one shape for both backends: the pool, the trader, the side, and the amounts before the fee
  type Row = { blockNumber: bigint; args: { id?: string; trader?: string; isBuy?: boolean; grossQuote?: bigint; coinAmount?: bigint; fee?: bigint } };
  const logs: Row[] = FLOOR
    ? await (async () => {
      const swaps = await floorSwaps(from, latest, [...pools.keys()] as `0x${string}`[]);
      const who = timed ? await floorSenders(swaps.slice(-600).map((l) => l.transactionHash)) : () => undefined;
      return swaps.map((l) => {
        const t = floorSwapOf(l.args.amount0!, l.args.amount1!);
        return { ...l, args: { id: l.args.id, trader: who(l.transactionHash) ?? l.args.sender, isBuy: t.isBuy, grossQuote: BigInt(Math.floor(t.quote * 1e18)), coinAmount: BigInt(Math.floor(t.coins * 1e18)), fee: BigInt(Math.floor(t.fee * 1e18)) } };
      });
    })()
    : await ranged(from, latest, (a, b) => lc.getContractEvents({ address: A.hook, abi: hookAbi, eventName: "Traded", fromBlock: a, toBlock: b }));
  noteTimes(logs);
  const timeOf = timed ? await timesFor(logs.map((l) => l.blockNumber)) : () => 0;
  const byCoin = new Map<string, CoinActivity>();
  const marks: Mark[] = [];
  for (const l of logs) {
    const p = pools.get(String(l.args.id).toLowerCase());
    if (!p) continue;
    const key = p.coin.toLowerCase();
    const cur = byCoin.get(key) ?? { usd: 0, trades: 0, spark: [], change: null };
    const quote = Number(l.args.grossQuote!) / 10 ** p.quoteDecimals;
    const coins = Number(l.args.coinAmount!) / 1e18;
    cur.usd += quote * p.quoteUsd;
    cur.trades++;
    if (coins > 0) cur.spark.push((quote / coins) * p.quoteUsd);
    byCoin.set(key, cur);
    if (timed) marks.push({ time: timeOf(l.blockNumber), coin: key, pool: String(l.args.id).toLowerCase(), trader: String(l.args.trader ?? "").toLowerCase(), usd: quote * p.quoteUsd, feeUsd: (Number(l.args.fee!) / 10 ** p.quoteDecimals) * p.quoteUsd, isBuy: l.args.isBuy! });
  }
  for (const a of byCoin.values()) {
    if (a.spark.length >= 2) a.change = a.spark[a.spark.length - 1] / a.spark[0] - 1;
    // at most 40 points on a card
    if (a.spark.length > 40) {
      const step = a.spark.length / 40;
      a.spark = Array.from({ length: 40 }, (_, i) => a.spark[Math.min(a.spark.length - 1, Math.round((i + 1) * step) - 1)]);
    }
  }
  return { byCoin, marks };
}
