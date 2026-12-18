import { encodeAbiParameters, type Address, type Hex } from "viem";

import type { Stock } from "./stocks";

// Wrapped xStocks on Ink (the DeFi form of the xStock tokens, 18 decimals),
// ranked by pool liquidity on Ink at the last scan. Only tokens with a real
// pool or a real holder base are listed; look-alike tokens with the same
// names exist on Ink and are left out.
//
// `via` is how ETH reaches the stock. Ink's stock pools are Uniswap V4 pools
// behind one hook (dynamic fee, tick spacing 1): wSPYx and wQQQx trade
// against USDG, the others against wSPYx, and ETH gets to USDG through USDC.
// A stock without `via` can still be a pair, but buyers must hold the stock.
export const INK_WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x2d270e6886d130d724215a266106e6832161eaed";
const USDG = "0xe343167631d89b6ffc58b88d6b7fb0228795491d";
const WSPYX = "0xe7e553cd128f0011777323a0b44a7b96ea1cb540";
const XSTOCK_HOOK = "0xe449e013004db4a5681e9622ca10c5ba0ea610cc";
const DYNAMIC_FEE = 0x800000;

export type InkStock = Stock & { via?: "USDG" | "SPY" };
export const INK_STOCKS: InkStock[] = [
  { symbol: "WSPYX", ticker: "SPY", name: "SP500", address: "0xe7e553cd128f0011777323a0b44a7b96ea1cb540", usd: 723.24, liqUsd: 1917916, vol24Usd: 765304, via: "USDG" },
  { symbol: "WQQQX", ticker: "QQQ", name: "Nasdaq", address: "0x4c1ae29c159838fc1b224636e28e086eb69101f7", usd: 666.53, liqUsd: 519510, vol24Usd: 132570, via: "USDG" },
  { symbol: "wMSTRx", ticker: "MSTR", name: "MicroStrategy", address: "0x30987adf0b11dc698438a99ba04ec3a1ab2c7eab", usd: 56.62, liqUsd: 259881, vol24Usd: 118741, via: "SPY" },
  { symbol: "wSPCXx", ticker: "SPCX", name: "SpaceX", address: "0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072", usd: 151.74, liqUsd: 196082, vol24Usd: 83040, via: "SPY" },
  { symbol: "wANTx", ticker: "ANT", name: "Anthropic", address: "0xabec6aeab037b77c09a2a99264f9c81a35b02649", usd: 138.27, liqUsd: 193559, vol24Usd: 97476, via: "SPY" },
  { symbol: "wNFLXx", ticker: "NFLX", name: "Netflix", address: "0x7d87fd6a379714194a797c0bbb8b40c30d250856", usd: 613.77, liqUsd: 192371, vol24Usd: 74087, via: "SPY" },
  { symbol: "wPLTRx", ticker: "PLTR", name: "Palantir", address: "0x4a2df09536f62341c9f946427d16414c04e21342", usd: 194.15, liqUsd: 192315, vol24Usd: 72327, via: "SPY" },
  { symbol: "wNVDAx", ticker: "NVDA", name: "NVIDIA", address: "0xa8ddb5cd96b5222afe198316e9a57caa642850d5", usd: 135.77, liqUsd: 187127, vol24Usd: 10812, via: "SPY" },
  { symbol: "wTSLAx", ticker: "TSLA", name: "Tesla", address: "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171", usd: 375.64, liqUsd: 178626, vol24Usd: 92355, via: "SPY" },
  { symbol: "wAAPLx", ticker: "AAPL", name: "Apple", address: "0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f", usd: 333.83, liqUsd: 52236, vol24Usd: 37108 },
  { symbol: "wRDDTx", ticker: "RDDT", name: "Reddit", address: "0x9ed51b856159c7cf26c1ece673abd248f21bcc9e", usd: 90.7, liqUsd: 21208, vol24Usd: 367 },
  { symbol: "wGMEx", ticker: "GME", name: "Gamestop", address: "0x459d3ae62b86cc6125e06260dddfd3afed24a877", usd: 21.81, liqUsd: 20379, vol24Usd: 1085 },
  { symbol: "wMCDx", ticker: "MCD", name: "McDonald's", address: "0xc6639026a3a862cd4fcbae3f67cb2d25a2959d37", usd: 295.52, liqUsd: 7497, vol24Usd: 302 },
  { symbol: "wGOOGLx", ticker: "GOOGL", name: "Alphabet", address: "0xf8c5308f80e459bb53d9ebe689854d9cbb2caa6f", usd: 266.59, liqUsd: 0, vol24Usd: 0 },
  { symbol: "wMETAx", ticker: "META", name: "Meta", address: "0xe840946ffebcd66b7c4e95095effafadfa0d0e56", usd: 659.14, liqUsd: 0, vol24Usd: 0 },
];

const KEY_T = { type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] } as const;
const pool = (a: string, b: string) => {
  const [currency0, currency1] = (BigInt(a) < BigInt(b) ? [a, b] : [b, a]) as [Address, Address];
  return { currency0, currency1, fee: DYNAMIC_FEE, tickSpacing: 1, hooks: XSTOCK_HOOK as Address };
};

/** The router's route for a pair on Ink (PadV2Router): abi.encode(bytes v3Path,
 *  address[] clPools, PoolKey[] v4Path), here V4 pools only. Empty for WETH, null
 *  when ETH cannot reach the stock. */
export function inkRouteFor(pair: Address): Hex | null {
  const p = pair.toLowerCase();
  if (p === INK_WETH) return "0x";
  const s = INK_STOCKS.find((x) => x.address === p);
  if (!s?.via) return null;
  const tokens = [INK_WETH, USDC, USDG, ...(s.via === "SPY" ? [WSPYX] : []), p];
  const path = tokens.slice(1).map((t, i) => pool(tokens[i], t));
  return encodeAbiParameters([{ type: "bytes" }, { type: "address[]" }, { type: "tuple[]", components: KEY_T.components }], ["0x", [], path]);
}
