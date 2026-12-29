import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { BRAND, RULES } from "../brand";

export function How() {
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash]);

  return (
    <main className="page how">
      <div className="how-in">
        <p className="eyebrow">How it works</p>
        <h1 className="h-page">Every token stands on a floor</h1>
        <p className="lead">{BRAND.name} is a token launchpad on {BRAND.chain}. Each token trades in its own Uniswap v4 pool, with {BRAND.native} set aside behind a floor price that only moves up.</p>
        <p className="status">This page describes the design the contracts are being built to. They are not deployed yet, and the rules below can still change.</p>

        <h2>Where the money comes from</h2>
        <p>At launch the whole supply goes into the pool. Part of it sits on the price curve and the rest is held back for higher prices. As the price climbs, those tokens are sold to buyers. The {BRAND.native} they pay goes behind the floor. The creator cannot withdraw it. The platform can: see <a href="#platform">what the platform can do</a>.</p>

        <h2>When the floor goes up</h2>
        <p>It rises {RULES.floorStepPct}% at a time, and only when both are true:</p>
        <ul>
          <li>there is enough {BRAND.native} to buy back every token in circulation at the new level;</li>
          <li>the price is at least {RULES.priceBufferX} times the new floor, checked twice, five minutes apart or more.</li>
        </ul>

        <h2>When everyone sells</h2>
        <p>Selling is never blocked by the token or the pool. At the floor, a wall of {BRAND.native} in the pool buys everything at a fixed price, for as long as that liquidity is in the pool. It works anywhere the pool trades, even if this site is offline.</p>

        <h2 id="fees">Fees</h2>
        <p>Every buy and every sell pays {RULES.feePct}%: {RULES.floorFeePct}% strengthens the floor, {RULES.creatorFeePct}% goes to the token's creator and {RULES.platformFeePct}% goes to {BRAND.name}. The fee is the same for every token. Nobody can raise it, not the creator and not {BRAND.name}.</p>
        <p>Buying and then selling at the same price costs about {(100 * (1 - (1 - RULES.feePct / 100) ** 2)).toFixed(1)}% in fees.</p>

        <h2>What is different here</h2>
        <ul>
          <li><b>Your wallet stays yours.</b> The token has no special permission over your balance. To sell, you sign for the exact amount, in the same transaction.</li>
          <li><b>The creator cannot scoop the launch.</b> The creator's first buy is capped at {RULES.creatorFirstBuyCapPct}% of the supply.</li>
        </ul>

        <h2 id="platform">What the platform can do</h2>
        <p>One admin address controls these, and nothing else:</p>
        <ul>
          <li><b>Withdraw liquidity.</b> The admin can take a token's liquidity out of the pool at any time, including the {BRAND.native} behind the floor. If that happens the floor is gone and the token can no longer be sold into that pool.</li>
          <li><b>Pause new launches.</b> Tokens that already exist keep trading.</li>
          <li><b>Change where the platform's own fee is paid.</b> It cannot change the fee or anyone else's share.</li>
        </ul>
        <p>The admin cannot make more of a token, freeze a wallet, move tokens out of a wallet or raise a fee.</p>

        <h2 id="risks">What the floor does not do</h2>
        <ul>
          <li><b>It is not locked.</b> The platform can withdraw the liquidity that makes the floor. Only put in what you can afford to lose.</li>
          <li>It does not follow the top. After a big run it can sit far below the high.</li>
          <li>It is set in {BRAND.native}. If {BRAND.native} drops, its dollar value drops too.</li>
          <li>It does not refund your buy. If you buy far above it, you can lose the difference, plus fees.</li>
          <li>Selling pays the token's fee too, so at the floor you receive the floor price minus {RULES.feePct}%.</li>
          <li>The contracts are new. Until they are audited, treat the floor as a design goal, not a guarantee.</li>
        </ul>

        <Link to="/" className="btn dark">See the launches</Link>
      </div>
    </main>
  );
}
