import { useEffect, useMemo, useRef, useState } from "react";
import type { Point } from "../chain/data";
import { clock, compact, pct } from "../lib/format";

export const SERIES = { mcap: "#6d3df5", floor: "#0f9d76" };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setW(e[0].contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function ticks(lo: number, hi: number, n: number) {
  const raw = (hi - lo) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}

/** Market cap as a line, the floor as a dashed step line under it. One shared axis. */
export function Chart({ points, height = 380, rate }: { points: Point[]; height?: number; rate: number }) {
  // Values are market caps in BNB; show dollars once the rate is known.
  const usd = (v: number) => (rate ? (v === 0 ? "$0" : "$" + compact(v * rate)) : compact(v) + " BNB");
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const g = useMemo(() => {
    if (width < 10 || points.length < 2) return null;
    const m = { t: 14, r: width < 560 ? 84 : 96, b: 28, l: 0 };
    const w = width - m.l - m.r;
    const h = height - m.t - m.b;
    const t0 = points[0].t;
    const t1 = points[points.length - 1].t;
    const hiRaw = Math.max(...points.map((p) => p.mcap));
    const loRaw = Math.min(...points.map((p) => p.floor));
    const pad = (hiRaw - loRaw) * 0.12 || hiRaw * 0.1;
    const lo = Math.max(0, loRaw - pad);
    const hi = hiRaw + pad;
    const x = (t: number) => m.l + ((t - t0) / (t1 - t0)) * w;
    const y = (v: number) => m.t + (1 - (v - lo) / (hi - lo)) * h;
    const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.mcap).toFixed(1)}`).join("");
    let step = "";
    points.forEach((p, i) => {
      if (i === 0) step += `M${x(p.t).toFixed(1)},${y(p.floor).toFixed(1)}`;
      else step += `H${x(p.t).toFixed(1)}V${y(p.floor).toFixed(1)}`;
    });
    const base = m.t + h;
    const area = `${line}L${x(t1).toFixed(1)},${base}L${x(t0).toFixed(1)},${base}Z`;
    const zone = `${step}V${base}H${x(t0).toFixed(1)}Z`;
    const yt = ticks(lo, hi, 4);
    const nx = width < 560 ? 3 : 6;
    const xt = Array.from({ length: nx }, (_, i) => t0 + ((i + 0.5) / nx) * (t1 - t0));
    return { m, w, h, x, y, line, step, area, zone, yt, xt, base, t0, t1 };
  }, [points, width, height]);

  const last = points[points.length - 1];
  const hp = hover === null ? null : points[hover];

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (!g) return;
    const box = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    setHover(Math.round(frac * (points.length - 1)));
  };

  // Keep the two end labels from sitting on top of each other.
  let yCap = 0, yFloor = 0;
  if (g) {
    yCap = g.y(last.mcap);
    yFloor = g.y(last.floor);
    if (yFloor - yCap < 18) { const mid = (yCap + yFloor) / 2; yCap = mid - 9; yFloor = mid + 9; }
  }

  const sample = points.filter((_, i) => i % Math.ceil(points.length / 12) === 0 || i === points.length - 1);

  return (
    <div className="chart" ref={ref} style={{ height }}>
      {g && (
        <>
          <svg width={width} height={height} role="img" aria-label="Market cap and floor over time">
            <defs>
              <linearGradient id="capfill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={SERIES.mcap} stopOpacity="0.16" />
                <stop offset="1" stopColor={SERIES.mcap} stopOpacity="0" />
              </linearGradient>
            </defs>
            {g.yt.map((v) => (
              <g key={v}>
                <line className="grid" x1={0} x2={g.m.l + g.w} y1={g.y(v)} y2={g.y(v)} />
                {Math.abs(g.y(v) - yCap) > 15 && Math.abs(g.y(v) - yFloor) > 15 && (
                  <text className="axis" x={width - 8} y={g.y(v) + 4} textAnchor="end">{usd(v)}</text>
                )}
              </g>
            ))}
            {g.xt.map((t) => (<text key={t} className="axis" x={g.x(t)} y={height - 8} textAnchor="middle">{clock(t)}</text>))}
            <path d={g.zone} fill={SERIES.floor} opacity="0.07" />
            <path d={g.area} fill="url(#capfill)" />
            <path d={g.step} fill="none" stroke={SERIES.floor} strokeWidth="2" strokeDasharray="6 4" strokeLinejoin="round" />
            <path d={g.line} fill="none" stroke={SERIES.mcap} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {hp === null && (
              <>
                <circle cx={g.x(last.t)} cy={g.y(last.mcap)} r="4.5" fill={SERIES.mcap} stroke="var(--page)" strokeWidth="2" />
                <circle cx={g.x(last.t)} cy={g.y(last.floor)} r="4.5" fill={SERIES.floor} stroke="var(--page)" strokeWidth="2" />
              </>
            )}
            {hp && (
              <>
                <line className="cross" x1={g.x(hp.t)} x2={g.x(hp.t)} y1={g.m.t} y2={g.base} />
                <circle cx={g.x(hp.t)} cy={g.y(hp.mcap)} r="4.5" fill={SERIES.mcap} stroke="var(--page)" strokeWidth="2" />
                <circle cx={g.x(hp.t)} cy={g.y(hp.floor)} r="4.5" fill={SERIES.floor} stroke="var(--page)" strokeWidth="2" />
              </>
            )}
            <rect x={g.m.l} y={g.m.t} width={g.w} height={g.h} fill="transparent" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} style={{ touchAction: "pan-y" }} />
          </svg>
          <div className="end-tag" style={{ top: yCap, right: 6 }}><i style={{ background: SERIES.mcap }} />{usd(last.mcap)}</div>
          <div className="end-tag" style={{ top: yFloor, right: 6 }}><i className="dash" style={{ background: SERIES.floor }} />{usd(last.floor)}</div>
          {hp && (
            <div className="tip" style={{ left: Math.min(Math.max(g.x(hp.t), 96), g.m.l + g.w - 96), top: g.m.t + 6 }}>
              <div className="tip-t">{clock(hp.t)}</div>
              <div className="tip-r"><i style={{ background: SERIES.mcap }} />Market cap<b>{usd(hp.mcap)}</b></div>
              <div className="tip-r"><i className="dash" style={{ background: SERIES.floor }} />Floor<b>{usd(hp.floor)}</b></div>
              <div className="tip-r muted">Above the floor<b>{pct(hp.mcap / hp.floor - 1, 0)}</b></div>
            </div>
          )}
        </>
      )}
      <table className="sr-only">
        <caption>Market cap and floor over time</caption>
        <thead><tr><th>Time</th><th>Market cap</th><th>Floor</th></tr></thead>
        <tbody>{sample.map((p) => (<tr key={p.t}><td>{clock(p.t)}</td><td>{usd(p.mcap)}</td><td>{usd(p.floor)}</td></tr>))}</tbody>
      </table>
    </div>
  );
}

/** The small card chart: same two series, no axes. */
export function Spark({ points }: { points: Point[] }) {
  const W = 300, H = 56, pad = 5;
  const hi = Math.max(...points.map((p) => p.mcap));
  const lo = Math.min(...points.map((p) => p.floor));
  const t0 = points[0].t, t1 = points[points.length - 1].t;
  const x = (t: number) => pad + ((t - t0) / (t1 - t0)) * (W - pad * 2);
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo || 1)) * (H - pad * 2);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.mcap).toFixed(1)}`).join("");
  let step = "";
  points.forEach((p, i) => { step += i === 0 ? `M${x(p.t).toFixed(1)},${y(p.floor).toFixed(1)}` : `H${x(p.t).toFixed(1)}V${y(p.floor).toFixed(1)}`; });
  const last = points[points.length - 1];
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <path d={step} fill="none" stroke={SERIES.floor} strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
      <path d={line} fill="none" stroke={SERIES.mcap} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={x(last.t)} cy={y(last.mcap)} r="3" fill={SERIES.mcap} />
    </svg>
  );
}
