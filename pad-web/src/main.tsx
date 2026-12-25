import { StrictMode } from "react";
import { startTheme } from "./lib/labSettings";
import { createRoot } from "react-dom/client";
import { BRAND } from "./config";
import { reconnect } from "./lib/wallet";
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
import { SKIN } from "./lib/skin";

document.title = BRAND.name;
document.documentElement.classList.add(`skin-${SKIN}`);
if (SKIN === "launchlab") startTheme();
void reconnect();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
