import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { DEMO, FEES, PERMANENT, chain, dep, explorer } from "../config";
import { pct } from "./format";
import { LIMITS } from "./launch";
import { OK } from "./skin";

/**
 * What the docs' pages are built from, in whichever language they are written: the shape of a page, the figures
 * (read from the same settings the site runs on, so the words cannot drift from the contracts) and a few parts.
 */
export type DocSection = { id: string; title: string; body: ReactNode };
export type DocPage = { slug: string; group: string; title: string; lead: string; sections: DocSection[] };

export const net = DEMO && !OK ? "Ink" : chain.name;
/** The coin gas is paid in, and that most tokens are bought with: ETH, or OKB on X Layer. */
export const coin = chain.nativeCurrency.symbol;
/** Whether this deployment's factory has no way to take launch liquidity out. The docs say which. */
export { PERMANENT };
/** The docs say nothing either way about withdrawing launch liquidity: a test deployment about to be replaced. */
export const UNSAID = dep.liquidity === "unsaid";
/** No platform token is set for the buyback yet (officialCoin in the deployment's file): the docs say the share waits. */
export const BURN_UNSET = !/^0x[0-9a-fA-F]{40}$/.test(String(dep.officialCoin ?? "")) || /^0x0{40}$/.test(String(dep.officialCoin));
export const base = pct(FEES.baseBps), creatorCut = pct((FEES.baseBps * FEES.creatorPct) / 100), platformCut = pct((FEES.baseBps * FEES.platformPct) / 100);
export const maxCreatorFee = pct(LIMITS.totalBps - FEES.baseBps);
export const D = ({ to, children }: { to: string; children: ReactNode }) => <Link to={`/docs/${to}`}>{children}</Link>;
export const Note = ({ kind = "note", children }: { kind?: "note" | "warn"; children: ReactNode }) => <p className={`ld-note ${kind}`}>{children}</p>;
/** A contract's address, written out whole, with a way to copy it; it opens in the explorer. */
function Address({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1400); };
  return (
    <span className="ld-address">
      {explorer.address(value) ? <a href={explorer.address(value)} target="_blank" rel="noreferrer" className="mono">{value}</a> : <span className="mono">{value}</span>}
      <button type="button" onClick={copy} aria-label="Copy the address">{done ? "Copied" : "Copy"}</button>
    </span>
  );
}
export const addr = (a: string) => <Address value={a} />;
