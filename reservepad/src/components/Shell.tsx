import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAccount } from "wagmi";
import { BRAND, CHAIN } from "../brand";
import { openWalletModal, short } from "../wallet";

/** The version and date the Terms, the Privacy Policy and the Disclosures carry. */
export const VERSION = "Version 0.3 · Preview · 22 December 2026";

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
      <p className="notice" role="note"><b>Preview.</b> The contracts are on Ink, but this site is not connected to them yet: every coin, trade and number here is simulated.</p>
      <header className="top">
        {/* The wordmark in 3D ink (brand/inkbeat); its drips hang below the letters, so it sits a little low. */}
        <Link to="/" className="brand"><img src="/brand/wordmark.png" alt={BRAND} width={2304} height={699} /></Link>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => <NavLink key={n.to} to={n.to}>{n.label}</NavLink>)}
        </nav>
        <div className="top-end"><span className="chain">on {CHAIN}</span><Wallet /></div>
      </header>
      <main>{children}</main>
      {!fit && (
        <footer className="foot">
          <span>{BRAND} is a preview. The coins and trades shown here are simulated.</span>
          <FootLinks />
        </footer>
      )}
    </div>
  );
}
