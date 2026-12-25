import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { A, BRAND, DEMO, LIVE, chain, dep, explorer } from "../config";
import { isAddress, short, sameAddr } from "../lib/format";
import { connect, disconnect, useWallet } from "../lib/wallet";
import { PAD } from "../lib/pad";
import { ModuleSheet } from "./ModuleSheet";
import { Toasts, WalletPicker } from "./ui";

// Line icons on a 20 grid, drawn for this shell.
const I = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);
const icons = {
  markets: <I><path d="M3 16.500V11M8 16.500V4M13 16.500V8.500M17.500 16.500V6" /></I>,
  create: <I><rect x="3" y="3" width="14" height="14" rx="3" /><path d="M10 6.800v6.400M6.800 10h6.400" /></I>,
  hooks: <I><circle cx="6" cy="6" r="2.300" /><circle cx="14" cy="14" r="2.300" /><path d="M8.300 6H12a2 2 0 0 1 2 2v3.700" /></I>,
  burn: <I><path d="M10 2.500c.4 2.700 4 4.200 4 8.300a4 4 0 0 1-8 0c0-1.500.6-2.600 1.400-3.400.3 1 .8 1.700 1.500 2C8.800 7.300 9.800 5.300 10 2.500Z" /></I>,
  stats: <I><path d="M3 15.500 7.500 10l3 3L17 5.500" /><path d="M12.500 5.500H17V10" /></I>,
  wallet: <I><rect x="2.500" y="5" width="15" height="11" rx="2.500" /><path d="M13 10.500h1.500M5 5V4.300a1.800 1.800 0 0 1 1.800-1.800h7.700" /></I>,
  guide: <I><path d="M4 3.500h9a3 3 0 0 1 3 3v10H7a3 3 0 0 1-3-3v-10Z" /><path d="M7.500 7.500h5M7.500 10.500h3.500" /></I>,
  admin: <I><path d="M10 2.500 4 5v4.500c0 3.700 2.500 6.600 6 8 3.500-1.400 6-4.300 6-8V5l-6-2.500Z" /><path d="m7.500 10 1.800 1.800 3.200-3.300" /></I>,
  search: <I><circle cx="9" cy="9" r="5.300" /><path d="m13 13 4 4" /></I>,
};

/** The Bluepad mark: a launch stack, three slabs seen at an angle with a spark above. The shape comes from brand/bluepad.cjs. */
export function BlueMark({ size = 30 }: { size?: number }) {
  const face = (cy: number, side: number, r: number, fill: string) =>
    <rect x={-side / 2} y={-side / 2} width={side} height={side} rx={r} fill={fill} transform={`translate(32 ${cy}) scale(1 ${PAD.squash}) rotate(45)`} />;
  return (
    <svg className="bp-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      {PAD.slabs.map((s) => (
        <g key={s.cy}>
          {face(s.cy + s.thick, s.size, s.r, s.side)}
          <rect x={32 - (s.size * 0.7071 - s.r * PAD.tip)} y={s.cy} width={2 * (s.size * 0.7071 - s.r * PAD.tip)} height={s.thick} fill={s.side} />
          {face(s.cy, s.size, s.r, s.top)}
        </g>
      ))}
      {face(PAD.spark.cy, PAD.spark.size, PAD.spark.r, PAD.spark.fill)}
    </svg>
  );
}

const Wordmark = () => {
  const n = BRAND.name;
  const cut = /pad$/i.test(n) ? n.length - 3 : n.length;
  return <span className="bp-word">{n.slice(0, cut).toLowerCase()}<b>{n.slice(cut).toLowerCase()}</b></span>;
};

const LINKS: { to: string; label: string; short: string; end?: boolean; icon: ReactNode; tab?: boolean }[] = [
  { to: "/", label: "Markets", short: "Markets", end: true, icon: icons.markets, tab: true },
  { to: "/launch", label: "Create a coin", short: "Create", icon: icons.create, tab: true },
  { to: "/hooks", label: "Hooks", short: "Hooks", icon: icons.hooks, tab: true },
  { to: "/flywheel", label: "Buyback and burn", short: "Burn", icon: icons.burn, tab: true },
  { to: "/analytics", label: "Stats", short: "Stats", icon: icons.stats },
  { to: "/portfolio", label: "Portfolio", short: "Wallet", icon: icons.wallet, tab: true },
  { to: "/how", label: "Guide", short: "Guide", icon: icons.guide },
];

/** Bluepad's frame: a rail of links on the left of a wide screen, a bar of tabs under a narrow one. */
export function BlueLayout({ children }: { children: ReactNode }) {
  const w = useWallet();
  const nav = useNavigate();
  const isAdmin = sameAddr(w.address, dep.admin);
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? "item on" : "item");
  const loc = useLocation();
  const [text, setText] = useState("");
  const find = () => { nav("/?find=1"); setTimeout(() => document.getElementById("find")?.focus(), 60); };
  // typing searches the list of coins as you go; a whole address opens that coin
  const type = (v: string) => { setText(v); nav(`/?q=${encodeURIComponent(v)}`, { replace: loc.pathname === "/" }); };
  const walletButton = w.address ? (
    <button className="bp-wallet on" onClick={disconnect} title="Disconnect">
      <span className={w.chainId === chain.id ? "dot ok" : "dot"} /><span className="mono">{short(w.address)}</span>
    </button>
  ) : (
    <button className="bp-wallet" disabled={w.connecting} onClick={() => void connect()}>{w.connecting ? "Connecting…" : "Connect wallet"}</button>
  );
  return (
    <div className="app bp">
      <aside className="bp-side">
        <Link to="/" className="bp-brand" aria-label={BRAND.name}><BlueMark size={32} /><Wordmark /></Link>
        <nav aria-label="Main">
          {LINKS.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={cls}>{l.icon}<span>{l.label}</span></NavLink>)}
          {isAdmin && <NavLink to="/admin" className={cls}>{icons.admin}<span>Admin</span></NavLink>}
        </nav>
        <div className="bp-side-end">
          {walletButton}
          <p className="bp-status"><i className={LIVE && !DEMO ? "ok" : ""} />{chain.name} · {DEMO ? "sample data" : LIVE ? "live" : "soon"}</p>
        </div>
      </aside>

      <header className="bp-top">
        <Link to="/" className="bp-brand m" aria-label={BRAND.name}><BlueMark size={30} /><Wordmark /></Link>
        <form className="bp-search" onSubmit={(e) => { e.preventDefault(); if (isAddress(text.trim())) nav(`/coin/${text.trim()}`); }}>
          {icons.search}
          <input value={text} onChange={(e) => type(e.target.value)} placeholder="Search by name, ticker or address" aria-label="Search coins" />
        </form>
        <button className="bp-find" aria-label="Search coins" onClick={find}>{icons.search}</button>
        <Link to="/launch" className="btn primary bp-create">Create a coin</Link>
        <div className="bp-top-wallet">{walletButton}</div>
      </header>
      {DEMO && <div className="demo-bar">Preview · sample data · wallets and trading are off</div>}

      {children}

      <footer className="bp-foot">
        <div>
          <Link to="/how">Guide</Link>
          <a href="/how#fees">Fees</a>
          <a href="/how#risks">Risks</a>
          <a href="/how#contracts">Contracts</a>
          {LIVE && explorer.address(A.factory) && <a href={explorer.address(A.factory)} target="_blank" rel="noreferrer">Explorer</a>}
          {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer">X</a>}
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
        </div>
        <span>© {new Date().getFullYear()} {BRAND.name} · <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Charts by TradingView</a></span>
      </footer>

      <nav className="dock bp-tabs" aria-label="Main">
        {LINKS.filter((l) => l.tab).map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive ? "on" : "")}>{l.icon}<span>{l.short}</span></NavLink>
        ))}
      </nav>
      <ModuleSheet />
      <WalletPicker />
      <Toasts />
    </div>
  );
}
