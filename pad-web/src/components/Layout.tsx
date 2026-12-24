import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { A, BRAND, DEMO, LIVE, chain, dep, explorer } from "../config";
import { short, sameAddr } from "../lib/format";
import { connect, disconnect, useWallet } from "../lib/wallet";
import { IconSearch, IconUser, IconWallet, NavAdmin, NavAnalytics, NavExplore, NavFlywheel, NavHooks, NavLaunch } from "./icons";
import { ORI } from "../lib/ori";
import { ModuleSheet } from "./ModuleSheet";
import { Toasts, WalletPicker } from "./ui";

/** The brand mark: Ori, a one-eyed blot of ink. The shape comes from brand/render.cjs. */
export function Mark() {
  const e = ORI.eye;
  return (
    <svg className="mark" viewBox="2 2 60 60" aria-hidden>
      <path fill="var(--accent)" d={ORI.body} />
      {ORI.drops.map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill="var(--accent)" />)}
      <circle cx={e.cx} cy={e.cy} r={e.r} fill="#fff" />
      <circle cx={e.px} cy={e.py} r={e.pr} fill="var(--bg)" />
      <circle cx={e.hx} cy={e.hy} r={e.hr} fill="#fff" />
    </svg>
  );
}

/** The name, with a trailing "ink" picked out in the accent colour. */
function Wordmark() {
  const m = /^(.+)(ink)$/i.exec(BRAND.name);
  return m ? <span>{m[1]}<b className="acc">{m[2]}</b></span> : <span>{BRAND.name}</span>;
}

const LINKS: { to: string; label: string; end?: boolean; icon: ReactNode; cta?: boolean }[] = [
  { to: "/", label: "Explore", end: true, icon: <NavExplore size={17} /> },
  { to: "/hooks", label: "Hooks", icon: <NavHooks size={17} /> },
  { to: "/launch", label: "Launch", icon: <NavLaunch size={17} />, cta: true },
  { to: "/flywheel", label: "Flywheel", icon: <NavFlywheel size={17} /> },
  { to: "/analytics", label: "Analytics", icon: <NavAnalytics size={17} /> },
];

export function Layout({ children }: { children: ReactNode }) {
  const w = useWallet();
  const nav = useNavigate();
  const isAdmin = sameAddr(w.address, dep.admin);
  const links: typeof LINKS = isAdmin ? [...LINKS, { to: "/admin", label: "Admin", icon: <NavAdmin size={17} /> }] : LINKS;
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");
  return (
    <div className="app">
      <header className="top">
        <div className="top-in">
          <Link to="/" className="brand" aria-label={BRAND.name}><Mark /><Wordmark /></Link>
          <nav className="nav">
            {links.filter((l) => !l.cta).map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={cls}>{l.icon}{l.label}</NavLink>)}
          </nav>
          <div className="top-actions">
            <Link to="/launch" className="btn primary launchcta hide-m"><NavLaunch size={18} />Launch coin</Link>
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
        <NavLink to="/" end className={cls}><NavExplore /><span>Explore</span></NavLink>
        <NavLink to="/hooks" className={cls}><NavHooks /><span>Hooks</span></NavLink>
        <NavLink to="/launch" className="launch"><i><NavLaunch size={26} /></i><span>Launch</span></NavLink>
        <NavLink to="/flywheel" className={cls}><NavFlywheel /><span>Flywheel</span></NavLink>
        {isAdmin
          ? <NavLink to="/admin" className={cls}><NavAdmin /><span>Admin</span></NavLink>
          : <NavLink to="/analytics" className={cls}><NavAnalytics /><span>Analytics</span></NavLink>}
      </nav>
      <ModuleSheet />
      <WalletPicker />
      <Toasts />
    </div>
  );
}
