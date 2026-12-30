import { Link } from "react-router-dom";
import { A, BRAND, DEMO, FEES, FLOOR, LIVE, LP, dep } from "../config";
import { LP_GROUPS, lpDocs } from "./lpDocs";
import { FLOOR_GROUPS_EN, FLOOR_GROUPS_ZH, floorDocsEn, floorDocsZh } from "./floorDocs";
import { LAB_SNIPE } from "../components/launch/LabForm";
import { lang } from "./i18n";
import { LIMITS } from "./launch";
import { PATHS } from "./paths";
import { BURN_UNSET, D, Note, PERMANENT, UNSAID, addr, base, coin, creatorCut, maxCreatorFee, net, platformCut, type DocPage } from "./labDocsKit";
import { DOCS_ZH, DOC_GROUPS_ZH } from "./labDocs.zh";

/**
 * Launchlab's docs, as pages. Each page has a group it is listed under, a title, a line that sums it up,
 * and sections; the sections are what "On this page" lists. Everything here describes what the site and
 * its contracts do. Figures come from the same settings the site runs on, so they cannot drift apart.
 * Okpad reads the same pages, in English or in Chinese (labDocs.zh.tsx).
 */
export type { DocPage, DocSection } from "./labDocsKit";

const GROUPS_EN = ["Get started", "How it works", "Protocol", "Developers", "More"];

const DOCS_EN: DocPage[] = [
  {
    slug: "introduction", group: "Get started", title: BRAND.name,
    lead: `A token launchpad on ${net}. Every token launches straight into its own Uniswap v4 pool, and trading starts in the same block.`,
    sections: [
      {
        id: "the-idea", title: "The whole idea", body: (
          <>
            <p>{BRAND.name} is a site and a set of contracts on {net}. Every step is a transaction your own wallet signs. {BRAND.name} never holds the tokens or the funds in your wallet.</p>
            <ol>
              <li><b>Launch.</b> One transaction makes your token and its own Uniswap v4 pool, and puts the whole supply into that pool.</li>
              <li><b>Trade.</b> Anyone can buy and sell in the pool from the same block. There is no bonding curve to sell out and nothing to graduate from.</li>
              <li><b>Earn.</b> Every trade pays a {base} fee, plus the token's creator fee if it has one. The creator earns {FEES.creatorPct}% of the fee and all of the creator fee, for the life of the token.</li>
            </ol>
          </>
        ),
      },
      {
        id: "start", title: "Get started", body: (
          <div className="ld-cards">
            <D to="wallet-setup"><b>Sign in</b><span>What you need before you can trade or launch.</span></D>
            <D to="first-trade"><b>Your first trade</b><span>Buying and selling a token, step by step.</span></D>
            <D to="launch-a-token"><b>Launch a token</b><span>The form, the options and what they cost.</span></D>
            <D to="fees"><b>Fees</b><span>What every trade pays, and who it goes to.</span></D>
          </div>
        ),
      },
      {
        id: "before", title: "Before you put money in", body: (
          <>
            <p>Anyone can launch a token here with any name and picture. Tokens are volatile and can lose all of their value. Read <D to="risks">the risk disclosures</D> and <D to="pool-and-liquidity">how liquidity is held</D> first.</p>
          </>
        ),
      },
    ],
  },
  {
    slug: "wallet-setup", group: "Get started", title: "Sign in",
    lead: `You need a way to sign in, and some ${coin} on ${net}.`,
    sections: [
      {
        id: "wallet", title: "Signing in", body: (
          <>
            <p>Press <b>Sign in</b> in the bar. There are two ways in.</p>
            <ul>
              <li><b>With X or an email address.</b> You are given a wallet of your own, made for that sign-in, and you sign in the same way next time to use it. The sign-in and that wallet are run by Reown, not by {BRAND.name}.</li>
              <li><b>With a wallet you already have,</b> in a browser or on a phone. The site asks it for its address; it cannot move anything until you sign a transaction.</li>
            </ul>
            <p>If your wallet is on another network, the site asks it to switch to {net}. Approve the switch.</p>
            <Note>A wallet made by signing in with X or email starts empty. Send {coin} on {net} to its address before you trade.</Note>
          </>
        ),
      },
      {
        id: "eth", title: `${coin} on ${net}`, body: (
          <>
            <p>{coin} pays for gas on {net}, and it is what most tokens here are bought with. Move {coin} to {net} with a bridge you trust, or withdraw it there from an exchange that supports the network.</p>
            <Note>Keep a little {coin} aside for gas. Pressing <b>Max</b> on a buy leaves a small amount for it.</Note>
          </>
        ),
      },
      {
        id: "safety", title: "Staying safe", body: (
          <ul>
            <li>The site never asks for your seed phrase or private key. Nobody from {BRAND.name} will.</li>
            <li>Read what your wallet shows before you sign. A transaction cannot be reversed.</li>
            <li>Check a token by its address, not its name: names and tickers are not unique.</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: "first-trade", group: "Get started", title: "Your first trade",
    lead: "Buying and selling happen on the token's own page, from one button at the foot of the screen.",
    sections: [
      {
        id: "find", title: "Find a token", body: (
          <p>The <Link to={PATHS.home}>Launches</Link> page lists every token, sorted by market cap, volume or age, and can be narrowed to one pair asset. The search in the bar finds a token by name, ticker or address. Open a token to see its chart, its trades and who holds it.</p>
        ),
      },
      {
        id: "buy", title: "Buy", body: (
          <>
            <ol>
              <li>Press <b>Buy</b>. A form opens in its place.</li>
              <li>Type an amount, or press a sum. The form shows what the amount is worth and how many tokens it returns, after every fee.</li>
              <li>Check the <b>Fee</b> line, the <b>Slippage</b> and the <b>Least you accept</b>.</li>
              <li>Press the button and sign in your wallet.</li>
            </ol>
            <p>If the token is priced in an asset other than {coin}, you can still pay in {coin}: it is swapped to that asset on the way in, through other pools that take their own small fee.</p>
          </>
        ),
      },
      {
        id: "sell", title: "Sell", body: (
          <p>Once your wallet holds the token, a <b>Sell</b> button appears beside Buy. The first sale asks for one extra signature that lets the router move the token. Selling never pays the <D to="snipe-tax">snipe tax</D>.</p>
        ),
      },
      {
        id: "slippage", title: "Slippage", body: (
          <p>The price can move between the moment you sign and the moment your trade settles. Slippage is how far you let it move. If it moves further, the trade is refused and nothing is spent but gas. The default can be changed in <Link to="/settings">Settings</Link>.</p>
        ),
      },
    ],
  },
  {
    slug: "launch-a-token", group: "Get started", title: "Launch a token",
    lead: "A launch is one transaction. The form has two steps: what the token is, then its fees and options.",
    sections: [
      {
        id: "step-one", title: "Step 1: the token", body: (
          <ul>
            <li><b>Name</b>, up to {LIMITS.name} characters, and <b>ticker</b>, up to {LIMITS.symbol}. Neither can be changed later, and neither is unique.</li>
            <li><b>Picture.</b> Choose one from your device. It is cut square and kept by the site. A link to a picture you host yourself also works.</li>
            <li><b>Description</b>, up to {LIMITS.description} characters, and <b>links</b> to X, Telegram and a website. All optional.</li>
          </ul>
        ),
      },
      {
        id: "step-two", title: "Step 2: fees and options", body: (
          <ul>
            <li><b>Paired with.</b> {coin}, or another <D to="pair-assets">approved asset</D>.</li>
            <li><b>Creator fee.</b> An extra fee on every trade, from 0% to {maxCreatorFee}, fixed for good. See <D to="fees">Fees</D>.</li>
            <li><b>Opening buy.</b> You may buy in the launch transaction, before anyone else can.</li>
            <li><b>Buyback &amp; vest</b> or <b>Share fees with holders.</b> What happens to your side of the fees. See <D to="buyback-and-vesting">Buyback and vesting</D> and <D to="holder-fee-sharing">Holder fee sharing</D>.</li>
          </ul>
        ),
      },
      {
        id: "cost", title: "What it costs", body: (
          <p>The form's <b>You send</b> line is everything the transaction takes: your opening buy, if you make one, and nothing else but gas. The supply is not sold to you; all of it goes into the pool.</p>
        ),
      },
      {
        id: "after", title: "After the launch", body: (
          <>
            <p>The token trades from the same block. Your fees add up as it trades, and you can claim them at any time from the token's page or from <Link to={PATHS.me}>Portfolio</Link>.</p>
            <Note kind="warn">A launch cannot be undone or edited. Check the name, the ticker and the creator fee before you sign.</Note>
          </>
        ),
      },
    ],
  },
  {
    slug: "how-it-works", group: "How it works", title: "How it works",
    lead: "One transaction makes the token and its market. There is nothing to sell out first and nothing to graduate from.",
    sections: [
      {
        id: "launch", title: "What a launch does", body: (
          <>
            <div className="ld-facts">
              <div><b>1,000,000,000</b><span>tokens, fixed. No more can be made.</span></div>
              <div><b>1 transaction</b><span>makes the token and its Uniswap v4 pool.</span></div>
              <div><b>100%</b><span>of the supply goes into the pool. Nothing is set aside.</span></div>
            </div>
            <p>Every token opens at the same market cap, set by the protocol and shown on the form. The creator cannot choose it.</p>
          </>
        ),
      },
      {
        id: "price", title: "How the price moves", body: (
          <p>The pool holds the token on one side and the pair asset on the other. Buying takes tokens out and moves the price up; selling puts them back and moves it down. Large trades move it more, which is what <D to="first-trade">slippage</D> bounds.</p>
        ),
      },
      {
        id: "hook", title: "The hook", body: (
          <p>Every pool is attached to one hook contract. The pool itself charges nothing: the hook takes the fees on each trade, applies the <D to="snipe-tax">snipe tax</D>, and sends each share where it belongs.</p>
        ),
      },
      {
        id: "numbers", title: "Where the numbers come from", body: (
          <p>The site has no database of its own. Prices, trades, holders and the figures on <Link to="/analytics">Analytics</Link> are read from the chain when a page opens. The chain is the source of truth; if the site and the chain disagree, the chain is right.</p>
        ),
      },
    ],
  },
  {
    slug: "fees", group: "How it works", title: "Fees",
    lead: "Fees are taken in the asset the token is priced in, never in the token itself.",
    sections: [
      {
        id: "trade-fee", title: `The trade fee: ${base}`, body: (
          <>
            <div className="ld-split">
              <div className="bar"><i className="a" style={{ flex: FEES.creatorPct }} /><i className="b" style={{ flex: FEES.platformPct }} /></div>
              <dl>
                <div><dt><i className="a" />Creator</dt><dd>{creatorCut} of each trade</dd></div>
                <div><dt><i className="b" />Platform</dt><dd>{platformCut} of each trade</dd></div>
              </dl>
            </div>
            <p>Every buy and every sell pays {base}. {FEES.creatorPct}% of it goes to the creator's side and {FEES.platformPct}% to the platform.</p>
          </>
        ),
      },
      {
        id: "creator-fee", title: "The creator fee", body: (
          <p>A creator can add a fee of their own at launch, from 0% to {maxCreatorFee}. It is fixed for good and all of it goes to the creator's side. The token's page shows the total a trade pays; check it before you trade.</p>
        ),
      },
      {
        id: "snipe", title: "The snipe tax", body: (
          <p>Buys in a token's first {LAB_SNIPE.seconds} seconds pay an extra tax that starts at {LAB_SNIPE.pct}% and falls to zero. See <D to="snipe-tax">Snipe tax</D>.</p>
        ),
      },
      {
        id: "platform", title: "The platform's share", body: (
          <p>The platform's {FEES.platformPct}% goes to a contract made to buy the platform token and burn it.{BURN_UNSET ? " No platform token has been set yet, so for now that share waits in the contract." : ""} See <D to="buyback-and-burn">Buyback and burn</D>.</p>
        ),
      },
      {
        id: "claiming", title: "Claiming", body: (
          <p>A creator's fees wait in the fee bank until they are claimed. Claiming is one transaction, from the token's page or from <Link to={PATHS.me}>Portfolio</Link>, and pays in each pair asset the token earned.</p>
        ),
      },
    ],
  },
  {
    slug: "pair-assets", group: "How it works", title: "Pair assets",
    lead: `A token is priced in one asset: ${coin}, or another asset the protocol has approved.`,
    sections: [
      {
        id: "what", title: "What the pair asset is", body: (
          <p>It is the other side of the token's pool. Buyers spend it, sellers receive it, and every fee is paid in it. The token's card and page show it beside the name.</p>
        ),
      },
      {
        id: "eth", title: `Paying in ${coin} anyway`, body: (
          <p>When a token is priced in another asset and there is a route from {coin} to that asset, the trade form lets you pay in {coin}. Your {coin} is swapped on the way in, and what you sell comes back as {coin} on the way out. Those other pools take their own small fee.</p>
        ),
      },
      {
        id: "approved", title: "Which assets", body: (
          <p>Only approved assets can be chosen at launch. The launch form lists them. A token's pair asset cannot be changed afterwards.</p>
        ),
      },
    ],
  },
  {
    slug: "holder-fee-sharing", group: "How it works", title: "Holder fee sharing",
    lead: "A creator can give their whole side of the fees to the people holding the token.",
    sections: [
      {
        id: "what", title: "What is shared", body: (
          <p>With sharing on, everything on the creator's side, the {FEES.creatorPct}% of the trade fee and the whole creator fee, is paid to holders instead. The creator keeps none of it. It is chosen at launch and cannot be switched off.</p>
        ),
      },
      {
        id: "how", title: "How it is paid", body: (
          <ul>
            <li>Holders earn in proportion to what they hold, in the pair asset.</li>
            <li>What has built up is released in windows; the first trade or claim after a window closes releases it.</li>
            <li>The pool and the protocol's own vaults hold no share.</li>
            <li>What you have earned shows on the token's page and in <Link to={PATHS.me}>Portfolio</Link>, and is claimed there.</li>
          </ul>
        ),
      },
      {
        id: "mark", title: "How to tell", body: (
          <p>A token that shares its fees carries a small mark on its card, and its page says so beside what a trade pays.</p>
        ),
      },
    ],
  },
  {
    slug: "buyback-and-vesting", group: "How it works", title: "Buyback and vesting",
    lead: "A creator can have their fee share buy the token back, and receive what it buys over time.",
    sections: [
      {
        id: "what", title: "What it does", body: (
          <p>With this on, the creator's fee share is not paid out. It buys the token from its own pool, and what it buys is locked and released to the creator over the period chosen at launch: 30 days, 6 months, 1 year or 5 years.</p>
        ),
      },
      {
        id: "why", title: "Why a creator would", body: (
          <p>It turns fee income into a holding in the token that arrives slowly, in place of income in {coin} that arrives at once.</p>
        ),
      },
      {
        id: "limits", title: "What it cannot be combined with", body: (
          <p>It cannot be on together with <D to="holder-fee-sharing">holder fee sharing</D>: with sharing on, there is no creator share left to spend on a buyback.</p>
        ),
      },
    ],
  },
  {
    slug: "snipe-tax", group: "Protocol", title: "Snipe tax",
    lead: `Buys in a token's first ${LAB_SNIPE.seconds} seconds pay an extra tax that fades to zero.`,
    sections: [
      {
        id: "how", title: "How it works", body: (
          <p>The tax starts at {LAB_SNIPE.pct}% in the block the token launches in and falls steadily to zero within {LAB_SNIPE.seconds} seconds. It is taken in the pair asset, on buys only. Selling never pays it.</p>
        ),
      },
      {
        id: "why", title: "What it is for", body: (
          <p>Programs race to be the first buyer of every new token and sell to the people who come next. A tax that is highest in the first seconds makes that race unprofitable, so the first real buyers get a price close to the opening one.</p>
        ),
      },
      {
        id: "creator", title: "The creator's opening buy", body: (
          <p>A creator may buy in the launch transaction itself, before the pool is open to anyone else. That buy is shown as the token's first trade.</p>
        ),
      },
      {
        id: "see", title: "Seeing it", body: (
          <p>While the tax is running, the token's page and the trade form show the extra rate in the fee line and say when it ends.</p>
        ),
      },
    ],
  },
  {
    slug: "pool-and-liquidity", group: "Protocol", title: "Pool and liquidity",
    lead: "Each token has its own Uniswap v4 pool, and the whole supply starts in it.",
    sections: [
      {
        id: "pool", title: "The pool", body: (
          <p>The pool is a standard Uniswap v4 pool between the token and its pair asset, attached to the launchpad's hook. The token is not sold from a curve first: the pool is where it trades from the first block.</p>
        ),
      },
      {
        id: "liquidity", title: "Who holds the liquidity", body: (
          <>
            <p>The launch puts the supply into the pool as one position, held by the launchpad's factory contract. The creator does not hold it and cannot withdraw it.</p>
            {PERMANENT
              ? <Note>Launch liquidity cannot be withdrawn. The factory has no function that takes it out, for the platform, the creator or anyone else.</Note>
              : UNSAID ? null : <Note kind="warn">Launch liquidity is not locked. The platform can withdraw it at any time. If it is withdrawn, the token can no longer be sold into that pool. See <D to="risks">Risk disclosures</D>.</Note>}
          </>
        ),
      },
      {
        id: "depth", title: "How deep a pool is", body: (
          <p>A token's page shows its <b>Liquidity</b>: what the pool holds in the pair asset, in dollars. A thin pool moves more on every trade.</p>
        ),
      },
    ],
  },
  {
    slug: "buyback-and-burn", group: "Protocol", title: "Buyback and burn",
    lead: BURN_UNSET ? `The platform's ${FEES.platformPct}% of the trade fee is kept to buy the platform token and burn it, once there is one.` : `The platform's ${FEES.platformPct}% of the trade fee buys the platform token and burns it.`,
    sections: [
      {
        id: "how", title: "How it works", body: (
          <>
            <p>The platform's share of every trade fee is sent to one contract. That contract buys the platform token on the open market and burns what it buys. Nobody can withdraw from it.</p>
            {BURN_UNSET && <Note kind="warn">No platform token has been set yet. Until the platform admin sets one, nothing is bought or burned: the platform's share waits in the contract.</Note>}
            <ul>
              <li>A keeper triggers each buy. The contract limits how much one buy can spend and how soon the next one can follow.</li>
              <li>A buy that would get too poor a price is refused by the contract.</li>
            </ul>
          </>
        ),
      },
      {
        id: "see", title: "Seeing it", body: (
          <p>The <Link to="/flywheel">Buyback and burn</Link> page shows what has been burned, what is waiting, and every burn. <Link to="/analytics">Analytics</Link> has the same under Buybacks.</p>
        ),
      },
    ],
  },
  {
    slug: "what-is-fixed", group: "Protocol", title: "What is fixed",
    lead: "These are set in the launch transaction and stay that way for the life of the token.",
    sections: [
      {
        id: "nobody", title: "Nobody can", body: (
          <ul>
            <li>Make more of a token, or freeze a wallet.</li>
            {PERMANENT && <li>Withdraw a token's launch liquidity.</li>}
            <li>Raise a token's fees after launch.</li>
            <li>Change its name, its ticker or what it is priced in.</li>
            <li>Turn holder fee sharing or buyback and vesting on or off afterwards.</li>
          </ul>
        ),
      },
      {
        id: "creator", title: "The creator can", body: (
          <ul>
            <li>Claim the fees the token has earned them, at any time.</li>
            <li>Nothing else: a token has no creator switch after launch.</li>
          </ul>
        ),
      },
      {
        id: "platform", title: "The platform can", body: (
          <>
            <ul>
              <li>Pause new launches and open them again. Tokens already launched keep trading.</li>
              <li>Choose where the platform's {FEES.platformPct}% of the trade fee is sent.</li>
              <li>Approve, re-price or retire a pair asset. Tokens already priced in it keep trading.</li>
              <li>Switch off an add-on contract of the hook that turns out to be faulty. Pools keep trading without it.</li>
              <li>Set which token the buyback buys, and its pace.</li>
            </ul>
            <p>
              All of this is done from one wallet, the platform admin: {addr(dep.admin)}. That wallet is fixed in the contracts and cannot be replaced.
              {PERMANENT ? " It has no way to withdraw a token's launch liquidity, to change a token's fees or to move anyone's tokens." : " It cannot change a token's fees or move anyone's tokens."}
            </p>
          </>
        ),
      },
      ...(PERMANENT || UNSAID ? [] : [{
        id: "not-fixed", title: "What is not fixed", body: (
          <p>The token's launch liquidity is not locked: the platform can withdraw it at any time. See <D to="pool-and-liquidity">Pool and liquidity</D>.</p>
        ),
      }]),
    ],
  },
  {
    slug: "risks", group: "Protocol", title: "Risk disclosures",
    lead: "Tokens launched here are volatile and can lose all of their value.",
    sections: [
      {
        id: "tokens", title: "The tokens", body: (
          <ul>
            <li>Anyone can launch a token with any name, ticker and picture, including ones that imitate another project. {BRAND.name} does not check them.</li>
            <li>A creator can set a creator fee at launch, and can buy first in the launch transaction. Both are shown on the token's page.</li>
            <li>Listing or ranking a token on this site is not an endorsement.</li>
          </ul>
        ),
      },
      {
        id: "protocol", title: "The protocol", body: (
          <ul>
            {PERMANENT
              ? <li>Launch liquidity stays in the pool, but a pool can be thin: a large sale can move the price a long way. Only put in what you can afford to lose.</li>
              : UNSAID ? null : <li>Launch liquidity is not locked. The platform can withdraw a token's launch liquidity at any time, and a token whose liquidity is withdrawn can no longer be sold into that pool. Only put in what you can afford to lose.</li>}
            <li>Contracts can have faults that nobody has found yet.</li>
          </ul>
        ),
      },
      {
        id: "you", title: "Your own transactions", body: (
          <ul>
            <li>Transactions are signed by your wallet and cannot be reversed.</li>
            <li>This site, its data and the network can be unavailable or wrong. The chain is the source of truth.</li>
            <li>Nothing on this site is financial, legal or tax advice.</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: "contracts", group: "Developers", title: "Contracts",
    lead: LIVE && !DEMO ? `The addresses this site talks to on ${net}.` : "The addresses are listed here once the contracts are deployed.",
    sections: [
      {
        id: "addresses", title: "Addresses", body: LIVE && !DEMO ? (
          <dl className="ld-addr">
            {([["Factory", A.factory], ["Hook", A.hook], ["Fee bank", A.bank], ["Router", A.router], ["Burn contract", A.furnace]] as [string, string][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{addr(v)}</dd></div>)}
          </dl>
        ) : <Note>This is a preview. The contracts for {BRAND.name} are not deployed yet, so there are no addresses to list.</Note>,
      },
      {
        id: "parts", title: "What each one does", body: (
          <ul>
            <li><b>Factory.</b> Makes a token and its pool in one transaction, and holds the launch liquidity.</li>
            <li><b>Hook.</b> Attached to every pool. Takes the fees on each trade and applies the snipe tax.</li>
            <li><b>Fee bank.</b> Holds what creators and holders have earned until they claim it.</li>
            <li><b>Router.</b> What your wallet calls to buy and sell, with the least you accept.</li>
            <li><b>Burn contract.</b> Receives the platform's share, buys the platform token and burns it.{BURN_UNSET ? " No platform token is set yet, so the share waits there." : ""}</li>
          </ul>
        ),
      },
      {
        id: "events", title: "Reading trades", body: (
          <p>The hook emits one <code>Traded</code> event for every buy and sell, with the pool, the trader, the amounts and the fee. The site's chart, trade list and Analytics are built from those events.</p>
        ),
      },
    ],
  },
  {
    slug: "faq", group: "More", title: "FAQ",
    lead: "Short answers to what is asked most.",
    sections: [
      { id: "curve", title: "Is there a bonding curve?", body: <p>No. A token goes straight into a Uniswap v4 pool and trades there from the first block.</p> },
      ...(UNSAID ? [] : [PERMANENT
        ? { id: "locked", title: "Can launch liquidity be withdrawn?", body: <p>No. It is held by the factory contract, which has no function that takes it out. See <D to="pool-and-liquidity">Pool and liquidity</D>.</p> }
        : { id: "locked", title: "Is liquidity locked?", body: <p>No. The platform can withdraw a token's launch liquidity at any time. See <D to="pool-and-liquidity">Pool and liquidity</D> and <D to="risks">Risk disclosures</D>.</p> }]),
      { id: "cost", title: "What does a launch cost?", body: <p>Gas, and your opening buy if you choose to make one. The form shows the total before you sign.</p> },
      { id: "earn", title: "What does a creator earn?", body: <p>{FEES.creatorPct}% of the {base} trade fee, and all of the creator fee if the token has one. See <D to="fees">Fees</D>.</p> },
      { id: "change", title: "Can I change my token after launch?", body: <p>No. The name, the ticker, the fees and the options are fixed in the launch transaction. See <D to="what-is-fixed">What is fixed</D>.</p> },
      { id: "why-tax", title: "Why did my buy pay more than the fee shown on the card?", body: <p>A buy in a token's first {LAB_SNIPE.seconds} seconds also pays the <D to="snipe-tax">snipe tax</D>. The trade form shows the full rate before you sign.</p> },
      { id: "refused", title: "Why was my trade refused?", body: <p>Most often the price moved past your slippage before the trade settled. Try again, or allow more slippage. Nothing is spent on a refused trade but gas.</p> },
      { id: "fake", title: "How do I know a token is the real one?", body: <p>By its address. Names, tickers and pictures can be copied by anyone.</p> },
    ],
  },
];

// Chinese is offered on Okpad only; a build of another site leaves those pages out
const ZH = import.meta.env.VITE_SKIN === "okpad" && lang === "zh";
// a deployment on the floor backend has its own pages: the contract behind it works differently
// Reservo's contract works differently again, and its pages are its own (in English for now)
export const DOCS: DocPage[] = LP ? lpDocs(DOCS_EN) : FLOOR ? (ZH ? floorDocsZh(DOCS_ZH) : floorDocsEn(DOCS_EN)) : ZH ? DOCS_ZH : DOCS_EN;
export const DOC_GROUPS: string[] = LP ? LP_GROUPS : FLOOR ? (ZH ? FLOOR_GROUPS_ZH : FLOOR_GROUPS_EN) : ZH ? DOC_GROUPS_ZH : GROUPS_EN;
export const docBySlug = (slug: string | undefined) => DOCS.find((p) => p.slug === slug) ?? DOCS[0];
