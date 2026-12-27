/**
 * Pair assets a coin can launch against. Those on Base are in ./base-pairs.ts.
 * Pair assets on Ink that a coin can launch against. Each address was read on
 * chain (symbol and decimals) and traded against in a fork test. `feed` is the
 * asset's Chainlink USD feed on Ink; where there is none, the admin keeps a
 * price on file. Listing one is an admin action (PadFactory.setQuoteAsset).
 */
export type KnownPair = { symbol: string; ticker: string; label: string; address: `0x${string}`; decimals: number; feed: `0x${string}` | ""; usd: number; kind: "native" | "stable" | "crypto" | "stock" };

import { BASE_PAIRS } from "./base-pairs";
import { DEMO, NATIVE } from "../config";

export const INK_CHAIN_ID = 57073;
export const BASE_CHAIN_ID = 8453;
export { BASE_PAIRS };
export const INK_PAIRS: KnownPair[] = [
  { symbol: "WETH", ticker: "ETH", label: "Ether", address: "0x4200000000000000000000000000000000000006", decimals: 18, feed: "0x963d5d3aD2Dfd3fe759d376fF62A0963176DBdF5", usd: 0, kind: "native" },
  { symbol: "USD₮0", ticker: "USDT", label: "Tether dollar", address: "0x0200C29006150606B650577BBE7B6248F58470c1", decimals: 6, feed: "0x5aF168556BaA3Bd5c232261F7D7C662a2Ed0Db85", usd: 1, kind: "stable" },
  { symbol: "USDG", ticker: "USDG", label: "Global Dollar", address: "0xe343167631d89B6Ffc58B88d6b7fB0228795491D", decimals: 6, feed: "0xdb3B1fa77CF2c9597f9d4871Bed1Df03D096fdf3", usd: 1, kind: "stable" },
  { symbol: "kBTC", ticker: "BTC", label: "Bitcoin", address: "0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98", decimals: 8, feed: "0x671A7714C8366F7E8732A230bfEFB69B2ab6f016", usd: 0, kind: "crypto" },
  { symbol: "kHYPE", ticker: "HYPE", label: "HYPE", address: "0xAd09Cd20e513E4d8cB78036F77Ab9AfdE8555929", decimals: 18, feed: "0x2185F386Dfe04BB0EfCCC3FDF55854E835dBD4F8", usd: 0, kind: "crypto" },
  { symbol: "wSPYx", ticker: "SPY", label: "S&P 500", address: "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540", decimals: 18, feed: "0x713e7F6f38779DC38a64B26862f2CfF1C10cADbf", usd: 0, kind: "stock" },
  { symbol: "wNVDAx", ticker: "NVDA", label: "NVIDIA", address: "0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5", decimals: 18, feed: "0x2328B6602e93d07f69099a8b120846409B9D3047", usd: 0, kind: "stock" },
  { symbol: "wQQQx", ticker: "QQQ", label: "Nasdaq 100", address: "0x4C1AE29c159838fC1b224636E28E086EB69101f7", decimals: 18, feed: "0x36E2BeFa7Ec599Bd30536c5F0f699818FDFE1Dd7", usd: 0, kind: "stock" },
  { symbol: "wSPCXx", ticker: "SPCX", label: "SpaceX", address: "0x8e2eeD8b8B5E13Ea7BF38e50d7821d2C57309072", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wPLTRx", ticker: "PLTR", label: "Palantir", address: "0x4A2df09536F62341C9f946427D16414C04e21342", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wAAPLx", ticker: "AAPL", label: "Apple", address: "0x943BF64D566c32A2Bcd41AC92FB63C111cC9De8f", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wMSTRx", ticker: "MSTR", label: "MicroStrategy", address: "0x30987adF0B11dc698438a99BA04ec3a1AB2c7EaB", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wNFLXx", ticker: "NFLX", label: "Netflix", address: "0x7d87fD6A379714194a797c0bBB8B40c30D250856", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wTSLAx", ticker: "TSLA", label: "Tesla", address: "0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wANTx", ticker: "ANT", label: "Anthropic", address: "0xabec6AeAb037b77c09a2a99264F9C81a35B02649", decimals: 18, feed: "", usd: 0, kind: "stock" },
];

/** Tickers with an official logo in public/pairs: the issuer's own file, or the one the Ink explorer lists. */
const LOGOS: Record<string, string> = {
  ETH: "ETH.png", USDT: "USDT.svg", USDG: "USDG.png", BTC: "BTC.png", HYPE: "HYPE.png", USDC: "USDC.png", ZEC: "ZEC.png",
  SPY: "SPY.png", QQQ: "QQQ.png", NVDA: "NVDA.png", SPCX: "SPCX.png", PLTR: "PLTR.png",
  AAPL: "AAPL.png", MSTR: "MSTR.png", NFLX: "NFLX.png", TSLA: "TSLA.png", ANT: "ANT.png",
};
/** Stocks listed on Base: each has the issuer's own logo in public/pairs/base, named by ticker. */
const BASE_STOCKS = new Set(["AAOI", "AAPL", "ADBE", "AMD", "AMZN", "ANT", "AVGO", "BE", "BRK.B", "CRCL", "GOOGL", "HIMS", "HOOD", "INTC", "IQQ", "IVV", "KO", "LLY", "MCD", "META", "MRNA", "MRVL", "MSFT", "MSTR", "MU", "NFLX", "NOW", "NVDA", "ORCL", "PLTR", "SKHY", "SNDK", "SNOW", "SONY", "SOXX", "SPCX", "TSLA", "TTWO"]);
/** The official logo of a pair asset, by ticker; undefined when there is none. */
export const pairLogo = (ticker: string): string | undefined =>
  BASE_STOCKS.has(ticker) ? `/pairs/base/${ticker}.png` : LOGOS[ticker] ? `/pairs/${LOGOS[ticker]}` : undefined;

const bySymbol = (s: string) => s.replace(/^WETH$/i, "ETH").replace("₮", "T").toLowerCase();
/** What we know about a pair asset from its symbol, for its mark and caption. */
export function pairInfo(symbol: string): { ticker: string; label: string; kind: KnownPair["kind"] } {
  // The chain's own coin, wrapped or not. A preview of a chain whose coin is not ETH replays data recorded where
  // it was, and shows it as that chain's coin.
  if (new RegExp(`^W?${NATIVE}$`, "i").test(symbol) || (DEMO && NATIVE !== "ETH" && /^W?ETH$/i.test(symbol))) return { ticker: NATIVE, label: NATIVE === "ETH" ? "Ether" : NATIVE, kind: "native" };
  const key = bySymbol(symbol);
  if (key === "eth") return { ticker: "ETH", label: "Ether", kind: "crypto" };
  const hit = INK_PAIRS.find((p) => bySymbol(p.symbol) === key) ?? BASE_PAIRS.find((p) => bySymbol(p.symbol) === key);
  if (hit) return hit;
  return { ticker: symbol, label: symbol, kind: /^usd|usd$/i.test(symbol) ? "stable" : "crypto" };
}

/** A pair asset's symbol as the site writes it: the chain's wrapped coin goes by the coin's own name. */
export const pairName = (symbol: string) => (pairInfo(symbol).kind === "native" ? NATIVE : symbol);
