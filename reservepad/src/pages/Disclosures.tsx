import { Link } from "react-router-dom";
import { BRAND, CHAIN } from "../brand";
import { pct } from "../format";
import { KIND } from "../components/bits";
import { RULES } from "../sim/engine";
import { VERSION } from "../components/Shell";
import { ADDR, EXPLORER, SETS } from "../chain/coin";

/** The Inkbeat contracts on Ink (contracts/deployments/ink-inkbeat.json). */
const CONTRACTS = [
  ["Hook: the fee and every reserve", ADDR.hook],
  ["Factory: launches", ADDR.factory],
  ["Router: buying and selling", ADDR.router],
] as const;

export function Disclosures() {
  const R = RULES, S = R.split;
  return (
    <section className="page narrow doc">
      <header>
        <p className="doc-kind">Risk and mechanics disclosures · {VERSION}</p>
        <h1 className="page-h">How a reserve trades</h1>
        <p className="lede">A coin on {BRAND} trades with its own fees. Most of its reserve's trades are ticks: small trades that keep a continuous market in the coin. The reserve also buys when people sell, burns part of what it buys, and sells into people's buys on the way back up.</p>
      </header>

      <h2>Where the money comes from</h2>
      <p>Every buy and sell by people pays the coin's trade fee: 1, 2 or 3%, in ETH (plain ETH, not wrapped), chosen at launch. {pct(S.reserve, 0)} of it goes to the coin's reserve, {pct(S.platform, 0)} to the platform and {pct(S.creator, 0)} to the creator. The split is the same for every coin and cannot be changed.</p>
      <p>For the first 20 seconds after a launch the fee starts at 99% and falls in a straight line to the coin's own. That surcharge is the platform's; it is there to make sniping a launch cost more than it earns. A creator's first buy, made in the launch itself, pays only the coin's fee.</p>
      <p>A coin that people barely trade earns little, so its reserve has little to work with. It waits, and starts again when new fees come in.</p>

      <h2>Why a reserve trades</h2>
      <p>Every trade of a reserve is one of these four.</p>

      <div className="rule k-tick">
        <h3><i aria-hidden="true">{KIND.tick.glyph}</i>Tick: keeping the coin trading</h3>
        <p>Small trades, buys and sells, between the other moves. Most of a reserve's trades are ticks. How often depends on people:</p>
        <ul>
          <li>every {R.tickActive} second while people trade the coin in {R.activeSeconds} or more of the last 60 seconds;</li>
          <li>every {R.tickRecent} seconds while people traded it in the last minute;</li>
          <li>every {R.tickHour} seconds while people traded it in the last hour;</li>
          <li>every {R.tickIdle / 60} minutes after that.</li>
        </ul>
        <p>At the every-second pace, a reserve whose ticks of the last 10 minutes reached {pct(R.tickVolumeCap, 0)} of people's volume of the same 10 minutes ticks every {R.tickSlowed} seconds instead, until they fall below it again. A tick is {pct(R.tickSize[0], 1)} to {pct(R.tickSize[1], 1)} of the reserve and moves the price by at most {pct(R.tickMove, 1)}. When nobody has traded for {R.quietAfter} seconds it is {pct(R.quietSize[0], 1)} to {pct(R.quietSize[1], 0)} and moves the price by at most {pct(R.quietMove, 1)}.</p>
      </div>

      <div className="rule k-catch">
        <h3><i aria-hidden="true">{KIND.catch.glyph}</i>Catch: buying when people sell</h3>
        <p>When sales drop the price by {pct(R.catchTrigger, 1)} or more within {R.catchWindow} seconds, the reserve buys.</p>
        <ul>
          <li>It buys back up to {pct(R.catchShare, 0)} of what was sold, and never lifts the price above where the fall was measured from.</li>
          <li>The fall is measured from the lower of two prices: the price before those sales, and the coin's low reference price (below). Selling off a price that was only just bought up is not a fall, and is not caught.</li>
          <li>A coin is caught once in {R.catchWindow} seconds at most. Sales in between add up toward the next catch.</li>
          <li>One catch spends at most {pct(R.catchMaxCash, 0)} of the reserve's ETH, and the coin is never more than {pct(R.maxCoinShare, 0)} of the reserve.</li>
          <li>After a catch the reserve mostly buys for a while: {R.buyWindowPerPct} seconds for every 1% the price fell, at most {R.buyWindowMax / 60} minutes. About {pct(R.buyWindowBuys, 0)} of its ticks are buys, and it makes no release.</li>
        </ul>
      </div>

      <div className="rule k-burn">
        <h3><i aria-hidden="true">{KIND.burn.glyph}</i>Burn: part of every catch</h3>
        <p>{pct(R.burnShare, 0)} of what the reserve earns goes to a burn budget. So does idle ETH above what the reserve keeps for trading: {R.idleCap} ETH plus 48 hours of what its own trades cost it. Idle ETH is the least the reserve held over the last {R.idleEvery / 60} minutes, and after a move it waits {R.idleEvery / 60} minutes before the next.</p>
        <ul>
          <li>The next catch carries the budget: the coins bought with it are destroyed in the same move. The budget is at most {pct(R.burnRide, 0)} of a buy it rides on, so a catch and its burn together never buy back more than was sold.</li>
          <li>A budget that waits more than {R.burnWait / 60} minutes rides on the reserve's tick buys in the same way.</li>
          <li>It is also burned in trades of its own: at most {R.burnTradeMax} ETH each, moving the price by at most {pct(R.burnTradeMove, 0)}, {R.burnGap[0]} seconds to {R.burnGap[1] / 60} minutes apart, and only when nobody has traded for {R.burnQuiet} seconds.</li>
        </ul>
      </div>

      <div className="rule k-release">
        <h3><i aria-hidden="true">{KIND.release.glyph}</i>Release: selling into the rebound</h3>
        <p>When a buy lifts the price by {pct(R.releaseTrigger, 1)} or more, or spends {R.releaseMinBuy} ETH or more, and the coin is more than {pct(R.releaseMinCoinShare, 0)} of the reserve, the reserve sells up to {pct(R.releaseShare, 0)} of that buy from its own stock. The ETH goes back into the reserve.</p>
      </div>

      <h2>Reference prices</h2>
      <p>A trader can push a pool's price anywhere for the length of one transaction. A reserve that took the price of the moment as its guide could be made to buy high and sell low. So each coin keeps two reference prices of its own, which follow its price slowly, once a second at most, from the price that stood until then:</p>
      <ul className="plain">
        <li>the <b>low reference</b> falls with the price quickly (a time constant of {R.refFast} seconds) and rises slowly ({R.refSlow / 60} minutes). The reserve buys only at or under it: catches up to it, ticks and burn trades up to {pct(R.refBand, 0)} above it.</li>
        <li>the <b>high reference</b> rises quickly and falls slowly. The reserve sells only at or over it: releases down to it and never under the price before the buy, ticks down to {pct(R.refBand, 0)} under it.</li>
      </ul>
      <p>The effect: a reserve does not buy into a price that was just pumped, and does not sell into one that was just dumped. After a fast rise it waits to buy until the price has stood for some minutes; after a fall it waits to sell. Nothing a single transaction does moves either reference.</p>

      <h2>Coins paired with a tokenized stock</h2>
      <p>A coin can be paired with ether or with a tokenized stock on {CHAIN}. A coin paired with a stock trades against that stock: its trade fee comes in the stock, its reserve holds the stock in place of ETH, and every rule above reads the same with the stock where it says ETH.</p>
      <p>Where ETH can be swapped into the stock on chain, buyers pay ETH and it is swapped on the way. Where it cannot, buyers must already hold the stock. A tokenized stock is a token issued by a third party and meant to track a share. It can stop tracking it, be paused or frozen by its issuer, or lose its pool; a coin paired with it carries that with it.</p>

      <h2>Volume shown here</h2>
      <p>A reserve's trades count in its coin's volume. This site shows them apart: the purple part of the volume bars, the filled marks in the trades, and the figure "Volume by the reserve". They are automated trades made with the coin's own fees. They are not demand from buyers, and they are not a sign that anyone else is buying. Other sites would count them like any other trade.</p>

      <h2>What a reserve does not do</h2>
      <ul className="plain">
        <li>It does not hold a price or defend a level. It softens a dump with part of the sale; it does not stop one.</li>
        <li>It does not promise that you can sell, at any price.</li>
        <li>It does not make a coin succeed. Most coins lose most of their value.</li>
        <li>It does not trade for anyone's profit, and it can lose the ETH it trades with.</li>
        <li>It does not treat sellers alike. Someone who has held a coin while its price stood, and sells in pieces {R.catchWindow} seconds apart, gets more of the catches than someone who sells at once. On a coin with a 1% fee and a full reserve that can be worth more than the fees they paid.</li>
      </ul>

      <h2>Risks</h2>
      <ul className="plain">
        <li>Memecoins are extremely volatile and can lose all their value in minutes.</li>
        <li>Anyone can launch a coin. Nobody vets coins or the people who launch them, and a coin's name, picture and links are whatever its creator wrote.</li>
        <li>Other bots trade around a reserve. The rules above are public, and a bot that finds a way to profit from them will use it.</li>
        <li><b>The contracts have not been audited.</b> They were reviewed and tested by their authors only, and an earlier version had a fault that review found. A fault in a reserve's rules or in the contracts that hold it can lose the ETH and the coins it holds, and yours.</li>
        <li>The bot that sends the ticks holds a key to a wallet with a little ETH for gas. If it stops, ticks stop until anyone sends them.</li>
        <li>{CHAIN}, its sequencer and the services a site like this depends on can fail, stall or change.</li>
        <li>Nothing on this site is advice. The figures here are read from {CHAIN} and can be late or wrong; the chain is the record.</li>
      </ul>

      {!!ADDR.fees && (
        <>
          <h2>Programmable fees</h2>
          <p>A creator may divide the creator's {pct(S.creator, 0)} of the trade fee at launch: among up to 10 shares, each of which pays a wallet, buys the coin back and burns it, or buys {BRAND}'s own coin and burns it. A coin launched with a divided fee has the fees contract as its creator of record; the wallet that launched it owns the fee, and can change the division, hand it to another wallet, or lock it for good. The reserve's {pct(S.reserve, 0)} is not touched by any of this.</p>
          <p>Anyone may pay a coin's fee out or make a buyback; the money goes only where the division says. A buyback spends 0.003 ETH at most, once a minute, and none in a coin's first minute. The platform's bot does both when the amounts are worth the gas.</p>
          <p>When the platform's own {pct(S.platform, 0)} is pointed at the fees contract, it is divided too: a share to the site or bot that brought the coin, if the admin has approved it as a partner (half of the platform's fee at most), a share to buying {BRAND}'s own coin and burning it, and the rest to the platform's treasury. The admin sets those shares and can change them; it has no say over a coin's creator fee.</p>
          <p>The fees contract is separate from the launchpad's own contracts and, like them, has not been audited. A fault in it could lose the creator fees it holds; it never holds a reserve or a coin's liquidity.</p>
        </>
      )}

      <h2>Who sends the ticks</h2>
      <p>A contract cannot act by itself, so a tick happens only when someone sends one. Anyone may: the contract refuses a tick that is not due, and it chooses the size and the side of the trade itself, so whoever sends it decides nothing. The reserve repays the sender a small, capped part of the gas. The platform runs a bot that sends them; its key holds only the ETH it pays gas with, and has no power over any reserve. If nobody sent ticks, a reserve would still catch, burn and release, because those happen inside people's own trades.</p>
      <p>Ticks are not free. At the gas price on {CHAIN} when this was written, one tick costs about 0.0000004 ETH, and the reserve repays it (never more than 0.5% of its ETH for one tick). A coin that ticks every second all day would spend about 0.04 ETH of its reserve on gas; one that ticks every 30 seconds, about 0.0013 ETH a day; a coin nobody has traded for an hour, almost nothing. A small reserve on a coin that is traded now and then in tiny amounts can spend more on its ticks than those trades bring it.</p>

      <h2>What the admin can do</h2>
      <p>One admin wallet can pause new launches, choose where the platform's share is paid, and approve or re-price the assets a coin may be paired with.</p>
      {SETS[0].locked
        ? <p><b>A coin launched now has its launch liquidity locked for good:</b> the factory it is launched on has no function that takes liquidity out, for the admin or for anyone.{SETS.some((x) => !x.locked) ? ` Coins of the launchpad's first contracts, ${BRAND}'s own coin among them, are different: there the liquidity is held by the launchpad contract and is not locked, and the admin can remove it. A coin whose liquidity has been removed cannot be traded, and its reserve stops with it. Each coin's page says which it is.` : ""}</p>
        : <p>It can also remove a coin's launch liquidity from its pool: <b>the liquidity is held by the launchpad contract and is not locked.</b> A coin whose liquidity has been removed cannot be traded, and its reserve stops with it.</p>}
      <p>Nobody else can add liquidity to a coin's pool or take any out: only the launchpad's factory can, and it adds a coin's liquidity once, at launch.</p>
      <p>The admin cannot take or move a reserve, change a coin's fee or how it is divided, or change any rule on this page: the contracts have no function for it. The deployer's own setup rights were given up after deployment.</p>

      <h2>What is real today</h2>
      <p>The contracts are deployed on {CHAIN} and their source is published. They have not been audited. Coins launched here are real: they trade with real ETH, from your own wallet, and a transaction cannot be undone.</p>
      <dl className="facts addresses">
        {[...CONTRACTS, ...(ADDR.fees ? [["Fees: programmable creator and platform fees", ADDR.fees] as const] : [])].map(([what, address]) => <div key={address}><dt>{what}</dt><dd><a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">{address}</a></dd></div>)}
      </dl>
      {SETS.slice(1).map((x, i) => (
        <dl className="facts addresses" key={x.factory}>
          <div><dt>Earlier contracts {SETS.length - 1 - i}, whose coins still trade here · Factory</dt><dd><a href={`${EXPLORER}/address/${x.factory}`} target="_blank" rel="noreferrer">{x.factory}</a></dd></div>
          <div><dt>Hook</dt><dd><a href={`${EXPLORER}/address/${x.hook}`} target="_blank" rel="noreferrer">{x.hook}</a></dd></div>
          <div><dt>Router</dt><dd><a href={`${EXPLORER}/address/${x.router}`} target="_blank" rel="noreferrer">{x.router}</a></dd></div>
        </dl>
      ))}
      <p><Link className="btn solid" to="/">Watch a reserve trade</Link></p>
    </section>
  );
}
