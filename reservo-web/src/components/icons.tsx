import type { ReactNode } from "react";
import { M } from "../lib/modules";

/** Line icons drawn for this app, on a 24 px grid. */
function Svg({ size = 20, children, fill }: { size?: number; children: ReactNode; fill?: boolean }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"}
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden
    >
      {children}
    </svg>
  );
}
type P = { size?: number };

export const IconSearch = (p: P) => <Svg {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></Svg>;
export const IconWallet = (p: P) => <Svg {...p}><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a2 2 0 0 1 2 2v1" /><rect x="3" y="8" width="18" height="12" rx="2.5" /><path d="M16.5 14h.01" /></Svg>;
export const IconGrid = (p: P) => <Svg {...p}><rect x="4" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" /></Svg>;
export const IconList = (p: P) => <Svg {...p}><path d="M5 7h14M5 12h14M5 17h14" /></Svg>;
export const IconRocket = (p: P) => <Svg {...p}><path d="M12 15c-1.5-1-3-3-3-6 0-3 1.7-5 3-6 1.3 1 3 3 3 6 0 3-1.5 5-3 6Z" /><path d="M9 12.5 6.5 15l1 3L10 16M15 12.5l2.5 2.5-1 3L14 16M12 18v3" /><circle cx="12" cy="9" r="1.2" /></Svg>;
export const IconCompass = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="m15 9-1.7 4.3L9 15l1.7-4.3L15 9Z" /></Svg>;
export const IconBook = (p: P) => <Svg {...p}><path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5v-15Z" /><path d="M5 20.5A2.5 2.5 0 0 0 7.5 23H19" transform="translate(0 -2)" /></Svg>;
export const IconUser = (p: P) => <Svg {...p}><circle cx="12" cy="8.5" r="3.6" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.200 1.900 7 5.500" /></Svg>;
export const IconShieldUser = (p: P) => <Svg {...p}><path d="M12 3 5 6v5.5c0 4.400 2.900 7.700 7 9.500 4.100-1.800 7-5.100 7-9.500V6l-7-3Z" /><path d="m9.500 12 1.800 1.800 3.400-3.600" /></Svg>;
export const IconReset = (p: P) => <Svg {...p}><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4.500V9h4.500" /></Svg>;
export const IconBack = (p: P) => <Svg {...p}><path d="M19 12H5M11 6l-6 6 6 6" /></Svg>;
export const IconCopy = (p: P) => <Svg {...p}><rect x="8.500" y="8.500" width="11" height="11" rx="2.200" /><path d="M5.500 15.500h-1A1.500 1.500 0 0 1 3 14V5a2 2 0 0 1 2-2h9a1.500 1.500 0 0 1 1.500 1.500v1" /></Svg>;
export const IconCheck = (p: P) => <Svg {...p}><path d="m5 12.500 4.500 4.500L19 7.500" /></Svg>;
export const IconExternal = (p: P) => <Svg {...p}><path d="M14 5h5v5M19 5l-8 8M11 7H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-4" /></Svg>;
export const IconGlobe = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.500" /><path d="M3.500 12h17M12 3.500c2.500 2.600 2.500 14.400 0 17M12 3.500c-2.500 2.600-2.500 14.400 0 17" /></Svg>;
export const IconInfo = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.500" /><path d="M12 11v5M12 7.800v.2" /></Svg>;
export const IconArrow = (p: P) => <Svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>;
export const IconImage = (p: P) => <Svg {...p}><rect x="3.500" y="4.500" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.600" /><path d="m5 17 4.500-4 3.500 3 2.500-2 3.500 3" /></Svg>;
export const IconFlame = (p: P) => <Svg {...p}><path d="M12 3c1 3.500 5 5.500 5 10a5 5 0 0 1-10 0c0-2 1-3.300 2-4.300.300 1.600 1.100 2.400 2 2.800-.500-2.900 0-5.800 1-8.500Z" /></Svg>;
export const IconBars = (p: P) => <Svg {...p}><path d="M4 20h16M7 20v-6M12 20V8M17 20V4" /></Svg>;
export const IconX = (p: P) => <Svg {...p}><path d="M5 5l14 14M19 5 5 19" /></Svg>;
export const IconXLogo = (p: P) => <Svg {...p} fill><path d="M17.200 3.500h3l-6.700 7.600L21.300 20.500h-6.100l-4.300-5.600-4.900 5.600H3l7.100-8.100L2.800 3.500H9l3.900 5.100 4.300-5.100Zm-1 15.200h1.600L7.900 5.200H6.200l10 13.500Z" /></Svg>;
export const IconTelegram = (p: P) => <Svg {...p}><path d="m20.500 4.500-17 6.800 5.300 1.900 1.900 5.600 3-3.700 4.500 3.400 2.300-14Z" /><path d="m8.800 13.200 8-5.700-6.100 7" /></Svg>;
export const IconTrend = (p: P) => <Svg {...p}><path d="m4 16 5-5 4 3 7-8" /><path d="M15 6h5v5" /></Svg>;
export const IconClock = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="8.500" /><path d="M12 7.500V12l3 2" /></Svg>;
export const IconSpark = (p: P) => <Svg {...p}><path d="M12 3.500 13.800 9l5.700 1.800-5.700 1.900L12 18.500l-1.800-5.800L4.500 10.800 10.200 9 12 3.500Z" /></Svg>;
export const IconShield = (p: P) => <Svg {...p}><path d="M12 3 5 6v5.500c0 4.400 2.900 7.700 7 9.500 4.100-1.800 7-5.100 7-9.500V6l-7-3Z" /></Svg>;
export const IconTrophy = (p: P) => <Svg {...p}><path d="M8 4h8v5a4 4 0 0 1-8 0V4ZM8 6H5a3 3 0 0 0 3 3.500M16 6h3a3 3 0 0 1-3 3.500M12 13v4M8.500 20h7M10 17h4" /></Svg>;
export const IconDot = (p: P) => <Svg {...p} fill><circle cx="12" cy="12" r="4" /></Svg>;
export const IconPlus = (p: P) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>;

// ---------------------------------------------------------------------------
// One glyph and one colour per module
// ---------------------------------------------------------------------------

// Two tones per glyph: a soft fill for the body (T), a line for the outline, and a solid mark (F) for the one detail
// that names it. All on the 24 grid, in the hook's own colour.
const T = { fill: "currentColor", fillOpacity: 0.2, stroke: "none" } as const;
const F = { fill: "currentColor", stroke: "none" } as const;

const GLYPH: Record<number, { color: string; path: ReactNode }> = {
  // a target with its centre marked
  [M.ANTI_SNIPE]: { color: "#ff6b81", path: <><circle cx="12" cy="12" r="7.500" {...T} /><circle cx="12" cy="12" r="7.500" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /><circle cx="12" cy="12" r="2.200" {...F} /></> },
  // a shield that says no
  [M.ANTI_MEV]: { color: "#7aa2ff", path: <><path d="M12 2.800 5 5.800v5.400c0 4.500 2.900 8 7 9.900 4.100-1.900 7-5.400 7-9.900V5.800L12 2.800Z" {...T} /><path d="M12 2.800 5 5.800v5.400c0 4.500 2.900 8 7 9.900 4.100-1.900 7-5.400 7-9.900V5.800L12 2.800Z" /><path d="m9.200 9.500 5.600 5M14.800 9.500l-5.600 5" /></> },
  // a measure between two stops
  [M.MAX_TX]: { color: "#f2b84b", path: <><rect x="6" y="8.500" width="12" height="7" rx="1.500" {...T} /><path d="M3.500 6v12M20.500 6v12M7 12h10M9.500 9.500 7 12l2.500 2.500M14.500 9.500 17 12l-2.500 2.500" /></> },
  // steps that only go up
  [M.BACKED_FLOOR]: { color: "#e8a23c", path: <><path d="M3 20h18v-4h-3v-4h-3V8H9v4H6v4H3Z" {...T} /><path d="M3 20h18M3 20v-4h3v-4h3V8h6v4h3v4h3v4" /></> },
  // a drop with a waterline
  [M.DEEPEN_LPS]: { color: "#4fd1ff", path: <><path d="M12 3c3.300 3.900 5.500 6.800 5.500 9.800a5.500 5.500 0 0 1-11 0C6.500 9.800 8.700 6.900 12 3Z" {...T} /><path d="M12 3c3.300 3.900 5.500 6.800 5.500 9.800a5.500 5.500 0 0 1-11 0C6.500 9.800 8.700 6.900 12 3Z" /><path d="M9 14.200c1 .9 2 .9 3 0s2-.9 3 0" /></> },
  // a padlock
  [M.GATED_BUY]: { color: "#b69cff", path: <><rect x="4.500" y="10.500" width="15" height="10" rx="2.500" {...T} /><rect x="4.500" y="10.500" width="15" height="10" rx="2.500" /><path d="M8 10.500V7.800a4 4 0 0 1 8 0v2.700M12 15.500v2.200" /><circle cx="12" cy="14.800" r="1.500" {...F} /></> },
  // a robot's head
  [M.AGENT_ONLY]: { color: "#9be7c4", path: <><rect x="4.500" y="8" width="15" height="11" rx="3.500" {...T} /><rect x="4.500" y="8" width="15" height="11" rx="3.500" /><path d="M12 8V5M2.500 12.500v3M21.500 12.500v3M9.500 16h5" /><circle cx="12" cy="3.800" r="1.300" {...F} /><circle cx="9" cy="12.300" r="1.300" {...F} /><circle cx="15" cy="12.300" r="1.300" {...F} /></> },
  // a stopwatch
  [M.BUYBACK_VESTING]: { color: "#8fb7ff", path: <><circle cx="12" cy="13.500" r="7.500" {...T} /><circle cx="12" cy="13.500" r="7.500" /><path d="M12 9.500v4l2.800 1.700M9.500 2.800h5M12 2.800V6M18.300 6.700l1.200-1.200" /></> },
  // a flame with its core
  [M.AUTO_BURN]: { color: "#ff7a45", path: <><path d="M12 2.500c.6 3.300 5 5.300 5 10.300a5 5 0 0 1-10 0c0-1.900.8-3.300 1.800-4.300.3 1.300 1 2.100 1.900 2.500C10.500 8.500 11.800 6 12 2.500Z" {...T} /><path d="M12 2.500c.6 3.300 5 5.300 5 10.300a5 5 0 0 1-10 0c0-1.900.8-3.300 1.800-4.300.3 1.300 1 2.100 1.900 2.500C10.500 8.500 11.800 6 12 2.500Z" /><path d="M12 13.500c1.300 1.200 2 2.100 2 3.300a2 2 0 0 1-4 0c0-1.200.7-2.100 2-3.300Z" {...F} /></> },
  // a framed picture
  [M.NFT_STRATEGY]: { color: "#ff8ad1", path: <><rect x="3.500" y="4.500" width="17" height="15" rx="3" {...T} /><rect x="3.500" y="4.500" width="17" height="15" rx="3" /><path d="m3.800 16 4.200-4.200 3.500 3.500 2.500-2.500 6.200 6" /><circle cx="15.500" cy="9" r="1.600" {...F} /></> },
  // a cycle around a core
  [M.EVOLVE]: { color: "#5eead4", path: <><circle cx="12" cy="12" r="2.400" {...F} /><path d="M4 11a8 8 0 0 1 14-4.300l2 2.300M20 4.500V9h-4.500M20 13a8 8 0 0 1-14 4.300l-2-2.300M4 19.500V15h4.500" /></> },
  // a hall with columns
  [M.DAO]: { color: "#c4b5fd", path: <><path d="M12 3.500 3.500 8.500h17L12 3.500Z" {...T} /><path d="M12 3.500 3.500 8.500h17L12 3.500ZM6 11v6M10 11v6M14 11v6M18 11v6M3.500 20h17" /></> },
  // one stream split in two
  [M.FEE_FORWARD]: { color: "#93c5fd", path: <><circle cx="5" cy="12" r="2.200" {...F} /><path d="M7.200 12h4c2 0 2.300-5.500 5-5.500H20M11.200 12c2 0 2.300 5.500 5 5.500H20M17.500 4l2.500 2.500L17.500 9M17.500 15l2.500 2.500-2.500 2.500" /></> },
  // a coin lent out, another behind it
  [M.LOAN]: { color: "#fbbf24", path: <><circle cx="9" cy="12" r="6" {...T} /><circle cx="9" cy="12" r="6" /><path d="M14.200 6.300a6 6 0 1 1 0 11.400M9 9.500v5M7.300 11.200 9 9.500l1.700 1.700" /></> },
  // a parachute with its crate
  [M.HOLDER_AIRDROP]: { color: "#34d399", path: <><path d="M3.500 11a8.500 8.500 0 0 1 17 0c-1.400-1.300-2.800-1.300-4.250 0-1.400-1.300-2.850-1.300-4.250 0-1.400-1.300-2.850-1.300-4.250 0-1.450-1.300-2.850-1.300-4.250 0Z" {...T} /><path d="M3.500 11a8.500 8.500 0 0 1 17 0c-1.400-1.300-2.800-1.300-4.250 0-1.400-1.300-2.850-1.300-4.250 0-1.400-1.300-2.850-1.300-4.250 0-1.450-1.300-2.850-1.300-4.250 0ZM3.500 11l7 7M20.500 11l-7 7M12 11v6.500" /><rect x="9.800" y="17.300" width="4.400" height="4" rx="1" {...F} /></> },
  // a person
  [M.HOOK_TO_CREATOR]: { color: "#a3e635", path: <><path d="M4.500 20.500c.8-4 3.700-6 7.500-6s6.700 2 7.500 6Z" {...T} /><circle cx="12" cy="7.500" r="3.800" /><path d="M4.500 20.500c.8-4 3.700-6 7.500-6s6.700 2 7.500 6" /></> },
  // two lanes, opposite ways
  [M.CREATOR_TO_HOOK]: { color: "#86efac", path: <><rect x="3" y="4.500" width="18" height="6" rx="3" {...T} /><rect x="3" y="13.500" width="18" height="6" rx="3" {...T} /><path d="M6.500 7.500h11M14.800 5l2.700 2.500-2.700 2.500M17.500 16.500h-11M9.200 14l-2.700 2.500 2.700 2.500" /></> },
  // a skull
  [M.BOSS_RAID]: { color: "#f87171", path: <><path d="M5 10.500a7 7 0 0 1 14 0c0 2.500-1.100 4.100-2.300 5.100v3.900H7.300v-3.900C6.100 14.600 5 13 5 10.500Z" {...T} /><path d="M5 10.500a7 7 0 0 1 14 0c0 2.500-1.100 4.100-2.300 5.100v3.900H7.300v-3.900C6.100 14.600 5 13 5 10.500Z" /><circle cx="9.300" cy="11" r="1.500" {...F} /><circle cx="14.700" cy="11" r="1.500" {...F} /><path d="M10.500 19.500v-2.200M13.500 19.500v-2.200" /></> },
  // a crown
  [M.KING_OF_HILL]: { color: "#facc15", path: <><path d="M3.500 7.500l4.300 4 4.200-6.500 4.200 6.500 4.300-4-1.700 10.500H5.200L3.500 7.500Z" {...T} /><path d="M3.500 7.500l4.300 4 4.200-6.500 4.200 6.500 4.300-4-1.700 10.500H5.200L3.500 7.500Z" /><path d="M5 20.800h14" /><circle cx="12" cy="14" r="1.300" {...F} /></> },
  // a peak with a flag on it
  [M.ATH_BREAKER]: { color: "#4ade80", path: <><path d="M2.800 19.500 9.300 8.500l3.700 6 2.500-3.800 5.700 8.800Z" {...T} /><path d="M2.800 19.500 9.300 8.500l3.700 6 2.500-3.800 5.700 8.800Z" /><path d="M9.300 8.500V3.200" /><path d="M9.300 3.200h4.200l-1.200 1.500 1.200 1.500H9.300Z" {...F} /></> },
  // a memory chip
  [M.MEMORY]: { color: "#f0abfc", path: <><rect x="6" y="6" width="12" height="12" rx="2.500" {...T} /><rect x="6" y="6" width="12" height="12" rx="2.500" /><rect x="9.700" y="9.700" width="4.600" height="4.600" rx="1" {...F} /><path d="M9.500 3v3M14.500 3v3M9.500 18v3M14.500 18v3M3 9.500h3M3 14.500h3M18 9.500h3M18 14.500h3" /></> },
  // code in a window
  [M.BUILDER_CODE]: { color: "#67e8f9", path: <><rect x="2.500" y="4.500" width="19" height="15" rx="3.500" {...T} /><path d="m8.500 9-3 3 3 3M15.500 9l3 3-3 3M13.200 7.500l-2.400 9" /></> },
  // a curve with its high point marked
  [M.DYNAMIC_FEES]: { color: "#fb923c", path: <><path d="M3.500 19c3.200 0 4.200-10 8.500-10s4.300 5.500 8.500 5.500V19Z" {...T} /><path d="M3.500 19c3.200 0 4.200-10 8.500-10s4.300 5.500 8.500 5.500M3.500 21.200h17" /><circle cx="12" cy="9" r="1.500" {...F} /></> },
  // a percent sign
  [M.FIXED_FEES]: { color: "#cbd5e1", path: <><circle cx="7.800" cy="7.800" r="3" {...T} /><circle cx="16.200" cy="16.200" r="3" {...T} /><circle cx="7.800" cy="7.800" r="3" /><circle cx="16.200" cy="16.200" r="3" /><path d="m5.500 18.500 13-13" /></> },
  // a gauge
  [M.VELOCITY_FEE]: { color: "#38bdf8", path: <><path d="M3.500 17a8.500 8.500 0 0 1 17 0Z" {...T} /><path d="M3.500 17a8.500 8.500 0 0 1 17 0M3.500 20.500h17M12 17l4-6.500" /><circle cx="12" cy="17" r="1.600" {...F} /></> },
  // a house with its door
  [M.POOL_ONLY]: { color: "#a98bff", path: <><path d="M5.500 10.200V20h13v-9.800L12 5Z" {...T} /><path d="m3.500 11.500 8.500-7 8.500 7M5.500 10.200V20h13v-9.800" /><path d="M10 20v-4.500a2 2 0 0 1 4 0V20Z" {...F} /></> },
  // two pools that overlap
  [M.MULTI_PAIR]: { color: "#a98bff", path: <><circle cx="8.500" cy="12" r="5.500" {...T} /><circle cx="15.500" cy="12" r="5.500" {...T} /><circle cx="8.500" cy="12" r="5.500" /><circle cx="15.500" cy="12" r="5.500" /></> },
};

/** A module's glyph, in its own colour. */
export function ModuleIcon({ bit, size = 18 }: { bit: number; size?: number }) {
  const g = GLYPH[bit];
  if (!g) return null;
  return <span className="modico" style={{ color: g.color, display: "inline-flex" }}><Svg size={size}>{g.path}</Svg></span>;
}

export const moduleColor = (bit: number) => GLYPH[bit]?.color ?? "#a6adb8";

// ---------------------------------------------------------------------------
// Navigation: solid shapes on a 24 grid, drawn for this site. They take the
// text colour, so the bar tints them when a page is open.
// ---------------------------------------------------------------------------

type NavP = { size?: number };
const Nav = ({ size = 22, children }: NavP & { children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false">{children}</svg>
);

/** Explore: a compass, the needle cut out of it. */
export const NavExplore = (p: NavP) => (
  <Nav {...p}>
    <path fill="currentColor" fillRule="evenodd" d="M12 2.250a9.750 9.750 0 1 0 0 19.500 9.750 9.750 0 0 0 0-19.500Zm4.360 5.390-2.040 5.480a2 2 0 0 1-1.200 1.200l-5.480 2.040 2.040-5.480a2 2 0 0 1 1.200-1.200l5.480-2.040ZM12 10.600a1.400 1.400 0 1 0 0 2.800 1.400 1.400 0 0 0 0-2.800Z" />
  </Nav>
);

/** Hooks: a hook hanging from its eye. */
export const NavHooks = (p: NavP) => (
  <Nav {...p}>
    <circle cx="15.600" cy="4.900" r="2.300" fill="none" stroke="currentColor" strokeWidth="2.300" />
    <path d="M15.600 7.400v7.200a5.100 5.100 0 0 1-10.200 0v-3.800l3 2.700" fill="none" stroke="currentColor" strokeWidth="2.600" strokeLinecap="round" strokeLinejoin="round" />
  </Nav>
);

/** Launch: a rocket with a window and a flame. */
export const NavLaunch = (p: NavP) => (
  <Nav {...p}>
    <path fill="currentColor" fillRule="evenodd" d="M12 1.600c3.300 2.500 5 6 5 9.900 0 1.800-.360 3.500-1 5.100H8c-.640-1.600-1-3.300-1-5.100 0-3.900 1.700-7.400 5-9.900Zm0 6.100a2.100 2.100 0 1 0 0 4.200 2.100 2.100 0 0 0 0-4.200Z" />
    <path fill="currentColor" d="M6 12.300 3.500 15a1.200 1.200 0 0 0-.300 1l.500 2.900 3.400-1.800A12 12 0 0 1 6 12.300ZM18 12.300 20.500 15a1.200 1.200 0 0 1 .300 1l-.500 2.900-3.400-1.800A12 12 0 0 0 18 12.300Z" />
    <path fill="currentColor" opacity=".55" d="M10 18.100h4l-2 4.300-2-4.300Z" />
  </Nav>
);

/** Flywheel: a flame with a drop cut out of it. */
export const NavFlywheel = (p: NavP) => (
  <Nav {...p}>
    <path fill="currentColor" fillRule="evenodd" d="M12.600 1.700c.400 3.200 2.100 5 3.700 6.800 1.600 1.800 3 3.700 3 6.500a7.300 7.300 0 0 1-14.600 0c0-2.400 1-4.400 2.600-5.900.200 1.600.900 2.700 2.100 3.300-.400-3.800.600-7.600 3.200-10.700ZM12 13.200c1.500 1.400 2.500 2.600 2.500 4.100a2.500 2.500 0 0 1-5 0c0-1.500 1-2.700 2.500-4.100Z" />
  </Nav>
);

/** Analytics: three bars stepping up. */
export const NavAnalytics = (p: NavP) => (
  <Nav {...p}>
    <rect x="3.250" y="12.500" width="4.500" height="8.250" rx="1.600" fill="currentColor" opacity=".45" />
    <rect x="9.750" y="7.750" width="4.500" height="13" rx="1.600" fill="currentColor" opacity=".72" />
    <rect x="16.250" y="3.250" width="4.500" height="17.500" rx="1.600" fill="currentColor" />
  </Nav>
);

/** Admin: a shield with a tick cut out. */
export const NavAdmin = (p: NavP) => (
  <Nav {...p}>
    <path fill="currentColor" fillRule="evenodd" d="M12 1.900 20 4.800v6.500c0 4.900-3.200 9.100-8 10.900-4.800-1.800-8-6-8-10.900V4.800l8-2.900Zm4.550 7.300a1.150 1.150 0 0 0-1.700-1.550l-3.900 4.300-1.800-1.800a1.150 1.150 0 0 0-1.650 1.600l2.650 2.700a1.150 1.150 0 0 0 1.700-.050l4.700-5.200Z" />
  </Nav>
);
