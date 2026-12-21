/**
 * What a coin can be paired with on Ink: ether, or one of the wrapped xStocks (tokenized stocks, 18
 * decimals) that has a real pool there. The list and its order (deepest pool first) are the ones the
 * other Ink launchpad uses (stockpad/src/lib/stocks-ink.ts). Look-alike tokens with the same names
 * exist on Ink and are left out, which is why each entry carries its address.
 *
 * `ethRoute` says whether ETH can be swapped into the stock on chain. With a route, buyers pay ETH and
 * it is swapped on the way; without one, buyers must already hold the stock.
 */
export interface Pair { id: string; symbol: string; ticker: string; name: string; address: string; kind: "native" | "stock"; ethRoute: boolean }

export const ETH: Pair = { id: "eth", symbol: "ETH", ticker: "ETH", name: "Ether on Ink", address: "0x4200000000000000000000000000000000000006", kind: "native", ethRoute: true };

const stock = (symbol: string, ticker: string, name: string, address: string, ethRoute: boolean): Pair => ({ id: ticker.toLowerCase(), symbol, ticker, name, address, kind: "stock", ethRoute });

export const PAIRS: Pair[] = [
  ETH,
  stock("WSPYX", "SPY", "S&P 500", "0xe7e553cd128f0011777323a0b44a7b96ea1cb540", true),
  stock("WQQQX", "QQQ", "Nasdaq 100", "0x4c1ae29c159838fc1b224636e28e086eb69101f7", true),
  stock("wMSTRx", "MSTR", "MicroStrategy", "0x30987adf0b11dc698438a99ba04ec3a1ab2c7eab", true),
  stock("wSPCXx", "SPCX", "SpaceX", "0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072", true),
  stock("wANTx", "ANT", "Anthropic", "0xabec6aeab037b77c09a2a99264f9c81a35b02649", true),
  stock("wNFLXx", "NFLX", "Netflix", "0x7d87fd6a379714194a797c0bbb8b40c30d250856", true),
  stock("wPLTRx", "PLTR", "Palantir", "0x4a2df09536f62341c9f946427d16414c04e21342", true),
  stock("wNVDAx", "NVDA", "NVIDIA", "0xa8ddb5cd96b5222afe198316e9a57caa642850d5", true),
  stock("wTSLAx", "TSLA", "Tesla", "0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171", true),
  stock("wAAPLx", "AAPL", "Apple", "0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f", false),
  stock("wRDDTx", "RDDT", "Reddit", "0x9ed51b856159c7cf26c1ece673abd248f21bcc9e", false),
  stock("wGMEx", "GME", "GameStop", "0x459d3ae62b86cc6125e06260dddfd3afed24a877", false),
  stock("wMCDx", "MCD", "McDonald's", "0xc6639026a3a862cd4fcbae3f67cb2d25a2959d37", false),
];
