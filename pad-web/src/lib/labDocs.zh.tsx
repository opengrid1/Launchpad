import { Link } from "react-router-dom";
import { A, BRAND, DEMO, FEES, LIVE, dep } from "../config";
import { LAB_SNIPE } from "../components/launch/LabForm";
import { LIMITS } from "./launch";
import { PATHS } from "./paths";
import { BURN_UNSET, D, Note, PERMANENT, UNSAID, addr, base, coin, creatorCut, maxCreatorFee, net, platformCut, type DocPage } from "./labDocsKit";

/**
 * The docs in Simplified Chinese: the same pages, sections and figures as labDocs.tsx, page for page.
 * When a page changes there, change it here too.
 */
export const DOC_GROUPS_ZH = ["快速开始", "运作方式", "协议", "开发者", "更多"];

export const DOCS_ZH: DocPage[] = [
  {
    slug: "introduction", group: "快速开始", title: BRAND.name,
    lead: `${net} 上的代币发射台。每个代币发射后直接进入自己的 Uniswap v4 资金池，并在同一区块开始交易。`,
    sections: [
      {
        id: "the-idea", title: "核心思路", body: (
          <>
            <p>{BRAND.name} 是 {net} 上的一个网站和一组合约。每一步都是由你自己的钱包签名的交易。{BRAND.name} 从不托管你钱包里的代币或资金。</p>
            <ol>
              <li><b>发射。</b>一笔交易创建你的代币和它自己的 Uniswap v4 资金池，并把全部供应量放入该池。</li>
              <li><b>交易。</b>从同一区块起，任何人都可以在池中买卖。没有需要卖完的联合曲线，也不需要“毕业”。</li>
              <li><b>收益。</b>每笔交易支付 {base} 的手续费，如果代币设有创建者费用，还需另付该费用。在代币的整个生命周期内，创建者获得手续费的 {FEES.creatorPct}% 以及全部创建者费用。</li>
            </ol>
          </>
        ),
      },
      {
        id: "start", title: "开始使用", body: (
          <div className="ld-cards">
            <D to="wallet-setup"><b>登录</b><span>交易或发射之前需要准备什么。</span></D>
            <D to="first-trade"><b>第一笔交易</b><span>一步一步买入和卖出代币。</span></D>
            <D to="launch-a-token"><b>发射代币</b><span>表单、选项以及费用。</span></D>
            <D to="fees"><b>费用</b><span>每笔交易支付什么，又分给谁。</span></D>
          </div>
        ),
      },
      {
        id: "before", title: "投入资金之前", body: (
          <>
            <p>任何人都可以在这里用任意名称和图片发射代币。代币波动剧烈，可能损失全部价值。请先阅读<D to="risks">风险披露</D>和<D to="pool-and-liquidity">流动性由谁持有</D>。</p>
          </>
        ),
      },
    ],
  },
  {
    slug: "wallet-setup", group: "快速开始", title: "登录",
    lead: `你需要一种登录方式，以及 ${net} 上的一些 ${coin}。`,
    sections: [
      {
        id: "wallet", title: "登录方式", body: (
          <>
            <p>点击顶栏中的<b>登录</b>。有两种方式。</p>
            <ul>
              <li><b>使用 X 或电子邮箱。</b>系统会为这次登录生成一个属于你的钱包，下次用同样的方式登录即可继续使用。登录和该钱包由 Reown 提供，而不是 {BRAND.name}。</li>
              <li><b>使用你已有的钱包，</b>浏览器或手机上的都可以。网站只会向它请求地址；在你签名交易之前，它无法转移任何资产。</li>
            </ul>
            <p>如果你的钱包在其他网络上，网站会请求它切换到 {net}。请批准切换。</p>
            <Note>用 X 或邮箱登录生成的钱包一开始是空的。交易之前，请先向它的地址转入 {net} 上的 {coin}。</Note>
          </>
        ),
      },
      {
        id: "eth", title: `${net} 上的 ${coin}`, body: (
          <>
            <p>{coin} 用于支付 {net} 上的 Gas，这里的大多数代币也是用它购买的。请通过你信任的跨链桥把 {coin} 转到 {net}，或从支持该网络的交易所直接提现。</p>
            <Note>请留一点 {coin} 作为 Gas。买入时点击<b>最大</b>会自动预留少量。</Note>
          </>
        ),
      },
      {
        id: "safety", title: "安全须知", body: (
          <ul>
            <li>网站绝不会索要你的助记词或私钥。{BRAND.name} 的任何人也不会。</li>
            <li>签名之前，请看清钱包显示的内容。交易一旦发出无法撤销。</li>
            <li>请通过合约地址而不是名称来确认代币：名称和代号都不是唯一的。</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: "first-trade", group: "快速开始", title: "第一笔交易",
    lead: "买入和卖出都在代币自己的页面上完成，按钮在屏幕底部。",
    sections: [
      {
        id: "find", title: "找到代币", body: (
          <p><Link to={PATHS.home}>发射</Link>页面列出所有代币，可按市值、交易量或上线时间排序，也可只看某一种计价资产。顶栏的搜索可按名称、代号或地址查找代币。打开代币即可查看它的图表、成交记录和持有者。</p>
        ),
      },
      {
        id: "buy", title: "买入", body: (
          <>
            <ol>
              <li>点击<b>买入</b>。表单会在原位置展开。</li>
              <li>输入金额，或点击一个快捷金额。表单会显示该金额的价值，以及扣除所有费用后能得到多少代币。</li>
              <li>查看<b>费用</b>、<b>滑点</b>和<b>最少获得</b>这几行。</li>
              <li>点击按钮，并在钱包中签名。</li>
            </ol>
            <p>如果代币以 {coin} 之外的资产计价，你仍然可以用 {coin} 支付：它会在买入途中通过其他资金池兑换成该资产，这些池会收取自己的少量费用。</p>
          </>
        ),
      },
      {
        id: "sell", title: "卖出", body: (
          <p>钱包持有该代币后，买入旁边会出现<b>卖出</b>按钮。第一次卖出需要多签一次名，授权路由合约转移该代币。卖出永远不需要支付<D to="snipe-tax">狙击税</D>。</p>
        ),
      },
      {
        id: "slippage", title: "滑点", body: (
          <p>从你签名到交易成交之间，价格可能变动。滑点就是你允许它变动的幅度。如果变动超出这个幅度，交易会被拒绝，除了 Gas 不会有其他花费。默认值可以在<Link to="/settings">设置</Link>中修改。</p>
        ),
      },
    ],
  },
  {
    slug: "launch-a-token", group: "快速开始", title: "发射代币",
    lead: "一次发射就是一笔交易。表单分两步：先填代币信息，再设置费用和选项。",
    sections: [
      {
        id: "step-one", title: "第 1 步：代币", body: (
          <ul>
            <li><b>名称</b>最多 {LIMITS.name} 个字符，<b>代号</b>最多 {LIMITS.symbol} 个字符。两者之后都不能修改，也都不是唯一的。</li>
            <li><b>图片。</b>从你的设备中选择一张。它会被裁成正方形并由网站保存。也可以填写你自己托管的图片链接。</li>
            <li><b>简介</b>最多 {LIMITS.description} 个字符，以及 X、Telegram 和网站的<b>链接</b>。全部为选填。</li>
          </ul>
        ),
      },
      {
        id: "step-two", title: "第 2 步：费用和选项", body: (
          <ul>
            <li><b>计价资产。</b>{coin}，或其他<D to="pair-assets">已批准的资产</D>。</li>
            <li><b>创建者费用。</b>每笔交易的额外费用，从 0% 到 {maxCreatorFee}，一经设定永久不变。见<D to="fees">费用</D>。</li>
            <li><b>开盘买入。</b>你可以在发射交易中买入，早于其他任何人。</li>
            <li><b>回购并归属</b>或<b>与持有者分享费用。</b>决定你这一侧的费用去向。见<D to="buyback-and-vesting">回购与归属</D>和<D to="holder-fee-sharing">持有者费用分享</D>。</li>
          </ul>
        ),
      },
      {
        id: "cost", title: "需要多少钱", body: (
          <p>表单中<b>你需支付</b>一行就是这笔交易的全部花费：如果你选择开盘买入，就是买入金额，此外只有 Gas。供应量不会卖给你，而是全部进入资金池。</p>
        ),
      },
      {
        id: "after", title: "发射之后", body: (
          <>
            <p>代币从同一区块开始交易。你的费用会随着交易不断累积，可以随时在代币页面或<Link to={PATHS.me}>持仓</Link>中领取。</p>
            <Note kind="warn">发射无法撤销，也无法修改。签名之前，请检查名称、代号和创建者费用。</Note>
          </>
        ),
      },
    ],
  },
  {
    slug: "how-it-works", group: "运作方式", title: "运作方式",
    lead: "一笔交易同时创建代币和它的市场。不需要先卖完什么，也不需要“毕业”。",
    sections: [
      {
        id: "launch", title: "发射做了什么", body: (
          <>
            <div className="ld-facts">
              <div><b>1,000,000,000</b><span>枚代币，数量固定，无法增发。</span></div>
              <div><b>1 笔交易</b><span>创建代币和它的 Uniswap v4 资金池。</span></div>
              <div><b>100%</b><span>的供应量进入资金池，没有任何预留。</span></div>
            </div>
            <p>每个代币都以相同的市值开盘，该市值由协议设定并显示在表单上。创建者无法选择。</p>
          </>
        ),
      },
      {
        id: "price", title: "价格如何变动", body: (
          <p>资金池一侧是代币，另一侧是计价资产。买入会取走代币并推高价格；卖出会放回代币并压低价格。交易越大，价格变动越大，这正是<D to="first-trade">滑点</D>所限制的。</p>
        ),
      },
      {
        id: "hook", title: "Hook 合约", body: (
          <p>每个资金池都挂接在同一个 Hook 合约上。资金池本身不收费：Hook 在每笔交易中收取费用、执行<D to="snipe-tax">狙击税</D>，并把每一份分到该去的地方。</p>
        ),
      },
      {
        id: "numbers", title: "数据从哪里来", body: (
          <p>网站没有自己的数据库。价格、成交、持有者以及<Link to="/analytics">数据</Link>页面上的数字，都是在页面打开时从链上读取的。链上数据才是事实来源；如果网站与链上不一致，以链上为准。</p>
        ),
      },
    ],
  },
  {
    slug: "fees", group: "运作方式", title: "费用",
    lead: "费用以代币的计价资产收取，从不以代币本身收取。",
    sections: [
      {
        id: "trade-fee", title: `交易手续费：${base}`, body: (
          <>
            <div className="ld-split">
              <div className="bar"><i className="a" style={{ flex: FEES.creatorPct }} /><i className="b" style={{ flex: FEES.platformPct }} /></div>
              <dl>
                <div><dt><i className="a" />创建者</dt><dd>每笔交易的 {creatorCut}</dd></div>
                <div><dt><i className="b" />平台</dt><dd>每笔交易的 {platformCut}</dd></div>
              </dl>
            </div>
            <p>每次买入和卖出都支付 {base}。其中 {FEES.creatorPct}% 归创建者一侧，{FEES.platformPct}% 归平台。</p>
          </>
        ),
      },
      {
        id: "creator-fee", title: "创建者费用", body: (
          <p>创建者可以在发射时另设一项自己的费用，从 0% 到 {maxCreatorFee}。它一经设定永久不变，并且全部归创建者一侧。代币页面会显示一笔交易支付的总费率；交易前请先查看。</p>
        ),
      },
      {
        id: "snipe", title: "狙击税", body: (
          <p>代币上线后前 {LAB_SNIPE.seconds} 秒内的买入需额外缴税，税率从 {LAB_SNIPE.pct}% 开始，逐步降到零。见<D to="snipe-tax">狙击税</D>。</p>
        ),
      },
      {
        id: "platform", title: "平台的份额", body: (
          <p>平台的 {FEES.platformPct}% 会进入一个合约，该合约用于买入平台代币并销毁。{BURN_UNSET ? "目前尚未设定平台代币，这部分份额暂时留在合约中。" : ""}见<D to="buyback-and-burn">回购销毁</D>。</p>
        ),
      },
      {
        id: "claiming", title: "领取", body: (
          <p>创建者的费用在领取之前存放在费用金库中。领取只需一笔交易，可在代币页面或<Link to={PATHS.me}>持仓</Link>中完成，并以代币赚取的每一种计价资产支付。</p>
        ),
      },
    ],
  },
  {
    slug: "pair-assets", group: "运作方式", title: "计价资产",
    lead: `每个代币以一种资产计价：${coin}，或协议批准的其他资产。`,
    sections: [
      {
        id: "what", title: "什么是计价资产", body: (
          <p>它是代币资金池的另一侧。买家花的是它，卖家收到的是它，所有费用也以它支付。代币的卡片和页面会把它显示在名称旁边。</p>
        ),
      },
      {
        id: "eth", title: `仍然用 ${coin} 支付`, body: (
          <p>当代币以其他资产计价，并且存在从 {coin} 到该资产的兑换路径时，交易表单允许你用 {coin} 支付。买入时你的 {coin} 会在途中被兑换，卖出所得也会兑换回 {coin}。途经的其他资金池会收取自己的少量费用。</p>
        ),
      },
      {
        id: "approved", title: "有哪些资产", body: (
          <p>发射时只能选择已批准的资产，发射表单中会列出它们。代币的计价资产之后不能更改。</p>
        ),
      },
    ],
  },
  {
    slug: "holder-fee-sharing", group: "运作方式", title: "持有者费用分享",
    lead: "创建者可以把自己这一侧的全部费用分给代币的持有者。",
    sections: [
      {
        id: "what", title: "分享的是什么", body: (
          <p>开启分享后，创建者一侧的全部收入，即交易手续费的 {FEES.creatorPct}% 和全部创建者费用，都改为支付给持有者。创建者一分不留。该选项在发射时选定，之后无法关闭。</p>
        ),
      },
      {
        id: "how", title: "如何支付", body: (
          <ul>
            <li>持有者按持有比例获得收益，以计价资产支付。</li>
            <li>累积的收益按时间窗口释放；窗口结束后的第一笔交易或领取会触发释放。</li>
            <li>资金池和协议自己的金库不参与分配。</li>
            <li>你已赚取的收益显示在代币页面和<Link to={PATHS.me}>持仓</Link>中，并可在那里领取。</li>
          </ul>
        ),
      },
      {
        id: "mark", title: "如何辨认", body: (
          <p>分享费用的代币在卡片上带有一个小标记，其页面也会在交易费率旁注明。</p>
        ),
      },
    ],
  },
  {
    slug: "buyback-and-vesting", group: "运作方式", title: "回购与归属",
    lead: "创建者可以让自己的费用份额回购代币，并随时间逐步收到买入的代币。",
    sections: [
      {
        id: "what", title: "它做什么", body: (
          <p>开启后，创建者的费用份额不会直接发放，而是从代币自己的资金池中买入代币。买入的代币会被锁定，并在发射时选定的期限内逐步释放给创建者：30 天、6 个月、1 年或 5 年。</p>
        ),
      },
      {
        id: "why", title: "创建者为什么这样做", body: (
          <p>它把费用收入变成缓慢到账的代币持仓，而不是立刻到账的 {coin} 收入。</p>
        ),
      },
      {
        id: "limits", title: "不能与什么同时开启", body: (
          <p>它不能与<D to="holder-fee-sharing">持有者费用分享</D>同时开启：开启分享后，创建者已没有可用于回购的份额。</p>
        ),
      },
    ],
  },
  {
    slug: "snipe-tax", group: "协议", title: "狙击税",
    lead: `代币上线后前 ${LAB_SNIPE.seconds} 秒内的买入需额外缴税，税率逐步降到零。`,
    sections: [
      {
        id: "how", title: "如何运作", body: (
          <p>税率在代币发射的区块为 {LAB_SNIPE.pct}%，并在 {LAB_SNIPE.seconds} 秒内平稳降到零。它以计价资产收取，只对买入征收。卖出永远不需要缴纳。</p>
        ),
      },
      {
        id: "why", title: "它的用途", body: (
          <p>有些程序会抢先成为每个新代币的第一个买家，再卖给后来的人。在最初几秒税率最高，使这种抢跑无利可图，于是第一批真正的买家能以接近开盘的价格买入。</p>
        ),
      },
      {
        id: "creator", title: "创建者的开盘买入", body: (
          <p>创建者可以在发射交易本身中买入，此时资金池尚未对其他人开放。这笔买入会显示为该代币的第一笔成交。</p>
        ),
      },
      {
        id: "see", title: "在哪里看到", body: (
          <p>狙击税生效期间，代币页面和交易表单会在费用一行显示额外税率，并说明何时结束。</p>
        ),
      },
    ],
  },
  {
    slug: "pool-and-liquidity", group: "协议", title: "资金池与流动性",
    lead: "每个代币都有自己的 Uniswap v4 资金池，全部供应量一开始就在其中。",
    sections: [
      {
        id: "pool", title: "资金池", body: (
          <p>资金池是代币与其计价资产之间的标准 Uniswap v4 池，挂接在发射台的 Hook 上。代币不会先通过曲线出售：从第一个区块起，它就在这个池中交易。</p>
        ),
      },
      {
        id: "liquidity", title: "流动性由谁持有", body: (
          <>
            <p>发射时，全部供应量作为一个仓位放入资金池，由发射台的工厂合约持有。创建者不持有它，也无法提取。</p>
            {PERMANENT
              ? <Note>发射流动性无法被提取。工厂合约没有任何可以取出它的函数，无论是平台、创建者还是其他任何人。</Note>
              : UNSAID ? null : <Note kind="warn">发射流动性没有锁定。平台可以随时提取。一旦被提取，该代币将无法再卖入这个池。见<D to="risks">风险披露</D>。</Note>}
          </>
        ),
      },
      {
        id: "depth", title: "资金池有多深", body: (
          <p>代币页面会显示它的<b>流动性</b>：资金池中计价资产一侧的美元价值。池子越浅，每笔交易对价格的影响越大。</p>
        ),
      },
    ],
  },
  {
    slug: "buyback-and-burn", group: "协议", title: "回购销毁",
    lead: BURN_UNSET ? `平台在交易手续费中的 ${FEES.platformPct}% 会留存下来，待平台代币设定后用于买入并销毁。` : `平台在交易手续费中的 ${FEES.platformPct}% 用于买入平台代币并销毁。`,
    sections: [
      {
        id: "how", title: "如何运作", body: (
          <>
            <p>每笔交易手续费中平台的份额都会发送到同一个合约。该合约在公开市场买入平台代币，并销毁买到的部分。任何人都无法从中提款。</p>
            {BURN_UNSET && <Note kind="warn">目前尚未设定平台代币。在平台管理员设定之前，不会有任何买入或销毁：平台的份额留在合约中。</Note>}
            <ul>
              <li>每次买入由一个执行者触发。合约限制单次买入的金额，以及下一次买入的最短间隔。</li>
              <li>如果成交价格过差，合约会拒绝这次买入。</li>
            </ul>
          </>
        ),
      },
      {
        id: "see", title: "在哪里看到", body: (
          <p><Link to="/flywheel">回购销毁</Link>页面显示已销毁的数量、等待中的金额以及每一次销毁。<Link to="/analytics">数据</Link>页面的“回购”下也有相同内容。</p>
        ),
      },
    ],
  },
  {
    slug: "what-is-fixed", group: "协议", title: "哪些是固定的",
    lead: "以下内容在发射交易中设定，并在代币的整个生命周期内保持不变。",
    sections: [
      {
        id: "nobody", title: "任何人都不能", body: (
          <ul>
            <li>增发代币，或冻结钱包。</li>
            {PERMANENT && <li>提取代币的发射流动性。</li>}
            <li>在发射后提高代币的费用。</li>
            <li>更改它的名称、代号或计价资产。</li>
            <li>在之后开启或关闭持有者费用分享、回购与归属。</li>
          </ul>
        ),
      },
      {
        id: "creator", title: "创建者可以", body: (
          <ul>
            <li>随时领取代币为其赚取的费用。</li>
            <li>除此之外没有别的：发射之后，代币没有任何创建者开关。</li>
          </ul>
        ),
      },
      {
        id: "platform", title: "平台可以", body: (
          <>
            <ul>
              <li>暂停新的发射，并重新开放。已发射的代币照常交易。</li>
              <li>决定平台那 {FEES.platformPct}% 的交易费发往何处。</li>
              <li>批准、重新定价或停用某个计价资产。已用它计价的代币照常交易。</li>
              <li>关闭 Hook 合约中出现故障的附加合约。资金池在没有它的情况下照常交易。</li>
              <li>设定回购买入哪个代币，以及回购的节奏。</li>
            </ul>
            <p>
              以上操作都由同一个钱包完成，即平台管理员：{addr(dep.admin)}。该钱包已写入合约，无法更换。
              {PERMANENT ? "它无法提取代币的发射流动性，无法更改代币的费用，也无法转走任何人的代币。" : "它无法更改代币的费用，也无法转走任何人的代币。"}
            </p>
          </>
        ),
      },
      ...(PERMANENT || UNSAID ? [] : [{
        id: "not-fixed", title: "哪些不是固定的", body: (
          <p>代币的发射流动性没有锁定：平台可以随时提取。见<D to="pool-and-liquidity">资金池与流动性</D>。</p>
        ),
      }]),
    ],
  },
  {
    slug: "risks", group: "协议", title: "风险披露",
    lead: "在这里发射的代币波动剧烈，可能损失全部价值。",
    sections: [
      {
        id: "tokens", title: "关于代币", body: (
          <ul>
            <li>任何人都可以用任意名称、代号和图片发射代币，包括模仿其他项目的代币。{BRAND.name} 不会审核它们。</li>
            <li>创建者可以在发射时设置创建者费用，也可以在发射交易中抢先买入。两者都会显示在代币页面上。</li>
            <li>代币在本站被列出或排名，不代表任何认可。</li>
          </ul>
        ),
      },
      {
        id: "protocol", title: "关于协议", body: (
          <ul>
            {PERMANENT
              ? <li>发射流动性会一直留在池中，但池子可能很浅：一笔大额卖出就可能让价格大幅变动。请只投入你承受得起损失的资金。</li>
              : UNSAID ? null : <li>发射流动性没有锁定。平台可以随时提取代币的发射流动性，流动性被提取的代币将无法再卖入该池。请只投入你承受得起损失的资金。</li>}
            <li>合约可能存在尚未被发现的缺陷。</li>
          </ul>
        ),
      },
      {
        id: "you", title: "关于你自己的交易", body: (
          <ul>
            <li>交易由你的钱包签名，无法撤销。</li>
            <li>本站、其数据以及网络都可能不可用或出错。链上数据才是事实来源。</li>
            <li>本站的任何内容都不构成财务、法律或税务建议。</li>
          </ul>
        ),
      },
    ],
  },
  {
    slug: "contracts", group: "开发者", title: "合约",
    lead: LIVE && !DEMO ? `本站在 ${net} 上交互的合约地址。` : "合约部署后，地址会列在这里。",
    sections: [
      {
        id: "addresses", title: "地址", body: LIVE && !DEMO ? (
          <dl className="ld-addr">
            {([["工厂", A.factory], ["Hook", A.hook], ["费用金库", A.bank], ["路由", A.router], ["销毁合约", A.furnace]] as [string, string][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{addr(v)}</dd></div>)}
          </dl>
        ) : <Note>这是预览版。{BRAND.name} 的合约尚未部署，因此暂时没有地址可列出。</Note>,
      },
      {
        id: "parts", title: "各合约的作用", body: (
          <ul>
            <li><b>工厂。</b>在一笔交易中创建代币及其资金池，并持有发射流动性。</li>
            <li><b>Hook。</b>挂接在每个资金池上。在每笔交易中收取费用并执行狙击税。</li>
            <li><b>费用金库。</b>保管创建者和持有者已赚取但尚未领取的收益。</li>
            <li><b>路由。</b>你的钱包买卖时调用的合约，并带上你的最少获得数量。</li>
            <li><b>销毁合约。</b>接收平台的份额，买入平台代币并销毁。{BURN_UNSET ? "目前尚未设定平台代币，份额暂时留在这里。" : ""}</li>
          </ul>
        ),
      },
      {
        id: "events", title: "读取成交", body: (
          <p>Hook 会为每次买入和卖出发出一个 <code>Traded</code> 事件，其中包含资金池、交易者、数量和费用。本站的图表、成交列表和数据页面都基于这些事件构建。</p>
        ),
      },
    ],
  },
  {
    slug: "faq", group: "更多", title: "常见问题",
    lead: "最常被问到的问题，简短回答。",
    sections: [
      { id: "curve", title: "有联合曲线吗？", body: <p>没有。代币直接进入 Uniswap v4 资金池，从第一个区块起就在那里交易。</p> },
      ...(UNSAID ? [] : [PERMANENT
        ? { id: "locked", title: "发射流动性可以被提取吗？", body: <p>不可以。它由工厂合约持有，而该合约没有任何可以取出它的函数。见<D to="pool-and-liquidity">资金池与流动性</D>。</p> }
        : { id: "locked", title: "流动性锁定了吗？", body: <p>没有。平台可以随时提取代币的发射流动性。见<D to="pool-and-liquidity">资金池与流动性</D>和<D to="risks">风险披露</D>。</p> }]),
      { id: "cost", title: "发射需要多少钱？", body: <p>Gas，以及你选择开盘买入时的买入金额。表单会在你签名之前显示总额。</p> },
      { id: "earn", title: "创建者能赚多少？", body: <p>{base} 交易手续费的 {FEES.creatorPct}%，如果代币设有创建者费用，还包括全部创建者费用。见<D to="fees">费用</D>。</p> },
      { id: "change", title: "发射后可以修改我的代币吗？", body: <p>不可以。名称、代号、费用和选项都在发射交易中固定下来。见<D to="what-is-fixed">哪些是固定的</D>。</p> },
      { id: "why-tax", title: "为什么我的买入支付的费用比卡片上显示的多？", body: <p>代币上线后前 {LAB_SNIPE.seconds} 秒内的买入还需缴纳<D to="snipe-tax">狙击税</D>。交易表单会在你签名之前显示完整费率。</p> },
      { id: "refused", title: "为什么我的交易被拒绝了？", body: <p>最常见的原因是成交之前价格的变动超过了你的滑点。请重试，或调高滑点。被拒绝的交易除了 Gas 不会有其他花费。</p> },
      { id: "fake", title: "怎么确认代币是真的？", body: <p>看它的合约地址。名称、代号和图片任何人都可以复制。</p> },
    ],
  },
];
