import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// VITE_BASE=1 builds Stonkyard (the launchpad on Base) and VITE_INK=1 builds
// Inkreum (on Ink). Both use the second design: their own icons and share
// image (public-yard/, public-ink/), page title, fonts and theme.
const INK = !!process.env.VITE_INK;
const BASE = !!process.env.VITE_BASE;
// VITE_PADBASE=1 builds the new launchpad on Base (not Stonkyard): third design, Base blue.
const PADBASE = !!process.env.VITE_PADBASE;
// VITE_PAD3=1 builds the modular launchpad on Ink (contracts/v4/pad3). It has no name yet:
// VITE_PAD_NAME and VITE_PAD_URL set one.
const PAD3 = !!process.env.VITE_PAD3;
const PAD_NAME = process.env.VITE_PAD_NAME ?? (PAD3 ? "Launchpad" : "Eqty");
const B = PAD3
  ? {
      skin: "pro", title: PAD_NAME, theme: "#0A0C10", url: process.env.VITE_PAD_URL ?? "", dir: "public-pad3",
      fonts: "family=Geist:wght@400;500;600;700;800&family=Geist+Mono:wght@400;500;600",
      description: "Launch a coin on Ink in one transaction. Every trade pays a 1% fee; add modules to burn, deepen the pool, pay holders or protect the launch.",
      share: "Coins that choose what their fee does, on Ink.",
    }
  : PADBASE
  ? {
      skin: "pro", title: PAD_NAME, theme: "#09090B", url: "https://www.eqty.fun", dir: "public-pad",
      fonts: "family=Geist:wght@400;500;600;700;800&family=Geist+Mono:wght@400;500;600&family=Manrope:wght@700;800&family=Unbounded:wght@700",
      description: "Launch a coin on Base in one transaction and choose what every trade's fee does: pay holders, buy back and burn, or deepen the pool.",
      share: "Meme coins paired with real stocks and Bitcoin, on Base.",
    }
  : BASE
  ? {
      skin: "yard", title: "Stonkyard", theme: "#05070D", url: "https://www.stonkyard.trade", dir: "public-yard",
      fonts: "family=Geist:wght@400;450;500;550;600&family=Geist+Mono:wght@400;500&family=Sora:wght@600;700;800",
      description: "Launch a coin on Base in one transaction. Every trade pays a 2% fee and 75% of it is sent straight to holders' wallets in ETH.",
      share: "Hold the coin. Get paid on every trade. On Base.",
    }
  : {
      skin: "pro", title: "Octink", theme: "#FCFAFF", url: "https://octink.fun", dir: "public-ink",
      fonts: "family=Geist:wght@400;500;600;700;800&family=Geist+Mono:wght@400;500;600&family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600",
      description: "Launch a coin on Ink in one transaction. Pick a 1% or 3% trade fee and keep 80% of it, from the first trade.",
      share: "Launch on Ink. Keep 80% of every fee.",
    };

const brandHtml: Plugin = {
  name: "brand-html",
  transformIndexHtml(html) {
    if (!INK && !BASE && !PADBASE && !PAD3) return html;
    return html
      .replace("<html lang=\"en\">", `<html lang="en" data-brand="ink"${B.skin ? ` data-skin="${B.skin}"` : ""}${PAD3 ? ' data-pad="pad3"' : PADBASE ? ' data-pad="eqty"' : INK ? ' data-pad="ink"' : ""}>`)
      .replace(/<meta name="color-scheme" content="[^"]*" \/>/, "<meta name=\"color-scheme\" content=\"dark\" />")
      .replace(/<meta name="theme-color" content="[^"]*" \/>/, `<meta name="theme-color" content="${B.theme}" />`)
      .replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^"]*" \/>/, `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${B.fonts}&display=swap" />`)
      .replace(/<title>[^<]*<\/title>/, `<title>${B.title}</title>`)
      .replace(/(<meta name="description" content=")[^"]*/, `$1${B.description}`)
      .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*/g, `$1${B.title}`)
      .replace(/(<meta (?:property="og:description"|name="twitter:description") content=")[^"]*/g, `$1${B.share}`)
      .replace(/https:\/\/www\.stonkreum\.fun/g, B.url || "")
      // a new file name for Octink's share image, so X and others fetch it fresh instead of the cached Inkreum card
      .replace(/\/og\.png/g, INK ? "/og-octink.png" : "/og.png");
  },
};

export default defineConfig({
  plugins: [react(), brandHtml],
  publicDir: INK || BASE || PADBASE || PAD3 ? B.dir : "public",
  build: { target: "es2022", sourcemap: false },
});
