import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { BRAND, RULES } from "../brand";
import { ADDR, EXPLORER } from "../chain/config";

export function How() {
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash]);

  return (
    <main className="page how">
      <div className="how-in">
        <p className="eyebrow">How it works</p>
        <h1 className="h-page">Every token stands on a floor</h1>
        <p className="lead">{BRAND.name} is a token launchpad on {BRAND.chain}. Each token trades in its own Uniswap v4 pool, with {BRAND.native} set aside behind a floor price that only moves up.</p>
        <p className="status">The contract is live on {BRAND.chain}. It has not been audited. <a href={`${EXPLORER}/address/${ADDR.pad}`} target="_blank" rel="noreferrer">See the contract</a></p>

        <h2>The token</h2>
        <p>Every token is a plain ERC-20 with a fixed supply and no owner. Nobody can make more of it, pause it, block a wallet or take tokens out of a wallet, and that can never change. Its name, ticker and picture link are fixed at launch.</p>

        <h2>Where the money comes from</h2>
        <p>At launch the whole supply of 1,000,000,000 goes into the pool. Part of it sits on the price curve and the rest is held back for higher prices. As the price climbs, those tokens are sold to buyers. The {BRAND.native} they pay goes behind the floor. The creator cannot withdraw it. The platform can: see <a href="#platform">what the platform can do</a>.</p>

        <h2>When the floor goes up</h2>
        <p>It rises {RULES.floorStepPct}% at a time, and only when both are true:</p>
        <ul>
          <li>there is enough {BRAND.native} to buy back every token in circulation at the new level;</li>
          <li>the price is at least {RULES.priceBufferX} times the new floor, checked twice, five minutes apart or more.</li>
        </ul>
        <p>Trades made on this site run the check. After trades made elsewhere, anyone can run it from the token's page.</p>

        <h2>When everyone sells</h2>
        <p>Selling is never blocked by the token or by {BRAND.name}. At the floor, a wall of {BRAND.native} in the pool buys everything at a fixed price, for as long as that liquidity is in the pool. It works anywhere the pool trades, even if this site is offline.</p>

        <h2 id="fees">Fees</h2>
        <p>Every buy and every sell pays {RULES.feePct}%: {RULES.floorFeePct}% strengthens the floor, {RULES.creatorFeePct}% goes to the token's creator, and {RULES.platformFeePct}% goes to {BRAND.name}. The fee is the pool's own, the same for every token and wherever the trade is made. Nobody can change it.</p>
        <p>Buying and then selling at the same price costs about {(100 * (1 - (1 - RULES.feePct / 100) ** 2)).toFixed(1)}% in fees.</p>

        <h2 id="platform">What the platform can do</h2>
        <p>One admin address controls these, and nothing else:</p>
        <ul>
          <li><b>Withdraw liquidity.</b> The admin can take a token's liquidity out of the pool, including the {BRAND.native} behind the floor. If that happens the floor is gone and the token can no longer be sold into that pool. A token launches with no lock on this unless the admin has set one.</li>
          <li><b>Set a lock for new launches.</b> The admin can set how long the liquidity of tokens launched from then on is out of its own reach, up to a year. A token's page shows its lock.</li>
          <li><b>Pause new launches.</b> Tokens that already exist keep trading.</li>
          <li><b>Change where the platform's own fee is paid.</b> It cannot change the fee or anyone else's share.</li>
        </ul>
        <p>The admin cannot make more of a token, freeze a wallet, move tokens out of a wallet or raise a fee.</p>

        <h2 id="risks">What the floor does not do</h2>
        <ul>
          <li><b>It can be withdrawn.</b> The platform can withdraw the liquidity that makes the floor: at once for a token with no lock, and after the lock ends for a token that has one. Only put in what you can afford to lose.</li>
          <li>It does not follow the top. After a big run it can sit far below the high.</li>
          <li>It is set in {BRAND.native}. If {BRAND.native} drops, its dollar value drops too.</li>
          <li>It does not refund your buy. If you buy far above it, you can lose the difference, plus fees.</li>
          <li>Selling pays the fee too, so at the floor you receive the floor price minus {RULES.feePct}%.</li>
          <li>The contract is new and has not been audited. Treat the floor as a design goal, not a guarantee.</li>
        </ul>

        <Link to="/" className="btn dark">See the launches</Link>
      </div>
    </main>
  );
}
