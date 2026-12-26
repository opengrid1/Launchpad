import { useEffect, useId, useRef, useState } from "react";

export type Point = { t: number; v: number };

/** A round number at or above `v`, to end the scale on. */
function ceil(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/**
 * One measure over time, across the page: a line over a dotted wash, or bars. The scale is on the right,
 * the times along the foot, the latest value is tagged, and the pointer reads any moment off it.
 */
export function LabAreaChart({ points, mode, format, when, label, height = 300, whole }: {
  points: Point[]; mode: "line" | "bars"; format: (v: number) => string; when: (t: number, long?: boolean) => string; label: string; height?: number; whole?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const gutter = 84, foot = 30, top = 14;
  const iw = Math.max(10, w - gutter), ih = height - foot - top;
  // a count is scaled to a multiple of four, so every line of the scale is a whole number
  const top0 = ceil(Math.max(0, ...points.map((p) => p.v)));
  const max = whole ? Math.max(4, Math.ceil(top0 / 4) * 4) : top0;
  const n = points.length;
  const step = mode === "bars" ? iw / Math.max(1, n) : iw / Math.max(1, n - 1);
  const x = (i: number) => (mode === "bars" ? step * (i + 0.5) : step * i);
  const y = (v: number) => top + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => k * max);

  let line = "";
  if (n > 0) {
    line = `M${x(0).toFixed(1)} ${y(points[0].v).toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const x0 = x(i), x1 = x(i + 1), mx = (x0 + x1) / 2;
      line += ` C${mx.toFixed(1)} ${y(points[i].v).toFixed(1)} ${mx.toFixed(1)} ${y(points[i + 1].v).toFixed(1)} ${x1.toFixed(1)} ${y(points[i + 1].v).toFixed(1)}`;
    }
  }
  const last = n > 0 ? points[n - 1] : null;
  const count = Math.min(n, w < 520 ? 3 : 7);
  const marks: number[] = n <= 1 ? [0] : Array.from({ length: count }, (_, k) => Math.round((k * (n - 1)) / (count - 1)));
  const move = (e: React.PointerEvent) => {
    const el = box.current;
    if (!el || n === 0) return;
    const px = e.clientX - el.getBoundingClientRect().left;
    setAt(Math.max(0, Math.min(n - 1, mode === "bars" ? Math.floor(px / step) : Math.round(px / step))));
  };
  const on = at != null && at < n ? points[at] : null;
  const barW = Math.max(2, Math.min(28, step * 0.62));

  return (
    <div className="lab-area" ref={box} style={{ height }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={label}>
          <defs>
            <pattern id={`${id}d`} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="0.9" fill="var(--accent)" /></pattern>
            <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.8" /><stop offset="1" stopColor="#fff" stopOpacity="0.05" /></linearGradient>
            <mask id={`${id}m`}><rect width={w} height={height} fill={`url(#${id}f)`} /></mask>
          </defs>
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1="0" x2={iw} y1={y(t)} y2={y(t)} className="grid" />
              <text x={w} y={y(t)} dy="4" textAnchor="end" className="tick">{format(t)}</text>
            </g>
          ))}
          {marks.map((i) => points[i] && <text key={i} x={Math.min(iw - 2, Math.max(2, x(i)))} y={height - 8} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} className="tick">{when(points[i].t)}</text>)}
          {n > 0 && mode === "line" && (
            <>
              <path d={`${line} L${x(n - 1).toFixed(1)} ${top + ih} L${x(0).toFixed(1)} ${top + ih} Z`} fill={`url(#${id}d)`} mask={`url(#${id}m)`} />
              <path d={line} className="line" />
            </>
          )}
          {n > 0 && mode === "bars" && points.map((p, i) => {
            const h = Math.max(p.v > 0 ? 2 : 0, top + ih - y(p.v)), r = Math.min(4, barW / 2, h);
            const bx = x(i) - barW / 2, by = top + ih - h;
            return <path key={i} className={`bar ${at === i ? "on" : ""}`} d={`M${bx} ${top + ih} V${by + r} Q${bx} ${by} ${bx + r} ${by} H${bx + barW - r} Q${bx + barW} ${by} ${bx + barW} ${by + r} V${top + ih} Z`} />;
          })}
          {on && <line x1={x(at!)} x2={x(at!)} y1={top} y2={top + ih} className="cross" />}
          {on && mode === "line" && <circle cx={x(at!)} cy={y(on.v)} r="5" className="dot" />}
          {last && !on && mode === "line" && <><circle cx={x(n - 1)} cy={y(last.v)} r="9" className="halo" /><circle cx={x(n - 1)} cy={y(last.v)} r="4.5" className="dot" /></>}
        </svg>
      )}
      {last && !on && w > 0 && <span className="lab-area-tag" style={{ top: Math.max(0, Math.min(height - foot - 22, y(last.v) - 11)) }}>{format(last.v)}</span>}
      {on && <span className="lab-area-tip" style={{ left: Math.max(4, Math.min(iw - 148, x(at!) + 12)), top: Math.max(4, Math.min(ih - 30, y(on.v) - 54)) }}><small>{when(on.t, true)}</small><b>{format(on.v)}</b></span>}
    </div>
  );
}
