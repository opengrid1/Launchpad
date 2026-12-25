/**
 * One codebase, two sites. The skin is chosen when the site is built (VITE_SKIN): it decides the
 * shell around the pages, the theme, the chart colours and a few words. Everything else is shared.
 */
export const SKIN: "origink" | "bluepad" = String(import.meta.env.VITE_SKIN ?? "origink") === "bluepad" ? "bluepad" : "origink";
export const BLUE = SKIN === "bluepad";

/** Wording that differs between the two sites. */
export const say = <T,>(origink: T, bluepad: T): T => (BLUE ? bluepad : origink);

/** Colours the charts are drawn with, and the stylesheet handed to the TradingView library. */
export const CHART = BLUE
  ? { up: "#16c784", down: "#ea3943", pane: "#0c1220", line: "#6ea0ff", area: "47,107,255", css: "/tv-theme-blue.css", load: "#2f6bff" }
  : { up: "#22c55e", down: "#ef4444", pane: "#0a0a0a", line: "#a98bff", area: "124,77,255", css: "/tv-theme.css", load: "#7c4dff" };
