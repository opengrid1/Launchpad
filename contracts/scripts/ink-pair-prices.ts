// What each stock on Ink trades at right now, read from the venue's own Uniswap v4 pools: the pools the ETH routes
// go through. The deploy uses it to list pair assets that have no USD feed at their current price.
// Run on its own to print the prices and how far each is from its feed, where it has one:
//   npx ts-node --transpile-only scripts/ink-pair-prices.ts
import { ethers } from "ethers";
import { INK, INK_PAIRS, INK_STOCKS, INK_VENUE } from "./pad-lib";

const USDG = "0xe343167631d89B6Ffc58B88d6b7fB0228795491D";
const SPY = "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540";
// A pool's state is read straight from the PoolManager's storage: its pools mapping is at slot 6, the first word
// of a pool holds the price in its low 160 bits, and the liquidity is three words on.
const pm = ["function extsload(bytes32) view returns (bytes32)"];
const feedAbi = ["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)", "function decimals() view returns (uint8)"];
const erc20 = ["function decimals() view returns (uint8)"];

/** How many `b` one `a` is worth in the venue's pool between them; null when the pool is empty or missing. */
async function poolPrice(p: ethers.Provider, a: string, b: string): Promise<number | null> {
  const [c0, c1] = BigInt(a) < BigInt(b) ? [a, b] : [b, a];
  const id = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "address", "uint24", "int24", "address"], [c0, c1, INK_VENUE.fee, INK_VENUE.tickSpacing, INK_VENUE.hooks]));
  const manager = new ethers.Contract(INK.poolManager, pm, p);
  const base = BigInt(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes32", "uint256"], [id, 6])));
  const word = (n: bigint) => ethers.toBeHex(base + n, 32);
  const [w0, w3] = await Promise.all([manager.extsload(word(0n)), manager.extsload(word(3n))]);
  const sqrtPriceX96 = BigInt(w0) & ((1n << 160n) - 1n), liq = BigInt(w3) & ((1n << 128n) - 1n);
  if (sqrtPriceX96 === 0n || liq === 0n) return null;
  const [d0, d1] = await Promise.all([new ethers.Contract(c0, erc20, p).decimals(), new ethers.Contract(c1, erc20, p).decimals()]);
  const s = Number(sqrtPriceX96) / 2 ** 96;
  const oneC0inC1 = s * s * 10 ** (Number(d0) - Number(d1));
  return a.toLowerCase() === c0.toLowerCase() ? oneC0inC1 : 1 / oneC0inC1;
}

export async function feedUsd(p: ethers.Provider, feed: string): Promise<number | null> {
  try {
    const f = new ethers.Contract(feed, feedAbi, p);
    const [r, d] = await Promise.all([f.latestRoundData(), f.decimals()]);
    const age = Math.floor(Date.now() / 1000) - Number(r[3]);
    return r[1] > 0n && age < 86_400 ? Number(r[1]) / 10 ** Number(d) : null;
  } catch {
    return null;
  }
}

/** Each listed stock's price in dollars from its pool: against the dollar token, or against the S&P 500 token. */
export async function inkStockPrices(p: ethers.Provider): Promise<Record<string, number>> {
  const spyUsd = (await poolPrice(p, SPY, USDG)) ?? 0;
  const out: Record<string, number> = {};
  for (const k of INK_STOCKS) {
    if (!k.via) continue;
    const isSpy = k.address.toLowerCase() === SPY.toLowerCase();
    const usd = isSpy ? spyUsd : k.via === "USDG" ? await poolPrice(p, k.address, USDG) : ((await poolPrice(p, k.address, SPY)) ?? 0) * spyUsd;
    if (usd && usd > 0 && Number.isFinite(usd)) out[k.address.toLowerCase()] = usd;
  }
  return out;
}

/**
 * Ink's pair assets, priced for a deploy. A stock is listed at what its pool trades at now: that is the only
 * price a stock without a feed has, and for one with a feed it is the price on file the contract falls back
 * to when the feed has not moved for a day, as on a weekend. A stock with no pool has no price and is left out.
 */
export async function inkPairsPriced(p: ethers.Provider) {
  const live = await inkStockPrices(p);
  return INK_PAIRS.map((q) => {
    const now = live[q.address.toLowerCase()];
    if (q.kind !== "stock") return q;
    return { ...q, usd: now ? Number(now.toFixed(2)) : q.feed ? q.usd : 0 };
  });
}

async function main() {
  const p = new ethers.JsonRpcProvider("https://rpc-gel.inkonchain.com");
  if (Number((await p.getNetwork()).chainId) !== INK.chainId) throw new Error("not Ink");
  const live = await inkStockPrices(p);
  console.log("asset     pool price   feed price   apart    listed at");
  for (const q of await inkPairsPriced(p)) {
    const pool = live[q.address.toLowerCase()];
    const feed = q.feed ? await feedUsd(p, q.feed) : null;
    const apart = pool && feed ? ((pool - feed) / feed * 100).toFixed(2) + "%" : "";
    const at = q.feed ? "its feed" : q.usd > 0 ? "$" + q.usd : "cannot be priced: not listed";
    console.log(q.symbol.padEnd(9), (pool ? "$" + pool.toFixed(2) : "none").padEnd(12), (feed ? "$" + feed.toFixed(2) : q.feed ? "stale" : "no feed").padEnd(12), apart.padEnd(8), at);
  }
}

if (require.main === module) main().catch((e) => { console.error(String(e).slice(0, 300)); process.exit(1); });
