import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAccount } from "wagmi";

import { Art } from "../components/Art";
import { Bull } from "../components/Bull";
import { ADDRESSES, BASE, BRAND, DEMO, DEPLOYED, env, isHidden } from "../lib/env";
import { short, usd } from "../lib/format";
import { useIsAdmin, useQuotes, useTokens } from "../lib/hooks";
import { STOCKS } from "../lib/stocks";
import { openWalletModal } from "../lib/wallet";

const I = {
  markets: <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M4 16V9M10 16V4M16 16v-5" /></svg>,
  launch: <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="10" cy="10" r="6.5" /><path d="M10 7.2v5.6M7.2 10h5.6" /></svg>,
  portfolio: <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5.5" width="14" height="10" rx="2.2" /><path d="M3 9h14M13.2 12.3h1" /></svg>,
  docs: <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5.5 3.5h6.2L15 6.8v9.7h-9.5z" /><path d="M11.5 3.5V7H15M8 10.5h4.5M8 13.2h4.5" /></svg>,
  admin: <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M4 6h7M14.5 6H16M4 10h1.5M9 10h7M4 14h7M14.5 14H16" /><circle cx="12.8" cy="6" r="1.6" /><circle cx="7.2" cy="10" r="1.6" /><circle cx="12.8" cy="14" r="1.6" /></svg>,
  search: <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="9" cy="9" r="5" /><path d="m13 13 3.2 3.2" /></svg>,
};

/** Find a coin from anywhere: name, ticker or address. "/" focuses it. */
function CoinSearch() {
  const { data: all } = useTokens();
  const nav = useNavigate();
  const ref = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return (all ?? []).filter((t) => !isHidden(t.address) && `${t.name} ${t.symbol} ${t.address}`.toLowerCase().includes(s)).slice(0, 6);
  }, [all, q]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") { e.preventDefault(); ref.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const go = (address: string) => { setQ(""); setOpen(false); ref.current?.blur(); nav(`/t/${address}`); };
  return (
    <div className="ix-search">
      {I.search}
      <input ref={ref} value={q} placeholder="Search coins" aria-label="Search coins" onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) go(hits[0].address); if (e.key === "Escape") { setQ(""); ref.current?.blur(); } }} />
      <kbd>/</kbd>
      {open && q.trim() && (
        <div className="ix-search-pop">
          {hits.length === 0 ? <div className="ix-search-none">No match</div> : hits.map((t) => (
            <button key={t.address} onMouseDown={(e) => { e.preventDefault(); go(t.address); }}>
              <Art src={t.metadata?.logo} name={t.name} className="ix-search-art" />
              <span><b>{t.name}</b><small>{t.symbol}</small></span>
              <em>{usd(t.marketCapUsd, { compact: true })}</em>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The second design's frame (Stonkyard, Inkreum): a rail on the left, a slim bar with search on top, a dock on phones. */
export function Shell({ children }: { children: ReactNode }) {
  const { address, isConnected } = useAccount();
  const admin = useIsAdmin();
  const { data: quotes } = useQuotes();
  const live = new Map((quotes ?? []).map((x) => [x.address.toLowerCase(), x.usd]));
  const stocks = STOCKS.slice(0, 8).map((s) => ({ ticker: s.ticker, name: s.name, usd: live.get(s.address) || s.usd }));
  const links: [string, string, ReactNode][] = [["/", "Markets", I.markets], ["/launch", "Launch", I.launch], ["/me", "Portfolio", I.portfolio], ["/docs", "Docs", I.docs]];
  if (admin) links.push(["/admin", "Admin", I.admin]);
  const logo = BASE ? <span className="ix-wm"><Bull />Stonkyard</span> : <>ink<em>reum</em></>;
  // A coin's page is for trading: the rail and the dock step aside, a back link takes their place.
  const { pathname } = useLocation();
  const trading = pathname.startsWith("/t/");
  const noDock = trading || pathname.startsWith("/launch");
  return (
    <div className={"ix" + (trading ? " ix-trading" : "") + (noDock ? " ix-nodock" : "")}>
      <aside className="ix-rail">
        <Link to="/" className="ix-logo">{logo}</Link>
        <nav className="ix-nav">
          {links.map(([to, label, icon]) => <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "on" : "")}>{icon}<span>{label}</span></NavLink>)}
        </nav>
        {stocks.length > 0 ? (
          <div className="ix-stocks">
            <div className="ix-label">Stocks</div>
            {stocks.map((s) => <div key={s.ticker} className="ix-stock" title={s.name}><b>{s.ticker}</b><span>{usd(s.usd)}</span></div>)}
          </div>
        ) : <div className="ix-stocks" />}
        <div className="ix-rail-foot">
          {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer">X</a>}
          {DEPLOYED && !DEMO && <a href={`${env.explorerUrl}/address/${ADDRESSES.factory}`} target="_blank" rel="noreferrer">Contract</a>}
          <span>{env.chainName}</span>
        </div>
      </aside>
      <div className="ix-main">
        <header className="ix-top">
          {trading && <Link to="/" className="ix-back" aria-label="Back to markets"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4.5 6.5 10l5.5 5.5" /></svg><span>Markets</span></Link>}
          <Link to="/" className="ix-logo ix-logo-m">{logo}</Link>
          <CoinSearch />
          <div className="ix-top-r">
            <Link to="/launch" className="btn acc ix-top-launch">Launch</Link>
            <button className="btn" onClick={() => openWalletModal()}>{isConnected && address ? short(address) : "Connect"}</button>
          </div>
        </header>
        <div className="ix-body">{children}</div>
        {DEMO && <div className="demo">Preview · sample data</div>}
      </div>
      <nav className="ix-dock">
        {links.slice(0, 4).map(([to, label, icon]) => <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => (isActive ? "on" : "")}>{icon}<span>{label}</span></NavLink>)}
      </nav>
    </div>
  );
}
