import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { BRAND, CHAIN } from "../brand";

/** The mark: a line that dips and is met from below. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="var(--ink)" />
      <path d="M10 24h13l9 19 9-19h13" fill="none" stroke="var(--paper)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="43" r="4.5" fill="var(--catch)" />
    </svg>
  );
}

const NAV = [
  { to: "/", label: "Coins", end: true, d: "M4 6h16M4 12h16M4 18h10" },
  { to: "/launch", label: "Launch", end: false, d: "M12 5v14M5 12h14" },
  { to: "/how", label: "How it works", end: false, d: "M12 17v.01M9.5 9a2.5 2.5 0 1 1 3.9 2.1c-.9.6-1.4 1.2-1.4 2.4" },
];

export function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="notice" role="note"><b>Preview.</b> Nothing here is deployed. Every coin, trade and number on this site is simulated.</div>
      <header className="top">
        <Link to="/" className="brand"><Mark /><span>{BRAND}</span></Link>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end}>{n.label}</NavLink>)}
        </nav>
        <span className="chain"><i />on {CHAIN}</span>
      </header>
      <main>{children}</main>
      <footer className="foot">
        <span>{BRAND} is a working title. No contracts are deployed and no real trades are shown.</span>
        <span>Rules shown here can change before launch.</span>
      </footer>
      <nav className="tabs" aria-label="Main">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={n.d} /></svg>
            <span>{n.label === "How it works" ? "How" : n.label}</span>
          </NavLink>
        ))}
      </nav>
    </>
  );
}
