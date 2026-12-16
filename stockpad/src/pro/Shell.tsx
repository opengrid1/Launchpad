import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAccount } from "wagmi";
import { BookOpen, Briefcase, ChartBar, ChartLineUp, Compass, Cube, MagnifyingGlass, RocketLaunch, SlidersHorizontal, Wallet, X, XLogo } from "@phosphor-icons/react";

import { ADDRESSES, BRAND, DEMO, DEPLOYED, env, isHidden } from "../lib/env";
import { short, usd } from "../lib/format";
import { useIsAdmin, useTokens } from "../lib/hooks";
import { openWalletModal } from "../lib/wallet";
import { Cover } from "./Cover";
import "./pro.css";

/** Inkreum's mark: a drop of ink. */
export const Mark = () => (
  <svg viewBox="0 0 32 32" className="k-mark" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--acc)" /><path d="M16 6.5c3.6 4.3 6.2 7.7 6.2 11a6.2 6.2 0 0 1-12.4 0c0-3.300 2.600-6.7 6.2-11Z" fill="#fff" /><circle cx="13.7" cy="18.3" r="1.5" fill="var(--acc)" /></svg>
);

/** Find a coin from anywhere: name, ticker or address. "/" focuses it. */
function Search({ onClose }: { onClose?: () => void }) {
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
  const go = (address: string) => { setQ(""); setOpen(false); ref.current?.blur(); onClose?.(); nav(`/t/${address}`); };
  useEffect(() => { if (onClose) ref.current?.focus(); }, [onClose]);
  return (
    <div className="k-search">
      <MagnifyingGlass weight="bold" />
      <input ref={ref} value={q} placeholder="Search coins" aria-label="Search coins" onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) go(hits[0].address); if (e.key === "Escape") { setQ(""); ref.current?.blur(); } }} />
      <kbd>/</kbd>
      {onClose && <button type="button" className="k-search-x" aria-label="Close search" onMouseDown={(e) => { e.preventDefault(); setQ(""); onClose(); }}><X weight="bold" /></button>}
      {open && q.trim() && (
        <div className="k-search-pop">
          {hits.length === 0 ? <div className="k-search-none">No coin matches</div> : hits.map((t) => (
            <button key={t.address} onMouseDown={(e) => { e.preventDefault(); go(t.address); }}>
              <Cover src={t.metadata?.logo} name={t.name} symbol={t.symbol} />
              <span><b>{t.name}</b><small>${t.symbol}</small></span>
              <em>{usd(t.marketCapUsd, { compact: true })}</em>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Inkreum's frame: a top bar with the sections and search, a dock on phones, a footer. */
export function Shell({ children }: { children: ReactNode }) {
  const { address, isConnected } = useAccount();
  const admin = useIsAdmin();
  const links = [
    { to: "/", label: "Explore", Icon: Compass },
    { to: "/mechanics", label: "Mechanics", Icon: Cube },
    { to: "/stocks", label: "Stocks", Icon: ChartLineUp },
    { to: "/stats", label: "Stats", Icon: ChartBar },
    { to: "/docs", label: "Docs", Icon: BookOpen },
  ];
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");
  const [finding, setFinding] = useState(false);
  return (
    <div className="k">
      <header className={"k-top" + (finding ? " finding" : "")}>
        <Link to="/" className="k-logo"><Mark /><span>{BRAND.name.toLowerCase()}</span></Link>
        <nav className="k-links">
          {links.map(({ to, label }) => <NavLink key={to} to={to} end={to === "/"} className={cls}>{label}</NavLink>)}
          {isConnected && <NavLink to="/me" className={cls}>Portfolio</NavLink>}
          {admin && <NavLink to="/admin" className={cls}>Admin</NavLink>}
        </nav>
        <div className="k-top-r">
          {finding ? <Search onClose={() => setFinding(false)} /> : <Search />}
          <button type="button" className="k-icon k-find" aria-label="Search coins" onClick={() => setFinding(true)}><MagnifyingGlass weight="bold" /></button>
          <Link to="/launch" className="k-btn p k-top-launch"><RocketLaunch weight="fill" />Launch</Link>
          <button className={"k-btn k-wallet" + (isConnected ? " on" : "")} onClick={() => openWalletModal()}>{isConnected && address ? <><i />{short(address)}</> : "Connect"}</button>
        </div>
      </header>
      <div className="k-body">{children}</div>
      <footer className="k-foot">
        <span>{BRAND.name} · {env.chainName}</span>
        <nav>
          <Link to="/docs">Docs</Link>
          <Link to="/mechanics">Mechanics</Link>
          {DEPLOYED && !DEMO && <a href={`${env.explorerUrl}/address/${ADDRESSES.factory}`} target="_blank" rel="noreferrer">Contract</a>}
          {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer" aria-label="X"><XLogo weight="fill" /></a>}
        </nav>
        {DEMO && <em>Preview with sample coins</em>}
      </footer>
      <nav className="k-dock">
        {[links[0], links[1], { to: "/launch", label: "Launch", Icon: RocketLaunch }, links[3], { to: "/me", label: "Portfolio", Icon: Briefcase }].map(({ to, label, Icon }) => <NavLink key={to} to={to} end={to === "/"} className={cls}><Icon weight="fill" /><span>{label}</span></NavLink>)}
      </nav>
    </div>
  );
}
