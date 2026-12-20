import { useEffect, useMemo, useRef, useState } from "react";
import { ColorType, createChart, CrosshairMode, LineStyle, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import type { Candle } from "@launchpad/sdk";

import { money } from "../components/Chart";
import { THEME } from "../lib/env";
import { usd } from "../lib/format";

const SUPPLY = 1_000_000_000;
const T = THEME as typeof THEME & { grid?: string; up?: string; down?: string };
const UP = T.up ?? "#3DDC97", DOWN = T.down ?? "#FF6B6B";
interface Row { time: UTCTimestamp; open: number; high: number; low: number; close: number; volume: number }

/** Inkreum's chart: TradingView Lightweight Charts, dressed for this page.
 *  Candles or a line, volume at the foot, and a legend that follows the crosshair.
 *  The library draws its own TradingView mark in the corner, which is the attribution its licence asks for. */
/** `supply`: coins left (1B minus burned and dead), so the chart's market cap matches the header's. */
export function TvChart({ candles, pairUsd, mode, kind, fitKey, supply = SUPPLY }: { candles: Candle[]; pairUsd: number; mode: "mcap" | "price"; kind: "candles" | "line"; fitKey: string; supply?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<{ chart: IChartApi; candle: ISeriesApi<"Candlestick">; area: ISeriesApi<"Area">; vol: ISeriesApi<"Histogram"> } | null>(null);
  const fitted = useRef("");
  const [hover, setHover] = useState<Row | null>(null);
  const scale = (mode === "mcap" ? supply : 1) * pairUsd;
  const rows = useMemo<Row[]>(() => candles
    .map((c) => ({ time: c.time as UTCTimestamp, open: Number(c.open) * scale, high: Number(c.high) * scale, low: Number(c.low) * scale, close: Number(c.close) * scale, volume: Number(c.volume) * pairUsd }))
    .filter((r) => isFinite(r.close) && r.close > 0), [candles, scale, pairUsd]);
  const byTime = useMemo(() => new Map(rows.map((r) => [r.time as number, r])), [rows]);
  const lookup = useRef(byTime);
  lookup.current = byTime;

  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: THEME.ink3, fontFamily: "'Geist Mono', ui-monospace, monospace", fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: T.grid ?? "rgba(255,255,255,0.045)", style: LineStyle.Solid } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.24 }, entireTextOnly: true },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 3, barSpacing: 10, minBarSpacing: 3, fixLeftEdge: true },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: `rgba(${THEME.accInkRgb},0.4)`, width: 1, style: LineStyle.Dashed, labelBackgroundColor: THEME.line2 },
        horzLine: { color: `rgba(${THEME.accInkRgb},0.4)`, width: 1, style: LineStyle.Dashed, labelBackgroundColor: THEME.line2 },
      },
      localization: { priceFormatter: money },
      handleScale: { axisPressedMouseMove: { time: true, price: false } },
    });
    const priceFormat = { type: "custom" as const, formatter: money, minMove: 1e-12 };
    const area = chart.addAreaSeries({ lineColor: THEME.accInk, lineWidth: 2, topColor: `rgba(${THEME.accRgb},0.34)`, bottomColor: `rgba(${THEME.accRgb},0)`, priceLineVisible: false, lastValueVisible: true, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: THEME.bg, crosshairMarkerBackgroundColor: THEME.accInk, priceFormat });
    const candle = chart.addCandlestickSeries({ upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false, priceLineColor: `rgba(${THEME.accInkRgb},0.5)`, priceLineStyle: LineStyle.Dotted, priceFormat });
    const vol = chart.addHistogramSeries({ priceScaleId: "", priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    chart.subscribeCrosshairMove((p) => setHover(p.time != null ? lookup.current.get(p.time as number) ?? null : null));
    api.current = { chart, candle, area, vol };
    return () => { api.current = null; chart.remove(); };
  }, []);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    a.candle.applyOptions({ visible: kind === "candles" });
    a.area.applyOptions({ visible: kind === "line" });
    a.candle.setData(rows.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    a.area.setData(rows.map(({ time, close }) => ({ time, value: close })));
    a.vol.setData(rows.map((r) => ({ time: r.time, value: r.volume, color: r.close >= r.open ? (T.up ? "rgba(22,181,122,0.3)" : "rgba(61,220,151,0.32)") : (T.down ? "rgba(239,68,68,0.3)" : "rgba(255,107,107,0.32)") })));
    // Fit once per coin, interval and scale; after that the reader's own zoom stays put.
    if (rows.length && fitted.current !== fitKey) { fitted.current = fitKey; a.chart.timeScale().fitContent(); }
  }, [rows, kind, fitKey]);

  const last = rows[rows.length - 1];
  const shown = hover ?? last;
  const first = rows[0];
  const base = hover ? hover.open : first?.open;
  const chg = shown && base ? ((shown.close - base) / base) * 100 : 0;
  return (
    <div className="ix-tv">
      <div className="ix-tv-legend">
        {shown ? (
          <>
            <b>{money(shown.close)}</b>
            <span className={chg >= 0 ? "up" : "down"}>{chg >= 0 ? "+" : ""}{chg.toFixed(2)}%</span>
            <dl>
              <div><dt>O</dt><dd>{money(shown.open)}</dd></div>
              <div><dt>H</dt><dd>{money(shown.high)}</dd></div>
              <div><dt>L</dt><dd>{money(shown.low)}</dd></div>
              <div><dt>C</dt><dd>{money(shown.close)}</dd></div>
              <div><dt>Vol</dt><dd>{usd(shown.volume, { compact: true })}</dd></div>
            </dl>
          </>
        ) : <span className="ix-dim">The chart starts with the first trade.</span>}
      </div>
      <div className="ix-tv-canvas" ref={box} />
    </div>
  );
}
