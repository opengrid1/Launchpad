import { MIN_TICK, SPACING, STEP_TICKS, SUPPLY } from "./config";

// Display math. Prices in a pool are stored as square roots; these turn them into numbers a
// person reads. Floating point is fine here: the contract, not the site, decides anything that
// moves money.
const Q96 = 2 ** 96;
const SUPPLY_TOKENS = 1_000_000_000;

/** Square root of (token units per BNB unit) at a tick. */
export const sqrtAt = (tick: number) => Math.pow(1.0001, tick / 2);
export const sqrtOf = (sqrtPriceX96: bigint) => Number(sqrtPriceX96) / Q96;

/** What the whole supply is worth, in BNB, at a square-root price. A higher root is a cheaper token. */
export const capAtSqrt = (s: number) => SUPPLY_TOKENS / (s * s);
export const capAt = (sqrtPriceX96: bigint) => capAtSqrt(sqrtOf(sqrtPriceX96));
export const floorTick = (startTick: number, step: number) => startTick - step * STEP_TICKS;
export const floorCap = (startTick: number, step: number) => capAtSqrt(sqrtAt(floorTick(startTick, step)));

// Amounts held by a liquidity position between two square-root prices, in whole BNB and tokens.
const bnbBetween = (a: number, b: number, liquidity: number) => (liquidity * (b - a)) / (a * b) / 1e18;
const tokensBetween = (a: number, b: number, liquidity: number) => (liquidity * (b - a)) / 1e18;

export type PoolState = {
  creator: `0x${string}`; createdAt: number; rung: number; synced: number; markAt: number; mark: bigint;
  vaultTick: number; vaultL: bigint; wallL: bigint; curveL: bigint; unlockAt: bigint;
  vault: bigint; idle: bigint; feeTokens: bigint; creatorFunds: bigint;
};

/**
 * The same test the contract runs before it raises the floor a step: is there enough BNB in the
 * pool to buy back every token in circulation at the next level? Returns both sides in BNB.
 */
export function nextFloorFunding(p: PoolState, sqrtPriceX96: bigint, startTick: number) {
  const s = sqrtOf(sqrtPriceX96);
  const sMin = sqrtAt(MIN_TICK);
  const cl = Number(p.curveL), wl = Number(p.wallL), vl = Number(p.vaultL);
  const f = floorTick(startTick, p.rung + 1), a = sqrtAt(f), b = sqrtAt(f + SPACING);
  const g = floorTick(startTick, p.rung), c = sqrtAt(g);
  let have = Number(p.idle) / 1e18;
  if (wl > 0) have += bnbBetween(c, sqrtAt(g + SPACING), wl);
  const from = Math.max(a, s);
  if (from < c) have += bnbBetween(from, c, cl);
  let out = Number(SUPPLY) / 1e18 - Number(p.vault) / 1e18 - tokensBetween(sMin, s, cl);
  if (vl > 0) {
    const v = sqrtAt(p.vaultTick);
    if (s < v) have += bnbBetween(s, v, vl);
    out -= tokensBetween(sMin, Math.min(s, v), vl);
  }
  const d = s < a ? tokensBetween(s, a, cl) : 0;
  const need = out <= d ? 0 : (out - d) / (a * b);
  // The contract also wants the price to have held 1.25 x 1.25 above the next level at two checks.
  const priceOk = s <= sqrtAt(f - 2 * STEP_TICKS);
  return { have, need, funded: have >= need * 1.000001, priceOk, circulating: Math.max(0, out) };
}

/** BNB sitting in the wall at the current floor, plus what is waiting to be placed there. */
export function wallBnb(p: PoolState, startTick: number) {
  const g = floorTick(startTick, p.rung);
  return Number(p.idle) / 1e18 + (p.wallL > 0n ? bnbBetween(sqrtAt(g), sqrtAt(g + SPACING), Number(p.wallL)) : 0);
}
