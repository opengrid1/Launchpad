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
  // A link to a part of a page ("/terms#who") goes to that part; any other change of page starts at the top.
  const { hash } = useLocation();
  useEffect(() => {
    const at = hash ? document.getElementById(hash.slice(1)) : null;
    if (at) at.scrollIntoView(); else window.scrollTo(0, 0);
  }, [pathname, hash]);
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
