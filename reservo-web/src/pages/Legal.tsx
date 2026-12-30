import { LAB } from "../lib/skin";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BRAND, chain, FEES, FLOOR, LP } from "../config";

const UPDATED = "24 December 2026";

function Doc({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <main className="page narrow legal">
      <h1 className="title">{title}</h1>
      <p className="sub dsub">{lead}</p>
      <p className="faint small">Last updated {UPDATED}</p>
      {children}
    </main>
  );
}

export function Terms() {
  const name = BRAND.name;
  return (
    <Doc title="Terms of use" lead={`The rules for using ${name}, in plain words. Using the site means you accept them.`}>
      <h2>What {name} is</h2>
      <p>{name} is a website that talks to smart contracts on {chain.name}. It lets you launch a coin and trade coins that others launched. It never holds your keys or your coins: every action is a transaction you sign in your own wallet.</p>

      <h2>Who may use it</h2>
      <p>You must be an adult where you live, and using a service like this must be legal for you there. Checking that is your responsibility.</p>

      <h2>Coins are made by their creators</h2>
      <p>Anyone can launch a coin. A coin appearing on {name} is not a recommendation or an endorsement. Names, logos, descriptions and links are written by the creator and are not checked by us.</p>

      <h2>Risks you accept</h2>
      <ul>
        <li>A coin's price can fall to zero, quickly and for good.</li>
        <li>Transactions on a blockchain are final. Nobody can reverse a trade for you.</li>
        <li>Smart contracts can have mistakes. These contracts have not been audited by an outside firm.</li>
      </ul>

      <h2>Fees</h2>
      <p>{LP ? "Every trade pays 3% of its native-coin side: 1% is shared by the token's liquidity positions and 2% goes to the platform. For a token's first 20 seconds the fee on a buy starts at 99% and falls to 3%; the extra goes to the platform. The fee is the same for every token and cannot be changed." : FLOOR ? "Every trade pays 3%: 1% goes to the token's floor, 1% to its creator and 1% to the platform. The fee is the same for every token and cannot be changed." : <>Every trade pays a base fee of {FEES.baseBps / 100}%: {FEES.creatorPct}% of it goes to the coin's creator and {FEES.platformPct}% to the platform. {LAB ? "A coin's creator can add a creator fee on top, fixed at launch." : "A coin's hooks can add their own tax on top."}</>} Your wallet also pays the network's gas. The site shows what a trade pays before you confirm it. The details are under <Link className="acc" to={LAB ? "/docs/fees" : "/how#fees"}>Fees</Link>.</p>

      <h2>No advice</h2>
      <p>Nothing on {name} is financial, legal or tax advice. Decide for yourself, and only use money you can afford to lose.</p>

      <h2>What you agree not to do</h2>
      <ul>
        <li>Break the law, or help someone else to.</li>
        <li>Pretend to be another person, project or brand.</li>
        <li>Use names, logos or content that belong to someone else without their permission.</li>
        <li>Attack the site, its contracts or its users.</li>
      </ul>

      <h2>No warranty</h2>
      <p>{name} is offered as it is, with no promise that it will always work or be free of errors. As far as the law allows, the people behind {name} are not liable for losses from using it.</p>

      <h2>Changes</h2>
      <p>These terms can change. The date at the top shows the latest version. If you keep using the site after a change, you accept the new terms.</p>

      {BRAND.x && <><h2>Contact</h2><p>Reach us through <a className="acc" href={BRAND.x} target="_blank" rel="noreferrer">our page on X</a>.</p></>}
    </Doc>
  );
}

export function Privacy() {
  const name = BRAND.name;
  return (
    <Doc title="Privacy policy" lead={`What ${name} knows about you, and what it does not.`}>
      <h2>No account</h2>
      <p>{name} has no sign-up. It does not ask for your name, email address or phone number.</p>

      <h2>Your wallet and the blockchain</h2>
      <p>When you connect a wallet, the site reads its public address to show your balances and coins. Everything you do on chain, including launches and trades, is public and permanent on {chain.name}. Nobody, including us, can delete it.</p>

      <h2>What is kept in your browser</h2>
      <ul>
        <li>Which wallet you last connected, so the site can offer it again.</li>
        <li>A launch form you have not finished, until you close the tab or start over.</li>
      </ul>
      <p>Clearing the site's data in your browser removes both.</p>

      <h2>Others that see your requests</h2>
      <ul>
        <li>The company that hosts the site and the network node the site reads from see your IP address, as with any website.</li>
        <li>Your wallet app has its own privacy policy.</li>
        <li>A coin's logo is loaded from wherever its creator hosted it, so that host sees your IP address too.</li>
      </ul>

      <h2>No trackers</h2>
      <p>{name} does not use advertising or analytics trackers.</p>

      <h2>Changes</h2>
      <p>This policy can change. The date at the top shows the latest version.</p>

      {BRAND.x && <><h2>Contact</h2><p>Reach us through <a className="acc" href={BRAND.x} target="_blank" rel="noreferrer">our page on X</a>.</p></>}
    </Doc>
  );
}
