import { CHART } from "../lib/skin";
import { useEffect, useRef } from "react";
import { ColorType, LineStyle, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import type { Candle } from "../lib/history";
import { usd } from "../lib/format";

const UP = CHART.up, DOWN = CHART.down;
const pad = (n: number) => String(n).padStart(2, "0");
/** A clock time the way the axis shows it: 04:00 AM. */
const clock = (t: number) => { const d = new Date(t * 1000), h = d.getHours(); return `${pad(h % 12 || 12)}:${pad(d.getMinutes())} ${h < 12 ? "AM" : "PM"}`; };
const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * The price chart: candles or a line, with volume along the bottom. Values are whatever the candles carry
 * (market cap or price in USD); volume is in USD.
 *   mode   "candles" or "line"
 *   show   how much to show when the data or `view` changes: a number of seconds back from the last candle, or "all"
 *   view   bump it to put the view back where `show` says (the reset button)
 */
export function Chart({ data, mode = "candles", show, view = 0, height = 340 }: { data: Candle[]; mode?: "candles" | "line"; show?: number | "all"; view?: number; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>();
  const candle = useRef<ISeriesApi<"Candlestick">>();
  const line = useRef<ISeriesApi<"Area">>();
  const vol = useRef<ISeriesApi<"Histogram">>();
  const placed = useRef("");

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#71717a", fontSize: 11, fontFamily: "'Geist Mono Variable', ui-monospace, monospace", attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,0.05)" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.24 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4, tickMarkFormatter: (t: number, type: number) => (type <= 2 ? day(t) : clock(t)) },
      crosshair: { vertLine: { color: "rgba(255,255,255,0.18)", labelBackgroundColor: "#1c1c1f" }, horzLine: { color: "rgba(255,255,255,0.18)", labelBackgroundColor: "#1c1c1f" } },
      localization: { priceFormatter: (v: number) => usd(v), timeFormatter: (t: number) => `${day(t)} ${clock(t)}` },
    });
    // volume sits in the bottom fifth, on its own hidden scale
    vol.current = c.addHistogramSeries({ priceScaleId: "", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    vol.current.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    candle.current = c.addCandlestickSeries({
      upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN,
      priceLineStyle: LineStyle.Dashed, priceLineWidth: 1, priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    line.current = c.addAreaSeries({
      lineColor: CHART.line, lineWidth: 2, topColor: `rgba(${CHART.area},0.28)`, bottomColor: `rgba(${CHART.area},0)`,
      priceLineStyle: LineStyle.Dashed, priceLineWidth: 1, priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    chart.current = c;
    return () => { c.remove(); placed.current = ""; };
  }, []);

  useEffect(() => {
    if (!candle.current || !line.current || !vol.current) return;
    const asLine = mode === "line";
    candle.current.applyOptions({ visible: !asLine });
    line.current.applyOptions({ visible: asLine });
    candle.current.setData(asLine ? [] : data.map((d) => ({ time: d.time as UTCTimestamp, open: d.open, high: d.high, low: d.low, close: d.close })));
    line.current.setData(asLine ? data.map((d) => ({ time: d.time as UTCTimestamp, value: d.close })) : []);
    vol.current.setData(data.map((d) => ({ time: d.time as UTCTimestamp, value: d.volume ?? 0, color: d.close >= d.open ? "rgba(34,197,94,0.42)" : "rgba(239,68,68,0.42)" })));

    // place the view when the candle size or the reset counter changes, not on every refresh of the data
    const first = data[0]?.time, last = data[data.length - 1]?.time;
    const step = data.length > 1 ? data[1].time - data[0].time : 0;
    const key = `${step}|${String(show)}|${view}|${first === undefined}`;
    if (last === undefined || first === undefined || placed.current === key) return;
    placed.current = key;
    const ts = chart.current!.timeScale();
    if (show === "all" || show === undefined && data.length < 140) ts.fitContent();
    else if (typeof show === "number") ts.setVisibleRange({ from: Math.max(first, last - show) as UTCTimestamp, to: last as UTCTimestamp });
    else { ts.setVisibleLogicalRange({ from: data.length - 130, to: data.length + 3 }); }
  }, [data, mode, show, view]);

  return <div ref={box} style={{ height, width: "100%" }} />;
}
