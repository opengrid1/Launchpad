import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { A, BRAND, DEMO, LIVE, chain, dep, explorer } from "../config";
import { short, sameAddr } from "../lib/format";
import { connect, disconnect, useWallet } from "../lib/wallet";
import { Toasts, WalletPicker } from "./ui";

const LINKS = [
  { to: "/", label: "Explore", end: true },
  { to: "/launch", label: "Launch" },
  { to: "/portfolio", label: "Portfolio" },
  { to: "/how", label: "How it works" },
];

export function Layout({ children }: { children: ReactNode }) {
  const w = useWallet();
  const isAdmin = sameAddr(w.address, dep.admin);
  const links = isAdmin ? [...LINKS, { to: "/admin", label: "Admin" }] : LINKS;
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");
  return (
    <div className="app">
      <header className="top">
        <div className="top-in">
          <Link to="/" className="brand"><i>{BRAND.name.slice(0, 1)}</i>{BRAND.name}</Link>
          <nav className="nav">
            {links.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={cls}>{l.label}</NavLink>)}
          </nav>
          {w.address ? (
            <button className="btn sm" onClick={disconnect} title="Disconnect">
              <span style={{ width: 7, height: 7, borderRadius: 7, background: w.chainId === chain.id ? "var(--up)" : "var(--warn)" }} />
              <span className="mono">{short(w.address)}</span>
            </button>
          ) : (
            <button className="btn primary sm" disabled={w.connecting} onClick={() => void connect()}>{w.connecting ? "Connecting…" : "Connect"}</button>
          )}
        </div>
      </header>
      {DEMO && (
        <div className="demo-bar">Preview with sample data. Nothing here is live: wallets, trades and launches are switched off.</div>
      )}
      {children}
      <footer className="foot">
        <div className="foot-in">
          <span>
            {chain.name} · {LIVE ? "contracts live" : "launching soon"} · Liquidity is held by the launchpad contract. It is not locked: the platform admin can remove it.
          </span>
          <span className="row gap-l">
            <Link to="/how">How it works</Link>
            {LIVE && explorer.address(A.factory) && <a href={explorer.address(A.factory)} target="_blank" rel="noreferrer">Contract</a>}
            {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer">X</a>}
          </span>
        </div>
      </footer>
      <nav className="dock">
        {LINKS.map((l) => <NavLink key={l.to} to={l.to} end={l.end} className={cls}>{l.label.split(" ")[0]}</NavLink>)}
      </nav>
      <WalletPicker />
      <Toasts />
    </div>
  );
}
