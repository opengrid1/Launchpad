import { createPortal } from "react-dom";
import { OK } from "../lib/skin";
import { I18N, LANGS, lang, setLang } from "../lib/i18n";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { A, BRAND, chain, DEMO, dep, explorer, FLOOR, LIVE } from "../config";
import { isAddress, short, sameAddr } from "../lib/format";
import { connect, disconnect, useWallet, openAccount, SIGN_IN } from "../lib/wallet";
import { BOARD_TABS, TOKEN_TABS, setBoard, setToken, useBoard, useToken, type BoardTab, type TokenTab } from "../lib/labStore";
import { LabBoardTools } from "./lab/BoardTools";
import { LabFootMark } from "./lab/FootMark";
import { LabSearchPanel } from "./lab/SearchPanel";
import { IconXLogo } from "./icons";
import { CoinLogo } from "./ui";
import { LabAdmin, LabArrowOut, LabBars, LabClose, LabFlask, LabGrid, LabList, LabMark, LabMenu, LabRise, LabRocket, LabSearch, LabSliders, LabUsers, LabWallet } from "./lab/icons";
import { ModuleSheet } from "./ModuleSheet";
import { Toasts, WalletPicker } from "./ui";
import { PATHS } from "../lib/paths";

export { LabMark } from "./lab/icons";

/** The name in the bar, written as the name is: one word, one colour, a capital first. */
const Wordmark = () => <span className="lab-word">{BRAND.name}</span>;

/** The name as the footer draws it: one word to a line. */
// Launchlab is two words on two lines; Dokex is one word on one
const FOOT_NAME = OK ? [BRAND.name.toUpperCase()] : ["Launch", "lab"];
/** The language, in the bar: the one in use, and a short list to change it. */
function LangPick() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  // the list is drawn on the page itself, under the button: the bar clips what is inside it
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    setAt({ top: r.bottom + 10, right: Math.max(8, window.innerWidth - r.right) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!(e.target as Element | null)?.closest?.(".lab-langpick, .lab-langlist")) setOpen(false); };
    const moved = () => setOpen(false);
    window.addEventListener("resize", moved); window.addEventListener("scroll", moved, { passive: true });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); window.removeEventListener("resize", moved); window.removeEventListener("scroll", moved); };
  }, [open]);
  return (
    <div className="lab-langpick" data-no-i18n>
      <button ref={btn} type="button" className={`lab-langbtn ${open ? "on" : ""}`} aria-haspopup="listbox" aria-expanded={open} aria-label="Language / 语言" onClick={() => setOpen(!open)}>
        <Globe /><span>{lang === "zh" ? "中文" : "EN"}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && at && createPortal(
        <div className="lab-langlist" role="listbox" aria-label="Language / 语言" data-no-i18n style={{ top: at.top, right: at.right }}>
          {LANGS.map((l) => (
            <button key={l.value} type="button" role="option" aria-selected={l.value === lang} className={l.value === lang ? "on" : ""} onClick={() => { setOpen(false); setLang(l.value); }}>
              {l.label}
              {l.value === lang && <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.500 4.500 4.500L19 7.500" /></svg>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

/** A globe, beside the language a press changes the site to. */
const Globe = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.400 5.600 12 3z" />
  </svg>
);
const LINKS: { to: string; label: string; end?: boolean; icon: ReactNode }[] = [
  { to: PATHS.home, label: "Launches", end: true, icon: <LabRocket size={19} /> },
  { to: "/analytics", label: "Analytics", icon: <LabBars size={19} /> },
];
const MENU: { to: string; label: string; end?: boolean; icon: ReactNode }[] = [
  { to: PATHS.home, label: "Launches", end: true, icon: <LabRocket size={19} /> },
  { to: "/analytics", label: "Analytics", icon: <LabBars size={19} /> },
  { to: PATHS.launch, label: "Create a token", icon: <LabFlask size={19} /> },
  { to: PATHS.me, label: "Portfolio", icon: <LabWallet size={19} /> },
  { to: "/settings", label: "Settings", icon: <LabSliders size={19} /> },
];

/** Launchlab's frame: one light bar with the links in a capsule, and floating tabs under a narrow screen. */
export function LabLayout({ children }: { children: ReactNode }) {
  const w = useWallet();
  const nav = useNavigate();
  const loc = useLocation();
  // the floor backend has no admin console on the site
  const isAdmin = !FLOOR && sameAddr(w.address, dep.admin);
  const [text, setText] = useState("");
  const [finding, setFinding] = useState(false);
  // the search opens a panel under the bar; the arrow keys walk its list
  const [seeking, setSeeking] = useState(false);
  const [at, setAt] = useState(0);
  const picked = useRef<string | null>(null);
  const endSearch = () => { setSeeking(false); setFinding(false); setText(""); setAt(0); (document.getElementById("find") as HTMLInputElement | null)?.blur(); };
  const openToken = (a: string) => { endSearch(); nav(PATHS.coin(a)); };
  const seeAll = () => { const v = text.trim(); endSearch(); nav(v ? `/?q=${encodeURIComponent(v)}` : "/"); };
  const [menu, setMenu] = useState(false);
  const board = useBoard();
  // on the board, past its own sorting row, the bar shows that row in place of the links
  const pinned = board.pinned && loc.pathname === PATHS.home;
  // on a token's page, past its name, the bar shows the token in place of everything else
  const token = useToken();
  const tok = token && token.nameGone && loc.pathname.startsWith(PATHS.coinPrefix) ? token : null;
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const see = () => setScrolled(window.scrollY > 6);
    see();
    window.addEventListener("scroll", see, { passive: true });
    return () => window.removeEventListener("scroll", see);
  }, []);
  // A light on the lower edge of the bar. It rests under the current link, gathers under whichever link the
  // pointer is on, and when a link is pressed it spreads across the whole bar and fades, to gather again
  // under the link of the page that opens.
  const bar = useRef<HTMLDivElement>(null);
  const glow = useRef<HTMLElement>(null);
  const rest = useRef<HTMLElement | null>(null);
  const LIT = ".lab-pin button, .lab-nav a, .lab-cta";
  const light = (at: HTMLElement | null) => {
    const el = bar.current, g = glow.current;
    if (!el || !g) return;
    const b = el.getBoundingClientRect();
    if (!at || at.offsetParent === null) {
      // nothing to light: spread over the bar, and out
      g.style.setProperty("--gx", `${b.width / 2}px`); g.style.setProperty("--gw", `${b.width * 3}px`); g.style.setProperty("--go", "0");
      return;
    }
    const a = at.getBoundingClientRect();
    g.style.setProperty("--gx", `${a.left - b.left + a.width / 2}px`); g.style.setProperty("--gw", `${Math.max(36, a.width * 0.8)}px`); g.style.setProperty("--go", "1");
  };
  // over the lead of the launches page the bar stands on a dark block, and shows no light until it is touched
  const dim = loc.pathname === PATHS.home && !scrolled && !loc.search;
  useLayoutEffect(() => {
    const place = () => {
      rest.current = dim ? null : bar.current?.querySelector<HTMLElement>(".lab-pin button.on, .lab-nav a.on, .lab-cta.on") ?? null;
      light(rest.current);
    };
    place();
    const late = setTimeout(place, 480); // once the links have finished arriving
    window.addEventListener("resize", place);
    void document.fonts?.ready.then(place);
    return () => { clearTimeout(late); window.removeEventListener("resize", place); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.pathname, pinned, board.tab, finding, isAdmin, dim, tok?.tabsGone, tok?.tab, !!tok]);
  const lit = (e: { target: EventTarget | null }) => (e.target as HTMLElement | null)?.closest?.<HTMLElement>(LIT) ?? null;
  const barLight = {
    onPointerOver: (e: React.PointerEvent) => { if (e.pointerType === "mouse") { const at = lit(e); if (at) light(at); } },
    onPointerOut: (e: React.PointerEvent) => { if (e.pointerType === "mouse" && lit(e) && !lit({ target: e.relatedTarget })) light(rest.current); },
    onPointerDown: (e: React.PointerEvent) => { if (lit(e)) light(null); },
    onPointerUp: (e: React.PointerEvent) => { const at = lit(e); if (at) window.setTimeout(() => light(rest.current), 420); },
  };
  const sortBy = (t: BoardTab) => {
    setBoard({ tab: t });
    // back to the first row of coins, with the sorting row still tucked under the bar
    const row = document.querySelector(".lab-list-tools");
    if (row) window.scrollTo({ top: row.getBoundingClientRect().bottom + window.scrollY - 60, behavior: "smooth" });
  };
  const tokenTab = (t: TokenTab) => {
    setToken({ tab: t });
    // back to the top of the list, with the page's own tabs still tucked under the bar
    const row = document.querySelector(".lt-tabs");
    if (row) window.scrollTo({ top: row.getBoundingClientRect().bottom + window.scrollY - 62, behavior: "smooth" });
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
  useEffect(() => { setText(""); setFinding(false); setSeeking(false); }, [loc.pathname, loc.search]);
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
  // typing narrows the panel's list; Enter opens the token the list is on
  const type = (v: string) => { setText(v); setAt(0); setSeeking(true); };
  const searchKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSeeking(true); setAt((i) => i + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
    else if (e.key === "Escape") { e.preventDefault(); if (text) { setText(""); setAt(0); } else endSearch(); }
  };
  const on = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");
  const network = DEMO && !OK ? "Ink" : chain.name;
  // signed in: who it is, opening their account; otherwise the way in
  const who = w.address ?? w.signed;
  const walletButton = who ? (
    <button className="lab-wallet on" onClick={() => (SIGN_IN ? void openAccount() : disconnect())} title={SIGN_IN ? "Account" : "Disconnect"}>
      <span className={DEMO || w.chainId === chain.id ? "dot ok" : "dot"} /><span className={w.label ? "lab-who" : "mono"}>{w.label ?? short(who)}</span>
    </button>
  ) : (
    <button className="lab-wallet" disabled={w.connecting} onClick={() => void connect()}>{w.connecting ? (SIGN_IN ? "Opening…" : "Connecting…") : SIGN_IN ? "Sign in" : "Connect"}</button>
  );

  return (
    <div className="app lab">
      <header className="lab-top">
        <div ref={bar} className={`lab-top-in ${finding ? "finding" : ""} ${pinned || tok ? "pinned" : ""} ${tok ? "token" : ""} ${scrolled ? "scrolled" : ""}`} {...barLight}>
          <i className="lab-glow" ref={glow} aria-hidden />
          <Link to={PATHS.home} className="lab-brand" aria-label={BRAND.name}><LabMark size={34} /><Wordmark /></Link>
          {tok ? (
            <>
              <button type="button" className="lab-tok" key="tok" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} aria-label={`${tok.name}: back to the top`}>
                <CoinLogo address={tok.address} uri={tok.uri} symbol={tok.symbol} size={24} /><b>{tok.name}</b>
              </button>
              {tok.tabsGone && (
                <div className="lab-pin" key="tabs" role="tablist" aria-label="Sections">
                  {TOKEN_TABS.map((t) => <button key={t.key} role="tab" aria-selected={tok.tab === t.key} className={tok.tab === t.key ? "on" : ""} onClick={() => tokenTab(t.key)}>{t.label}</button>)}
                </div>
              )}
              <span className="lab-tok-cap" key="cap" aria-hidden={!tok.capGone}>
                {tok.capGone && <><b>{tok.cap}</b>{tok.change != null && Math.abs(tok.change) >= 0.00005 && <i className={tok.change > 0 ? "up" : "down"}><LabRise size={11} /></i>}</>}
              </span>
            </>
          ) : pinned ? (
            <div className="lab-pin" key="pin" role="tablist" aria-label="Sort the board">
              {BOARD_TABS.map((t) => <button key={t.key} role="tab" aria-selected={board.tab === t.key} className={board.tab === t.key ? "on" : ""} onClick={() => sortBy(t.key)}>{t.label}</button>)}
            </div>
          ) : (
            <nav className="lab-nav" key="nav" aria-label="Main">
              {LINKS.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive || (l.to === PATHS.home && loc.pathname.startsWith(PATHS.coinPrefix)) ? "on" : "")}>{l.icon}{l.label}</NavLink>)}
              {isAdmin && <NavLink to="/admin" className={on}>Admin</NavLink>}
            </nav>
          )}
          {pinned && (
            <div className="lab-pin-view" key="view"><LabBoardTools compact /></div>
          )}
          <form className={`lab-search ${seeking ? "open" : ""}`} role="search" onSubmit={(e) => { e.preventDefault(); if (picked.current) openToken(picked.current); else if (isAddress(text.trim())) openToken(text.trim()); }}>
            <LabSearch size={17} />
            <input id="find" value={text} onChange={(e) => type(e.target.value)} onFocus={() => setSeeking(true)} onBlur={() => { setSeeking(false); if (!text) setFinding(false); }} onKeyDown={searchKey} placeholder="Search tokens" aria-label="Search tokens" autoComplete="off" spellCheck={false} role="combobox" aria-expanded={seeking} aria-controls="find-panel" />
            {text ? <button type="button" className="lab-search-x" aria-label="Clear" onMouseDown={(e) => e.preventDefault()} onClick={() => { setText(""); setAt(0); }}><LabClose size={15} /></button> : <kbd>/</kbd>}
          </form>
          <button className="lab-find" aria-label="Search tokens" onClick={() => { setFinding(true); setTimeout(() => document.getElementById("find")?.focus(), 40); }}><LabSearch size={19} /></button>
          <NavLink to={PATHS.launch} className={({ isActive }) => `lab-cta ${isActive ? "on" : ""}`}>Create a token</NavLink>
          <span className="lab-net" title={LIVE && !DEMO ? "Live" : "Sample data"}><i className={LIVE && !DEMO ? "ok" : ""} />{network}</span>
          {I18N && <LangPick />}
          <NavLink to={PATHS.me} className={({ isActive }) => `lab-me ${isActive ? "on" : ""}`} aria-label="Portfolio" title="Portfolio"><LabWallet size={19} /></NavLink>
          {walletButton}
          <button className={`lab-burger ${menu ? "on" : ""}`} aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <LabClose size={20} /> : <LabMenu size={20} />}</button>
        </div>
        {seeking && (
          <>
            <div className="lab-sp-back" aria-hidden />
            <div id="find-panel"><LabSearchPanel text={text} at={at} setAt={setAt} picked={picked} onOpen={openToken} onAll={seeAll} /></div>
          </>
        )}
        {menu && (
          <>
            <div className="lab-menu-back" onClick={() => setMenu(false)} />
            <nav className="lab-menu" aria-label="Menu">
              {MENU.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={on}>{l.icon}{l.label}</NavLink>)}
              {isAdmin && <NavLink to="/admin" className={on}><LabAdmin size={20} />Admin</NavLink>}
              {/* on a very narrow phone the bar has no room for the language button: it is a row of the menu there */}
              {I18N && <a href="" data-no-i18n className="lab-lang" onClick={(e) => { e.preventDefault(); setLang(lang === "zh" ? "en" : "zh"); }}><Globe />{lang === "zh" ? "English" : "中文"}</a>}
            </nav>
          </>
        )}
      </header>
      {DEMO && <div className="demo-bar">{SIGN_IN ? "Preview · sample data · trading is off" : "Preview · sample data · wallets and trading are off"}</div>}

      {children}

      <footer className="lab-foot">
        <div className="lab-foot-stage">
          <LabFootMark lines={FOOT_NAME} />
          <div className="lab-foot-col">
            <div className="lab-foot-top">
              <nav aria-label="Footer">
                <Link to="/docs">Docs</Link>
                <Link to="/analytics">Analytics</Link>
                <Link to={PATHS.me}>Portfolio</Link>
                {!FLOOR && <Link to="/flywheel">Buyback and burn</Link>}
                {dep.explorerUrl && LIVE && <a href={explorer.address(A.factory)} target="_blank" rel="noreferrer">Explorer<LabArrowOut size={12} /></a>}
                <Link to="/settings">Settings</Link>
                {isAdmin && <Link to="/admin">Admin</Link>}
              </nav>
              <div className="lab-foot-soc">
                {I18N && <a href="" data-no-i18n className="lab-foot-lang" onClick={(e) => { e.preventDefault(); setLang(lang === "zh" ? "en" : "zh"); }}><Globe />{lang === "zh" ? "English" : "中文"}</a>}
                {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer" aria-label={`${BRAND.name} on X`}><IconXLogo size={18} /></a>}
              </div>
            </div>
            <nav aria-label="Legal" className="lab-foot-legal">
              <Link to="/terms">Terms</Link>
              <Link to="/privacy">Privacy</Link>
              <Link to="/docs/fees">Fees</Link>
              <Link to="/docs/risks">Risks</Link>
            </nav>
            <p>
              © {new Date().getFullYear()} {BRAND.name}. {BRAND.name} is a noncustodial software interface for launching and trading tokens on {network}. It does not hold your tokens or your keys, and it cannot run or reverse a transaction for you.
              Tokens are made by their creators, not by {BRAND.name}. They are highly volatile, can lose all of their value, and may have no liquidity. Listing or ranking a token is not an endorsement.
              Nothing on this site is financial, legal or tax advice. <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Charts by TradingView</a>.
            </p>
          </div>
        </div>
      </footer>

      <ModuleSheet />
      <WalletPicker />
      <Toasts />
    </div>
  );
}
