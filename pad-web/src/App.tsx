import { lazy, Suspense } from "react";
import { Analytics } from "./pages/Analytics";
import { FlywheelPage } from "./pages/Flywheel";
import { Modules } from "./pages/Modules";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Empty, Skeleton } from "./components/ui";
import { Explore } from "./pages/Explore";
import { LabBoard } from "./pages/LabBoard";
import { LabStats } from "./pages/LabStats";
import { LabSettingsPage } from "./pages/LabSettings";
import { LAB } from "./lib/skin";

const CoinPage = lazy(() => import("./pages/CoinPage").then((m) => ({ default: m.CoinPage })));
const Launch = lazy(() => import("./pages/Launch").then((m) => ({ default: m.Launch })));
const Portfolio = lazy(() => import("./pages/Portfolio").then((m) => ({ default: m.Portfolio })));
const How = lazy(() => (LAB ? import("./pages/LabDocs").then((m) => ({ default: m.LabHowRedirect })) : import("./pages/How").then((m) => ({ default: m.How }))));
const Docs = lazy(() => import("./pages/LabDocs").then((m) => ({ default: m.LabDocs })));
const Admin = lazy(() => import("./pages/Admin").then((m) => ({ default: m.Admin })));
const Build = lazy(() => import("./pages/Build").then((m) => ({ default: m.Build })));
const Terms = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Terms })));
const Privacy = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Privacy })));

/** Launchlab's page for an address that leads nowhere. */
function LabMissing() {
  return (
    <main className="page lab-missing">
      <b>404</b>
      <h1>There is nothing at this address</h1>
      <p>The link may be old, or the address mistyped. Coins are found by name, ticker or address from the search box.</p>
      <div><Link to="/" className="btn primary lg">Back to launches</Link><Link to="/launch" className="btn lg">Create a token</Link></div>
    </main>
  );
}

function Loading() {
  return <main className="page"><div className="col"><Skeleton height={60} /><Skeleton height={320} /></div></main>;
}

export default function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={LAB ? <LabBoard /> : <Explore />} />
            <Route path="/coin/:address" element={<CoinPage />} />
            <Route path="/launch" element={<Launch />} />
            <Route path="/portfolio" element={<Portfolio />} />
            <Route path="/how" element={<How />} />
            <Route path="/hooks" element={LAB ? <Navigate to="/" replace /> : <Modules />} />
            <Route path="/modules" element={LAB ? <Navigate to="/" replace /> : <Modules />} />
            <Route path="/flywheel" element={<FlywheelPage />} />
            <Route path="/analytics" element={LAB ? <LabStats /> : <Analytics />} />
            {LAB && <Route path="/stats" element={<Navigate to="/analytics" replace />} />}
            {LAB && <Route path="/docs" element={<Docs />} />}
            {LAB && <Route path="/docs/:slug" element={<Docs />} />}
            {LAB && <Route path="/settings" element={<LabSettingsPage />} />}
            <Route path="/admin" element={<Admin />} />
            <Route path="/build" element={LAB ? <Navigate to="/" replace /> : <Build />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="*" element={LAB ? <LabMissing /> : <main className="page"><Empty title="Nothing here">That page does not exist.</Empty></main>} />
          </Routes>
        </Suspense>
      </Layout>
    </BrowserRouter>
  );
}
