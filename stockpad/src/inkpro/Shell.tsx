import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAccount } from "wagmi";
import { BookOpen, Briefcase, ChartBar, ChartLineUp, Compass, Cube, GearSix, RocketLaunch, Wallet, XLogo } from "@phosphor-icons/react";

import { publicClient } from "../lib/client";
import { ADDRESSES, BRAND, DEMO, DEPLOYED, env } from "../lib/env";
import { short } from "../lib/format";
import { useIsAdmin } from "../lib/hooks";
import { STOCKS } from "../lib/stocks";
import { openWalletModal } from "../lib/wallet";
import "../pro/pro.css";
import "./ink.css";

/** Latest block, refreshed every few seconds, for the status bar. */
function useBlock() {
  const [b, setB] = useState<bigint | null>(null);
  useEffect(() => {
    let on = true;
    const tick = () => publicClient.getBlockNumber().then((n) => on && setB(n)).catch(() => undefined);
    tick();
    const id = setInterval(tick, 6_000);
    return () => { on = false; clearInterval(id); };
  }, []);
  return b;
}

function useClock() {
  const [t, setT] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setT(new Date()), 15_000); return () => clearInterval(id); }, []);
  return t;
}

/** Inkreum's frame: a command bar, a side rail, the page, and a live status bar. */
export function InkShell({ children }: { children: ReactNode }) {
  const { address, isConnected } = useAccount();
  const admin = useIsAdmin();
  const nav = useNavigate();
  const block = useBlock();
  const now = useClock();
  const [q, setQ] = useState("");
  const links = [
    { to: "/", label: "Screener", Icon: Compass },
    { to: "/launch", label: "Launch", Icon: RocketLaunch },
    { to: "/mechanics", label: "Fees", Icon: Cube },
    ...(STOCKS.length > 0 ? [{ to: "/stocks", label: "Stocks", Icon: ChartLineUp }] : []),
    { to: "/stats", label: "Stats", Icon: ChartBar },
    { to: "/docs", label: "Docs", Icon: BookOpen },
    ...(isConnected ? [{ to: "/portfolio", label: "Portfolio", Icon: Briefcase }] : []),
    ...(admin ? [{ to: "/admin", label: "Admin", Icon: GearSix }] : []),
  ];
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const s = q.trim();
    if (/^0x[0-9a-fA-F]{40}$/.test(s)) nav(`/t/${s}`);
    else nav(s ? `/?q=${encodeURIComponent(s)}` : "/");
  };
  return (
    <div className="ir">
      <aside className="ir-rail">
        <Link to="/" className="ir-brand" aria-label={BRAND.name}>
          <img src="/icon.svg" alt="" />
          <span>ink<em>reum</em></span>
        </Link>
        <nav className="ir-nav">
          {links.map(({ to, label, Icon }) => <NavLink key={to} to={to} end={to === "/"} className={cls}><Icon weight="duotone" /><span>{label}</span></NavLink>)}
        </nav>
        <Link to="/launch" className="ir-promo">
          <span>creator fee</span>
          <b>80%</b>
          <em>of every trade on your coin, claim any time</em>
        </Link>
        <div className="ir-rail-foot">
          {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer"><XLogo weight="fill" />Follow</a>}
          {DEPLOYED && !DEMO && <a href={`${env.explorerUrl}/address/${ADDRESSES.factory}`} target="_blank" rel="noreferrer">Contract ↗</a>}
        </div>
      </aside>

      <div className="ir-main">
        <header className="ir-cmd">
          <form onSubmit={go} className="ir-find">
            <span>›</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="find a coin, ticker or address" aria-label="Find a coin" />
            <kbd>enter</kbd>
          </form>
          <div className="ir-cmd-r">
            <Link to="/launch" className="ir-btn p"><RocketLaunch weight="fill" />Launch a coin</Link>
            <button className={"ir-btn" + (isConnected ? " on" : "")} onClick={() => openWalletModal()}><Wallet weight="duotone" />{isConnected && address ? short(address) : "Connect"}</button>
          </div>
        </header>
        <div className="ir-page">{children}</div>
        <footer className="ir-status">
          <span><i className={block ? "live" : ""} />{env.chainName} · {env.chainId}</span>
          <span>block {block ? block.toLocaleString("en-US") : "…"}</span>
          <span>{DEPLOYED ? (DEMO ? "preview" : "contracts live") : "launching soon"}</span>
          <span className="ir-status-r">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        </footer>
      </div>

      <nav className="ir-dock">
        {links.filter((l) => ["/", "/launch", "/mechanics", "/stats", "/docs"].includes(l.to)).map(({ to, label, Icon }) => <NavLink key={to} to={to} end={to === "/"} className={cls}><Icon weight="duotone" /><span>{label}</span></NavLink>)}
      </nav>
    </div>
  );
}
