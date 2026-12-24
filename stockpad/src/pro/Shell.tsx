import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { useAccount } from "wagmi";
import { BookOpen, Briefcase, ChartBar, ChartLineUp, Compass, Cube, RocketLaunch, SlidersHorizontal, Wallet, XLogo } from "@phosphor-icons/react";

import { ADDRESSES, BRAND, DEMO, DEPLOYED, env, INK, PAD3, PADBASE } from "../lib/env";
import { short } from "../lib/format";
import { useIsAdmin } from "../lib/hooks";
import { STOCKS } from "../lib/stocks";
import { openWalletModal } from "../lib/wallet";
import "./pro.css";

/** Eqty's logo: E Q T Y on four tiles, the Y in lime. */
const EqtyMark = () => (
  <span className="k-tiles" aria-label="eqty">{["E", "Q", "T", "Y"].map((c) => <i key={c}>{c}</i>)}</span>
);

/** Inkreum's mark: a drop of ink. */
const InkMark = () => (
  <svg viewBox="0 0 32 32" className="k-mark" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--acc)" /><path d="M16 6.5c3.6 4.3 6.2 7.7 6.2 11a6.2 6.2 0 0 1-12.4 0c0-3.300 2.600-6.7 6.2-11Z" fill="var(--on-acc, #0A0A0A)" /><circle cx="13.7" cy="18.3" r="1.5" fill="var(--acc)" /></svg>
);
/** Inkreum's logo: three rising candles drawn in ink (public-ink/icon.svg). */
const InkreumMark = () => <img src="/icon.svg" alt="" className="k-mark" />;
/** The modular launchpad has no name or logo yet: a plain mark of stacked blocks (its modules). */
const ModMark = () => (
  <svg viewBox="0 0 32 32" className="k-mark" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--acc)" /><rect x="8" y="8" width="7" height="7" rx="2" fill="var(--on-acc, #0A0A0A)" /><rect x="17" y="8" width="7" height="7" rx="2" fill="var(--on-acc, #0A0A0A)" opacity=".55" /><rect x="8" y="17" width="7" height="7" rx="2" fill="var(--on-acc, #0A0A0A)" opacity=".55" /><rect x="17" y="17" width="7" height="7" rx="2" fill="var(--on-acc, #0A0A0A)" /></svg>
);
export const Mark = () => (PAD3 ? <ModMark /> : PADBASE ? <EqtyMark /> : INK ? <InkreumMark /> : <InkMark />);

/** Inkreum's frame: a top bar with the sections and search, a dock on phones, a footer. */
export function Shell({ children }: { children: ReactNode }) {
  const { address, isConnected } = useAccount();
  const admin = useIsAdmin();
  const links = [
    { to: "/", label: "Explore", Icon: Compass },
    { to: "/mechanics", label: "Mechanics", Icon: Cube },
    ...(STOCKS.length > 0 ? [{ to: "/stocks", label: "Stocks", Icon: ChartLineUp }] : []),
    { to: "/stats", label: "Stats", Icon: ChartBar },
    { to: "/docs", label: "Docs", Icon: BookOpen },
  ];
  const cls = ({ isActive }: { isActive: boolean }) => (isActive ? "on" : "");
  return (
    <div className="k">
      <header className="k-top">
        <Link to="/" className="k-logo"><Mark />{INK ? <span>ink<em>reum</em></span> : !PADBASE && <span>{BRAND.name.toLowerCase()}</span>}</Link>
        <nav className="k-links">
          {links.map(({ to, label }) => <NavLink key={to} to={to} end={to === "/"} className={cls}>{label}</NavLink>)}
          {isConnected && <NavLink to="/portfolio" className={cls}>Portfolio</NavLink>}
          {admin && <NavLink to="/admin" className={cls}>Admin</NavLink>}
        </nav>
        <div className="k-top-r">
          {BRAND.x && <a href={BRAND.x} target="_blank" rel="noreferrer" className="k-btn k-top-x" aria-label="X" title="X"><XLogo weight="fill" /></a>}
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
        {[links[0], links[1], { to: "/launch", label: "Launch", Icon: RocketLaunch }, links.find((l) => l.to === "/stats")!, { to: "/portfolio", label: "Portfolio", Icon: Briefcase }].map(({ to, label, Icon }) => <NavLink key={to} to={to} end={to === "/"} className={cls}><Icon weight="fill" /><span>{label}</span></NavLink>)}
      </nav>
    </div>
  );
}
