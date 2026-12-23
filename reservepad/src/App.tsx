import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Shell } from "./components/Shell";
import { useLiveCoins } from "./coins";
import { Coin } from "./pages/Coin";
import { Admin } from "./pages/Admin";
import { Agents } from "./pages/Agents";
import { Burn } from "./pages/Burn";
import { Coins } from "./pages/Coins";
import { Disclosures } from "./pages/Disclosures";
import { Launch } from "./pages/Launch";
import { Privacy } from "./pages/Privacy";
import { Stats } from "./pages/Stats";
import { Terms } from "./pages/Terms";

/** The site opens on the coin whose reserve has traded most; before any coin exists, on the list and its invitation to launch. */
function Home() {
  const { status, coins } = useLiveCoins();
  if (status === "loading") return <section className="page narrow"><p className="empty">Reading Ink…</p></section>;
  const top = coins.find((c) => c.def.official) ?? [...coins].sort((a, b) => b.sim.tot.volReserve - a.sim.tot.volReserve || b.sim.tot.fees - a.sim.tot.fees)[0];
  return top ? <Coin id={top.def.id} /> : <Coins />;
}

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
        <Route path="/" element={<Home />} />
        <Route path="/c/:id" element={<Coin />} />
        <Route path="/coins" element={<Coins />} />
        <Route path="/launch" element={<Launch />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/burn" element={<Burn />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/agents" element={<Agents />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/disclosures" element={<Disclosures />} />
        <Route path="/how" element={<Navigate to="/disclosures" replace />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </Shell>
  );
}
