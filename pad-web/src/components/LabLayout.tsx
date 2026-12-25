import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { A, BRAND, DEMO, LIVE, chain, dep, explorer } from "../config";
import { isAddress, short, sameAddr } from "../lib/format";
import { connect, disconnect, useWallet } from "../lib/wallet";
import { BOARD_TABS, setBoard, useBoard, type BoardTab } from "../lib/labStore";
import { IconTelegram, IconXLogo } from "./icons";
import { LabAdmin, LabArrowOut, LabBars, LabBoard, LabBook, LabClose, LabFlame, LabFlask, LabGrid, LabList, LabMark, LabMenu, LabSearch, LabUsers, LabWallet } from "./lab/icons";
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
  { to: "/stats", label: "Stats", icon: <LabBars size={20} /> },
];
/** Everything the menu of a narrow screen lists: the two places of the bar, then the rest. */
const MENU: { to: string; label: string; note: string; end?: boolean; icon: ReactNode }[] = [
  { to: "/", label: "Board", note: "Every coin", end: true, icon: <LabBoard size={20} /> },
  { to: "/stats", label: "Stats", note: "The last 24 hours", icon: <LabBars size={20} /> },
  { to: "/portfolio", label: "Portfolio", note: "What you hold and what you earned", icon: <LabUsers size={20} /> },
  { to: "/flywheel", label: "Buyback and burn", note: "Where the platform fee goes", icon: <LabFlame size={20} /> },
  { to: "/how", label: "Docs", note: "How a launch works", icon: <LabBook size={20} /> },
];

/** Launchlab's frame: one light bar with the links in a capsule, and floating tabs under a narrow screen. */
export function LabLayout({ children }: { children: ReactNode }) {
  const w = useWallet();
  const nav = useNavigate();
  const loc = useLocation();
  const isAdmin = sameAddr(w.address, dep.admin);
  const [text, setText] = useState("");
  const [finding, setFinding] = useState(false);
  const [menu, setMenu] = useState(false);
  const board = useBoard();
  // on the board, past its own sorting row, the bar shows that row in place of the links
  const pinned = board.pinned && loc.pathname === "/";
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const see = () => setScrolled(window.scrollY > 6);
    see();
    window.addEventListener("scroll", see, { passive: true });
    return () => window.removeEventListener("scroll", see);
  }, []);
  // a light on the lower edge of the bar sits under the current link, and slides to the next one
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const el = bar.current; if (!el) return;
      const at = el.querySelector<HTMLElement>(".lab-pin button.on, .lab-nav a.on, .lab-cta.on");
      const shown = at && at.offsetParent !== null;
      el.style.setProperty("--go", shown ? "1" : "0");
      if (shown) { const a = at.getBoundingClientRect(), b = el.getBoundingClientRect(); el.style.setProperty("--gx", `${a.left - b.left - 14}px`); el.style.setProperty("--gw", `${a.width + 28}px`); }
    };
    place();
    const late = setTimeout(place, 480); // once the links have finished arriving
    window.addEventListener("resize", place);
    void document.fonts?.ready.then(place);
    return () => { clearTimeout(late); window.removeEventListener("resize", place); };
  }, [loc.pathname, pinned, board.tab, finding, isAdmin]);
  const sortBy = (t: BoardTab) => {
    setBoard({ tab: t });
    // back to the first row of coins, with the sorting row still tucked under the bar
    const row = document.querySelector(".lab-list-tools");
    if (row) window.scrollTo({ top: row.getBoundingClientRect().bottom + window.scrollY - 60, behavior: "smooth" });
  };
  // the menu closes when a page is chosen, and on Escape
  useEffect(() => { setMenu(false); }, [loc.pathname, loc.search]);
  useEffect(() => {
    if (!menu) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [menu]);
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
        <div ref={bar} className={`lab-top-in ${finding ? "finding" : ""} ${pinned ? "pinned" : ""} ${scrolled ? "scrolled" : ""}`}>
          <i className="lab-glow" aria-hidden />
          <Link to="/" className="lab-brand" aria-label={BRAND.name}><LabMark size={34} /><Wordmark /></Link>
          {pinned ? (
            <div className="lab-pin" key="pin" role="tablist" aria-label="Sort the board">
              {BOARD_TABS.map((t) => <button key={t.key} role="tab" aria-selected={board.tab === t.key} className={board.tab === t.key ? "on" : ""} onClick={() => sortBy(t.key)}>{t.label}</button>)}
            </div>
          ) : (
            <nav className="lab-nav" key="nav" aria-label="Main">
              {LINKS.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={on}>{l.icon}{l.label}</NavLink>)}
              {isAdmin && <NavLink to="/admin" className={on}>Admin</NavLink>}
            </nav>
          )}
          {pinned && (
            <div className="lab-pin-view" key="view">
              <button className={board.view === "grid" ? "on" : ""} onClick={() => setBoard({ view: "grid" })} aria-label="Cards"><LabGrid size={17} /></button>
              <button className={board.view === "list" ? "on" : ""} onClick={() => setBoard({ view: "list" })} aria-label="Table"><LabList size={17} /></button>
            </div>
          )}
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
          <button className={`lab-burger ${menu ? "on" : ""}`} aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <LabClose size={20} /> : <LabMenu size={20} />}</button>
        </div>
        {menu && (
          <>
            <div className="lab-menu-back" onClick={() => setMenu(false)} />
            <nav className="lab-menu" aria-label="Menu">
              {MENU.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={on}><span>{l.icon}</span><div><b>{l.label}</b><small>{l.note}</small></div></NavLink>)}
              {isAdmin && <NavLink to="/admin" className={on}><span><LabAdmin size={20} /></span><div><b>Admin</b><small>Platform settings</small></div></NavLink>}
              <Link to="/launch" className="btn primary lg"><LabFlask size={19} />Launch a coin</Link>
            </nav>
          </>
        )}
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

      <ModuleSheet />
      <WalletPicker />
      <Toasts />
    </div>
  );
}
