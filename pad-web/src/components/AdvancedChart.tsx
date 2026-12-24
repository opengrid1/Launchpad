import { useEffect, useRef, useState } from "react";
import { BRAND } from "../config";
import { chainNow } from "../lib/clock";
import type { Coin, Market } from "../lib/coins";
import { units } from "../lib/format";
import { candles, loadHistory } from "../lib/history";

/**
 * TradingView Advanced Charts, for a site that holds a licence for it.
 *
 * The library is TradingView's and is not part of this repository: apply at
 * tradingview.com/advanced-charts, then put the files TradingView sends in
 * `public/charting_library/` and build with VITE_TV_ADVANCED=1. Until then the
 * coin page keeps its own chart, and it falls back to it if the library fails
 * to load.
 *
 * What is here is ours: the datafeed that hands the library this coin's candles.
 * It follows TradingView's published Datafeed API and has not been run against
 * the library yet.
 */

export const ADVANCED = String(import.meta.env.VITE_TV_ADVANCED ?? "") === "1";
const LIB = "/charting_library/";
const RESOLUTIONS: Record<string, number> = { "1": 60, "5": 300, "15": 900, "60": 3600, "240": 14400, "1D": 86400 };

type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Unit = "mcap" | "price";
type TvWidget = { remove(): void };
declare global { interface Window { TradingView?: { widget: new (options: Record<string, unknown>) => TvWidget } } }

let loading: Promise<void> | undefined;
/** Loads the library's script once. Rejects when it is not there. */
function library(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    if (window.TradingView?.widget) return resolve();
    const s = document.createElement("script");
    s.src = `${LIB}charting_library.standalone.js`;
    s.onload = () => (window.TradingView?.widget ? resolve() : reject(new Error("The chart library did not start.")));
    s.onerror = () => reject(new Error("The chart library is not installed."));
    document.head.appendChild(s);
  });
  return loading;
}

/** This coin's candles in the shape the library asks for. Times are in milliseconds. */
async function barsOf(market: Market, coin: Coin, unit: Unit, seconds: number): Promise<Bar[]> {
  const hist = await loadHistory(market);
  const k = market.quoteUsd * (unit === "mcap" ? units(coin.totalSupply) : 1);
  return candles(hist.prices, seconds, { trades: hist.trades, fill: true, until: chainNow(), maxBars: 5000 })
    .map((c) => ({ time: c.time * 1000, open: c.open * k, high: c.high * k, low: c.low * k, close: c.close * k, volume: (c.volume ?? 0) * market.quoteUsd }));
}

function datafeed(coin: Coin, market: Market, unit: Unit) {
  const timers = new Map<string, number>();
  const pair = market.quoteSymbol.replace(/^WETH$/, "ETH");
  return {
    onReady: (done: (config: unknown) => void) => { setTimeout(() => done({ supported_resolutions: Object.keys(RESOLUTIONS), supports_marks: false, supports_time: true })); },
    searchSymbols: (_input: string, _exchange: string, _type: string, done: (hits: unknown[]) => void) => done([]),
    resolveSymbol: (_name: string, done: (info: unknown) => void) => {
      // enough decimals to show the smallest price: a market cap needs two, a tiny coin price many
      const value = unit === "mcap" ? market.fdvUsd : market.priceUsd;
      const decimals = Math.min(14, Math.max(2, Math.ceil(-Math.log10(value || 1)) + 4));
      setTimeout(() => done({
        name: `${coin.symbol}/${pair}`, ticker: `${coin.symbol}/${pair}`, description: `${coin.name} · ${unit === "mcap" ? "market cap" : "price"} in USD`,
        type: "crypto", session: "24x7", timezone: "Etc/UTC", exchange: BRAND.name, listed_exchange: BRAND.name, format: "price",
        minmov: 1, pricescale: 10 ** decimals, has_intraday: true, has_daily: true, supported_resolutions: Object.keys(RESOLUTIONS),
        volume_precision: 2, data_status: "streaming",
      }));
    },
    getBars: async (_info: unknown, resolution: string, period: { from: number; to: number; countBack?: number }, done: (bars: Bar[], meta: { noData: boolean }) => void, fail: (reason: string) => void) => {
      try {
        const all = await barsOf(market, coin, unit, RESOLUTIONS[resolution] ?? 300);
        const upTo = all.filter((b) => b.time < period.to * 1000);
        const inRange = upTo.filter((b) => b.time >= period.from * 1000);
        // the library may ask for a number of bars rather than a range
        const bars = period.countBack && inRange.length < period.countBack ? upTo.slice(-period.countBack) : inRange;
        done(bars, { noData: bars.length === 0 });
      } catch (err) { fail(String((err as Error)?.message ?? err)); }
    },
    subscribeBars: (_info: unknown, resolution: string, tick: (bar: Bar) => void, id: string) => {
      const poll = async () => { try { const all = await barsOf(market, coin, unit, RESOLUTIONS[resolution] ?? 300); const last = all[all.length - 1]; if (last) tick(last); } catch { /* try again on the next round */ } };
      timers.set(id, window.setInterval(poll, 15_000));
    },
    unsubscribeBars: (id: string) => { window.clearInterval(timers.get(id)); timers.delete(id); },
  };
}

/** Renders the licensed chart, or calls `onMissing` so the page can show its own. */
export function AdvancedChart({ coin, market, unit, height = 440, onMissing }: { coin: Coin; market: Market; unit: Unit; height?: number; onMissing: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let widget: TvWidget | undefined, gone = false;
    library().then(() => {
      if (gone || !box.current) return;
      widget = new window.TradingView!.widget({
        container: box.current, library_path: LIB, datafeed: datafeed(coin, market, unit),
        symbol: `${coin.symbol}/${market.quoteSymbol.replace(/^WETH$/, "ETH")}`, interval: "5", locale: "en", theme: "dark", autosize: true,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        disabled_features: ["header_symbol_search", "header_compare", "symbol_search_hot_key", "use_localstorage_for_settings"],
        overrides: { "paneProperties.background": "#0a0a0a", "paneProperties.backgroundType": "solid" },
        loading_screen: { backgroundColor: "#0a0a0a" },
      });
      setReady(true);
    }).catch(() => { if (!gone) onMissing(); });
    return () => { gone = true; try { widget?.remove(); } catch { /* already gone */ } };
    // a new chart for another coin, pair or unit
  }, [coin.address, market.poolId, unit]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} style={{ height, width: "100%", opacity: ready ? 1 : 0.4 }} />;
}
