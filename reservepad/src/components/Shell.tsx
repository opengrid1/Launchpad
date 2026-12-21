import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAccount } from "wagmi";
import { BRAND, CHAIN } from "../brand";
import { openWalletModal, short } from "../wallet";

/** The mark: a line that dips and is met from below. */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M4 20h17l11 22 11-22h17" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="50" r="6.5" fill="var(--ink-hi)" />
    </svg>
  );
}

/** The version and date the Terms, the Privacy Policy and the Disclosures carry. */
export const VERSION = "Version 0.2 · Preview · 21 December 2026";

/** The same links under every page. */
export function FootLinks() {
  return (
    <span className="foot-links">
      <Link to="/terms">Terms</Link>
      <Link to="/privacy">Privacy</Link>
      <Link to="/disclosures">Disclosures</Link>
      <a href="https://inkonchain.com" target="_blank" rel="noreferrer">built on {CHAIN}</a>
    </span>
  );
}

/** Connect a wallet, or, once one is connected, show its address; either way the button opens the wallet picker. */
export function Wallet() {
  const { address, isConnected } = useAccount();
  return (
    <button type="button" className={`wallet${isConnected ? " on" : ""}`} onClick={() => void openWalletModal()} title={isConnected ? "Your wallet" : "Connect a wallet"}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18v4" /><path d="M3 7.5V17a2.5 2.5 0 0 0 2.5 2.5H21V9H5.5A2.5 2.5 0 0 1 3 7.5Z" /><path d="M16.5 14.2h.01" /></svg>
      <span>{isConnected && address ? short(address) : "Connect"}</span>
    </button>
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
        <div className="top-end"><span className="chain">on {CHAIN}</span><Wallet /></div>
      </header>
      <main>{children}</main>
      {!fit && (
        <footer className="foot">
          <span>{BRAND} is a working title. No contracts are deployed and no real trades are shown.</span>
          <FootLinks />
        </footer>
      )}
    </div>
  );
}
