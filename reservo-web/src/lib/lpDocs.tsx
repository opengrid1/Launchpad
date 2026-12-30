import { A, BRAND, DEMO, LIVE, dep } from "../config";
import { D, Note, PERMANENT, UNSAID, addr, coin, net, type DocPage } from "./labDocsKit";

/**
 * The docs of a deployment on the "lp" backend (src/lib/lp.ts): the same shape of pages as the others, describing
 * what Reservo's one contract does. A buy there gives the buyer a liquidity position, every trade pays one flat fee,
 * and the launch liquidity is held by the contract. What these pages say about withdrawing it follows the deployment's
 * `liquidity` setting, as the other docs do: left out, the platform's admin can withdraw it; "permanent", nobody can;
 * "unsaid", the pages say neither and list no admin functions (a test deployment about to be replaced).
 * It must match the contract the deployment names. These pages must say what the contract does and no more. English only for now: the Chinese site shows these pages until they are translated.
 */
const FEE = "3%", TO_POSITIONS = "1%", TO_PLATFORM = "2%";

export const LP_GROUPS = ["Get started", "How it works", "Protocol", "Developers", "More"];

/** `old` is the other backend's pages: the ones that hold here too are taken from it. */
export function lpDocs(old: DocPage[]): DocPage[] {
  const pages = build(old);
  if (!dep.draft) return pages;
  // a draft for review: every page opens by saying what it is
  const draft = {
    id: "draft", title: "Draft for review", body: (
      <Note kind="warn"><b>These pages are a draft.</b> They describe a version of the contract in which nobody, the platform included, can withdraw a token's launch liquidity. That version is not deployed. The contract in use today still lets the platform's admin withdraw it.</Note>
    ),
  };
  return pages.map((p) => ({ ...p, sections: [draft, ...p.sections] }));
}

function build(old: DocPage[]): DocPage[] {
  const keep = (slug: string) => old.filter((p) => p.slug === slug).map((p) => ({ ...p, group: "Get started" }));
  return [
    {
      slug: "introduction", group: "Get started", title: BRAND.name,
      lead: `A token launchpad on ${net} where buying a token makes you a liquidity provider in its pool.`,
      sections: [
        {
          id: "the-idea", title: "The whole idea", body: (
            <>
              <p>{BRAND.name} is a site and one contract on {net}. Every step is a transaction your own wallet signs. {BRAND.name} never holds the funds in your wallet.</p>
              <ol>
                <li><b>Launch.</b> One transaction makes a token and its own Uniswap v4 pool, and puts the whole supply into that pool.</li>
                <li><b>Buy.</b> A buy does not hand you loose tokens. About half of what you pay buys the token; the rest is paired with those tokens and placed in the pool as liquidity. You hold that as a <D to="positions">position</D>.</li>
                <li><b>Earn.</b> Every trade in the token pays {FEE}. {TO_POSITIONS} is shared by the token's positions, by their size; {TO_PLATFORM} goes to the platform.</li>
                <li><b>Leave.</b> You can close a position at any time and take what it holds, with what it has earned.</li>
              </ol>
            </>
          ),
        },
        {
          id: "start", title: "Get started", body: (
            <div className="ld-cards">
              <D to="wallet-setup"><b>Sign in</b><span>What you need before you can trade or launch.</span></D>
              <D to="first-trade"><b>Your first buy</b><span>What you pay, what you get, and how to leave.</span></D>
              <D to="positions"><b>Positions</b><span>What one holds, what it earns and how its value moves.</span></D>
              <D to="launch-a-token"><b>Launch a token</b><span>The form and what a launch costs.</span></D>
            </div>
          ),
        },
        {
          id: "before", title: "Before you put money in", body: (
            <p>Anyone can launch a token here with any name and picture. Tokens are volatile and can lose all their value. Read <D to="risks">the risk disclosures</D>{UNSAID ? "" : <> and <D to="pool-and-liquidity">how liquidity is held</D></>} first.</p>
          ),
        },
      ],
    },
    ...keep("wallet-setup"),
    {
      slug: "first-trade", group: "Get started", title: "Your first buy",
      lead: "What happens when you press Buy, and how to get out again.",
      sections: [
        {
          id: "buy", title: "Buying", body: (
            <>
              <ol>
                <li>Open a token's page and type an amount of {coin}. The smallest buy is 0.0001 {coin}.</li>
                <li>The form shows the tokens your position will hold and the least you accept. If the price moves past your slippage before the trade settles, it is refused and only gas is spent.</li>
                <li>Confirm in your wallet. You receive a position, shown under <b>Your positions</b> on the token's page and in your portfolio.</li>
              </ol>
              <Note>The contract works out how much of your {coin} to swap so that almost nothing is left over. What little is left comes back to you in the same transaction.</Note>
            </>
          ),
        },
        {
          id: "leave", title: "Leaving", body: (
            <ul>
              <li><b>Close to {coin}.</b> The position is taken out of the pool, its tokens are sold in the same transaction and everything is paid to you in {coin}. The sale pays the {FEE} fee.</li>
              <li><b>Take both.</b> The position is taken out and you receive its {coin} and its tokens as they are. You can sell the tokens later with the Sell tab.</li>
              <li><b>Claim.</b> Takes what the position has earned and leaves it in the pool.</li>
            </ul>
          ),
        },
        {
          id: "early", title: "The first 20 seconds", body: (
            <Note kind="warn">For 20 seconds after a token is launched, the fee on a buy starts at 99% and falls steadily to {FEE}. It makes buying in the launch block costly for bots. The extra goes to the platform. The token's page shows the fee in force right now.</Note>
          ),
        },
      ],
    },
    {
      slug: "launch-a-token", group: "Get started", title: "Launch a token",
      lead: "One transaction makes the token and its pool.",
      sections: [
        {
          id: "form", title: "The form", body: (
            <ul>
              <li><b>Name, ticker, picture, description and links.</b> They are written into the token and cannot be changed.</li>
              <li><b>An opening buy</b>, if you want one. It is made in the launch transaction at the plain {FEE} fee and becomes your first position.</li>
            </ul>
          ),
        },
        {
          id: "terms", title: "What every token gets", body: (
            <ul>
              <li>A supply of 1,000,000,000, all of it placed in the pool. No more can ever be made.</li>
              <li>A pool against {coin}, opening at a market cap of about $3,000.</li>
              <li>The {FEE} fee, divided as on <D to="fees">Fees</D>. A token's creator has no share of it and no special rights over the token.</li>
              {PERMANENT && <li>Launch liquidity that stays in the pool for good. See <D to="pool-and-liquidity">Pool and liquidity</D>.</li>}
            </ul>
          ),
        },
        { id: "cost", title: "What it costs", body: <p>Gas, and your opening buy if you make one. There is no launch fee.</p> },
      ],
    },
    {
      slug: "how-it-works", group: "How it works", title: "How it works",
      lead: "A token, a pool, and positions in it.",
      sections: [
        {
          id: "pool", title: "The pool", body: (
            <p>Each token has one Uniswap v4 pool against {coin}. At launch the whole supply is placed in it as the <b>launch liquidity</b>: tokens offered for sale at every price from the opening price up. Trading starts in the same block; there is no bonding curve and nothing to graduate from.</p>
          ),
        },
        {
          id: "buy", title: "A buy", body: (
            <p>A buy through {BRAND.name} does two things in one transaction: it swaps part of your {coin} for the token in the pool, then places those tokens and the rest of your {coin} back into the pool as liquidity over every price. That liquidity is yours: see <D to="positions">Positions</D>. Because part of every buy stays in the pool, the pool gets deeper as more people buy.</p>
          ),
        },
        {
          id: "elsewhere", title: "Trading from elsewhere", body: (
            <p>The pool is an ordinary Uniswap v4 pool, so another app or router can buy and sell in it. It pays the same {FEE} fee. A buy made that way receives loose tokens and no position.</p>
          ),
        },
      ],
    },
    {
      slug: "positions", group: "How it works", title: "Positions",
      lead: "What a buy gives you, and how it behaves.",
      sections: [
        {
          id: "what", title: "What a position is", body: (
            <p>A position is a share of a token's pool: an amount of {coin} and an amount of the token, side by side. It is held as an NFT in your wallet, so it can be sent to another wallet, and whoever holds it owns what is in it and what it has earned.</p>
          ),
        },
        {
          id: "earn", title: "What it earns", body: (
            <p>{TO_POSITIONS} of every trade in the token, in {coin}, shared between that token's positions by their size. It adds up in the contract; press <b>Claim</b> to take it, or it is paid when you close the position.</p>
          ),
        },
        {
          id: "value", title: "How its value moves", body: (
            <>
              <p>The mix inside a position changes with the price. When the token rises, the position holds more {coin} and fewer tokens; when it falls, more tokens and less {coin}.</p>
              <Note kind="warn">So a position gains less from a rise than the same money in loose tokens would, and loses less in a fall. If the token goes to nothing, the position is left holding tokens worth nothing: you can lose everything you put in, less what it earned.</Note>
            </>
          ),
        },
      ],
    },
    {
      slug: "fees", group: "How it works", title: "Fees",
      lead: `Every trade pays ${FEE}, taken in ${coin}.`,
      sections: [
        {
          id: "split", title: "Where it goes", body: (
            <dl className="ld-addr">
              <div><dt>The token's positions</dt><dd>{TO_POSITIONS} of the trade, shared by size</dd></div>
              <div><dt>The platform</dt><dd>{TO_PLATFORM} of the trade</dd></div>
            </dl>
          ),
        },
        { id: "side", title: "What it is taken from", body: <p>The {coin} side of the trade: what a buyer pays in, or what a seller is paid out. It is never taken in the token.</p> },
        { id: "opening", title: "The opening tax", body: <p>For 20 seconds after launch the fee on a buy starts at 99% and falls to {FEE}. The part above {FEE} goes to the platform. A creator's own opening buy, made in the launch transaction, pays the plain {FEE}.</p> },
        { id: "fixed", title: "Can it change?", body: <p>No. The fee and its division are written into the contract and are the same for every token.</p> },
      ],
    },
    {
      slug: "pool-and-liquidity", group: "Protocol", title: "Pool and liquidity",
      lead: "Two kinds of liquidity sit in a token's pool, and they are held differently.",
      sections: [
        {
          id: "launch", title: "The launch liquidity", body: (
            <>
              <p>The supply placed in the pool at launch, and the {coin} buyers have paid into it, are held by the launchpad's contract, not by the token's creator.</p>
              {UNSAID ? null : PERMANENT
                ? <Note><b>It cannot be withdrawn.</b> The contract has no function that takes a token's launch liquidity out of its pool: not for the token's creator, not for the platform, not for anyone. It stays in the pool for as long as the token exists.</Note>
                : <Note kind="warn"><b>It is not locked.</b> The platform's admin can withdraw a token's launch liquidity, in part or in whole: the {coin} in it is paid to a wallet the admin names, and the tokens in it are destroyed. After a withdrawal a token's pool is thinner and its price moves more on every trade, and no new position can be opened in it.</Note>}
            </>
          ),
        },
        {
          id: "positions", title: "Buyers' positions", body: (
            PERMANENT || UNSAID
              ? <p>A position belongs to the wallet that holds its NFT. Nobody else has a function that reaches a position or what it has earned, and a position can always be closed.</p>
              : <p>A position belongs to the wallet that holds its NFT. The admin has no function that reaches a position or what it has earned, and a position can always be closed, also after the launch liquidity has been withdrawn. With the launch liquidity gone, closing to {coin} may return part of a position as tokens, when the pool cannot take all of them.</p>
          ),
        },
      ],
    },
    {
      slug: "what-is-fixed", group: "Protocol", title: "What is fixed",
      lead: UNSAID ? "What nobody can change." : "What nobody can change, and what the platform's admin can do.",
      sections: [
        {
          id: "nobody", title: "Nobody can", body: (
            <ul>
              <li>Change a token's name, ticker, supply or fee, or make more of a token.</li>
              {PERMANENT && <li>Withdraw a token's launch liquidity from its pool.</li>}
              <li>Take or freeze a buyer's position or what it has earned.</li>
              <li>Stop a token from being traded.</li>
              <li>Replace the contract or change its rules: it cannot be upgraded.</li>
            </ul>
          ),
        },
        ...(UNSAID ? [] : [{
          id: "admin", title: PERMANENT ? "The platform's admin can only" : "The platform's admin can", body: (
            <ul>
              {!PERMANENT && <li>Withdraw a token's launch liquidity. See <D to="pool-and-liquidity">Pool and liquidity</D>.</li>}
              <li>Pause and resume new launches. Trading is not affected.</li>
              <li>Choose the wallet the platform's fees are paid to.</li>
              <li>Set the {coin} price used for a new token's opening price when the price feed gives none.</li>
            </ul>
          ),
        }]),
      ],
    },
    {
      slug: "risks", group: "Protocol", title: "Risk disclosures",
      lead: "Read this before you buy or launch.",
      sections: [
        {
          id: "list", title: "What can go wrong", body: (
            <ul>
              <li>Tokens here are highly volatile and can lose all of their value in minutes.</li>
              <li>Anyone can launch a token. Nobody vets tokens or the people who launch them, and a token's name, picture and links are whatever its creator wrote.</li>
              {!PERMANENT && !UNSAID && <li><b>A token's launch liquidity is not locked.</b> The platform's admin can withdraw it, which leaves the pool thin.</li>}
              {PERMANENT && <li>Launch liquidity that cannot be withdrawn does not hold a price up. A token can still fall to almost nothing when holders sell.</li>}
              <li>A position holds the token as well as {coin}. If the token falls, the position holds more of the token and is worth less. See <D to="positions">Positions</D>.</li>
              <li><b>The contract has not been audited by an outside firm.</b> It was tested by its authors on a copy of {net} and on {net} itself. A fault in it could lose what is in the pools.</li>
              <li>{net}, its sequencer, its price feed and the services this site depends on can fail, stall or change.</li>
              <li>Nothing on this site is advice. The figures here are read from {net} and can be late or wrong; the chain is the record.</li>
            </ul>
          ),
        },
      ],
    },
    {
      slug: "contracts", group: "Developers", title: "Contracts",
      lead: LIVE && !DEMO ? `The addresses this site talks to on ${net}. Their source is published on Sourcify.` : "The addresses are listed here once the contract is deployed.",
      sections: [
        {
          id: "addresses", title: "Addresses", body: LIVE && !DEMO ? (
            <dl className="ld-addr">
              {([["Launchpad", A.factory], ["Positions (NFTs)", dep.positions ?? ""], ["Uniswap v4 pool manager", A.poolManager]] as [string, string][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{addr(v)}</dd></div>)}
            </dl>
          ) : <Note>This is a preview. The contract for {BRAND.name} is not deployed yet, so there are no addresses to list.</Note>,
        },
        {
          id: "parts", title: "What each one does", body: (
            <ul>
              <li><b>Launchpad.</b> Makes a token and its pool in one transaction, is the hook of every pool, holds the launch liquidity and the positions' liquidity, and keeps the fees until they are claimed. Your wallet calls it to buy, to sell, to claim and to close a position.</li>
              <li><b>Positions.</b> One NFT for each position. Only the launchpad makes and destroys them.</li>
              <li><b>Uniswap v4 pool manager.</b> Uniswap's own contract, where every pool on {net} lives.</li>
            </ul>
          ),
        },
        { id: "events", title: "Reading trades", body: <p>The pool manager emits one <code>Swap</code> event for every trade in a token's pool, whichever app sent it. The site's chart, trade list and Analytics are built from those events.</p> },
      ],
    },
    {
      slug: "faq", group: "More", title: "FAQ",
      lead: "Short answers to what is asked most.",
      sections: [
        { id: "tokens", title: "I bought. Where are my tokens?", body: <p>In your position, in the pool. A buy here gives a position, not loose tokens. Close it with <b>Take both</b> to receive the tokens themselves. See <D to="positions">Positions</D>.</p> },
        { id: "curve", title: "Is there a bonding curve?", body: <p>No. A token goes straight into a Uniswap v4 pool and trades there from the first block.</p> },
        ...(UNSAID ? [] : [PERMANENT
          ? { id: "locked", title: "Can liquidity be withdrawn?", body: <p>The launch liquidity cannot, by anyone: the contract has no function for it. Your own position is yours, and you can close it at any time. See <D to="pool-and-liquidity">Pool and liquidity</D>.</p> }
          : { id: "locked", title: "Is liquidity locked?", body: <p>The launch liquidity is not: the platform can withdraw it. Your own position is yours alone. See <D to="pool-and-liquidity">Pool and liquidity</D>.</p> }]),
        { id: "cost", title: "What does a launch cost?", body: <p>Gas, and your opening buy if you choose to make one.</p> },
        { id: "earn", title: "What does a creator earn?", body: <p>Nothing from the fee as creator. A creator who makes an opening buy holds a position like anyone else, and it earns its share of the {TO_POSITIONS}.</p> },
        { id: "refused", title: "Why was my trade refused?", body: <p>Most often the price moved past your slippage before the trade settled, or the buy was under 0.0001 {coin}. Nothing is spent on a refused trade but gas.</p> },
        { id: "fake", title: "How do I know a token is the real one?", body: <p>By its address. Names, tickers and pictures can be copied by anyone.</p> },
      ],
    },
  ];
}
