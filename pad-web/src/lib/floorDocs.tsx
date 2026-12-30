import { Link } from "react-router-dom";
import { A, BRAND, DEMO, LIVE, dep } from "../config";
import { D, Note, PERMANENT, UNSAID, addr, coin, net, type DocPage } from "./labDocsKit";

/**
 * The docs of a deployment on the floor backend (src/lib/floor.ts), in English and in Simplified Chinese:
 * the same shape of pages as labDocs.tsx, describing what that one contract does. A token there has one
 * flat fee, one pair and a floor price, so the pages about fee options, pair assets, the snipe tax and the
 * buyback are not here, and a page about the floor is.
 *
 * What these pages say about withdrawing liquidity follows the deployment's `liquidity` setting, as the
 * other docs do: left out, the platform can withdraw it; "permanent", nobody can; "unsaid", neither is said.
 * It must match the contract the deployment names. The two languages are kept page for page.
 *
 * Not switched on yet: labDocs.tsx still serves the other backend's pages on every deployment.
 */
const FEE = "3%", THIRD = "1%", STEP = "25%", BUFFER = "1.56", FIRST_BUY = "3%";

export const FLOOR_GROUPS_EN = ["Get started", "How it works", "Protocol", "Developers", "More"];
export const FLOOR_GROUPS_ZH = ["快速开始", "运作方式", "协议", "开发者", "更多"];

/** `old` is the other backend's pages in the same language: the ones that hold here too are taken from it. */
export function floorDocsEn(old: DocPage[]): DocPage[] {
  const keep = (slug: string) => old.filter((p) => p.slug === slug);
  return [
    {
      slug: "introduction", group: "Get started", title: BRAND.name,
      lead: `A token launchpad on ${net}. Every token launches straight into its own Uniswap v4 pool, with a floor price under it that only moves up.`,
      sections: [
        {
          id: "the-idea", title: "The whole idea", body: (
            <>
              <p>{BRAND.name} is a site and one contract on {net}. Every step is a transaction your own wallet signs. {BRAND.name} never holds the tokens or the funds in your wallet.</p>
              <ol>
                <li><b>Launch.</b> One transaction makes your token and its own Uniswap v4 pool, and puts the whole supply into that pool.</li>
                <li><b>Trade.</b> Anyone can buy and sell in the pool from the same block. There is no bonding curve to sell out and nothing to graduate from.</li>
                <li><b>A floor.</b> Part of what buyers pay stays in the pool behind a floor price. At that price the pool buys whatever is sold, and the floor rises in steps as the token grows. See <D to="the-floor">The floor</D>.</li>
                <li><b>Earn.</b> Every trade pays {FEE}: {THIRD} to the floor, {THIRD} to the token's creator and {THIRD} to the platform, for the life of the token.</li>
              </ol>
            </>
          ),
        },
        {
          id: "start", title: "Get started", body: (
            <div className="ld-cards">
              <D to="wallet-setup"><b>Sign in</b><span>What you need before you can trade or launch.</span></D>
              <D to="first-trade"><b>Your first trade</b><span>Buying and selling a token, step by step.</span></D>
              <D to="launch-a-token"><b>Launch a token</b><span>The form and what a launch costs.</span></D>
              <D to="the-floor"><b>The floor</b><span>What it is, when it rises and what it does not do.</span></D>
            </div>
          ),
        },
        {
          id: "before", title: "Before you put money in", body: (
            <p>Anyone can launch a token here with any name and picture. Tokens are volatile, and above its floor a token can fall a long way. Read <D to="risks">the risk disclosures</D> and <D to="pool-and-liquidity">how liquidity is held</D> first.</p>
          ),
        },
      ],
    },
    ...keep("wallet-setup"),
    {
      slug: "first-trade", group: "Get started", title: "Your first trade",
      lead: "Buying and selling happen on the token's own page, from one button at the foot of the screen.",
      sections: [
        {
          id: "find", title: "Find a token", body: (
            <p>The Launches page lists every token, sorted by market cap, volume or age. The search in the bar finds a token by name, ticker or address. Open a token to see its chart, its trades and who holds it.</p>
          ),
        },
        {
          id: "buy", title: "Buy", body: (
            <ol>
              <li>Press <b>Buy</b>. A form opens in its place.</li>
              <li>Type an amount of {coin}, or press a sum. The form shows how many tokens it returns, after the fee.</li>
              <li>Check the <b>Fee</b> line, the <b>Slippage</b> and the <b>Least you accept</b>.</li>
              <li>Press the button and sign in your wallet.</li>
            </ol>
          ),
        },
        {
          id: "sell", title: "Sell", body: (
            <p>Once your wallet holds the token, a <b>Sell</b> button appears beside Buy. A sale first asks your wallet to approve the amount you are selling, and then sends the sale. The contract keeps no standing permission over your tokens, so the approval is for that amount only.</p>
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
      lead: "A launch is one transaction. The form has two steps: what the token is, then your opening buy.",
      sections: [
        {
          id: "step-one", title: "Step 1: the token", body: (
            <ul>
              <li><b>Name</b>, up to 32 characters, and <b>ticker</b>, up to 10. Neither can be changed later, and neither is unique.</li>
              <li><b>Picture.</b> Choose one from your device. It is cut square and kept by the site. A link to a picture you host yourself also works.</li>
              <li><b>Description</b>, up to 600 characters, and links to X, Telegram and a website. All optional.</li>
            </ul>
          ),
        },
        {
          id: "step-two", title: "Step 2: your opening buy", body: (
            <>
              <p>You may buy in the launch transaction, before anyone else can. That buy is capped at {FIRST_BUY} of the supply: a launch that asks for more is refused. It pays the same {FEE} fee as any trade and is shown as the token's first trade.</p>
              <p>There is nothing else to choose. Every token has the same supply, the same opening price, the same fee and the same floor rules.</p>
            </>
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
              <p>The token trades from the same block. Your {THIRD} of every trade adds up in the contract as it trades, and you can claim it at any time from the token's page or from <Link to="/profile">Portfolio</Link>. The wallet that launched is the creator for good.</p>
              <Note>A launch cannot be undone or edited. Check the name and the ticker before you sign.</Note>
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
              <p>Every token opens at the same market cap, set by the contract and shown on the form. The creator cannot choose it.</p>
            </>
          ),
        },
        {
          id: "supply", title: "Where the supply sits", body: (
            <p>About 30% of the supply sits on the price curve at launch. The other 70% is held back in the pool and is sold to buyers only as the price climbs. The {coin} those buyers pay stays in the pool, and it is what stands behind the floor.</p>
          ),
        },
        {
          id: "price", title: "How the price moves", body: (
            <p>The pool holds the token on one side and {coin} on the other. Buying takes tokens out and moves the price up; selling puts them back and moves it down. Large trades move it more, which is what slippage bounds. Selling stops moving the price down at the floor: see <D to="the-floor">The floor</D>.</p>
          ),
        },
        {
          id: "contract", title: "One contract", body: (
            <p>The contract that launches a token is also the hook attached to its pool. The fee is the pool's own, and the contract collects it, sets the floor's share aside in the pool and keeps the creator's and the platform's shares until they are paid.</p>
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
      slug: "the-floor", group: "How it works", title: "The floor",
      lead: "Every token has a floor price. At the floor the pool buys whatever is sold, and the floor only moves up.",
      sections: [
        {
          id: "what", title: "What it is", body: (
            <p>The floor is a price, set in {coin}. At that price a wall of {coin} in the pool buys every token that is sold into it. It is part of the pool itself, so it works wherever the pool is traded, even if this site is offline.</p>
          ),
        },
        {
          id: "money", title: "Where its money comes from", body: (
            <ul>
              <li>The {coin} buyers pay for the tokens the pool sells as the price climbs.</li>
              <li>{THIRD} of every trade, the floor's share of the fee.</li>
            </ul>
          ),
        },
        {
          id: "rises", title: "When it rises", body: (
            <>
              <p>It rises {STEP} at a time, and only when both of these are true:</p>
              <ul>
                <li>the {coin} in the pool can buy back every token in circulation at the new level;</li>
                <li>the price is at least {BUFFER} times the new floor, at two checks five minutes apart or more.</li>
              </ul>
              <p>A buy or a sell made on this site runs the check. The floor never moves down.</p>
            </>
          ),
        },
        {
          id: "sell", title: "Selling at the floor", body: (
            <p>Selling is never blocked. A sale at the floor is paid the floor price less the {FEE} fee. A large sale moves the price down to the floor first, and is paid the floor price for what is left.</p>
          ),
        },
        {
          id: "not", title: "What it does not do", body: (
            <ul>
              <li>It does not follow the top. After a big run it can sit far below the highest price.</li>
              <li>It is set in {coin}. If {coin} falls, the floor's value in dollars falls with it.</li>
              <li>It does not refund a buy. Someone who buys far above the floor can lose the difference, and the fees.</li>
              <li>It is not a promise of profit.</li>
            </ul>
          ),
        },
      ],
    },
    {
      slug: "fees", group: "How it works", title: "Fees",
      lead: `Every trade pays ${FEE}, on every token, and nobody can change it.`,
      sections: [
        {
          id: "trade", title: `The trade fee: ${FEE}`, body: (
            <>
              <div className="ld-split">
                <div className="bar"><i style={{ flex: 1, background: "var(--up)" }} /><i className="a" style={{ flex: 1 }} /><i className="b" style={{ flex: 1 }} /></div>
                <dl>
                  <div><dt><i style={{ background: "var(--up)" }} />Floor</dt><dd>{THIRD} of each trade</dd></div>
                  <div><dt><i className="a" />Creator</dt><dd>{THIRD} of each trade</dd></div>
                  <div><dt><i className="b" />Platform</dt><dd>{THIRD} of each trade</dd></div>
                </dl>
              </div>
              <p>Every buy and every sell pays {FEE}. It is the fee of the token's pool, so a trade pays the same wherever it is made. There is no other fee and no tax at launch.</p>
            </>
          ),
        },
        {
          id: "in", title: "What it is paid in", body: (
            <p>A buy pays its fee in {coin}. A sell pays it in the token. The contract sells the creator's and the platform's part of those tokens for {coin} later, a little at a time, and returns the floor's part to the pool.</p>
          ),
        },
        {
          id: "round", title: "A round trip", body: (
            <p>Buying and then selling at the same price costs about 5.9%, the fee paid twice.</p>
          ),
        },
        {
          id: "claiming", title: "Claiming", body: (
            <p>The creator's share waits in the contract until it is claimed. Claiming is one transaction, from the token's page or from <Link to="/profile">Portfolio</Link>, and pays in {coin}. The platform's share is paid to the platform's address.</p>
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
            <p>The pool is a Uniswap v4 pool between the token and {coin}, with the launchpad's contract as its hook. Only that contract can open such a pool or add liquidity to it. The token is not sold from a curve first: the pool is where it trades from the first block.</p>
          ),
        },
        {
          id: "holder", title: "Who holds the liquidity", body: (
            <>
              <p>The launch puts the supply into the pool as positions held by the launchpad's contract. The creator does not hold them and cannot withdraw them.</p>
              {PERMANENT
                ? <Note>Liquidity cannot be withdrawn. The contract has no function that takes it out, for the platform, the creator or anyone else.</Note>
                : UNSAID ? null : <Note kind="warn">Liquidity is not locked. The platform can withdraw a token's liquidity, the {coin} behind its floor included. If it is withdrawn, the floor is gone and the token can no longer be sold into that pool. See <D to="risks">Risk disclosures</D>.</Note>}
            </>
          ),
        },
        {
          id: "depth", title: "How deep a pool is", body: (
            <p>A token's page shows its <b>Liquidity</b>: the {coin} its pool holds, in dollars. That is the money behind the floor and above it. A thin pool moves more on every trade.</p>
          ),
        },
      ],
    },
    {
      slug: "what-is-fixed", group: "Protocol", title: "What is fixed",
      lead: "These are set in the contract or in the launch transaction, and stay that way for the life of the token.",
      sections: [
        {
          id: "nobody", title: "Nobody can", body: (
            <ul>
              <li>Make more of a token, or freeze a wallet.</li>
              <li>Change the {FEE} fee, or how it is split.</li>
              <li>Change a token's name or its ticker.</li>
              <li>Move the floor down.</li>
              {PERMANENT && <li>Withdraw a token's liquidity.</li>}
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
        ...(UNSAID ? [] : [PERMANENT
          ? { id: "platform", title: "The platform can", body: <p>Nothing. The contract has no admin and no owner, and it cannot be upgraded. The platform's share of the fee is paid to one address fixed in the contract.</p> }
          : {
            id: "platform", title: "The platform can", body: (
              <>
                <ul>
                  <li>Pause new launches and open them again. Tokens already launched keep trading.</li>
                  <li>Choose where the platform's {THIRD} of the trade fee is sent.</li>
                  <li>Set how long the liquidity of tokens launched from then on is out of its own reach.</li>
                  <li>Withdraw a token's liquidity once any such lock has ended. See <D to="pool-and-liquidity">Pool and liquidity</D>.</li>
                </ul>
                <p>All of this is done from one wallet, the platform admin: {addr(dep.admin)}. That wallet is fixed in the contract and cannot be replaced. It cannot change the fee or move anyone's tokens.</p>
              </>
            ),
          }]),
      ],
    },
    {
      slug: "risks", group: "Protocol", title: "Risk disclosures",
      lead: "Tokens launched here are volatile, and above its floor a token can lose most of its value.",
      sections: [
        {
          id: "tokens", title: "The tokens", body: (
            <ul>
              <li>Anyone can launch a token with any name, ticker and picture, including ones that imitate another project. {BRAND.name} does not check them.</li>
              <li>A creator can buy first in the launch transaction, up to {FIRST_BUY} of the supply. It is shown on the token's page.</li>
              <li>Listing or ranking a token on this site is not an endorsement.</li>
            </ul>
          ),
        },
        {
          id: "floor", title: "The floor", body: (
            <ul>
              <li>A floor is not a promise of profit. It can sit far below the price you paid.</li>
              <li>It is set in {coin}, and is worth less in dollars when {coin} falls.</li>
              <li>A sale at the floor still pays the {FEE} fee.</li>
              {!PERMANENT && !UNSAID && <li>Liquidity is not locked. The platform can withdraw a token's liquidity, and a token whose liquidity is withdrawn has no floor and can no longer be sold into that pool. Only put in what you can afford to lose.</li>}
            </ul>
          ),
        },
        {
          id: "protocol", title: "The contract", body: (
            <ul>
              <li>The contract is new and has not been audited. It can have faults that nobody has found yet, and it cannot be changed once deployed.</li>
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
      lead: LIVE && !DEMO ? `The addresses this site talks to on ${net}.` : "The addresses are listed here once the contract is deployed.",
      sections: [
        {
          id: "addresses", title: "Addresses", body: LIVE && !DEMO ? (
            <dl className="ld-addr">
              {([["Launchpad", A.factory], ["Uniswap v4 pool manager", A.poolManager]] as [string, string][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{addr(v)}</dd></div>)}
            </dl>
          ) : <Note>This is a preview. The contract for {BRAND.name} is not deployed yet, so there are no addresses to list.</Note>,
        },
        {
          id: "parts", title: "What each one does", body: (
            <ul>
              <li><b>Launchpad.</b> Makes a token and its pool in one transaction, holds the pool's liquidity, is the hook of every pool, and keeps the fees until they are paid. Your wallet calls it to buy and to sell, with the least you accept.</li>
              <li><b>Uniswap v4 pool manager.</b> Uniswap's own contract, where every pool on {net} lives and where the pools' tokens are kept.</li>
            </ul>
          ),
        },
        {
          id: "events", title: "Reading trades", body: (
            <p>The pool manager emits one <code>Swap</code> event for every trade in a token's pool, whichever router sent it. The site's chart, trade list and Analytics are built from those events.</p>
          ),
        },
      ],
    },
    {
      slug: "faq", group: "More", title: "FAQ",
      lead: "Short answers to what is asked most.",
      sections: [
        { id: "curve", title: "Is there a bonding curve?", body: <p>No. A token goes straight into a Uniswap v4 pool and trades there from the first block.</p> },
        { id: "floor", title: "Can a token go below its floor?", body: <p>Not in its pool: at the floor the pool buys what is sold, for as long as the liquidity is there. A sale there is paid the floor price less the {FEE} fee. See <D to="the-floor">The floor</D>.</p> },
        ...(UNSAID ? [] : [PERMANENT
          ? { id: "locked", title: "Can liquidity be withdrawn?", body: <p>No. It is held by the launchpad's contract, which has no function that takes it out. See <D to="pool-and-liquidity">Pool and liquidity</D>.</p> }
          : { id: "locked", title: "Is liquidity locked?", body: <p>No. The platform can withdraw a token's liquidity. See <D to="pool-and-liquidity">Pool and liquidity</D> and <D to="risks">Risk disclosures</D>.</p> }]),
        { id: "cost", title: "What does a launch cost?", body: <p>Gas, and your opening buy if you choose to make one. The form shows the total before you sign.</p> },
        { id: "earn", title: "What does a creator earn?", body: <p>{THIRD} of every trade in the token, for as long as it trades. See <D to="fees">Fees</D>.</p> },
        { id: "change", title: "Can I change my token after launch?", body: <p>No. The name, the ticker and the fee are fixed. See <D to="what-is-fixed">What is fixed</D>.</p> },
        { id: "refused", title: "Why was my trade refused?", body: <p>Most often the price moved past your slippage before the trade settled. Try again, or allow more slippage. Nothing is spent on a refused trade but gas.</p> },
        { id: "fake", title: "How do I know a token is the real one?", body: <p>By its address. Names, tickers and pictures can be copied by anyone.</p> },
      ],
    },
  ];
}

/** The same pages in Simplified Chinese, page for page. When a page changes above, change it here too. */
export function floorDocsZh(old: DocPage[]): DocPage[] {
  const keep = (slug: string) => old.filter((p) => p.slug === slug);
  return [
    {
      slug: "introduction", group: "快速开始", title: BRAND.name,
      lead: `${net} 上的代币发射台。每个代币发射后直接进入自己的 Uniswap v4 资金池，并且有一个只升不降的底价。`,
      sections: [
        {
          id: "the-idea", title: "核心思路", body: (
            <>
              <p>{BRAND.name} 是 {net} 上的一个网站和一个合约。每一步都是由你自己的钱包签名的交易。{BRAND.name} 从不托管你钱包里的代币或资金。</p>
              <ol>
                <li><b>发射。</b>一笔交易创建你的代币和它自己的 Uniswap v4 资金池，并把全部供应量放入该池。</li>
                <li><b>交易。</b>任何人都可以从同一区块起在池中买卖。没有需要卖完的联合曲线，也没有“毕业”。</li>
                <li><b>底价。</b>买家支付的一部分会留在池中，支撑一个底价。在这个价格上，池子会买下所有卖出的代币；随着代币成长，底价逐级上升。见<D to="the-floor">底价</D>。</li>
                <li><b>收益。</b>每笔交易支付 {FEE}：{THIRD} 给底价，{THIRD} 给代币创建者，{THIRD} 给平台，在代币存续期间一直如此。</li>
              </ol>
            </>
          ),
        },
        {
          id: "start", title: "快速开始", body: (
            <div className="ld-cards">
              <D to="wallet-setup"><b>登录</b><span>交易或发射之前需要准备什么。</span></D>
              <D to="first-trade"><b>你的第一笔交易</b><span>一步一步买入和卖出代币。</span></D>
              <D to="launch-a-token"><b>发射代币</b><span>表单内容和发射的费用。</span></D>
              <D to="the-floor"><b>底价</b><span>它是什么、何时上升、不能做什么。</span></D>
            </div>
          ),
        },
        {
          id: "before", title: "投入资金之前", body: (
            <p>任何人都可以在这里用任意名称和图片发射代币。代币波动很大，在底价之上可能大幅下跌。请先阅读<D to="risks">风险披露</D>和<D to="pool-and-liquidity">流动性如何持有</D>。</p>
          ),
        },
      ],
    },
    ...keep("wallet-setup"),
    {
      slug: "first-trade", group: "快速开始", title: "你的第一笔交易",
      lead: "买入和卖出都在代币自己的页面上进行，入口是屏幕底部的一个按钮。",
      sections: [
        {
          id: "find", title: "找到代币", body: (
            <p>发射页面列出所有代币，可按市值、成交量或时间排序。顶栏的搜索可以按名称、代码或地址查找代币。打开代币即可查看它的图表、成交记录和持有者。</p>
          ),
        },
        {
          id: "buy", title: "买入", body: (
            <ol>
              <li>点击<b>买入</b>，原处会打开一个表单。</li>
              <li>输入 {coin} 的数量，或点击预设金额。表单会显示扣除手续费后能得到多少代币。</li>
              <li>核对<b>手续费</b>、<b>滑点</b>和<b>最少获得</b>。</li>
              <li>点击按钮并在钱包中签名。</li>
            </ol>
          ),
        },
        {
          id: "sell", title: "卖出", body: (
            <p>钱包持有该代币后，买入旁边会出现<b>卖出</b>按钮。卖出时，钱包会先被要求授权你要卖出的数量，然后再发送卖出交易。合约不保留对你代币的长期授权，因此每次授权只针对该数量。</p>
          ),
        },
        {
          id: "slippage", title: "滑点", body: (
            <p>从你签名到交易成交之间，价格可能变动。滑点是你允许的变动幅度。如果变动超过这个幅度，交易会被拒绝，除了 Gas 之外不会花费任何东西。默认值可以在<Link to="/settings">设置</Link>中修改。</p>
          ),
        },
      ],
    },
    {
      slug: "launch-a-token", group: "快速开始", title: "发射代币",
      lead: "发射只需一笔交易。表单分两步：先填写代币信息，再填写你的开盘买入。",
      sections: [
        {
          id: "step-one", title: "第 1 步：代币", body: (
            <ul>
              <li><b>名称</b>最多 32 个字符，<b>代码</b>最多 10 个字符。两者之后都无法修改，也都不唯一。</li>
              <li><b>图片。</b>从设备中选择一张。它会被裁成正方形并由网站保存。也可以使用你自己托管的图片链接。</li>
              <li><b>简介</b>最多 600 个字符，以及 X、Telegram 和网站的链接。均为选填。</li>
            </ul>
          ),
        },
        {
          id: "step-two", title: "第 2 步：你的开盘买入", body: (
            <>
              <p>你可以在发射交易中买入，早于任何其他人。这笔买入的上限是供应量的 {FIRST_BUY}：超过上限的发射会被拒绝。它和其他交易一样支付 {FEE} 的手续费，并显示为代币的第一笔成交。</p>
              <p>没有其他需要选择的选项。每个代币的供应量、开盘价格、手续费和底价规则都相同。</p>
            </>
          ),
        },
        {
          id: "cost", title: "需要多少费用", body: (
            <p>表单中的<b>你将发送</b>一行就是这笔交易收取的全部：你的开盘买入（如果有），除此之外只有 Gas。供应量并不是卖给你的；它全部进入资金池。</p>
          ),
        },
        {
          id: "after", title: "发射之后", body: (
            <>
              <p>代币从同一区块起即可交易。每笔交易中属于你的 {THIRD} 会在合约中累积，你可以随时在代币页面或<Link to="/profile">资产</Link>页面领取。发射代币的钱包永久是它的创建者。</p>
              <Note>发射无法撤销或修改。签名前请核对名称和代码。</Note>
            </>
          ),
        },
      ],
    },
    {
      slug: "how-it-works", group: "运作方式", title: "运作方式",
      lead: "一笔交易同时创建代币和它的市场。不需要先卖完什么，也没有“毕业”。",
      sections: [
        {
          id: "launch", title: "发射做了什么", body: (
            <>
              <div className="ld-facts">
                <div><b>1,000,000,000</b><span>枚代币，数量固定，无法增发。</span></div>
                <div><b>1 笔交易</b><span>创建代币和它的 Uniswap v4 资金池。</span></div>
                <div><b>100%</b><span>的供应量进入资金池，没有任何预留。</span></div>
              </div>
              <p>每个代币都以相同的市值开盘，由合约设定并显示在表单上。创建者无法选择。</p>
            </>
          ),
        },
        {
          id: "supply", title: "供应量放在哪里", body: (
            <p>发射时约 30% 的供应量位于价格曲线上。其余 70% 留在池中，只有在价格上涨时才卖给买家。这些买家支付的 {coin} 留在池中，正是它们支撑着底价。</p>
          ),
        },
        {
          id: "price", title: "价格如何变动", body: (
            <p>资金池一侧是代币，另一侧是 {coin}。买入会取出代币并推高价格；卖出会放回代币并压低价格。大额交易对价格的影响更大，滑点限制的正是这一点。卖出到底价时，价格不再继续下跌：见<D to="the-floor">底价</D>。</p>
          ),
        },
        {
          id: "contract", title: "一个合约", body: (
            <p>发射代币的合约同时也是挂接在资金池上的 Hook。手续费是资金池自身的费用，由该合约收取：它把底价的份额留在池中，并保管创建者和平台的份额，直到支付为止。</p>
          ),
        },
        {
          id: "numbers", title: "数据从哪里来", body: (
            <p>网站没有自己的数据库。价格、成交、持有者以及<Link to="/analytics">数据</Link>页面上的数字，都是在页面打开时从链上读取的。链是唯一的事实来源；如果网站与链上不一致，以链上为准。</p>
          ),
        },
      ],
    },
    {
      slug: "the-floor", group: "运作方式", title: "底价",
      lead: "每个代币都有一个底价。在底价上，池子会买下所有卖出的代币，而且底价只升不降。",
      sections: [
        {
          id: "what", title: "它是什么", body: (
            <p>底价是一个以 {coin} 计价的价格。在这个价格上，池中有一堵 {coin} 的“墙”，会买下卖到这里的每一枚代币。它是资金池本身的一部分，因此无论在哪里交易这个池子都有效，即使本网站无法访问。</p>
          ),
        },
        {
          id: "money", title: "它的资金从哪里来", body: (
            <ul>
              <li>价格上涨时，买家为池子卖出的代币支付的 {coin}。</li>
              <li>每笔交易的 {THIRD}，即手续费中属于底价的份额。</li>
            </ul>
          ),
        },
        {
          id: "rises", title: "何时上升", body: (
            <>
              <p>它每次上升 {STEP}，并且只有在以下两个条件同时满足时才会上升：</p>
              <ul>
                <li>池中的 {coin} 足以在新的价位买回所有流通中的代币；</li>
                <li>价格至少是新底价的 {BUFFER} 倍，并且在相隔五分钟或更久的两次检查中都是如此。</li>
              </ul>
              <p>在本网站上进行的买入或卖出会触发检查。底价永远不会下调。</p>
            </>
          ),
        },
        {
          id: "sell", title: "在底价卖出", body: (
            <p>卖出永远不会被阻止。在底价卖出时，得到的是底价扣除 {FEE} 手续费后的金额。大额卖出会先把价格压到底价，其余部分按底价成交。</p>
          ),
        },
        {
          id: "not", title: "它不能做什么", body: (
            <ul>
              <li>它不会跟随最高价。大涨之后，底价可能远低于最高价。</li>
              <li>它以 {coin} 计价。如果 {coin} 下跌，底价的美元价值也随之下跌。</li>
              <li>它不会退还买入的资金。在远高于底价处买入的人，可能损失这段差价以及手续费。</li>
              <li>它不是盈利的承诺。</li>
            </ul>
          ),
        },
      ],
    },
    {
      slug: "fees", group: "运作方式", title: "手续费",
      lead: `每个代币的每笔交易都支付 ${FEE}，任何人都无法更改。`,
      sections: [
        {
          id: "trade", title: `交易手续费：${FEE}`, body: (
            <>
              <div className="ld-split">
                <div className="bar"><i style={{ flex: 1, background: "var(--up)" }} /><i className="a" style={{ flex: 1 }} /><i className="b" style={{ flex: 1 }} /></div>
                <dl>
                  <div><dt><i style={{ background: "var(--up)" }} />底价</dt><dd>每笔交易的 {THIRD}</dd></div>
                  <div><dt><i className="a" />创建者</dt><dd>每笔交易的 {THIRD}</dd></div>
                  <div><dt><i className="b" />平台</dt><dd>每笔交易的 {THIRD}</dd></div>
                </dl>
              </div>
              <p>每次买入和每次卖出都支付 {FEE}。这是代币资金池自身的费用，因此无论在哪里交易，支付的都一样。没有其他费用，发射时也没有额外的税。</p>
            </>
          ),
        },
        {
          id: "in", title: "用什么支付", body: (
            <p>买入时手续费以 {coin} 支付，卖出时以代币支付。合约之后会分批把这些代币中属于创建者和平台的部分卖成 {coin}，并把属于底价的部分放回池中。</p>
          ),
        },
        {
          id: "round", title: "一买一卖", body: (
            <p>在同一价格买入后再卖出，成本约为 5.9%，即支付两次手续费。</p>
          ),
        },
        {
          id: "claiming", title: "领取", body: (
            <p>创建者的份额留在合约中，直到被领取。领取只需一笔交易，可在代币页面或<Link to="/profile">资产</Link>页面进行，以 {coin} 支付。平台的份额支付到平台的地址。</p>
          ),
        },
      ],
    },
    {
      slug: "pool-and-liquidity", group: "协议", title: "资金池与流动性",
      lead: "每个代币都有自己的 Uniswap v4 资金池，全部供应量一开始都在其中。",
      sections: [
        {
          id: "pool", title: "资金池", body: (
            <p>资金池是代币与 {coin} 之间的 Uniswap v4 池，发射台的合约是它的 Hook。只有该合约可以创建这样的池子或向其中添加流动性。代币不会先从曲线上卖出：从第一个区块起，它就在这个池中交易。</p>
          ),
        },
        {
          id: "holder", title: "谁持有流动性", body: (
            <>
              <p>发射时，供应量以若干头寸的形式进入资金池，由发射台的合约持有。创建者不持有这些头寸，也无法取出。</p>
              {PERMANENT
                ? <Note>流动性无法取出。合约中没有任何可以取出它的函数，平台、创建者或任何其他人都不行。</Note>
                : UNSAID ? null : <Note kind="warn">流动性未锁定。平台可以取出代币的流动性，包括底价背后的 {coin}。一旦被取出，底价即不存在，该代币也无法再卖入这个池子。见<D to="risks">风险披露</D>。</Note>}
            </>
          ),
        },
        {
          id: "depth", title: "池子有多深", body: (
            <p>代币页面会显示它的<b>流动性</b>：池中持有的 {coin}，以美元计。这就是底价背后以及底价之上的资金。池子越浅，每笔交易对价格的影响越大。</p>
          ),
        },
      ],
    },
    {
      slug: "what-is-fixed", group: "协议", title: "哪些是固定的",
      lead: "以下内容由合约或发射交易设定，并在代币存续期间保持不变。",
      sections: [
        {
          id: "nobody", title: "任何人都不能", body: (
            <ul>
              <li>增发代币，或冻结钱包。</li>
              <li>更改 {FEE} 的手续费，或它的分配方式。</li>
              <li>更改代币的名称或代码。</li>
              <li>下调底价。</li>
              {PERMANENT && <li>取出代币的流动性。</li>}
            </ul>
          ),
        },
        {
          id: "creator", title: "创建者可以", body: (
            <ul>
              <li>随时领取代币为其赚取的手续费。</li>
              <li>除此之外没有别的：发射之后，代币没有任何创建者开关。</li>
            </ul>
          ),
        },
        ...(UNSAID ? [] : [PERMANENT
          ? { id: "platform", title: "平台可以", body: <p>什么都不能。合约没有管理员，也没有所有者，并且无法升级。平台在手续费中的份额支付到合约中固定的一个地址。</p> }
          : {
            id: "platform", title: "平台可以", body: (
              <>
                <ul>
                  <li>暂停新的发射并重新开放。已发射的代币继续交易。</li>
                  <li>选择平台那 {THIRD} 交易手续费的去向。</li>
                  <li>设定此后发射的代币的流动性在多长时间内平台自己无法动用。</li>
                  <li>在这类锁定结束后取出代币的流动性。见<D to="pool-and-liquidity">资金池与流动性</D>。</li>
                </ul>
                <p>以上操作都由一个钱包完成，即平台管理员：{addr(dep.admin)}。该钱包固定在合约中，无法更换。它不能更改手续费，也不能转移任何人的代币。</p>
              </>
            ),
          }]),
      ],
    },
    {
      slug: "risks", group: "协议", title: "风险披露",
      lead: "在这里发射的代币波动很大，在底价之上，代币可能损失大部分价值。",
      sections: [
        {
          id: "tokens", title: "代币", body: (
            <ul>
              <li>任何人都可以用任意名称、代码和图片发射代币，包括模仿其他项目的。{BRAND.name} 不会对它们进行审核。</li>
              <li>创建者可以在发射交易中抢先买入，最多为供应量的 {FIRST_BUY}。这会显示在代币页面上。</li>
              <li>代币在本网站被列出或排名，并不代表认可。</li>
            </ul>
          ),
        },
        {
          id: "floor", title: "底价", body: (
            <ul>
              <li>底价不是盈利的承诺。它可能远低于你的买入价。</li>
              <li>它以 {coin} 计价，{coin} 下跌时，它的美元价值也会减少。</li>
              <li>在底价卖出仍需支付 {FEE} 的手续费。</li>
              {!PERMANENT && !UNSAID && <li>流动性未锁定。平台可以取出代币的流动性；流动性被取出的代币没有底价，也无法再卖入该池。只投入你能承受损失的资金。</li>}
            </ul>
          ),
        },
        {
          id: "protocol", title: "合约", body: (
            <ul>
              <li>合约是新的，尚未经过审计。它可能存在尚未被发现的缺陷，而且部署后无法更改。</li>
            </ul>
          ),
        },
        {
          id: "you", title: "你自己的交易", body: (
            <ul>
              <li>交易由你的钱包签名，无法撤销。</li>
              <li>本网站、其数据以及网络都可能不可用或出错。链是唯一的事实来源。</li>
              <li>本网站的任何内容都不构成财务、法律或税务建议。</li>
            </ul>
          ),
        },
      ],
    },
    {
      slug: "contracts", group: "开发者", title: "合约",
      lead: LIVE && !DEMO ? `本网站在 ${net} 上交互的地址。` : "合约部署后，地址会列在这里。",
      sections: [
        {
          id: "addresses", title: "地址", body: LIVE && !DEMO ? (
            <dl className="ld-addr">
              {([["发射台", A.factory], ["Uniswap v4 池管理器", A.poolManager]] as [string, string][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{addr(v)}</dd></div>)}
            </dl>
          ) : <Note>这是预览版。{BRAND.name} 的合约尚未部署，因此没有可列出的地址。</Note>,
        },
        {
          id: "parts", title: "各自的作用", body: (
            <ul>
              <li><b>发射台。</b>在一笔交易中创建代币和它的资金池，持有池子的流动性，是每个池子的 Hook，并保管手续费直到支付。你的钱包买卖时调用它，并带上你的最少获得数量。</li>
              <li><b>Uniswap v4 池管理器。</b>Uniswap 自己的合约，{net} 上的每个池子都在其中，池子的代币也保存在那里。</li>
            </ul>
          ),
        },
        {
          id: "events", title: "读取成交", body: (
            <p>代币池中的每一笔交易，无论由哪个路由发出，池管理器都会发出一个 <code>Swap</code> 事件。网站的图表、成交列表和数据页面都基于这些事件构建。</p>
          ),
        },
      ],
    },
    {
      slug: "faq", group: "更多", title: "常见问题",
      lead: "对最常见问题的简短回答。",
      sections: [
        { id: "curve", title: "有联合曲线吗？", body: <p>没有。代币直接进入 Uniswap v4 资金池，并从第一个区块起在那里交易。</p> },
        { id: "floor", title: "代币会跌破底价吗？", body: <p>在它的池子里不会：只要流动性还在，池子就会在底价买下卖出的代币。在那里卖出，得到的是底价扣除 {FEE} 手续费后的金额。见<D to="the-floor">底价</D>。</p> },
        ...(UNSAID ? [] : [PERMANENT
          ? { id: "locked", title: "流动性可以被取出吗？", body: <p>不可以。它由发射台的合约持有，而该合约没有任何可以取出它的函数。见<D to="pool-and-liquidity">资金池与流动性</D>。</p> }
          : { id: "locked", title: "流动性锁定了吗？", body: <p>没有。平台可以取出代币的流动性。见<D to="pool-and-liquidity">资金池与流动性</D>和<D to="risks">风险披露</D>。</p> }]),
        { id: "cost", title: "发射需要多少费用？", body: <p>Gas，以及你选择进行的开盘买入。表单会在你签名前显示总额。</p> },
        { id: "earn", title: "创建者能赚到什么？", body: <p>该代币每笔交易的 {THIRD}，只要它还在交易。见<D to="fees">手续费</D>。</p> },
        { id: "change", title: "发射后可以修改我的代币吗？", body: <p>不可以。名称、代码和手续费都是固定的。见<D to="what-is-fixed">哪些是固定的</D>。</p> },
        { id: "refused", title: "为什么我的交易被拒绝？", body: <p>最常见的原因是成交前价格变动超过了你的滑点。请重试，或允许更大的滑点。被拒绝的交易除了 Gas 之外不会花费任何东西。</p> },
        { id: "fake", title: "如何确认代币是真的？", body: <p>看它的地址。名称、代码和图片任何人都可以复制。</p> },
      ],
    },
  ];
}
