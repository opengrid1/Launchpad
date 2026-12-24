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

const GLYPH: Record<number, { color: string; path: ReactNode }> = {
  [M.ANTI_SNIPE]: { color: "#ff6b81", path: <><circle cx="12" cy="12" r="7" /><path d="M12 2.500v4M12 17.500v4M2.500 12h4M17.500 12h4" /><circle cx="12" cy="12" r="1.500" /></> },
  [M.ANTI_MEV]: { color: "#7aa2ff", path: <><path d="M12 3 5 6v5.500c0 4.400 2.900 7.700 7 9.500 4.100-1.800 7-5.100 7-9.500V6l-7-3Z" /><path d="m9 9.500 6 5M15 9.500l-6 5" /></> },
  [M.MAX_TX]: { color: "#f2b84b", path: <><path d="M4 8v8M20 8v8M4 12h16M8 9.500 5.500 12 8 14.500M16 9.500l2.500 2.500-2.500 2.500" /></> },
  [M.BACKED_FLOOR]: { color: "#e8a23c", path: <><path d="M4 19h16M6 15h12M8 11h8M10 7h4" /></> },
  [M.DEEPEN_LPS]: { color: "#4fd1ff", path: <><path d="M12 3.500c3 3.600 5 6.200 5 9a5 5 0 0 1-10 0c0-2.800 2-5.400 5-9Z" /><path d="M9.500 13.500a2.500 2.500 0 0 0 2.500 2.500" /></> },
  [M.GATED_BUY]: { color: "#b69cff", path: <><rect x="5" y="10.500" width="14" height="9.500" rx="2.200" /><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500M12 14v2.500" /></> },
  [M.AGENT_ONLY]: { color: "#9be7c4", path: <><rect x="5" y="8" width="14" height="10" rx="3" /><path d="M12 4.500V8M9.500 12.500v1M14.500 12.500v1M3 12.500v2M21 12.500v2" /></> },
  [M.BUYBACK_VESTING]: { color: "#8fb7ff", path: <><circle cx="12" cy="13" r="7" /><path d="M12 9.500V13l2.500 1.500M9.500 3h5" /></> },
  [M.AUTO_BURN]: { color: "#ff7a45", path: <><path d="M12 3c.5 3 3.500 4.500 3.500 8.500a3.500 3.500 0 0 1-7 0c0-1.500.6-2.500 1.300-3.300C9.800 10 12 8 12 3Z" /><path d="M7 15.500a5 5 0 0 0 10 0" /></> },
  [M.NFT_STRATEGY]: { color: "#ff8ad1", path: <><rect x="4" y="5" width="16" height="14" rx="2.500" /><path d="m4 15 4-4 4 4 3-3 5 5" /><circle cx="15" cy="9.500" r="1.300" /></> },
  [M.EVOLVE]: { color: "#5eead4", path: <><path d="M4 12a8 8 0 0 1 13.500-5.800L20 8.500M20 4.500v4h-4M20 12a8 8 0 0 1-13.500 5.800L4 15.500M4 19.500v-4h4" /></> },
  [M.DAO]: { color: "#c4b5fd", path: <><path d="M4 9.500 12 5l8 4.500M6 10v7M10 10v7M14 10v7M18 10v7M4 19.500h16" /></> },
  [M.FEE_FORWARD]: { color: "#93c5fd", path: <><path d="M4 12h11M11 7.500 15.500 12 11 16.500M19 6v12" /></> },
  [M.LOAN]: { color: "#fbbf24", path: <><circle cx="9" cy="12" r="5.500" /><path d="M14.500 7.200a5.500 5.500 0 1 1 0 9.600" /></> },
  [M.HOLDER_AIRDROP]: { color: "#34d399", path: <><path d="M12 13v7M4.500 11a7.500 7.500 0 0 1 15 0c-1.300-1.200-2.600-1.200-3.800 0-1.200-1.200-2.500-1.200-3.700 0-1.200-1.200-2.500-1.200-3.700 0-1.200-1.200-2.500-1.200-3.800 0Z" /><path d="m4.500 11 7.500 9 7.500-9" /></> },
  [M.HOOK_TO_CREATOR]: { color: "#a3e635", path: <><circle cx="12" cy="8" r="3.300" /><path d="M5.500 20c.7-3.400 3.200-5 6.500-5s5.800 1.600 6.500 5" /></> },
  [M.CREATOR_TO_HOOK]: { color: "#86efac", path: <><path d="M7 7h10l-3-3M17 17H7l3 3M17 7v0M7 17v0" /></> },
  [M.BOSS_RAID]: { color: "#f87171", path: <><path d="M6 10a6 6 0 0 1 12 0c0 2.200-1 3.600-2 4.500V18H8v-3.500C7 13.600 6 12.200 6 10Z" /><path d="M9.500 10.500h.01M14.500 10.500h.01M10.500 18v-2M13.500 18v-2" /></> },
  [M.KING_OF_HILL]: { color: "#facc15", path: <><path d="m4 8 4 4 4-6 4 6 4-4-1.500 10h-13L4 8Z" /></> },
  [M.ATH_BREAKER]: { color: "#4ade80", path: <><path d="M4 18 9.500 9l3.500 5 2.500-4L20 18H4Z" /><path d="M15.500 4.500v3M14 6h3" /></> },
  [M.MEMORY]: { color: "#f0abfc", path: <><path d="M9 5a3 3 0 0 0-3 3 3 3 0 0 0-1.500 5.500A3 3 0 0 0 9 18.500V5ZM15 5a3 3 0 0 1 3 3 3 3 0 0 1 1.500 5.500A3 3 0 0 1 15 18.500V5Z" /><path d="M9 9.500h6M9 14h6" /></> },
  [M.BUILDER_CODE]: { color: "#67e8f9", path: <><path d="m9 8-4 4 4 4M15 8l4 4-4 4M13 6l-2 12" /></> },
  [M.DYNAMIC_FEES]: { color: "#fb923c", path: <><path d="M4 18c3 0 4-9 8-9s4 5 8 5" /><path d="M4 20.500h16" /></> },
  [M.FIXED_FEES]: { color: "#cbd5e1", path: <><path d="m6.500 17.500 11-11" /><circle cx="8" cy="8" r="2.200" /><circle cx="16" cy="16" r="2.200" /></> },
  [M.VELOCITY_FEE]: { color: "#38bdf8", path: <><path d="M4.500 16a7.500 7.500 0 0 1 15 0" /><path d="m12 16 3.500-5.500M4.500 19.500h15" /></> },
  [M.POOL_ONLY]: { color: "#a98bff", path: <><path d="m4 11 8-6.500 8 6.500" /><path d="M6.500 10v9.500h11V10M10 19.500v-5h4v5" /></> },
  [M.MULTI_PAIR]: { color: "#a98bff", path: <><circle cx="8" cy="12" r="4.500" /><circle cx="16" cy="12" r="4.500" /></> },
};

/** A module's glyph, in its own colour. */
export function ModuleIcon({ bit, size = 18 }: { bit: number; size?: number }) {
  const g = GLYPH[bit];
  if (!g) return null;
  return <span style={{ color: g.color, display: "inline-flex" }}><Svg size={size}>{g.path}</Svg></span>;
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
