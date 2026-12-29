import { useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { RateProvider } from "./chain/rate";
import { WalletProvider } from "./chain/wallet";
import { Footer } from "./components/Footer";
import { Top } from "./components/Top";
import { Admin } from "./pages/Admin";
import { Create } from "./pages/Create";
import { How } from "./pages/How";
import { Launches } from "./pages/Launches";
import { TokenPage } from "./pages/Token";

export default function App() {
  const { pathname, hash } = useLocation();
  useEffect(() => { if (!hash) window.scrollTo(0, 0); }, [pathname, hash]);
  return (
    <WalletProvider>
      <RateProvider>
        <a className="skip" href="#content">Skip to content</a>
        <Top overHero={pathname === "/"} />
        <div id="content">
          <Routes>
            <Route path="/" element={<Launches />} />
            <Route path="/t/:address" element={<TokenPage />} />
            <Route path="/create" element={<Create />} />
            <Route path="/how" element={<How />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<main className="page empty"><h1 className="h-page">Page not found</h1><p>There is nothing at this address.</p></main>} />
          </Routes>
        </div>
        <Footer />
      </RateProvider>
    </WalletProvider>
  );
}
