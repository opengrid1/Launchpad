import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// One codebase, four sites: VITE_SKIN picks which one a build is (see src/lib/skin.ts).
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
  launchlab: {
    name: "Launchlab", url: "https://launchlab.ink", icon: "/icon-lab.png", touch: "/icon-lab.png", theme: "#0b0c11",
    desc: "Launch a token on Ink in one step. It trades on Uniswap v4 from the same block.",
    image: "https://launchlab.ink/brand/launchlab-og.png", card: "summary_large_image", x: "@launchlab_ink",
  },
  okpad: {
    name: "Reservo", url: "https://reservo-bay.vercel.app", icon: "/icon-ok.png", touch: "/icon-ok.png", theme: "#070707",
    desc: "Launch a token on X Layer in one step. Every buyer becomes a liquidity provider in its pool.",
    image: "https://reservo-bay.vercel.app/brand/reservo-banner.png", card: "summary_large_image", x: "",
  },
} as const;
const asked = process.env.VITE_SKIN;
const base = SKINS[asked === "bluepad" ? "bluepad" : asked === "launchlab" ? "launchlab" : asked === "okpad" ? "okpad" : "origink"];
// A link preview needs addresses that answer. A build served from somewhere other than the site's own domain
// (a preview on a vercel.app address) names that place in VITE_SITE_URL, and its tags point there.
const at = (process.env.VITE_SITE_URL ?? "").replace(/\/+$/, "");
const placed = at ? { ...base, url: at, image: base.image.replace(base.url, at) } : base;
// A site under another name on the same skin: VITE_BRAND_NAME is the name the pages show (src/config.ts) and the
// name in these tags; VITE_BRAND_X is its X account (a profile address or a handle), named in the card.
const handle = (process.env.VITE_BRAND_X ?? "").replace(/\/+$/, "").split("/").pop()?.replace(/^@/, "");
const skin = { ...placed, ...(process.env.VITE_BRAND_NAME ? { name: process.env.VITE_BRAND_NAME } : {}), ...(handle ? { x: `@${handle}` } : {}) };
// the size of the link-preview picture, where it is known: it lets a preview be laid out before the picture loads
const sized = /\/((launchlab|okpad)-og|reservo-banner)\.png$/.test(skin.image) ? { w: 1200, h: 630, alt: `${skin.name}: ${skin.desc}` } : null;
const head = [
  `<meta name="theme-color" content="${skin.theme}" />`,
  `<link rel="icon" href="${skin.icon}" type="${skin.icon.endsWith(".png") ? "image/png" : "image/svg+xml"}" />`,
  `<link rel="apple-touch-icon" href="${skin.touch}" />`,
  `<title>${skin.name}</title>`,
  `<meta name="description" content="${skin.desc}" />`,
  `<meta property="og:type" content="website" />`,
  `<meta property="og:site_name" content="${skin.name}" />`,
  `<meta property="og:title" content="${skin.name}" />`,
  `<meta property="og:description" content="${skin.desc}" />`,
  `<meta property="og:url" content="${skin.url}/" />`,
  `<meta property="og:image" content="${skin.image}" />`,
  ...(sized ? [`<meta property="og:image:width" content="${sized.w}" />`, `<meta property="og:image:height" content="${sized.h}" />`, `<meta property="og:image:alt" content="${sized.alt}" />`] : []),
  `<meta name="twitter:title" content="${skin.name}" />`,
  `<meta name="twitter:description" content="${skin.desc}" />`,
  `<meta name="twitter:card" content="${skin.card}" />`,
  ...(skin.x ? [`<meta name="twitter:site" content="${skin.x}" />`] : []),
  `<meta name="twitter:image" content="${skin.image}" />`,
].join("\n    ");

export default defineConfig({
  plugins: [react(), { name: "skin-head", transformIndexHtml: (html) => html.replace("<!-- skin-head -->", head) }],
  server: { port: 5183, strictPort: true },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
});
