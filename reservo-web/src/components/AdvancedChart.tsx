import { pairName } from "../lib/pairs";
import { CHART } from "../lib/skin";
import { useEffect, useRef, useState } from "react";
import { BRAND, DEMO } from "../config";
import { chainNow } from "../lib/clock";
import type { Coin, Market } from "../lib/coins";
import { units, usd } from "../lib/format";
import { candles, drawable, loadHistory } from "../lib/history";

/**
 * TradingView Advanced Charts on the coin page.
 *
 * The library is TradingView's, is used under their licence, and is not part of
 * this repository: its files go in `public/charting_library/`, and a build made
 * with VITE_TV_ADVANCED=1 uses them. Without the files, or if they fail to load,
 * the coin page shows its own chart.
 *
 * What is here is ours: the datafeed that hands the library this coin's candles.
 */

export const ADVANCED = String(import.meta.env.VITE_TV_ADVANCED ?? "") === "1";
const LIB = "/charting_library/";
const UP = CHART.up, DOWN = CHART.down;
const RESOLUTIONS: Record<string, number> = { "1": 60, "5": 300, "15": 900, "60": 3600, "240": 14400, "1D": 86400 };

type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Unit = "mcap" | "price";
type TvChart = {
  setResolution(resolution: string, done?: () => void): void; setChartType(type: number): void;
  setVisibleRange(range: { from: number; to: number }): Promise<void>; executeActionById(id: string): void;
};
type TvWidget = { remove(): void; onChartReady(done: () => void): void; activeChart(): TvChart; applyOverrides(overrides: Record<string, unknown>): void };
/** The page's own time buttons as the library's candle sizes. 7D shows the last week in hourly candles. */
const FRAME_RESOLUTION: Record<string, string> = { "1m": "1", "5m": "5", "15m": "15", "1h": "60", "1D": "1D", "7D": "60" };
const pad2 = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A time on the axis, 04:00 AM. The library hands over a date already moved to the chart's time zone, to be read as UTC. */
const clock = (d: Date) => { const h = d.getUTCHours(); return `${pad2(h % 12 || 12)}:${pad2(d.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`; };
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
  const hist = await loadHistory(market, undefined, coin.createdAt);
  const k = market.quoteUsd * (unit === "mcap" ? units(coin.totalSupply) : 1);
  // the library goes by the wall clock. The sample data of the preview was recorded on a chain with its own
  // clock, so there its candles are moved to end now
  const shift = DEMO ? Math.round((Date.now() / 1000 - chainNow()) / seconds) * seconds : 0;
  return candles(drawable(hist.prices, coin.createdAt, market.price), seconds, { trades: hist.trades, fill: true, until: chainNow(), maxBars: 5000 })
    .map((c) => ({ time: (c.time + shift) * 1000, open: c.open * k, high: c.high * k, low: c.low * k, close: c.close * k, volume: (c.volume ?? 0) * market.quoteUsd }));
}

function datafeed(coin: Coin, market: Market, unit: Unit) {
  const timers = new Map<string, number>();
  const pair = pairName(market.quoteSymbol);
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

/**
 * Renders the TradingView chart, or calls `onMissing` so the page can show its own. The library's own bars and
 * menus are switched off: the page's toolbar drives it, through `frame`, `mode` and `view`.
 *   frame  1m, 5m, 15m, 1h, 1D, 7D or All
 *   mode   candles or line
 *   view   bump it to put the view back
 */
/**
 * A dollar amount for the chart's scale. The scale needs one more digit than the rest of the page: a new token moves
 * by a few dollars of market cap, and at two digits every line on the scale would read the same.
 */
function axisUsd(v: number): string {
  const a = Math.abs(v);
  if (!Number.isFinite(v)) return "";
  if (a >= 1e9) return `$${(v / 1e9).toFixed(3)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(3)}M`;
  if (a >= 1e5) return `$${(v / 1e3).toFixed(3)}K`;
  // under a hundred thousand the whole amount is written out, to the cent: a new token's market cap moves by cents
  if (a >= 1) return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return usd(v);
}

export function AdvancedChart({ coin, market, unit, frame, mode, view = 0, height = 440, onMissing }: {
  coin: Coin; market: Market; unit: Unit; frame: string; mode: "candles" | "line"; view?: number; height?: number; onMissing: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<TvChart>();
  const tv = useRef<TvWidget>();
  const [ready, setReady] = useState(0);
  const want = useRef({ frame, mode });
  want.current = { frame, mode };

  /** Shows what `frame` asks for: a candle size, and for 7D and All a span of time. */
  const place = async (c: TvChart, f: string) => {
    const now = Math.floor(Date.now() / 1000);
    if (f === "All") {
      const hist = await loadHistory(market, undefined, coin.createdAt);
      const first = hist.prices[0]?.time ?? coin.createdAt;
      const span = Math.max(3600, chainNow() - first);
      const seconds = [60, 300, 900, 3600, 14400, 86400].find((sec) => span / sec <= 400) ?? 86400;
      const resolution = Object.entries(RESOLUTIONS).find(([, sec]) => sec === seconds)?.[0] ?? "1D";
      c.setResolution(resolution, () => void c.setVisibleRange({ from: now - span - seconds * 2, to: now }).catch(() => {}));
    } else if (f === "7D") {
      c.setResolution("60", () => void c.setVisibleRange({ from: now - 7 * 86400, to: now }).catch(() => {}));
    } else {
      c.setResolution(FRAME_RESOLUTION[f] ?? "5", () => c.executeActionById("timeScaleReset"));
    }
  };

  useEffect(() => {
    let widget: TvWidget | undefined, gone = false;
    library().then(() => {
      if (gone || !box.current) return;
      widget = new window.TradingView!.widget({
        container: box.current, library_path: LIB, datafeed: datafeed(coin, market, unit),
        symbol: `${coin.symbol}/${pairName(market.quoteSymbol)}`, interval: FRAME_RESOLUTION[want.current.frame] ?? "5", locale: "en", theme: CHART.mode, autosize: true,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        custom_css_url: CHART.css,
        // the chart alone: no header, no drawing rail, no bottom bar, no legend, no menus
        disabled_features: [
          "header_widget", "left_toolbar", "timeframes_toolbar", "legend_widget", "control_bar", "context_menus", "edit_buttons_in_legend",
          "border_around_the_chart", "main_series_scale_menu", "display_market_status", "popup_hints", "go_to_date",
          "symbol_search_hot_key", "use_localstorage_for_settings",
        ],
        loading_screen: { backgroundColor: CHART.pane, foregroundColor: CHART.load },
        custom_formatters: {
          priceFormatterFactory: () => ({ format: axisUsd }),
          tickMarkFormatter: (date: Date, type: string) =>
            type === "Year" ? String(date.getUTCFullYear()) : type === "Month" ? MONTHS[date.getUTCMonth()] : type === "DayOfMonth" ? `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}` : clock(date),
        },
        overrides: {
          "paneProperties.background": CHART.pane, "paneProperties.backgroundType": "solid",
          "paneProperties.vertGridProperties.color": "rgba(255,255,255,0)", "paneProperties.horzGridProperties.color": CHART.grid,
          "scalesProperties.textColor": CHART.text, "scalesProperties.lineColor": "rgba(255,255,255,0)", "scalesProperties.fontSize": 11,
          "mainSeriesProperties.candleStyle.upColor": UP, "mainSeriesProperties.candleStyle.downColor": DOWN,
          "mainSeriesProperties.candleStyle.borderUpColor": UP, "mainSeriesProperties.candleStyle.borderDownColor": DOWN,
          "mainSeriesProperties.candleStyle.wickUpColor": UP, "mainSeriesProperties.candleStyle.wickDownColor": DOWN,
          "mainSeriesProperties.lineStyle.color": CHART.line, "mainSeriesProperties.lineStyle.linewidth": 2,
          "mainSeriesProperties.style": want.current.mode === "line" ? 2 : 1,
        },
        studies_overrides: { "volume.volume.color.0": CHART.volDown, "volume.volume.color.1": CHART.volUp },
      });
      widget.onChartReady(() => {
        if (gone || !widget) return;
        chart.current = widget.activeChart();
        tv.current = widget;
        setReady((n) => n + 1);
      });
    }).catch(() => { if (!gone) onMissing(); });
    return () => { gone = true; chart.current = undefined; tv.current = undefined; try { widget?.remove(); } catch { /* already gone */ } };
    // a new chart for another coin, pair or unit
  }, [coin.address, market.poolId, unit]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (chart.current) void place(chart.current, frame); }, [frame, view, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!chart.current) return;
    chart.current.setChartType(mode === "line" ? 2 : 1);
    // a line in one colour: the library otherwise tints it by direction
    tv.current?.applyOverrides({ "mainSeriesProperties.lineStyle.color": CHART.line, "mainSeriesProperties.lineStyle.colorType": 1, "mainSeriesProperties.lineStyle.linewidth": 2 });
  }, [mode, ready]);

  return <div ref={box} style={{ height, width: "100%", opacity: ready ? 1 : 0.4 }} />;
}
