import { useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { Shell } from "./components/Shell";
import { Coin } from "./pages/Coin";
import { Burn } from "./pages/Burn";
import { Coins } from "./pages/Coins";
import { How } from "./pages/How";
import { Launch } from "./pages/Launch";
import { Stats } from "./pages/Stats";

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
        <Route path="/how" element={<How />} />
        <Route path="*" element={<Coin id={FEATURED} />} />
      </Routes>
    </Shell>
  );
}
