import type { ReactNode } from "react";

/**
 * Launchlab's own icons. One family: a 24 grid, a 1.75 line with round ends, and one soft fill
 * ("tone") behind the part of the drawing that carries the meaning. They take the colour of the
 * text around them.
 */
function Svg({ size = 20, children, className }: { size?: number; children: ReactNode; className?: string }) {
  return (
    <svg className={`lab-ico ${className ?? ""}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}
const Tone = ({ d }: { d: string }) => <path d={d} fill="currentColor" stroke="none" opacity="0.16" />;
const Dot = ({ x, y, r = 1.1 }: { x: number; y: number; r?: number }) => <circle cx={x} cy={y} r={r} fill="currentColor" stroke="none" />;
type P = { size?: number };

export const LabBoard = (p: P) => (
  <Svg {...p}><Tone d="M3.5 7.5A3.5 3.5 0 0 1 7 4h10a3.5 3.5 0 0 1 3.5 3.5v2h-17v-2Z" /><rect x="3.5" y="4" width="17" height="16" rx="3.5" /><path d="M3.5 9.5h17M9.5 9.5V20" /></Svg>
);
export const LabFlask = (p: P) => (
  <Svg {...p}><Tone d="M7.7 14h8.6l2.7 4.5a1.3 1.3 0 0 1-1.1 2H6.1a1.3 1.3 0 0 1-1.1-2L7.7 14Z" /><path d="M9.5 3.5h5M10.25 3.5v5.2L5 17.4a2 2 0 0 0 1.7 3.1h10.6a2 2 0 0 0 1.7-3.1l-5.25-8.7V3.5M7.7 14h8.6" /><Dot x={12.7} y={11} r={0.9} /></Svg>
);
export const LabFlame = (p: P) => (
  <Svg {...p}><Tone d="M12 13.2c1.3.9 2.1 1.9 2.1 3.1a2.1 2.1 0 0 1-4.2 0c0-1.200.8-2.200 2.100-3.100Z" /><path d="M12 3c.5 3 4.500 4.800 4.500 9.600a4.500 4.500 0 0 1-9 0c0-1.700.7-3 1.600-3.900.3 1.200.9 2 1.700 2.300C10.600 8.600 11.800 6.300 12 3Z" /></Svg>
);
export const LabWallet = (p: P) => (
  <Svg {...p}><Tone d="M14.250 11H20v4.500h-5.750a2.250 2.250 0 0 1 0-4.500Z" /><rect x="4" y="7.500" width="16" height="11.500" rx="2.500" /><path d="M4 9.500V7a2 2 0 0 1 2-2h10.500A1.500 1.500 0 0 1 18 6.500v1" /><Dot x={15.750} y={13.250} /></Svg>
);
export const LabBook = (p: P) => (
  <Svg {...p}><Tone d="M5 5.500A2.500 2.500 0 0 1 7.500 3H18a1 1 0 0 1 1 1v13H7.500A2.500 2.500 0 0 0 5 19.500v-14Z" /><path d="M5 19.500V5.500A2.500 2.500 0 0 1 7.500 3H18a1 1 0 0 1 1 1v13H7.500a2.500 2.500 0 0 0 0 5H19v-5M9 7.500h6M9 11h4" /></Svg>
);
export const LabSearch = (p: P) => (
  <Svg {...p}><circle cx="11" cy="11" r="6.250" /><path d="m20 20-4.400-4.400" /></Svg>
);
export const LabTrend = (p: P) => (
  <Svg {...p}><path d="m3.500 16.500 5.500-5.500 3.500 3.500 7-7.500M15 7h4.500v4.500" /></Svg>
);
export const LabClock = (p: P) => (
  <Svg {...p}><Tone d="M12 3.750a8.250 8.250 0 1 0 0 16.500 8.250 8.250 0 0 0 0-16.500Z" /><circle cx="12" cy="12" r="8.250" /><path d="M12 7.500V12l3 2" /></Svg>
);
export const LabCrown = (p: P) => (
  <Svg {...p}><Tone d="m4 8.500 4 3.500 4-6 4 6 4-3.500-1.500 9.500h-13L4 8.500Z" /><path d="m4 8.500 4 3.500 4-6 4 6 4-3.500-1.500 9.500h-13L4 8.500Z" /></Svg>
);
export const LabGrid = (p: P) => (
  <Svg {...p}><Tone d="M5.750 4h3A1.750 1.750 0 0 1 10.500 5.750v3A1.750 1.750 0 0 1 8.750 10.500h-3A1.750 1.750 0 0 1 4 8.750v-3A1.750 1.750 0 0 1 5.750 4Z" /><rect x="4" y="4" width="6.500" height="6.500" rx="1.750" /><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.750" /><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.750" /><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.750" /></Svg>
);
export const LabList = (p: P) => (
  <Svg {...p}><path d="M9 6.500h11M9 12h11M9 17.500h11" /><Dot x={4.750} y={6.500} /><Dot x={4.750} y={12} /><Dot x={4.750} y={17.500} /></Svg>
);
export const LabCopy = (p: P) => (
  <Svg {...p}><rect x="8.500" y="8.500" width="11" height="11" rx="2.500" /><path d="M15.500 8.500v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></Svg>
);
export const LabCheck = (p: P) => (
  <Svg {...p}><path d="m5 12.500 4.500 4.500L19 7.500" /></Svg>
);
export const LabArrow = (p: P) => (
  <Svg {...p}><path d="M5 12h14M13.500 6.500 19 12l-5.500 5.500" /></Svg>
);
export const LabSliders = (p: P) => (
  <Svg {...p}><path d="M4 8h8.500M17.500 8H20M4 16h2.500M11.500 16H20" /><circle cx="15" cy="8" r="2.500" /><circle cx="9" cy="16" r="2.500" /></Svg>
);
export const LabChevron = (p: P) => (
  <Svg {...p}><path d="m9.250 5.750 6.250 6.250-6.250 6.250" /></Svg>
);
export const LabRise = (p: P) => (
  <Svg {...p}><path d="M7 17 17 7M9 7h8v8" /></Svg>
);
export const LabArrowOut = (p: P) => (
  <Svg {...p}><path d="m7.500 16.500 9-9M9 7.500h7.500V15" /></Svg>
);
export const LabLock = (p: P) => (
  <Svg {...p}><Tone d="M7.500 10.500h9A2.500 2.500 0 0 1 19 13v4.500a2.500 2.500 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 5 17.500V13a2.500 2.500 0 0 1 2.500-2.500Z" /><rect x="5" y="10.500" width="14" height="9.500" rx="2.500" /><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500" /><Dot x={12} y={15.250} /></Svg>
);
export const LabShield = (p: P) => (
  <Svg {...p}><Tone d="m12 3.500 7 2.800v5.200c0 4.300-2.900 7.700-7 9.300-4.100-1.600-7-5-7-9.300V6.300l7-2.800Z" /><path d="m12 3.500 7 2.800v5.200c0 4.300-2.900 7.700-7 9.300-4.100-1.600-7-5-7-9.300V6.300l7-2.800Z" /><path d="m9 12 2.200 2.200 3.900-4.100" /></Svg>
);
export const LabUsers = (p: P) => (
  <Svg {...p}><Tone d="M9 5.500a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" /><circle cx="9" cy="8.500" r="3" /><path d="M3.500 19.500c0-3 2.500-5 5.500-5s5.500 2 5.500 5" /><circle cx="17" cy="9.500" r="2.250" /><path d="M16.200 14.700c2.500.3 4.300 2.100 4.300 4.800" /></Svg>
);
export const LabBolt = (p: P) => (
  <Svg {...p}><Tone d="M13 3 5.500 13.500H11L10 21l8-11h-5.500L13 3Z" /><path d="M13 3 5.500 13.500H11L10 21l8-11h-5.500L13 3Z" /></Svg>
);
export const LabBars = (p: P) => (
  <Svg {...p}><path d="M5 19.500V13M10 19.500V5M15 19.500v-9M20 19.500V8" /></Svg>
);
export const LabDrop = (p: P) => (
  <Svg {...p}><Tone d="M12 3.500c3 3.600 6 6.600 6 10.200a6 6 0 0 1-12 0c0-3.600 3-6.600 6-10.200Z" /><path d="M12 3.500c3 3.600 6 6.600 6 10.200a6 6 0 0 1-12 0c0-3.600 3-6.600 6-10.200Z" /><path d="M9.300 14.200a2.800 2.800 0 0 0 2.300 2.600" /></Svg>
);
export const LabPercent = (p: P) => (
  <Svg {...p}><circle cx="7.500" cy="7.500" r="2.250" /><circle cx="16.500" cy="16.500" r="2.250" /><path d="m18.500 5.500-13 13" /></Svg>
);
export const LabLoop = (p: P) => (
  <Svg {...p}><path d="M4.500 11.500a7.500 7.500 0 0 1 13-4.600L19.500 9M19.500 4.500V9H15M19.500 12.500a7.500 7.500 0 0 1-13 4.600L4.500 15M4.500 19.500V15H9" /></Svg>
);
export const LabSpark = (p: P) => (
  <Svg {...p}><Tone d="m11 3.500 1.900 5.600 5.600 1.900-5.600 1.900L11 18.500l-1.900-5.600L3.500 11l5.600-1.900L11 3.500Z" /><path d="m11 3.500 1.900 5.600 5.600 1.900-5.600 1.900L11 18.500l-1.900-5.600L3.500 11l5.600-1.900L11 3.500ZM18.500 16v4.500M16.250 18.250h4.500" /></Svg>
);
export const LabCoin = (p: P) => (
  <Svg {...p}><Tone d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z" /><circle cx="12" cy="12" r="8" /><path d="M14.500 9.500c-.5-.9-1.400-1.400-2.500-1.400-1.500 0-2.600.8-2.600 2 0 2.800 5.300 1.200 5.300 4 0 1.200-1.200 2-2.700 2-1.200 0-2.200-.5-2.700-1.500M12 6.500v1.600M12 16.100v1.400" /></Svg>
);
export const LabPen = (p: P) => (
  <Svg {...p}><Tone d="M16.500 4.500 19.500 7.500 8.500 18.500l-4 1 1-4 11-11Z" /><path d="M16.500 4.500 19.500 7.500 8.500 18.500l-4 1 1-4 11-11ZM14 7l3 3" /></Svg>
);
export const LabInfo = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="8.250" /><path d="M12 11v5" /><Dot x={12} y={8} /></Svg>
);
export const LabAdmin = (p: P) => (
  <Svg {...p}><path d="M5 7.500h9M18 7.500h1M5 16.500h1M10 16.500h9" /><circle cx="16" cy="7.500" r="2" /><circle cx="8" cy="16.500" r="2" /></Svg>
);

export const LabPicture = (p: P) => (
  <Svg {...p}><Tone d="M6.5 4.5h11A2.5 2.5 0 0 1 20 7v6.2l-3.200-3.100a1.500 1.500 0 0 0-2.100 0L8.500 16.200 4 13V7a2.500 2.500 0 0 1 2.500-2.500Z" /><rect x="4" y="4.500" width="16" height="15" rx="2.500" /><path d="m4 15.500 3.700-3.400a1.500 1.500 0 0 1 2 0l3.300 3M12.500 15.500l2.200-2.100a1.500 1.500 0 0 1 2.100 0L20 16.500" /><circle cx="9" cy="9" r="1.400" /></Svg>
);
export const LabMenu = (p: P) => (
  <Svg {...p}><path d="M4.5 8.5h15M4.5 15.5h15" /></Svg>
);
export const LabClose = (p: P) => (
  <Svg {...p}><path d="m6 6 12 12M18 6 6 18" /></Svg>
);

/** The Launchlab mark: a flask on a violet tile, a bubble rising in it. */
export function LabMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="lab-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="lab-mark-g" x1="8" y1="4" x2="58" y2="62" gradientUnits="userSpaceOnUse"><stop stopColor="#8b55ff" /><stop offset="1" stopColor="#5a1fe0" /></linearGradient>
      </defs>
      <rect width="64" height="64" rx="17" fill="url(#lab-mark-g)" />
      <path d="M25.500 14h13M28 14v12.500L16.800 45.700A4 4 0 0 0 20.200 52h23.600a4 4 0 0 0 3.400-6.300L36 26.500V14" fill="none" stroke="#fff" strokeWidth="4.200" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M23.400 39.500h17.200l4.200 7.300a1.400 1.400 0 0 1-1.200 2.200H20.400a1.400 1.400 0 0 1-1.200-2.200l4.200-7.300Z" fill="#fff" />
      <circle cx="33.500" cy="32.500" r="2.500" fill="#fff" />
      <circle cx="29.500" cy="26.500" r="1.500" fill="#fff" opacity="0.7" />
    </svg>
  );
}

/** A launch: a rocket on its way up, for the list of launches. */
export const LabRocket = (p: P) => (
  <Svg {...p}><Tone d="M19.500 4.500c0 4.300-2.400 8.100-7.200 10.700l-3.500-3.500C11.400 6.900 15.200 4.500 19.500 4.500Z" /><path d="M19.500 4.500c0 4.300-2.400 8.100-7.200 10.700l-3.500-3.500C11.400 6.900 15.200 4.500 19.500 4.500ZM9.400 10.700H6.300L4.500 13.500l3.300.300M13.300 14.600v3.100l-2.800 1.800-.300-3.300M6.800 17.200l-2.300 2.300" /><circle cx="14.700" cy="9.300" r="1.400" /></Svg>
);
