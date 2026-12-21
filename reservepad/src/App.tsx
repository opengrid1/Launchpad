import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Shell } from "./components/Shell";
import { Coin } from "./pages/Coin";
import { Burn } from "./pages/Burn";
import { Coins } from "./pages/Coins";
import { Disclosures } from "./pages/Disclosures";
import { Launch } from "./pages/Launch";
import { Privacy } from "./pages/Privacy";
import { Stats } from "./pages/Stats";
import { Terms } from "./pages/Terms";

/** The coin the site opens on. */
export const FEATURED = "boat";

export function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Coin id={FEATURED} />} />
        <Route path="/c/:id" element={<Coin />} />
        <Route path="/coins" element={<Coins />} />
        <Route path="/launch" element={<Launch />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/burn" element={<Burn />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/disclosures" element={<Disclosures />} />
        <Route path="/how" element={<Navigate to="/disclosures" replace />} />
        <Route path="*" element={<Coin id={FEATURED} />} />
      </Routes>
    </Shell>
  );
}
