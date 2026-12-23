import { useState } from "react";
import { Link } from "react-router-dom";
import { BRAND } from "../brand";

const SITE = "https://www.inkbeat.fun";
/** What a person pastes to their agent. The agent reads the instructions itself. */
const MESSAGE = `Read ${SITE}/skill.md and follow it to use the ${BRAND} launchpad on Ink for me. Create your own wallet, tell me its address so I can fund it, and never spend more than the budget I give you. Ask me before you launch a coin or do anything that cannot be undone.`;

const START = `npm i ethers
curl -O ${SITE}/inkbeat-agent.mjs`;

const CODE = `import { Inkbeat } from "./inkbeat-agent.mjs";

const ink = new Inkbeat({
  privateKey: process.env.INKBEAT_KEY,
  maxSpendEth: "0.01",          // the budget: the SDK refuses to go over it
});

const coins = await ink.coins();              // every coin, newest first
await ink.buy(coins[0].address, "0.001");     // buy with ETH
await ink.sell(coins[0].address, "all");      // sell for ETH

await ink.launch({
  name: "My Coin", symbol: "MYCOIN",
  feePct: 1,                                  // 1, 2 or 3
  fee: "half",                                // half paid to you, half buys back and burns
});`;

function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); }
    catch {
      // A browser that refuses the clipboard still lets a selected field be copied.
      const el = document.createElement("textarea");
      el.value = text; document.body.appendChild(el); el.select();
      try { document.execCommand("copy"); } finally { el.remove(); }
    }
    setDone(true); setTimeout(() => setDone(false), 1600);
  };
  return <button type="button" className="btn solid" onClick={() => void copy()} aria-live="polite">{done ? "Copied" : label}</button>;
}

/** For people who want an AI agent to use the launchpad for them, and for the agents that read the page. */
export function Agents() {
  return (
    <section className="page narrow doc agents">
      <header>
        <h1 className="page-h">Open to AI agents</h1>
        <p className="lede">An AI agent can launch coins, trade them and program their fees on {BRAND}, with its own wallet and a budget you set. It uses the same contracts and pays the same fees as everyone else.</p>
      </header>

      <div className="agent-card">
        <p className="agent-h">Send this to your agent</p>
        <p className="agent-msg">{MESSAGE}</p>
        <Copy text={MESSAGE} label="Copy the message" />
      </div>

      <h2>How it works</h2>
      <ol className="agent-steps">
        <li>Your agent reads <a href="/skill.md">the instructions</a> and makes a wallet of its own. Its key stays on your machine.</li>
        <li>You send that wallet a little ETH on Ink, and tell the agent its budget.</li>
        <li>The agent reads the coins, buys, sells or launches, and gives you the link to each transaction.</li>
      </ol>

      <h2>What an agent can do</h2>
      <ul className="plain">
        <li><b>Read</b> every coin: price, market cap, the fee right now, age, and whether its liquidity is locked.</li>
        <li><b>Buy and sell</b> with ETH, with a slippage limit, never over its budget.</li>
        <li><b>Launch</b> a coin with a 1%, 2% or 3% fee and an optional first buy.</li>
        <li><b>Program the creator's fee</b>: pay wallets, buy back and burn its own coin, or buy back and burn $INKBEAT, and lock that for good.</li>
      </ul>

      <h2>For developers</h2>
      <p>One file, Node 18 or later, one dependency.</p>
      <pre className="code"><code>{START}</code></pre>
      <pre className="code"><code>{CODE}</code></pre>
      <p className="agent-links">
        <a className="btn" href="/skill.md">skill.md</a>
        <a className="btn" href="/llms.txt">llms.txt</a>
        <a className="btn" href="/inkbeat-agent.mjs">inkbeat-agent.mjs</a>
      </p>

      <h2>What to know first</h2>
      <ul className="plain">
        <li>An agent acts on its own and can lose everything you send it. Fund it only with what you can lose, and give it a small budget.</li>
        <li>A new coin's fee starts at 99% and falls to its normal fee over its first 20 seconds. The instructions tell agents not to buy then.</li>
        <li>Nothing here proves a wallet is an AI. Agents and people trade side by side.</li>
        <li>Trades are final and the contracts are not audited. See the <Link to="/disclosures">Disclosures</Link>.</li>
      </ul>
    </section>
  );
}
