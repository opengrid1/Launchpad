import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { BRAND } from "../brand";
import { loadTokens } from "../chain/data";
import { useLive } from "../chain/hooks";
import { useRate } from "../chain/rate";
import { useWallet } from "../chain/wallet";
import { short, usd } from "../lib/format";
import { Avatar, Dot } from "./Avatar";
import { Close, Menu, Search } from "./Icons";

export function Top({ overHero }: { overHero: boolean }) {
  const wallet = useWallet();
  const rate = useRate();
  const nav = useNavigate();
  const { data: tokens } = useLive(loadTokens, [], 30_000);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      if (e.key === "/" && !typing) { e.preventDefault(); input.current?.focus(); }
      if (e.key === "Escape") { setOpen(false); input.current?.blur(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const term = q.trim().toLowerCase();
  const hits = term ? (tokens ?? []).filter((t) => t.name.toLowerCase().includes(term) || t.symbol.toLowerCase().includes(term) || t.address.toLowerCase() === term).slice(0, 6) : [];
  const go = (address: string) => { setQ(""); setOpen(false); nav("/t/" + address); };

  return (
    <header className={"top" + (overHero ? " over" : "")}>
      <div className="top-in">
        <Link to="/" className="logo" aria-label={BRAND.name + " home"}>
          <img src="/brand/mark.png" alt="" width={32} height={32} />
          <span>{BRAND.name}</span>
        </Link>
        <nav className="top-nav" aria-label="Main">
          <NavLink to="/" end className={({ isActive }) => (isActive ? "on" : "")}>Launches</NavLink>
          <NavLink to="/how" className={({ isActive }) => (isActive ? "on" : "")}>How it works</NavLink>
        </nav>
        <div className="find">
          <Search size={16} />
          <input
            ref={input}
            value={q}
            placeholder="Search tokens"
            aria-label="Search tokens"
            onChange={(e) => { setQ(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 120)}
            onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) go(hits[0].address); }}
          />
          <kbd>/</kbd>
          {open && term && (
            <div className="find-pop">
              {hits.length === 0 && <div className="find-none">No token matches “{q.trim()}”.</div>}
              {hits.map((t) => (
                <button key={t.address} onMouseDown={(e) => e.preventDefault()} onClick={() => go(t.address)}>
                  <Avatar token={t} size={28} />
                  <span className="find-name">{t.name}</span>
                  <span className="find-sym">{t.symbol}</span>
                  <span className="find-cap">{usd(t.cap, rate)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="top-end">
          <Link to="/create" className="btn white nav-create">Create a token</Link>
          <span className="chip-chain"><i />{BRAND.chainShort}</span>
          {wallet.address ? (
            <button className="btn glass" onClick={wallet.disconnect} title="Disconnect"><Dot seed={wallet.address} />&nbsp;<span className="mono">{short(wallet.address)}</span></button>
          ) : (
            <button className="btn glass" onClick={wallet.connect} disabled={wallet.connecting}>{wallet.connecting ? "Connecting…" : "Connect wallet"}</button>
          )}
          <button className="icon-btn burger" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <Close size={18} /> : <Menu size={18} />}</button>
        </div>
      </div>
      {wallet.error && <div className="top-note" role="alert">{wallet.error}</div>}
      {menu && (
        <div className="top-menu" onClick={() => setMenu(false)}>
          <NavLink to="/" end>Launches</NavLink>
          <NavLink to="/how">How it works</NavLink>
          <NavLink to="/create">Create a token</NavLink>
        </div>
      )}
    </header>
  );
}
