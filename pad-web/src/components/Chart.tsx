import { useEffect, useRef } from "react";
import { ColorType, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import type { Candle } from "../lib/history";
import { usd } from "../lib/format";

/** A candlestick chart. Values are whatever the candles carry (market cap in USD on the coin page). */
export function Chart({ data, height = 340 }: { data: Candle[]; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>();
  const series = useRef<ISeriesApi<"Candlestick">>();

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#6a7280", fontSize: 12, fontFamily: "'Inter Variable', system-ui, sans-serif", attributionLogo: false },
      grid: { vertLines: { color: "rgba(255,255,255,0.03)" }, horzLines: { color: "rgba(255,255,255,0.05)" } },
      rightPriceScale: { borderColor: "#222832" },
      timeScale: { borderColor: "#222832", timeVisible: true, secondsVisible: false },
      crosshair: { vertLine: { color: "#323b49" }, horzLine: { color: "#323b49" } },
      localization: { priceFormatter: (v: number) => usd(v) },
    });
    series.current = c.addCandlestickSeries({
      upColor: "#3ddc97", downColor: "#ff5b6e", borderUpColor: "#3ddc97", borderDownColor: "#ff5b6e",
      wickUpColor: "#3ddc97", wickDownColor: "#ff5b6e", priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    chart.current = c;
    return () => c.remove();
  }, []);

  useEffect(() => {
    if (!series.current) return;
    series.current.setData(data.map((d) => ({ ...d, time: d.time as UTCTimestamp })));
    if (data.length > 0 && data.length < 120) chart.current?.timeScale().fitContent();
  }, [data]);

  return <div ref={box} style={{ height, width: "100%" }} />;
}
