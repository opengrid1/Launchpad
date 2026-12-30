import type { ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { A, BRAND, DEMO, LIVE, chain, dep, explorer } from "../config";
import { short, sameAddr } from "../lib/format";
import { connect, disconnect, useWallet } from "../lib/wallet";
import { IconSearch, IconUser, IconWallet, NavAdmin, NavAnalytics, NavExplore, NavFlywheel, NavHooks, NavLaunch } from "./icons";
import { ORI } from "../lib/ori";
import { ModuleSheet } from "./ModuleSheet";
import { Toasts, WalletPicker } from "./ui";
import { BLUE, LAB } from "../lib/skin";
import { BlueLayout } from "./BlueLayout";
import { LabLayout } from "./LabLayout";

/** Ori, a one-eyed blot of ink. The shape comes from brand/render.cjs. `turn` rotates the blot and leaves the eye. */
function Ori({ className, turn = 0, drops = ORI.drops as readonly (readonly [number, number, number])[] }: { className?: string; turn?: number; drops?: readonly (readonly [number, number, number])[] }) {
  const e = ORI.eye;
  return (
    <svg className={className} viewBox="2 2 60 60" aria-hidden>
      <g transform={`rotate(${turn} 32 32.6)`} fill="var(--accent)">
        <path d={ORI.body} />
        {drops.map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} />)}
      </g>
      <circle cx={e.cx} cy={e.cy} r={e.r} fill="#fff" />
      <circle cx={e.px} cy={e.py} r={e.pr} fill="var(--bg)" />
      <circle cx={e.hx} cy={e.hy} r={e.hr} fill="#fff" />
    </svg>
  );
}

/** The brand mark on its own. */
export function Mark() {
  return <Ori className="mark" />;
}

/**
 * The name as it is written on the banner: Ori stands in for a leading "O" and a trailing "ink" takes the accent.
 * A name that does not start with O gets the mark in front of it instead.
 */
function Brand() {
  const name = BRAND.name;
  const o = /^o/i.test(name);
  const rest = o ? name.slice(1) : name;
  const m = /^(.*)(ink)$/i.exec(rest);
  return (
    <>
      {/* turned so the next letter sits between two arms; only the drop that falls away from the name is kept */}
      {o ? <Ori className="mark as-o" turn={-30} drops={[ORI.drops[1]]} /> : <Mark />}
      <span>{m ? <>{m[1]}<b className="acc">{m[2]}</b></> : rest}</span>
    </>
  );
}

const LINKS: { to: string; label: string; end?: boolean; icon: ReactNode; cta?: boolean }[] = [
  { to: "/", label: "Explore", end: true, icon: <NavExplore size={17} /> },
  { to: "/hooks", label: "Hooks", icon: <NavHooks size={17} /> },
  { to: "/launch", label: "Launch", icon: <NavLaunch size={17} />, cta: true },
  { to: "/flywheel", label: "Flywheel", icon: <NavFlywheel size={17} /> },
  { to: "/analytics", label: "Analytics", icon: <NavAnalytics size={17} /> },
];

/** The frame around every page. Each site has its own. */
export function Layout({ children }: { children: ReactNode }) {
  return LAB ? <LabLayout>{children}</LabLayout> : BLUE ? <BlueLayout>{children}</BlueLayout> : <OriLayout>{children}</OriLayout>;
}

function OriLayout({ children }: { children: ReactNode }) {
  const w = useWallet();
  const nav = useNavigate();
  const isAdmin = sameAddr(w.address, dep.admin);
  const links: typeof LINKS = isAdmin ? [...LINKS, { to: "/admin", label: "Admin", icon: <NavAdmin size={17} /> }] : LINKS;
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");
  return (
    <div className="app">
      <header className="top">
        <div className="top-in">
          <Link to="/" className={/^o/i.test(BRAND.name) ? "brand lockup" : "brand"} aria-label={BRAND.name}><Brand /></Link>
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
              <button className="btn wallet" onClick={disconnect} title="Disconnect">
                <span className={w.chainId === chain.id ? "dot ok" : "dot"} />
                <span className="mono">{short(w.address)}</span>
              </button>
            ) : (
              <button className="btn wallet" disabled={w.connecting} onClick={() => void connect()}>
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
          <div className="foot-brand">
            <Link to="/" className={/^o/i.test(BRAND.name) ? "brand lockup" : "brand"} aria-label={BRAND.name}><Brand /></Link>
            <p>Every coin has an origin.</p>
          </div>
          <nav className="foot-cols" aria-label="Site map">
            <div>
              <h4>Launchpad</h4>
              <Link to="/launch">Launch coin</Link>
              <Link to="/">Explore</Link>
              <Link to="/hooks">Hooks</Link>
              <Link to="/flywheel">Flywheel</Link>
              <Link to="/analytics">Analytics</Link>
            </div>
            <div>
              <h4>Learn</h4>
              <Link to="/how">How it works</Link>
              <a href="/how#fees">Fees</a>
              <a href="/how#control">Who controls what</a>
              <a href="/how#risks">Risks</a>
            </div>
            <div>
              <h4>Resources</h4>
              <Link to="/portfolio">Portfolio</Link>
              <a href="/how#contracts">Contracts</a>
              {LIVE && explorer.address(A.factory) && <a href={explorer.address(A.factory)} target="_blank" rel="noreferrer">{chain.name} explorer</a>}
              {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer">Updates on X</a>}
            </div>
            <div>
              <h4>Builders</h4>
              <a href="/build#sdk">SDK</a>
              <a href="/build#mcp">MCP server</a>
            </div>
            <div>
              <h4>Legal</h4>
              <Link to="/terms">Terms of use</Link>
              <Link to="/privacy">Privacy policy</Link>
            </div>
          </nav>
        </div>
        <div className="foot-base">
          <span>{chain.name} · {DEMO ? "preview with sample data" : LIVE ? "contracts live" : "launching soon"}</span>
          <span>© {new Date().getFullYear()} {BRAND.name} · <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Charts by TradingView</a></span>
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
