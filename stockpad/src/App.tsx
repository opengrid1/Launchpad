import { useEffect } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useAccount } from "wagmi";

import { Icon } from "./components/Icon";
import { BRAND, DEMO, env, INK, PAD3, PRO, NEXT, LEGACY } from "./lib/env";
import { short, usd } from "./lib/format";
import { useConfig, useIsAdmin, useToast } from "./lib/hooks";
import { openWalletModal } from "./lib/wallet";
import Home from "./pages/Home";
import { Shell } from "./ink/Shell";
import { Shell as ProShell } from "./pro/Shell";
import Explore from "./pro/Explore";
import ProCoin from "./pro/Coin";
import Mechanics from "./pro/Mechanics";
import Stats from "./pro/Stats";
import Stocks from "./pro/Stocks";
import ProLaunch from "./pro/Launch";
import ProDocs from "./pro/Docs";
import Pad3Launch from "./pad3/Launch";
import { InkShell } from "./inkpro/Shell";
import InkExplore from "./inkpro/Explore";
import Markets from "./ink/Markets";
import InkCoin from "./ink/Coin";
import InkDocs from "./ink/Docs";
import TokenPage from "./pages/Token";
import Launch from "./pages/Launch";
import Me from "./pages/Me";
import Docs from "./pages/Docs";
import Admin from "./pages/Admin";

export default function App() {
  const { address, isConnected } = useAccount();
  const admin = useIsAdmin();
  const { data: cfg } = useConfig();
  const toast = useToast();
  const loc = useLocation();
  const path = loc.pathname.replace(/\/+$/, "") || "/";
  useEffect(() => { window.scrollTo({ top: 0 }); }, [path]);
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");

  if (PRO) {
    const Frame = INK ? InkShell : ProShell;
    const Home = INK ? InkExplore : Explore;
    return (
    <>
      <Frame>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/t/:address" element={<ProCoin />} />
          <Route path="/launch" element={PAD3 ? <Pad3Launch /> : <ProLaunch />} />
          <Route path="/portfolio" element={<Me />} />
          <Route path="/me" element={<Navigate to="/portfolio" replace />} />
          <Route path="/mechanics" element={<Mechanics />} />
          <Route path="/stocks" element={<Stocks />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/docs" element={<ProDocs />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Frame>
      {toast && (
        <div className={"toast " + (toast.kind === "err" ? "err" : toast.kind === "ok" ? "ok" : "")}>
          {toast.kind === "busy" && <span className="spin" />}
          <span>{toast.text}</span>
          {toast.hash && <a href={`${env.explorerUrl}/tx/${toast.hash}`} target="_blank" rel="noreferrer">View tx</a>}
        </div>
      )}
    </>
  );
  }

  if (NEXT) return (
    <>
      <Shell>
        <Routes>
          <Route path="/" element={<Markets />} />
          <Route path="/t/:address" element={<InkCoin />} />
          <Route path="/launch" element={<Launch />} />
          <Route path="/me" element={<Me />} />
          <Route path="/docs" element={<InkDocs />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Markets />} />
        </Routes>
      </Shell>
      {toast && (
        <div className={"toast " + (toast.kind === "err" ? "err" : toast.kind === "ok" ? "ok" : "")}>
          {toast.kind === "busy" && <span className="spin" />}
          <span>{toast.text}</span>
          {toast.hash && <a href={`${env.explorerUrl}/tx/${toast.hash}`} target="_blank" rel="noreferrer">View tx</a>}
        </div>
      )}
    </>
  );

  return (
    <>
      <header className="bar">
        <div className="bar-in">
          <Link to="/" className="brand">{NEXT ? <>ink<em>reum</em></> : BRAND.name}</Link>
          <nav className="nav">
            <NavLink to="/" end className={cls}>Coins</NavLink>
            <NavLink to="/launch" className={cls}>Launch</NavLink>
            <NavLink to="/me" className={cls}>Portfolio</NavLink>
            <NavLink to="/docs" className={cls}>{NEXT ? "Docs" : "How it works"}</NavLink>
            {admin && <NavLink to="/admin" className={cls}>Admin</NavLink>}
          </nav>
          <div className="bar-r">
            <span className="bar-eth">ETH <b>{cfg ? usd(cfg.ethUsd) : "—"}</b></span>
            {BRAND.x && (
              <a className="xbtn" href={BRAND.x} target="_blank" rel="noreferrer" aria-label={`${BRAND.name} on X`} title={`${BRAND.name} on X`}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
              </a>
            )}
            {LEGACY ? <a href="/launch" className="btn acc">Launch a coin</a> : <Link to="/launch" className="btn acc">{NEXT ? "Launch" : "Launch a coin"}</Link>}
            <button className="btn ink" onClick={() => openWalletModal()}>{isConnected && address ? short(address) : "Connect"}</button>
          </div>
        </div>
      </header>

      {BRAND.xSuspended && <div className="notice"><b>Our X account is suspended.</b> stonkreum.fun is the only official Stonkreum website for now. Any other account or site using the Stonkreum name is not us.</div>}
      {LEGACY && <div className="notice"><b>First-generation coins.</b> These trade at the original 4% fee and their rewards are claimed here. New coins launch on <a className="acc" href="/">the current Stonkreum</a>: 2% fee, 75% sent straight to holders.</div>}
      {DEMO && <div className="demo">{NEXT ? "Preview · sample data" : `Design preview with sample coins. The contracts are not on ${env.chainName} yet, so nothing here can be bought or launched.`}</div>}
      <div className="wrap">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/t/:address" element={<TokenPage />} />
          <Route path="/launch" element={LEGACY ? <ToCurrent path="/launch" /> : <Launch />} />
          <Route path="/me" element={<Me />} />
          <Route path="/docs" element={<Docs />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </div>

      {path !== "/launch" && !path.startsWith("/t/") && (
        <nav className="tabbar">
          <NavLink to="/" end className={cls}><Icon name="receipt" size={20} />Coins</NavLink>
          <NavLink to="/launch" className={cls}><Icon name="launch" size={20} />Launch</NavLink>
          <NavLink to="/me" className={cls}><Icon name="wallet" size={20} />Portfolio</NavLink>
          <NavLink to={admin ? "/admin" : "/docs"} className={cls}>{admin ? <><Icon name="tune" size={20} />Admin</> : <><Icon name="info" size={20} />How</>}</NavLink>
        </nav>
      )}

      {toast && (
        <div className={"toast " + (toast.kind === "err" ? "err" : toast.kind === "ok" ? "ok" : "")}>
          {toast.kind === "busy" && <span className="spin" />}
          <span>{toast.text}</span>
          {toast.hash && <a href={`${env.explorerUrl}/tx/${toast.hash}`} target="_blank" rel="noreferrer">View tx</a>}
        </div>
      )}
    </>
  );
}

/** First-generation site only: launching happens on the current factory. */
function ToCurrent({ path }: { path: string }) {
  useEffect(() => { window.location.replace(path); }, [path]);
  return null;
}
