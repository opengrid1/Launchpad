import { FLOOR, LP } from "./config";
import { lazy, Suspense } from "react";
import { Analytics } from "./pages/Analytics";
import { FlywheelPage } from "./pages/Flywheel";
import { Modules } from "./pages/Modules";
import { BrowserRouter, Link, Navigate, Route, Routes, useParams } from "react-router-dom";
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
import { PATHS } from "./lib/paths";
const How = lazy(() => (LAB ? import("./pages/LabDocs").then((m) => ({ default: m.LabHowRedirect })) : import("./pages/How").then((m) => ({ default: m.How }))));
const Profile = lazy(() => import("./pages/LabProfile").then((m) => ({ default: m.LabProfile })));
const Docs = lazy(() => import("./pages/LabDocs").then((m) => ({ default: m.LabDocs })));
const Admin = lazy(() => import("./pages/Admin").then((m) => ({ default: m.Admin })));
const FloorAdmin = lazy(() => import("./pages/FloorAdmin").then((m) => ({ default: m.FloorAdmin })));
const Build = lazy(() => import("./pages/Build").then((m) => ({ default: m.Build })));
const Terms = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Terms })));
const Privacy = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Privacy })));

/** Launchlab's page for an address that leads nowhere. */
function LabMissing() {
  return (
    <main className="page lab-missing">
      <b>404</b>
      <h1>There is nothing at this address</h1>
      <p>The link may be old, or the address mistyped. Tokens are found by name, ticker or address from the search box.</p>
      <div><Link to={PATHS.home} className="btn primary lg">Back to launches</Link><Link to={PATHS.launch} className="btn lg">Create a token</Link></div>
    </main>
  );
}

/** A token's old address: it leads to the token's page under /launchpad. */
function OldCoin() {
  const { address = "" } = useParams();
  return <Navigate to={PATHS.coin(address)} replace />;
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
            {/* Launchlab keeps launches under /launchpad and people under /profile; its old addresses lead there. */}
            <Route path="/" element={LAB ? <Navigate to={PATHS.home} replace /> : <Explore />} />
            <Route path="/coin/:address" element={LAB ? <OldCoin /> : <CoinPage />} />
            <Route path="/launch" element={LAB ? <Navigate to={PATHS.launch} replace /> : <Launch />} />
            <Route path="/portfolio" element={LAB ? <Navigate to={PATHS.me} replace /> : <Portfolio />} />
            {LAB && <Route path="/launchpad" element={<LabBoard />} />}
            {LAB && <Route path="/launchpad/create" element={<Launch />} />}
            {LAB && <Route path="/launchpad/:address" element={<CoinPage />} />}
            {LAB && <Route path="/profile" element={<Portfolio />} />}
            {LAB && <Route path="/profile/:address" element={<Profile />} />}
            <Route path="/how" element={<How />} />
            <Route path="/hooks" element={LAB ? <Navigate to={PATHS.home} replace /> : <Modules />} />
            <Route path="/modules" element={LAB ? <Navigate to={PATHS.home} replace /> : <Modules />} />
            {/* the floor backend has no buyback contract, and an admin console of its own */}
            {!FLOOR && <Route path="/flywheel" element={<FlywheelPage />} />}
            <Route path="/analytics" element={LAB ? <LabStats /> : <Analytics />} />
            {LAB && <Route path="/stats" element={<Navigate to="/analytics" replace />} />}
            {LAB && <Route path="/docs" element={<Docs />} />}
            {LAB && <Route path="/docs/:slug" element={<Docs />} />}
            {LAB && <Route path="/settings" element={<LabSettingsPage />} />}
            {!LP && <Route path="/admin" element={FLOOR ? <FloorAdmin /> : <Admin />} />}
            <Route path="/build" element={LAB ? <Navigate to={PATHS.home} replace /> : <Build />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="*" element={LAB ? <LabMissing /> : <main className="page"><Empty title="Nothing here">That page does not exist.</Empty></main>} />
          </Routes>
        </Suspense>
      </Layout>
    </BrowserRouter>
  );
}
