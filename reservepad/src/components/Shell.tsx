import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { BRAND, CHAIN } from "../brand";

/** The mark: a line that dips and is met from below. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M4 22h17l11 22 11-22h17" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="50" r="6" fill="var(--ink)" />
    </svg>
  );
}

const NAV = [
  { to: "/", label: "Coins", end: true },
  { to: "/launch", label: "Launch", end: false },
  { to: "/how", label: "How it works", end: false },
];

export function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <p className="notice" role="note"><b>Preview.</b> Nothing here is deployed. Every coin, trade and number is simulated.</p>
      <header className="top">
        <Link to="/" className="brand"><Mark /><span>{BRAND}</span></Link>
        <span className="chain">on {CHAIN}</span>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end}>{n.label}</NavLink>)}
        </nav>
      </header>
      <main>{children}</main>
      <footer className="foot">
        <span>{BRAND} is a working title. No contracts are deployed and no real trades are shown.</span>
        <span>The rules shown here can change before launch.</span>
      </footer>
    </>
  );
}
