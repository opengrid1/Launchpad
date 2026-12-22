import { useEffect, useRef } from "react";
import { ColorType, createChart, CrosshairMode, type IChartApi, type ISeriesApi, type SeriesMarker, type Time, type UTCTimestamp } from "lightweight-charts";
import { candles, ETH_USD, SUPPLY, type CoinView, type Ev } from "../sim/engine";
import { usd } from "../format";

/** People's candles are white (up) and grey (down); the reserve is the colour. Canvas cannot read the stylesheet, so the colours are repeated here. */
const C = { up: "#F4F3F8", down: "#5F5B72", muted: "#6F6B82", hair: "#15141B", label: "#2A2735", catch: "#A78BFF", release: "#3DD6B5", vol: "#2B2937", reserveVol: "#7132F5" };
/** Burns ride on catches, so the chart marks the catch and leaves the burn to the feed. */
const MARK: Partial<Record<Ev["kind"], { color: string; position: "belowBar" | "aboveBar"; shape: "arrowUp" | "arrowDown" }>> = {
  catch: { color: C.catch, position: "belowBar", shape: "arrowUp" },
  release: { color: C.release, position: "aboveBar", shape: "arrowDown" },
};
/** The time axis shows the visitor's own clock. */
const TZ = -new Date().getTimezoneOffset() * 60;

export function Chart({ sim, version, secs }: { sim: CoinView; version: number; secs: number }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>();
  const price = useRef<ISeriesApi<"Candlestick">>();
  const volume = useRef<ISeriesApi<"Histogram">>();
  const reserve = useRef<ISeriesApi<"Histogram">>();
  const fitted = useRef(0);

  useEffect(() => {
    const c = createChart(box.current!, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: C.muted, fontFamily: '"Geist Mono", ui-monospace, monospace', fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: C.hair } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.24 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 3 },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: C.muted, labelBackgroundColor: C.label }, horzLine: { color: C.muted, labelBackgroundColor: C.label } },
      localization: { priceFormatter: (v: number) => (v < 0 ? "" : v < 1 ? "$0" : usd(v)) },
    });
    price.current = c.addCandlestickSeries({ upColor: C.up, borderUpColor: C.up, wickUpColor: C.up, downColor: C.down, borderDownColor: C.down, wickDownColor: C.down, priceLineColor: C.muted, priceFormat: { type: "price", precision: 0, minMove: 1 } });
    // Volume along the foot of the chart: everything in grey, the reserve's own part of it in purple.
    const foot = { priceScaleId: "vol", priceFormat: { type: "volume" as const }, lastValueVisible: false, priceLineVisible: false };
    volume.current = c.addHistogramSeries({ ...foot, color: C.vol });
    reserve.current = c.addHistogramSeries({ ...foot, color: C.reserveVol });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.86, bottom: 0 }, visible: false });
    chart.current = c;
    return () => { c.remove(); chart.current = undefined; };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c || !price.current || !volume.current || !reserve.current) return;
    const bucket = (t: number) => (Math.floor(t / secs) * secs + TZ) as UTCTimestamp;
    price.current.setData(candles(sim.ticks, secs, (p) => p * SUPPLY * ETH_USD).map((k) => ({ ...k, time: (k.time + TZ) as UTCTimestamp })));

    const vol = new Map<UTCTimestamp, { all: number; reserve: number }>();
    const sums = new Map<string, { time: UTCTimestamp; kind: Ev["kind"]; eth: number }>();
    for (const e of sim.events) {
      const time = bucket(e.t), v = vol.get(time) ?? { all: 0, reserve: 0 };
      v.all += e.eth; if (e.kind !== "buy" && e.kind !== "sell") v.reserve += e.eth;
      vol.set(time, v);
      if (!MARK[e.kind]) continue;
      const key = `${time}:${e.kind}`, at = sums.get(key);
      if (at) at.eth += e.eth; else sums.set(key, { time, kind: e.kind, eth: e.eth });
    }
    const bars = [...vol.entries()].sort((a, b) => a[0] - b[0]);
    volume.current.setData(bars.map(([time, v]) => ({ time, value: v.all })));
    reserve.current.setData(bars.map(([time, v]) => ({ time, value: v.reserve })));

    // The reserve moves on most candles of a busy coin. Marking each one hides the price, so the chart
    // marks only the largest: per kind, the candles where the reserve moved the most ETH.
    const top = (kind: Ev["kind"]) => [...sums.values()].filter((m) => m.kind === kind).sort((a, b) => b.eth - a.eth).slice(0, 12);
    const marks: SeriesMarker<Time>[] = [...top("catch"), ...top("release")].map((m) => ({ time: m.time, ...MARK[m.kind]!, size: 1 }));
    price.current.setMarkers(marks.sort((a, b) => (a.time as number) - (b.time as number)));

    if (fitted.current !== secs) { fitted.current = secs; c.timeScale().scrollToRealTime(); }
  }, [sim, version, secs]);

  return <div className="chart" ref={box} />;
}
