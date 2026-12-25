import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { A, FEES, LIVE, chain, explorer } from "../config";
import { LAB_SNIPE } from "../components/launch/LabForm";
import { LabArrow, LabBars, LabCoin, LabFlask, LabInfo, LabLoop, LabPercent, LabShield, LabUsers } from "../components/lab/icons";
import { LIMITS } from "../lib/launch";
import { pct, short } from "../lib/format";

const SECTIONS: { id: string; label: string; icon: ReactNode }[] = [
  { id: "launch", label: "A launch", icon: <LabFlask size={17} /> },
  { id: "trading", label: "Trading", icon: <LabBars size={17} /> },
  { id: "fees", label: "Fees", icon: <LabPercent size={17} /> },
  { id: "earning", label: "Creator options", icon: <LabCoin size={17} /> },
  { id: "fixed", label: "What is fixed", icon: <LabShield size={17} /> },
  { id: "risks", label: "Risks", icon: <LabInfo size={17} /> },
  { id: "contracts", label: "Contracts", icon: <LabLoop size={17} /> },
];

function Section({ id, title, lead, children }: { id: string; title: string; lead: string; children: ReactNode }) {
  return (
    <section id={id} className="lab-doc-sec">
      <h2>{title}</h2>
      <p className="lead">{lead}</p>
      {children}
    </section>
  );
}

/** Launchlab's docs: what a launch does, what a trade costs, and what stays fixed afterwards. */
export function LabGuide() {
  const [at, setAt] = useState(SECTIONS[0].id);
  // the list on the left follows the section on screen
  useEffect(() => {
    const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setAt(e.target.id); }, { rootMargin: "-20% 0px -65% 0px" });
    SECTIONS.forEach((s) => { const el = document.getElementById(s.id); if (el) seen.observe(el); });
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    return () => seen.disconnect();
  }, []);
  const creatorBps = (FEES.baseBps * FEES.creatorPct) / 100;
  const rows: [string, string][] = LIVE ? [["Factory", A.factory], ["Hook", A.hook], ["Fee bank", A.bank], ["Router", A.router], ["Burn contract", A.furnace]] : [];

  return (
    <main className="page lab-docs">
      <header className="lab-docs-head">
        <p className="lab-eyebrow"><i />Docs</p>
        <h1>How Launchlab works</h1>
        <p>What a launch does, what every trade costs, and what stays fixed afterwards. Read it before you launch or buy.</p>
      </header>
      <div className="lab-docs-cols">
        <nav className="lab-docs-nav" aria-label="Sections">
          {SECTIONS.map((s) => <a key={s.id} href={`#${s.id}`} className={at === s.id ? "on" : ""}>{s.icon}{s.label}</a>)}
        </nav>
        <article>
          <Section id="launch" title="A launch" lead="One transaction makes the token and its market. There is nothing to sell out first and nothing to graduate from.">
            <div className="lab-doc-facts">
              <div><b>1,000,000,000</b><span>tokens, fixed. No more can be made.</span></div>
              <div><b>1 transaction</b><span>makes the token and its Uniswap v4 pool.</span></div>
              <div><b>100%</b><span>of the supply goes into the pool. Nothing is set aside.</span></div>
            </div>
            <ul>
              <li><b>The form.</b> A name, a ticker, a picture and links. The name and the ticker cannot be changed later, and they are not unique: the token's address is what identifies it.</li>
              <li><b>The price.</b> Every token opens at the same market cap, set by the protocol. The creator cannot choose it.</li>
              <li><b>The opening buy.</b> The creator may buy in the launch transaction, before anyone else can. It is shown on the token's first trade.</li>
              <li><b>What it is priced in.</b> ETH, or another asset the protocol has approved. Buyers spend that asset and fees are paid in it.</li>
            </ul>
          </Section>

          <Section id="trading" title="Trading" lead="A token trades in its own pool from the block it is launched in.">
            <ul>
              <li><b>Price.</b> Buying takes tokens out of the pool and moves the price up; selling moves it down. Large trades move it more, which is what slippage bounds.</li>
              <li><b>The snipe tax.</b> Buys right after a launch pay an extra tax that starts at {LAB_SNIPE.pct}% and falls to zero within {LAB_SNIPE.seconds} seconds. It makes racing to be first unprofitable. Selling never pays it.</li>
              <li><b>Slippage.</b> You choose the least you accept. If the price moves past it before your trade settles, the trade is refused and nothing is spent but gas.</li>
            </ul>
          </Section>

          <Section id="fees" title="Fees" lead="Fees are taken in the asset the token is priced in, never in the token itself.">
            <div className="lab-doc-split">
              <div className="bar"><i className="a" style={{ flex: FEES.creatorPct }} /><i className="b" style={{ flex: FEES.platformPct }} /></div>
              <dl>
                <div><dt><i className="a" />Creator</dt><dd>{pct(creatorBps)} of each trade</dd></div>
                <div><dt><i className="b" />Platform</dt><dd>{pct(FEES.baseBps - creatorBps)} of each trade</dd></div>
              </dl>
            </div>
            <ul>
              <li><b>Trade fee: {pct(FEES.baseBps)}</b> on every buy and every sell. {FEES.creatorPct}% of it goes to the creator and {FEES.platformPct}% to the platform. The pool itself charges nothing.</li>
              <li><b>Creator fee: 0% to {pct(LIMITS.totalBps - FEES.baseBps)}.</b> Optional, chosen at launch and fixed for good. All of it goes to the creator's side. Check it on the token's page before you trade.</li>
              <li><b>The platform's share</b> goes to a contract that buys the platform token and burns it.</li>
            </ul>
          </Section>

          <Section id="earning" title="Creator options" lead="Two switches decide what happens to the creator's side of the fees.">
            <div className="lab-doc-cards">
              <div><span><LabLoop size={20} /></span><b>Buyback &amp; vest</b><p>The creator's fee share buys the token back from its own pool. What it buys is locked and released to the creator over the time chosen at launch.</p></div>
              <div><span><LabUsers size={20} /></span><b>Share fees with holders</b><p>Everything on the creator's side, the fee share and the creator fee, is paid to the people holding the token instead. The creator keeps none of it.</p></div>
            </div>
            <p className="note">The two cannot be on together: with sharing on there is no creator share left to spend on a buyback.</p>
          </Section>

          <Section id="fixed" title="What is fixed" lead="These are set in the launch transaction and stay that way for the life of the token.">
            <div className="lab-doc-two">
              <div className="cannot">
                <b>Nobody can</b>
                <ul>
                  <li>Make more of a token, or freeze a wallet.</li>
                  <li>Raise a token's fees after launch.</li>
                  <li>Change its name, ticker or what it is priced in.</li>
                </ul>
              </div>
              <div className="can">
                <b>The creator can</b>
                <ul>
                  <li>Claim the fees the token has earned them, at any time.</li>
                  <li>Nothing else: a token has no creator switch after launch.</li>
                </ul>
              </div>
            </div>
          </Section>

          <Section id="risks" title="Risks" lead="Tokens launched here are volatile and can lose all of their value.">
            <ul>
              <li>Anyone can launch a token with any name, ticker and picture, including ones that imitate another project. Launchlab does not check them.</li>
              <li>A creator can set a creator fee at launch, and can buy first in the launch transaction. Both are shown on the token's page.</li>
              <li>The contracts have an admin wallet with powers over the platform, including over a token's launch liquidity. Liquidity is not locked.</li>
              <li>Transactions are signed by your wallet and cannot be reversed.</li>
              <li>This site, its data and the network can be unavailable or wrong. The chain is the source of truth.</li>
            </ul>
          </Section>

          <Section id="contracts" title="Contracts" lead={LIVE ? `The addresses this site talks to on ${chain.name}.` : "The addresses will be listed here when the contracts are deployed."}>
            {rows.length > 0 && (
              <dl className="lab-doc-addr">
                {rows.map(([k, v]) => (
                  <div key={k}><dt>{k}</dt><dd>{explorer.address(v) ? <a href={explorer.address(v)} target="_blank" rel="noreferrer" className="mono">{short(v, 6)}</a> : <span className="mono">{short(v, 6)}</span>}</dd></div>
                ))}
              </dl>
            )}
            <Link to="/launch" className="btn primary">Create a token<LabArrow size={17} /></Link>
          </Section>
        </article>
      </div>
    </main>
  );
}
