import { useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { Shell } from "./components/Shell";
import { Coin } from "./pages/Coin";
import { Home } from "./pages/Home";
import { How } from "./pages/How";
import { Launch } from "./pages/Launch";

export function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/c/:id" element={<Coin />} />
        <Route path="/launch" element={<Launch />} />
        <Route path="/how" element={<How />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </Shell>
  );
}
