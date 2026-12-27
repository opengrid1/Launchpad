/**
 * One codebase, four sites. The skin is chosen when the site is built (VITE_SKIN): it decides the
 * shell around the pages, the theme, the chart colours and a few words. Everything else is shared.
 */
const asked = String(import.meta.env.VITE_SKIN ?? "origink");
export const SKIN: "origink" | "bluepad" | "launchlab" | "okpad" =
  asked === "bluepad" ? "bluepad" : asked === "launchlab" ? "launchlab" : asked === "okpad" ? "okpad" : "origink";
export const BLUE = SKIN === "bluepad";
/** Dokex, on X Layer (the skin is called okpad in the code): Launchlab's pages under its own name and colours, in English and Chinese. */
export const OK = SKIN === "okpad";
/** Launchlab's pages: one launch form and no menu of hooks. Okpad is built on them too. */
export const LAB = SKIN === "launchlab" || OK;

/** Wording that differs between the sites. Launchlab takes Origink's unless it is given its own. */
export const say = <T,>(origink: T, bluepad: T, launchlab: T = origink): T => (BLUE ? bluepad : LAB ? launchlab : origink);

const labDark = () => typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";
/** Launchlab has a light and a dark theme: each colour is read at the moment a chart is drawn. */
const labChart = {
  get mode(): "light" | "dark" { return labDark() ? "dark" : "light"; },
  up: "#0aa672", down: "#e5484d", area: OK ? "150,150,150" : "113,50,245", load: OK ? "#8a8a86" : "#7132f5", volUp: "rgba(10,166,114,0.32)", volDown: "rgba(229,72,77,0.32)",
  get pane() { return OK ? (labDark() ? "#070707" : "#f5f5f3") : labDark() ? "#0c0d12" : "#f5f5f7"; },
  get line() { return OK ? (labDark() ? "#ffffff" : "#161616") : labDark() ? "#a98bff" : "#6a2df0"; },
  get css() { return OK ? (labDark() ? "/tv-theme-ok-dark.css" : "/tv-theme-ok.css") : labDark() ? "/tv-theme-lab-dark.css" : "/tv-theme-lab.css"; },
  get grid() { return labDark() ? "rgba(255,255,255,0.06)" : "rgba(10,12,20,0.06)"; },
  get text() { return labDark() ? "#7f828d" : "#8b8e98"; },
  get cross() { return labDark() ? "rgba(255,255,255,0.22)" : "rgba(10,12,20,0.28)"; },
  get tag() { return labDark() ? "#2a2e3a" : "#161a26"; },
};

/** Colours the charts are drawn with, and the stylesheet handed to the TradingView library. */
export const CHART = BLUE
  ? { mode: "dark" as const, up: "#16c784", down: "#ea3943", pane: "#0c1220", line: "#6ea0ff", area: "47,107,255", css: "/tv-theme-blue.css", load: "#2f6bff", grid: "rgba(255,255,255,0.05)", text: "#71717a", cross: "rgba(255,255,255,0.18)", tag: "#1c1c1f", volUp: "rgba(34,197,94,0.42)", volDown: "rgba(239,68,68,0.42)" }
  : LAB
    ? labChart
    : { mode: "dark" as const, up: "#22c55e", down: "#ef4444", pane: "#0a0a0a", line: "#a98bff", area: "124,77,255", css: "/tv-theme.css", load: "#7c4dff", grid: "rgba(255,255,255,0.05)", text: "#71717a", cross: "rgba(255,255,255,0.18)", tag: "#1c1c1f", volUp: "rgba(34,197,94,0.42)", volDown: "rgba(239,68,68,0.42)" };
