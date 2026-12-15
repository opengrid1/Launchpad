import type { Stock } from "./stocks";

// Wrapped xStocks on Ink (the DeFi form of the xStock tokens, 18 decimals),
// ranked by pool liquidity on Ink at the last scan. Only tokens with a real
// pool or a real holder base are listed; look-alike tokens with the same
// names exist on Ink and are left out. No ETH routes yet: until the router
// knows the USDG and wSPYx pools, a stock pair is bought with the stock.
export const INK_WETH = "0x4200000000000000000000000000000000000006";
export const INK_STOCKS: Stock[] = [
  { symbol: "WSPYX", ticker: "SPY", name: "SP500", address: "0xe7e553cd128f0011777323a0b44a7b96ea1cb540", usd: 706.99, liqUsd: 1917916, vol24Usd: 765304 },
  { symbol: "WQQQX", ticker: "QQQ", name: "Nasdaq", address: "0x4c1ae29c159838fc1b224636e28e086eb69101f7", usd: 638.34, liqUsd: 519510, vol24Usd: 132570 },
  { symbol: "wMSTRx", ticker: "MSTR", name: "MicroStrategy", address: "0x30987adf0b11dc698438a99ba04ec3a1ab2c7eab", usd: 58.32, liqUsd: 259881, vol24Usd: 118741 },
  { symbol: "wSPCXx", ticker: "SPCX", name: "SpaceX", address: "0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072", usd: 145.76, liqUsd: 196082, vol24Usd: 83040 },
  { symbol: "wANTx", ticker: "ANT", name: "Anthropic", address: "0xabec6aeab037b77c09a2a99264f9c81a35b02649", usd: 123.88, liqUsd: 193559, vol24Usd: 97476 },
  { symbol: "wNFLXx", ticker: "NFLX", name: "Netflix", address: "0x7d87fd6a379714194a797c0bbb8b40c30d250856", usd: 593.97, liqUsd: 192371, vol24Usd: 74087 },
  { symbol: "wPLTRx", ticker: "PLTR", name: "Palantir", address: "0x4a2df09536f62341c9f946427d16414c04e21342", usd: 177.42, liqUsd: 192315, vol24Usd: 72327 },
  { symbol: "wNVDAx", ticker: "NVDA", name: "NVIDIA", address: "0xa8ddb5cd96b5222afe198316e9a57caa642850d5", usd: 124.06, liqUsd: 187127, vol24Usd: 10812 },
  { symbol: "wTSLAx", ticker: "TSLA", name: "Tesla", address: "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171", usd: 369.51, liqUsd: 178626, vol24Usd: 92355 },
  { symbol: "wAAPLx", ticker: "AAPL", name: "Apple", address: "0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f", usd: 333.83, liqUsd: 52236, vol24Usd: 37108 },
  { symbol: "wRDDTx", ticker: "RDDT", name: "Reddit", address: "0x9ed51b856159c7cf26c1ece673abd248f21bcc9e", usd: 90.7, liqUsd: 21208, vol24Usd: 367 },
  { symbol: "wGMEx", ticker: "GME", name: "Gamestop", address: "0x459d3ae62b86cc6125e06260dddfd3afed24a877", usd: 21.81, liqUsd: 20379, vol24Usd: 1085 },
  { symbol: "wMCDx", ticker: "MCD", name: "McDonald's", address: "0xc6639026a3a862cd4fcbae3f67cb2d25a2959d37", usd: 295.52, liqUsd: 7497, vol24Usd: 302 },
  { symbol: "wGOOGLx", ticker: "GOOGL", name: "Alphabet", address: "0xf8c5308f80e459bb53d9ebe689854d9cbb2caa6f", usd: 266.59, liqUsd: 0, vol24Usd: 0 },
  { symbol: "wMETAx", ticker: "META", name: "Meta", address: "0xe840946ffebcd66b7c4e95095effafadfa0d0e56", usd: 659.14, liqUsd: 0, vol24Usd: 0 },
];
