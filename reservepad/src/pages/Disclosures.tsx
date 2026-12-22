import { Link } from "react-router-dom";
import { BRAND, CHAIN } from "../brand";
import { pct } from "../format";
import { KIND } from "../components/bits";
import { RULES } from "../sim/engine";
import { VERSION } from "../components/Shell";

/** The Inkbeat contracts on Ink (contracts/deployments/ink-inkbeat.json). */
const CONTRACTS = [
  ["Hook: the fee and every reserve", "0x77c3a3a8D0C29270173246212C0f490dE32040Cc"],
  ["Factory: launches", "0x5d267b0eeC587CB0020A8f2d9Ff357f7B45F2745"],
  ["Router: buying and selling", "0xc97eC9bC10C9580Ae1b6251073655c316d4351bD"],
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
      <p>Every buy and sell by people pays the coin's trade fee: 1, 2 or 3%, in ETH, chosen at launch. {pct(S.reserve, 0)} of it goes to the coin's reserve, {pct(S.platform, 0)} to the platform and {pct(S.creator, 0)} to the creator. The split is the same for every coin and cannot be changed.</p>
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
          <li>It buys back up to {pct(R.catchShare, 0)} of what was sold.</li>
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
        <li>It does not trade for anyone's profit, and it can lose the ETH it trades with. Other bots can buy before a catch lands or sell into it.</li>
      </ul>

      <h2>Risks</h2>
      <ul className="plain">
        <li>Memecoins are extremely volatile and can lose all their value in minutes.</li>
        <li>Anyone will be able to launch a coin. Nobody vets coins or the people who launch them.</li>
        <li>Other bots trade around a reserve: they can buy before a catch lands, or sell into it.</li>
        <li>Software can have faults. A fault in a reserve's rules or in the contracts that hold it can lose the ETH and the coins it holds.</li>
        <li>Whatever sends the ticks holds a key. If that key is stolen or lost, what it controls can go with it.</li>
        <li>{CHAIN}, its sequencer and the services a site like this depends on can fail, stall or change.</li>
        <li>Nothing on this site is advice. A figure shown here is a figure from a simulation.</li>
      </ul>

      <h2>Who sends the ticks</h2>
      <p>A contract cannot act by itself, so a tick happens only when someone sends one. Anyone may: the contract refuses a tick that is not due, and it chooses the size and the side of the trade itself, so whoever sends it decides nothing. The reserve repays the sender a small, capped part of the gas. The platform runs a bot that sends them; its key holds only the ETH it pays gas with, and has no power over any reserve. If nobody sent ticks, a reserve would still catch, burn and release, because those happen inside people's own trades.</p>

      <h2>What the admin can do</h2>
      <p>One admin wallet can pause new launches, choose where the platform's share is paid, and approve or re-price the assets a coin may be paired with. It can also remove a coin's launch liquidity from its pool: <b>the liquidity is held by the launchpad contract and is not locked.</b></p>
      <p>The admin cannot take or move a reserve, change a coin's fee or how it is divided, or change any rule on this page: the contracts have no function for it. The deployer's own setup rights were given up after deployment.</p>

      <h2>What is real today</h2>
      <p>The contracts are deployed on {CHAIN}. They have not been audited. This site is not connected to them yet: the coins it shows are samples, and their trades come from a simulated crowd in your browser, following the same rules.</p>
      <dl className="facts addresses">
        {CONTRACTS.map(([what, address]) => <div key={address}><dt>{what}</dt><dd><a href={`https://explorer.inkonchain.com/address/${address}`} target="_blank" rel="noreferrer">{address}</a></dd></div>)}
      </dl>
      <p><Link className="btn solid" to="/">Watch a reserve trade</Link></p>
    </section>
  );
}
