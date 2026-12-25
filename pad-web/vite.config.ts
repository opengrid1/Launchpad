import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// One codebase, two sites: VITE_SKIN picks which one a build is (see src/lib/skin.ts).
// The page's own title, icon and link-preview tags are written here, before any script runs.
const SKINS = {
  origink: {
    name: "Origink", url: "https://origink.fun", icon: "/icon.svg", touch: "/brand/origink-pfp.png", theme: "#0b0d10",
    desc: "Launch a coin on Ink in one transaction. Pick its hooks, keep 80% of the base fee.",
    image: "https://origink.fun/brand/origink-banner.png", card: "summary_large_image", x: "@origink_fun",
  },
  bluepad: {
    name: "Bluepad", url: "https://bluepad.fun", icon: "/icon-blue.svg", touch: "/brand/bluepad-pfp.png", theme: "#070b14",
    desc: "Launch a coin on Base in one transaction. Pick its hooks, keep 80% of the base fee.",
    image: "https://bluepad.fun/brand/bluepad-banner.png", card: "summary_large_image", x: "@bluepad_fun",
  },
} as const;
const skin = SKINS[process.env.VITE_SKIN === "bluepad" ? "bluepad" : "origink"];
const head = [
  `<meta name="theme-color" content="${skin.theme}" />`,
  `<link rel="icon" href="${skin.icon}" type="image/svg+xml" />`,
  `<link rel="apple-touch-icon" href="${skin.touch}" />`,
  `<title>${skin.name}</title>`,
  `<meta name="description" content="${skin.desc}" />`,
  `<meta property="og:type" content="website" />`,
  `<meta property="og:site_name" content="${skin.name}" />`,
  `<meta property="og:title" content="${skin.name}" />`,
  `<meta property="og:description" content="${skin.desc}" />`,
  `<meta property="og:url" content="${skin.url}/" />`,
  `<meta property="og:image" content="${skin.image}" />`,
  `<meta name="twitter:card" content="${skin.card}" />`,
  ...(skin.x ? [`<meta name="twitter:site" content="${skin.x}" />`] : []),
  `<meta name="twitter:image" content="${skin.image}" />`,
].join("\n    ");

export default defineConfig({
  plugins: [react(), { name: "skin-head", transformIndexHtml: (html) => html.replace("<!-- skin-head -->", head) }],
  server: { port: 5183, strictPort: true },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
});
