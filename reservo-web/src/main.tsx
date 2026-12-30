import { StrictMode } from "react";
import { startTheme } from "./lib/labSettings";
import { createRoot } from "react-dom/client";
import { BRAND } from "./config";
import { reconnect } from "./lib/wallet";
import { startI18n } from "./lib/i18n";
import App from "./App";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/sora";
import "@fontsource-variable/plus-jakarta-sans";
import "./styles.css";
import "./skins/bluepad.css";
import "./skins/launchlab.css";
import "./skins/okpad.css";
import { LAB, OK, SKIN } from "./lib/skin";

document.title = BRAND.name;
// Okpad is drawn with Launchlab's layout rules and its own colours on top of them
document.documentElement.classList.add(...(OK ? ["skin-launchlab", "skin-okpad"] : [`skin-${SKIN}`]));
if (LAB) startTheme();
void reconnect();
// Okpad in Chinese: the words are ready before the first paint, so the page never shows in English first
void startI18n().catch(() => undefined).then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
