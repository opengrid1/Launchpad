/**
 * One codebase, three sites. The skin is chosen when the site is built (VITE_SKIN): it decides the
 * shell around the pages, the theme, the chart colours and a few words. Everything else is shared.
 */
const asked = String(import.meta.env.VITE_SKIN ?? "origink");
export const SKIN: "origink" | "bluepad" | "launchlab" = asked === "bluepad" ? "bluepad" : asked === "launchlab" ? "launchlab" : "origink";
export const BLUE = SKIN === "bluepad";
/** Launchlab: a light site with one launch form and no menu of hooks. */
export const LAB = SKIN === "launchlab";

/** Wording that differs between the sites. Launchlab takes Origink's unless it is given its own. */
export const say = <T,>(origink: T, bluepad: T, launchlab: T = origink): T => (BLUE ? bluepad : LAB ? launchlab : origink);

/** Colours the charts are drawn with, and the stylesheet handed to the TradingView library. */
export const CHART = BLUE
  ? { mode: "dark" as const, up: "#16c784", down: "#ea3943", pane: "#0c1220", line: "#6ea0ff", area: "47,107,255", css: "/tv-theme-blue.css", load: "#2f6bff", grid: "rgba(255,255,255,0.05)", text: "#71717a", cross: "rgba(255,255,255,0.18)", tag: "#1c1c1f", volUp: "rgba(34,197,94,0.42)", volDown: "rgba(239,68,68,0.42)" }
  : LAB
    ? { mode: "light" as const, up: "#0a9d6c", down: "#e0314f", pane: "#ffffff", line: "#6a2df0", area: "113,50,245", css: "/tv-theme-lab.css", load: "#7132f5", grid: "rgba(40,20,90,0.07)", text: "#7a7392", cross: "rgba(40,20,90,0.28)", tag: "#2a1a5e", volUp: "rgba(10,157,108,0.34)", volDown: "rgba(224,49,79,0.34)" }
    : { mode: "dark" as const, up: "#22c55e", down: "#ef4444", pane: "#0a0a0a", line: "#a98bff", area: "124,77,255", css: "/tv-theme.css", load: "#7c4dff", grid: "rgba(255,255,255,0.05)", text: "#71717a", cross: "rgba(255,255,255,0.18)", tag: "#1c1c1f", volUp: "rgba(34,197,94,0.42)", volDown: "rgba(239,68,68,0.42)" };
