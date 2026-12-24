import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BRAND } from "./config";
import { reconnect } from "./lib/wallet";
import App from "./App";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";

document.title = BRAND.name;
void reconnect();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
