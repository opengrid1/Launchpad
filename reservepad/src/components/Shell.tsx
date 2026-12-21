import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { BRAND, CHAIN } from "../brand";

/** The mark: a line that dips and is met from below. */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M4 20h17l11 22 11-22h17" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="50" r="6.5" fill="var(--ink-hi)" />
    </svg>
  );
}

const NAV = [
  { to: "/launch", label: "Launch" },
  { to: "/coins", label: "Coins" },
  { to: "/stats", label: "Stats" },
  { to: "/burn", label: "Burn" },
];

export function Shell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  // A coin's screen fills the window on a large display; the other pages scroll.
  const fit = pathname === "/" || pathname.startsWith("/c/");
  return (
    <div className={`app${fit ? " fit" : ""}`}>
      <p className="notice" role="note"><b>Preview.</b> Nothing here is deployed. Every coin, trade and number is simulated.</p>
      <header className="top">
        <Link to="/" className="brand"><Mark /><span>{BRAND}</span></Link>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => <NavLink key={n.to} to={n.to}>{n.label}</NavLink>)}
        </nav>
        <span className="chain">on {CHAIN}</span>
      </header>
      <main>{children}</main>
      {!fit && (
        <footer className="foot">
          <span>{BRAND} is a working title. No contracts are deployed and no real trades are shown.</span>
          <span className="foot-links"><Link to="/how">How it works</Link><span>Simulated preview</span></span>
        </footer>
      )}
    </div>
  );
}
