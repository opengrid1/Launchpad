import { useId } from "react";

/**
 * Launchlab's small price line: a smooth curve over a soft fill, a dashed line where the window
 * opened, and a dot on the latest price. Green when the window closed higher than it opened.
 */
export function LabSpark({ points, height = 52 }: { points: number[]; height?: number }) {
  const id = useId().replace(/:/g, "");
  const pts = points.length >= 2 ? points : [1, 1];
  const w = 296, pad = 6;
  const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * (w - pad), pad + (1 - (v - min) / span) * (height - pad * 2)] as const);
  // a curve through the points that never overshoots them
  let line = `M${xy[0][0].toFixed(1)} ${xy[0][1].toFixed(1)}`;
  for (let i = 0; i < xy.length - 1; i++) {
    const [x0, y0] = xy[i], [x1, y1] = xy[i + 1], mx = (x0 + x1) / 2;
    line += ` C${mx.toFixed(1)} ${y0.toFixed(1)} ${mx.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  const [ex, ey] = xy[xy.length - 1];
  const up = pts[pts.length - 1] >= pts[0];
  const color = up ? "var(--up)" : "var(--down)";
  return (
    <svg className="lab-spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" width="100%" height={height} aria-hidden>
      <defs>
        <pattern id={`${id}d`} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="0.9" fill={color} /></pattern>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.75" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <mask id={`${id}m`}><rect width={w} height={height} fill={`url(#${id}f)`} /></mask>
      </defs>
      <path d={`M0 ${xy[0][1].toFixed(1)}H${w}`} stroke="var(--line-2)" strokeWidth="1" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      <path d={`${line} L${ex.toFixed(1)} ${height} L0 ${height} Z`} fill={`url(#${id}d)`} mask={`url(#${id}m)`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={ex} cy={ey} r="6" fill={color} opacity="0.18" />
      <circle cx={ex} cy={ey} r="3" fill={color} stroke="var(--panel)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** A small coloured disc that stands for a wallet: the same address always gets the same one. */
export function LabFace({ address, size = 20 }: { address: string; size?: number }) {
  const n = parseInt(address.slice(2, 10), 16) || 0;
  const h = n % 360, h2 = (h + 40 + ((n >> 9) % 80)) % 360, turn = (n >> 4) % 360;
  return <span className="lab-face" aria-hidden style={{ width: size, height: size, background: `conic-gradient(from ${turn}deg, hsl(${h} 82% 62%), hsl(${h2} 78% 56%), hsl(${h} 82% 62%))` }} />;
}
