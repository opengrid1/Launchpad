/** Inkreum's mark at hero size: a chart drawn in running ink. */
export function InkCandles({ className }: { className?: string }) {
  // [x of the wick, top of the wick, wick height, top of the body, body height, drip height, second short drip]
  const C: [number, number, number, number, number, number, boolean][] = [
    [40, 250, 180, 282, 104, 70, false],
    [125, 274, 150, 304, 70, 38, false],
    [210, 190, 210, 226, 124, 84, true],
    [295, 148, 200, 178, 118, 60, false],
    [380, 168, 150, 196, 72, 44, false],
    [465, 78, 230, 112, 150, 74, true],
    [550, 40, 200, 66, 128, 70, false],
  ];
  return (
    <svg className={className} viewBox="0 0 600 470" role="img" aria-label="A price chart drawn in ink">
      <defs>
        <linearGradient id="ik-ink" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#B48BFF" /><stop offset=".5" stopColor="#7C3CFF" /><stop offset="1" stopColor="#5216D4" /></linearGradient>
        <filter id="ik-goo" x="-10%" y="-20%" width="120%" height="150%"><feGaussianBlur in="SourceGraphic" stdDeviation="7" result="b" /><feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" /></filter>
      </defs>
      <g fill="url(#ik-ink)" filter="url(#ik-goo)">
        {C.map(([x, wy, wh, by, bh, drip, second], i) => (
          <g key={i}>
            <rect x={x - 4.5} y={wy} width="9" height={wh} rx="4.5" />
            <rect x={x - 26.5} y={by} width="53" height={bh} rx="13" />
            <rect className="ik-drip" style={{ animationDelay: `${i * 0.6}s` }} x={x - 14} y={by + bh - 14} width="12" height={drip} rx="6" />
            <circle className="ik-drop" style={{ animationDelay: `${i * 0.6}s` }} cx={x - 8} cy={by + bh + drip - 4} r="9.5" />
            {second && <rect x={x + 8} y={by + bh - 14} width="9" height={drip * 0.5} rx="4.5" />}
          </g>
        ))}
      </g>
      <path d={"M " + C.map(([x, , , by, bh], i) => `${x} ${i % 2 ? by + bh * 0.3 : by + bh * 0.25}`).join(" L ")} fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="2" strokeDasharray="2 9" strokeLinecap="round" />
    </svg>
  );
}
