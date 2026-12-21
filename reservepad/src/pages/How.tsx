import { Link } from "react-router-dom";
import { BRAND, CHAIN } from "../brand";
import { pct } from "../format";
import { RULES } from "../sim/engine";
import { KIND } from "../components/bits";

export function How() {
  const R = RULES;
  return (
    <section className="page narrow doc">
      <header className="page-top">
        <h1 className="page-h">How the reserve works</h1>
        <p className="lede">A coin on {BRAND} keeps part of its own trade fee. That money has three jobs, and each has a rule with a number in it. These are the numbers the preview runs on.</p>
      </header>

      <h2>Where the money comes from</h2>
      <p>Every buy and sell by people pays the coin's trade fee: 1, 2 or 3%, in ETH, chosen at launch. The platform keeps 20% of it. The creator divides the rest between the coin's reserve and themselves, once, at launch.</p>
      <p>The reserve belongs to the coin. It is not a wallet anyone holds a key to: the plan is for it to live in the pool's own contract on {CHAIN}, which makes the three moves below by itself, inside the trade that calls for them.</p>

      <h2>The three moves</h2>
      <div className="rule k-catch">
        <h3><i aria-hidden="true">{KIND.catch.glyph}</i>Catch</h3>
        <p>When one sale drops the price by {pct(R.catchTrigger, 1)} or more, the reserve buys in the same transaction.</p>
        <ul>
          <li>It buys back up to {pct(R.catchShare, 0)} of what was sold.</li>
          <li>One catch spends at most {pct(R.catchMaxCash, 0)} of the reserve's ETH.</li>
          <li>The coin is never more than {pct(R.maxCoinShare, 0)} of the reserve, so it always keeps ETH for the next one.</li>
        </ul>
      </div>
      <div className="rule k-burn">
        <h3><i aria-hidden="true">{KIND.burn.glyph}</i>Burn</h3>
        <p>{pct(R.burnShare, 0)} of everything the reserve earns goes to a burn budget instead of the reserve.</p>
        <ul>
          <li>The budget rides on the next catch: it buys coins and they are destroyed at once.</li>
          <li>One catch carries at most {pct(R.burnPerCatch, 0)} of the sale as burn. The rest waits.</li>
        </ul>
      </div>
      <div className="rule k-release">
        <h3><i aria-hidden="true">{KIND.release.glyph}</i>Release</h3>
        <p>When one buy lifts the price by {pct(R.releaseTrigger, 1)} or more, and the coin is more than {pct(R.releaseMinCoinShare, 0)} of the reserve, the reserve sells.</p>
        <ul>
          <li>It sells up to {pct(R.releaseShare, 0)} of that buy, from coins it caught earlier.</li>
          <li>The ETH goes back into the reserve, ready for the next sale.</li>
        </ul>
      </div>

      <h2>What it does not do</h2>
      <ul className="plain">
        <li>It does not hold a price. It meets part of a sale; it does not stop a dump.</li>
        <li>It does not trade on a timer. With nobody trading, the reserve does nothing, so it adds no volume of its own between people's trades.</li>
        <li>It does not promise you can sell at any price, or that a coin will last. Most coins lose most of their value.</li>
        <li>It can be traded against. Someone can sell to set off a catch and then sell into it. The limits above cap what that costs the reserve; they do not remove it.</li>
      </ul>

      <h2>What is real today</h2>
      <p>Nothing on chain. The contracts are not deployed, the coins on this site are samples, and their trades come from a simulated crowd in your browser. The rules and the numbers can change before launch.</p>
      <p><Link className="btn solid" to="/c/boat">Try the reserve on a sample coin</Link></p>
    </section>
  );
}
