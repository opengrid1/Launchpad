import { useEffect, useRef } from "react";
import { ColorType, createChart, CrosshairMode, type IChartApi, type ISeriesApi, type SeriesMarker, type Time, type UTCTimestamp } from "lightweight-charts";
import { candles, ETH_USD, SUPPLY, type Ev, type Sim } from "../sim/engine";
import { usd } from "../format";

/** The chart draws people in black (a hollow candle up, a filled one down) and the reserve in colour. Canvas cannot read the stylesheet, so the colours are repeated here. */
const C = { bg: "#FFFFFF", fg: "#14101F", muted: "#8E88A3", hair: "#F0EDF7", label: "#14101F", catch: "#7132F5", release: "#0B9E86" };
/** Burns ride on catches, so the chart marks the catch and leaves the burn to the feed. */
const MARK: Partial<Record<Ev["kind"], { color: string; position: "belowBar" | "aboveBar"; shape: "arrowUp" | "arrowDown" }>> = {
  catch: { color: C.catch, position: "belowBar", shape: "arrowUp" },
  release: { color: C.release, position: "aboveBar", shape: "arrowDown" },
};
/** The time axis shows the visitor's own clock. */
const TZ = -new Date().getTimezoneOffset() * 60;

export function Chart({ sim, version, secs, marks = true, compact = false }: { sim: Sim; version: number; secs: number; marks?: boolean; compact?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>();
  const series = useRef<ISeriesApi<"Candlestick">>();
  const fitted = useRef("");

  useEffect(() => {
    const c = createChart(box.current!, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: C.muted, attributionLogo: true, fontFamily: '"Geist Mono", ui-monospace, monospace', fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: C.hair } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.1 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: compact ? 1 : 3, visible: !compact },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: C.muted, labelBackgroundColor: C.label }, horzLine: { color: C.muted, labelBackgroundColor: C.label } },
      handleScroll: !compact, handleScale: !compact,
      localization: { priceFormatter: (v: number) => (v < 0 ? "" : v < 1 ? "$0" : usd(v)) },
    });
    const s = c.addCandlestickSeries({ upColor: C.bg, borderUpColor: C.fg, wickUpColor: C.fg, downColor: C.fg, borderDownColor: C.fg, wickDownColor: C.fg, priceLineColor: C.muted, lastValueVisible: !compact, priceFormat: { type: "price", precision: 0, minMove: 1 } });
    chart.current = c; series.current = s;
    return () => { c.remove(); chart.current = undefined; series.current = undefined; };
  }, [compact]);

  useEffect(() => {
    const s = series.current, c = chart.current;
    if (!s || !c) return;
    const bucket = (t: number) => (Math.floor(t / secs) * secs + TZ) as UTCTimestamp;
    s.setData(candles(sim.ticks, secs, (p) => p * SUPPLY * ETH_USD).map((k) => ({ ...k, time: (k.time + TZ) as UTCTimestamp })));
    if (marks) {
      // The reserve moves on most candles of a busy coin. Marking each one hides the price, so the chart
      // marks only the largest: per kind, the candles where the reserve moved the most ETH.
      const sums = new Map<string, { time: UTCTimestamp; kind: Ev["kind"]; eth: number }>();
      for (const e of sim.events) {
        if (!MARK[e.kind]) continue;
        const time = bucket(e.t), key = `${time}:${e.kind}`, at = sums.get(key);
        if (at) at.eth += e.eth; else sums.set(key, { time, kind: e.kind, eth: e.eth });
      }
      const top = (kind: Ev["kind"]) => [...sums.values()].filter((m) => m.kind === kind).sort((a, b) => b.eth - a.eth).slice(0, compact ? 5 : 12);
      const out: SeriesMarker<Time>[] = [...top("catch"), ...top("release")].map((m) => ({ time: m.time, ...MARK[m.kind]!, size: 1 }));
      s.setMarkers(out.sort((a, b) => (a.time as number) - (b.time as number)));
    }
    const key = `${secs}`;
    if (fitted.current !== key) { fitted.current = key; compact ? c.timeScale().fitContent() : c.timeScale().scrollToRealTime(); }
  }, [sim, version, secs, marks, compact]);

  return <div className={`chart${compact ? " compact" : ""}`} ref={box} />;
}
