import { lazy, Suspense } from "react";
import { Analytics } from "./pages/Analytics";
import { FlywheelPage } from "./pages/Flywheel";
import { Modules } from "./pages/Modules";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Empty, Skeleton } from "./components/ui";
import { Explore } from "./pages/Explore";
import { LabBoard } from "./pages/LabBoard";
import { LAB } from "./lib/skin";

const CoinPage = lazy(() => import("./pages/CoinPage").then((m) => ({ default: m.CoinPage })));
const Launch = lazy(() => import("./pages/Launch").then((m) => ({ default: m.Launch })));
const Portfolio = lazy(() => import("./pages/Portfolio").then((m) => ({ default: m.Portfolio })));
const How = lazy(() => (LAB ? import("./pages/LabGuide").then((m) => ({ default: m.LabGuide })) : import("./pages/How").then((m) => ({ default: m.How }))));
const Admin = lazy(() => import("./pages/Admin").then((m) => ({ default: m.Admin })));
const Build = lazy(() => import("./pages/Build").then((m) => ({ default: m.Build })));
const Terms = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Terms })));
const Privacy = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Privacy })));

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
            <Route path="/hooks" element={<Modules />} />
            <Route path="/modules" element={<Modules />} />
            <Route path="/flywheel" element={<FlywheelPage />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/build" element={<Build />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="*" element={<main className="page"><Empty title="Nothing here">That page does not exist.</Empty></main>} />
          </Routes>
        </Suspense>
      </Layout>
    </BrowserRouter>
  );
}
