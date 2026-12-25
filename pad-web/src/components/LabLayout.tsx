import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { A, BRAND, DEMO, FEES, LIVE, chain, dep, explorer } from "../config";
import { isAddress, short, sameAddr } from "../lib/format";
import { connect, disconnect, useWallet } from "../lib/wallet";
import { ModuleSheet } from "./ModuleSheet";
import { Toasts, WalletPicker } from "./ui";

// Line icons on a 20 grid, drawn for this shell.
const I = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);
const icons = {
  board: <I><rect x="3" y="3.500" width="14" height="13" rx="2.500" /><path d="M3 8h14M8 8v8.500" /></I>,
  launch: <I><path d="M8 3h4M8.700 3v4.600L4.600 15a1.300 1.300 0 0 0 1.100 2h8.600a1.300 1.300 0 0 0 1.100-2l-4.100-7.400V3" /><path d="M6.700 12.500h6.600" /></I>,
  burn: <I><path d="M10 2.500c.4 2.700 4 4.200 4 8.300a4 4 0 0 1-8 0c0-1.500.6-2.600 1.400-3.400.3 1 .8 1.700 1.500 2C8.800 7.300 9.800 5.300 10 2.500Z" /></I>,
  wallet: <I><rect x="2.500" y="5" width="15" height="11" rx="2.500" /><path d="M13 10.500h1.500M5 5V4.300a1.800 1.800 0 0 1 1.800-1.800h7.700" /></I>,
  guide: <I><path d="M4 3.500h9a3 3 0 0 1 3 3v10H7a3 3 0 0 1-3-3v-10Z" /><path d="M7.500 7.500h5M7.500 10.500h3.500" /></I>,
  admin: <I><path d="M10 2.500 4 5v4.500c0 3.700 2.500 6.600 6 8 3.500-1.400 6-4.300 6-8V5l-6-2.500Z" /><path d="m7.500 10 1.800 1.800 3.200-3.300" /></I>,
  search: <I><circle cx="9" cy="9" r="5.300" /><path d="m13 13 4 4" /></I>,
};

/** The Launchlab mark: a flask on a violet tile, with one bubble on its way up. */
export function LabMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="lab-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="16" fill="var(--accent)" />
      <path d="M26 14h12M28 14v13L16.500 46.500A3.600 3.600 0 0 0 19.600 52h24.800a3.600 3.600 0 0 0 3.100-5.500L36 27V14" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22.500 40h19l4 7H18.500l4-7Z" fill="#fff" />
      <circle cx="33" cy="33" r="2.400" fill="#fff" />
    </svg>
  );
}

const Wordmark = () => {
  const n = BRAND.name.toLowerCase();
  const cut = n.endsWith("lab") ? n.length - 3 : n.length;
  return <span className="lab-word">{n.slice(0, cut)}<b>{n.slice(cut)}</b></span>;
};

const LINKS: { to: string; label: string; end?: boolean; icon: ReactNode }[] = [
  { to: "/", label: "Board", end: true, icon: icons.board },
  { to: "/launch", label: "Launch", icon: icons.launch },
  { to: "/flywheel", label: "Burn", icon: icons.burn },
  { to: "/portfolio", label: "Portfolio", icon: icons.wallet },
  { to: "/how", label: "Guide", icon: icons.guide },
];

/** Launchlab's frame: one light bar with the links in a capsule, a lead on the board, tabs under a narrow screen. */
export function LabLayout({ children }: { children: ReactNode }) {
  const w = useWallet();
  const nav = useNavigate();
  const loc = useLocation();
  const isAdmin = sameAddr(w.address, dep.admin);
  const [text, setText] = useState("");
  const home = loc.pathname === "/" && !loc.search;
  // typing searches the board as you go; a whole address opens that coin
  const type = (v: string) => { setText(v); nav(`/?q=${encodeURIComponent(v)}`, { replace: loc.pathname === "/" }); };
  const walletButton = w.address ? (
    <button className="lab-wallet on" onClick={disconnect} title="Disconnect">
      <span className={w.chainId === chain.id ? "dot ok" : "dot"} /><span className="mono">{short(w.address)}</span>
    </button>
  ) : (
    <button className="lab-wallet" disabled={w.connecting} onClick={() => void connect()}>{w.connecting ? "Connecting…" : "Connect"}</button>
  );
  return (
    <div className="app lab">
      <header className="lab-top">
        <div className="lab-top-in">
          <Link to="/" className="lab-brand" aria-label={BRAND.name}><LabMark size={34} /><Wordmark /></Link>
          <nav className="lab-nav" aria-label="Main">
            {LINKS.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive ? "on" : "")}>{l.label}</NavLink>)}
            {isAdmin && <NavLink to="/admin" className={({ isActive }) => (isActive ? "on" : "")}>Admin</NavLink>}
          </nav>
          <form className="lab-search" onSubmit={(e) => { e.preventDefault(); if (isAddress(text.trim())) nav(`/coin/${text.trim()}`); }}>
            {icons.search}
            <input value={text} onChange={(e) => type(e.target.value)} placeholder="Name, ticker or address" aria-label="Search coins" />
          </form>
          {walletButton}
        </div>
      </header>
      {DEMO && <div className="demo-bar">Preview · sample data · wallets and trading are off</div>}

      {home && (
        <section className="lab-lead">
          <div className="lab-lead-in">
            <div>
              <p className="lab-tag">{DEMO ? "Ink" : chain.name} · Uniswap v4</p>
              <h1>Launch a coin<br />in <em>one step</em>.</h1>
              <p className="lab-lead-sub">Name it, sign once, and it trades in its own pool from the same block. No curve to sell out, nothing to graduate.</p>
              <div className="lab-lead-cta">
                <Link to="/launch" className="btn primary">Launch a coin</Link>
                <Link to="/how" className="btn">How it works</Link>
              </div>
            </div>
            <ol className="lab-steps">
              <li><b>01</b><div><strong>Name it</strong><span>Name, ticker, picture and links. That is the whole form.</span></div></li>
              <li><b>02</b><div><strong>Sign once</strong><span>One transaction makes the coin and its pool, with the whole supply in it.</span></div></li>
              <li><b>03</b><div><strong>Earn on every trade</strong><span>Each trade pays {FEES.baseBps / 100}%. The creator keeps {FEES.creatorPct}% of it.</span></div></li>
            </ol>
          </div>
        </section>
      )}

      {children}

      <footer className="lab-foot">
        <div className="lab-foot-in">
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
        </div>
      </footer>

      <nav className="dock lab-tabs" aria-label="Main">
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive ? "on" : "")}>{l.icon}<span>{l.label}</span></NavLink>
        ))}
      </nav>
      <ModuleSheet />
      <WalletPicker />
      <Toasts />
    </div>
  );
}
