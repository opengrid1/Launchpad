import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// VITE_INK=1 builds Inkreum (the launchpad on Ink): its own icons and share
// image (public-ink/), page title, fonts and theme.
const INK = !!process.env.VITE_INK;

const inkHtml: Plugin = {
  name: "inkreum-html",
  transformIndexHtml(html) {
    if (!INK) return html;
    return html
      .replace("<html lang=\"en\">", "<html lang=\"en\" data-brand=\"ink\">")
      .replace(/<meta name="color-scheme" content="[^"]*" \/>/, "<meta name=\"color-scheme\" content=\"dark\" />")
      .replace(/<meta name="theme-color" content="[^"]*" \/>/, "<meta name=\"theme-color\" content=\"#0B0618\" />")
      .replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^"]*" \/>/, "<link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=Geist:wght@400;450;500;550;600&family=Geist+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&family=Unbounded:wght@800&display=swap\" />")
      .replace(/<title>[^<]*<\/title>/, "<title>Inkreum</title>")
      .replace(/(<meta name="description" content=")[^"]*/, "$1Launch a coin on Ink paired with ETH or a tokenized stock. Trade it in plain ETH. Every swap pays the holders, straight to their wallets.")
      .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*/g, "$1Inkreum")
      .replace(/(<meta (?:property="og:description"|name="twitter:description") content=")[^"]*/g, "$1Coins paired with real stocks, on Ink.")
      .replace(/https:\/\/www\.stonkreum\.fun/g, "https://www.inkreum.fun");
  },
};

export default defineConfig({
  plugins: [react(), inkHtml],
  publicDir: INK ? "public-ink" : "public",
  build: { target: "es2022", sourcemap: false },
});
