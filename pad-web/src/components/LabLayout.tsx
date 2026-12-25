import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { A, BRAND, DEMO, LIVE, chain, dep, explorer } from "../config";
import { isAddress, short, sameAddr } from "../lib/format";
import { connect, disconnect, useWallet } from "../lib/wallet";
import { IconTelegram, IconXLogo } from "./icons";
import { LabAdmin, LabArrowOut, LabBars, LabBoard, LabFlask, LabMark, LabSearch, LabUsers, LabWallet } from "./lab/icons";
import { ModuleSheet } from "./ModuleSheet";
import { Toasts, WalletPicker } from "./ui";

export { LabMark } from "./lab/icons";

const Wordmark = () => {
  const n = BRAND.name.toLowerCase();
  const cut = n.endsWith("lab") ? n.length - 3 : n.length;
  return <span className="lab-word">{n.slice(0, cut)}<b>{n.slice(cut)}</b></span>;
};

const LINKS: { to: string; label: string; end?: boolean; icon: ReactNode }[] = [
  { to: "/", label: "Board", end: true, icon: <LabBoard size={20} /> },
  { to: "/launch", label: "Launch", icon: <LabFlask size={20} /> },
  { to: "/stats", label: "Stats", icon: <LabBars size={20} /> },
  { to: "/portfolio", label: "Portfolio", icon: <LabUsers size={20} /> },
];

/** Launchlab's frame: one light bar with the links in a capsule, and floating tabs under a narrow screen. */
export function LabLayout({ children }: { children: ReactNode }) {
  const w = useWallet();
  const nav = useNavigate();
  const loc = useLocation();
  const isAdmin = sameAddr(w.address, dep.admin);
  const [text, setText] = useState("");
  const [finding, setFinding] = useState(false);
  // the box follows the address: leaving a search empties it
  useEffect(() => { if (loc.pathname !== "/") { setText(""); setFinding(false); } }, [loc.pathname]);
  // a slash anywhere outside a field jumps to the search box
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault(); setFinding(true); setTimeout(() => document.getElementById("find")?.focus(), 40);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  // typing searches the board as you go; a whole address opens that coin
  const type = (v: string) => { setText(v); nav(v ? `/?q=${encodeURIComponent(v)}` : "/", { replace: loc.pathname === "/" }); };
  const on = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");
  const network = DEMO ? "Ink" : chain.name;
  const walletButton = w.address ? (
    <button className="lab-wallet on" onClick={disconnect} title="Disconnect">
      <span className={w.chainId === chain.id ? "dot ok" : "dot"} /><span className="mono">{short(w.address)}</span>
    </button>
  ) : (
    <button className="lab-wallet" disabled={w.connecting} onClick={() => void connect()}><LabWallet size={17} />{w.connecting ? "Connecting…" : "Connect"}</button>
  );
  return (
    <div className="app lab">
      <header className="lab-top">
        <div className={`lab-top-in ${finding ? "finding" : ""}`}>
          <Link to="/" className="lab-brand" aria-label={BRAND.name}><LabMark size={34} /><Wordmark /></Link>
          <nav className="lab-nav" aria-label="Main">
            {LINKS.filter((l) => l.to === "/" || l.to === "/stats").map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={on}>{l.icon}{l.label}</NavLink>)}
            {isAdmin && <NavLink to="/admin" className={on}>Admin</NavLink>}
          </nav>
          <form className="lab-search" onSubmit={(e) => { e.preventDefault(); if (isAddress(text.trim())) nav(`/coin/${text.trim()}`); }}>
            <LabSearch size={17} />
            <input id="find" value={text} onChange={(e) => type(e.target.value)} onBlur={() => !text && setFinding(false)} placeholder="Search by name, ticker or address" aria-label="Search coins" />
            <kbd>/</kbd>
          </form>
          <button className="lab-find" aria-label="Search coins" onClick={() => { setFinding(true); setTimeout(() => document.getElementById("find")?.focus(), 40); }}><LabSearch size={19} /></button>
          <NavLink to="/launch" className={({ isActive }) => `lab-cta ${isActive ? "on" : ""}`}><LabFlask size={17} />Launch a coin</NavLink>
          <span className="lab-net" title={LIVE && !DEMO ? "Live" : "Sample data"}><i className={LIVE && !DEMO ? "ok" : ""} />{network}</span>
          <NavLink to="/portfolio" className={({ isActive }) => `lab-me ${isActive ? "on" : ""}`} aria-label="Portfolio" title="Portfolio"><LabUsers size={19} /></NavLink>
          {walletButton}
        </div>
      </header>
      {DEMO && <div className="demo-bar">Preview · sample data · wallets and trading are off</div>}

      {children}

      <footer className="lab-foot">
        <div className="lab-foot-in">
          <div className="lab-foot-brand">
            <Link to="/" className="lab-brand"><LabMark size={30} /><Wordmark /></Link>
            <p>Launch a coin on {network} in one step. It trades in its own Uniswap v4 pool from the same block.</p>
            <div className="lab-foot-soc">
              {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer" aria-label="X"><IconXLogo size={16} /></a>}
              {dep.explorerUrl && LIVE && <a href={explorer.address(A.factory)} target="_blank" rel="noreferrer" aria-label="Explorer"><LabArrowOut size={17} /></a>}
              <a href="https://t.me/" target="_blank" rel="noreferrer" aria-label="Telegram" hidden><IconTelegram size={16} /></a>
            </div>
          </div>
          <nav aria-label="Product">
            <b>Product</b>
            <Link to="/">Board</Link>
            <Link to="/launch">Launch a coin</Link>
            <Link to="/stats">Stats</Link>
            <Link to="/portfolio">Portfolio</Link>
            <Link to="/flywheel">Buyback and burn</Link>
          </nav>
          <nav aria-label="Learn">
            <b>Learn</b>
            <Link to="/how">Docs</Link>
            <a href="/how#fees">Fees</a>
            <a href="/how#fixed">What is fixed</a>
            <a href="/how#risks">Risks</a>
          </nav>
          <nav aria-label="Legal">
            <b>Legal</b>
            <Link to="/terms">Terms</Link>
            <Link to="/privacy">Privacy</Link>
            {isAdmin && <Link to="/admin"><LabAdmin size={15} />Admin</Link>}
          </nav>
        </div>
        <div className="lab-foot-end">
          <span>© {new Date().getFullYear()} {BRAND.name}</span>
          <span>Coins are volatile and can lose all of their value. <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Charts by TradingView</a></span>
        </div>
      </footer>

      <nav className="dock lab-tabs" aria-label="Main">
        {LINKS.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={on}>{l.icon}<span>{l.label}</span></NavLink>)}
      </nav>
      <ModuleSheet />
      <WalletPicker />
      <Toasts />
    </div>
  );
}
