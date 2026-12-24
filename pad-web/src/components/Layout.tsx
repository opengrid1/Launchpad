import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { A, BRAND, DEMO, LIVE, chain, dep, explorer } from "../config";
import { short, sameAddr } from "../lib/format";
import { connect, disconnect, useWallet } from "../lib/wallet";
import { IconBars, IconCompass, IconFlame, IconGrid, IconRocket, IconSearch, IconShieldUser, IconUser, IconWallet } from "./icons";
import { ModuleSheet } from "./ModuleSheet";
import { Toasts, WalletPicker } from "./ui";

/** The brand mark: stacked blocks, one of them lit. */
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      <rect x="8" y="8" width="7" height="7" rx="2" fill="var(--accent-ink)" />
      <rect x="17" y="8" width="7" height="7" rx="2" fill="var(--accent-ink)" opacity="0.38" />
      <rect x="8" y="17" width="7" height="7" rx="2" fill="var(--accent-ink)" opacity="0.38" />
      <rect x="17" y="17" width="7" height="7" rx="2" fill="var(--accent-ink)" />
    </svg>
  );
}

const LINKS: { to: string; label: string; end?: boolean; icon: ReactNode; cta?: boolean }[] = [
  { to: "/", label: "Explore", end: true, icon: <IconCompass size={16} /> },
  { to: "/modules", label: "Modules", icon: <IconGrid size={16} /> },
  { to: "/launch", label: "Launch", icon: <IconRocket size={16} />, cta: true },
  { to: "/flywheel", label: "Flywheel", icon: <IconFlame size={16} /> },
  { to: "/analytics", label: "Analytics", icon: <IconBars size={16} /> },
];

export function Layout({ children }: { children: ReactNode }) {
  const w = useWallet();
  const nav = useNavigate();
  const isAdmin = sameAddr(w.address, dep.admin);
  const links: typeof LINKS = isAdmin ? [...LINKS, { to: "/admin", label: "Admin", icon: <IconShieldUser size={16} /> }] : LINKS;
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");
  return (
    <div className="app">
      <header className="top">
        <div className="top-in">
          <Link to="/" className="brand"><Mark />{BRAND.name}</Link>
          <nav className="nav">
            {links.filter((l) => !l.cta).map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={cls}>{l.icon}{l.label}</NavLink>)}
          </nav>
          <div className="top-actions">
            <Link to="/launch" className="btn primary launchcta hide-m"><IconRocket size={17} />Launch coin</Link>
            <button className="iconbtn" aria-label="Find a coin" onClick={() => { nav("/?find=1"); setTimeout(() => document.getElementById("find")?.focus(), 60); }}>
              <IconSearch />
            </button>
            <Link to="/portfolio" className="iconbtn profile" aria-label="Your portfolio">
              {w.address
                ? <i style={{ background: `linear-gradient(135deg, hsl(${parseInt(w.address.slice(2, 8), 16) % 360} 80% 60%), hsl(${(parseInt(w.address.slice(2, 8), 16) + 70) % 360} 75% 45%))` }} />
                : <IconUser size={18} />}
            </Link>
            {w.address ? (
              <button className="btn" onClick={disconnect} title="Disconnect">
                <span style={{ width: 8, height: 8, borderRadius: 8, background: w.chainId === chain.id ? "var(--up)" : "var(--warn)" }} />
                <span className="mono">{short(w.address)}</span>
              </button>
            ) : (
              <button className="btn" disabled={w.connecting} onClick={() => void connect()}>
                <IconWallet size={17} />{w.connecting ? "Connecting…" : "Connect"}
              </button>
            )}
          </div>
        </div>
      </header>
      {DEMO && (
        <div className="demo-bar">Preview · sample data · wallets and trading are off</div>
      )}
      {children}
      <footer className="foot">
        <div className="foot-in">
          <span>
            {chain.name} · {LIVE ? "contracts live" : "launching soon"} · Liquidity is held by the launchpad contract. It is not locked: the platform admin can remove it.
          </span>
          <span className="row gap-l">
            <Link to="/how">How it works</Link>
            <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Charts by TradingView</a>
            {LIVE && explorer.address(A.factory) && <a href={explorer.address(A.factory)} target="_blank" rel="noreferrer">Contract</a>}
            {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer">X</a>}
          </span>
        </div>
      </footer>
      <nav className="dock" aria-label="Main">
        <NavLink to="/" end className={cls}><IconCompass size={23} /><span>Explore</span></NavLink>
        <NavLink to="/modules" className={cls}><IconGrid size={23} /><span>Modules</span></NavLink>
        <NavLink to="/launch" className="launch"><i><IconRocket size={26} /></i><span>Launch</span></NavLink>
        <NavLink to="/flywheel" className={cls}><IconFlame size={23} /><span>Flywheel</span></NavLink>
        {isAdmin
          ? <NavLink to="/admin" className={cls}><IconShieldUser size={23} /><span>Admin</span></NavLink>
          : <NavLink to="/analytics" className={cls}><IconBars size={23} /><span>Analytics</span></NavLink>}
      </nav>
      <ModuleSheet />
      <WalletPicker />
      <Toasts />
    </div>
  );
}
