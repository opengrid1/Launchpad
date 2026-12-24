import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { A, BRAND, FEES, LIVE, PLUGINS, chain, dep } from "../config";
import { factoryAbi } from "../abi";
import { Addr, Notice } from "../components/ui";
import { pc } from "../lib/chain";
import { amount, usd } from "../lib/format";
import { MODULES, type ModuleGroup } from "../lib/modules";
import { useLoad } from "../lib/query";
import "./how.css";

const GROUPS: { group: ModuleGroup; title: string; about: string }[] = [
  { group: "Protection", title: "Protection", about: "Rules that slow down snipers and bots, or put something under the price." },
  { group: "Tokenomics", title: "Tokenomics", about: "What the coin does with its pot, and who decides." },
  { group: "Rewards", title: "Rewards", about: "Ways the pot is paid out to holders, buyers or the creator." },
  { group: "Trading fees", title: "Trading fees", about: "How the hook tax is set. A coin with none of these charges the base fee only." },
  { group: "Launch option", title: "Launch options", about: "Choices about where the coin trades." },
];

const SECTIONS = [
  ["launch", "A launch", "Basics"], ["fees", "Fees", "Basics"], ["modules", "Hooks", "Hooks"], ["pairs", "Pairs and pool only", "Hooks"],
  ["control", "Who controls what", "Trust"], ["risks", "Risks", "Trust"], ["contracts", "Contracts", "Reference"],
] as const;
const NAV_GROUPS = [...new Set(SECTIONS.map((x) => x[2]))];
const groupOf = (id: string) => SECTIONS.find((x) => x[0] === id)?.[2] ?? "";

const CONTRACTS: [keyof typeof A, string, string][] = [
  ["factory", "Factory", "Launches coins and holds every coin's launch liquidity. The admin functions live here."],
  ["hook", "Hook", "Runs on every trade: charges the fees and applies each coin's hooks."],
  ["bank", "Bank", "Holds the fees and pays them out to creators, the platform and the hooks."],
  ["router", "Router", "What your wallet calls to buy or sell."],
  ["lens", "Lens", "Read only. This website reads coin data through it."],
  ["furnace", "Furnace", "Receives the platform share, buys the platform coin with it and burns the coins."],
  ["holderVault", "Holder vault", "Tracks holders and pays Holder Airdrop rewards."],
  ["floorVault", "Floor vault", "Holds the backing for Backed Floor and makes its loans."],
  ["buybackVault", "Buyback vault", "Holds creator fees that are still vesting."],
  ["evolve", "Evolve", "Lets an Evolve coin's decider move its fee and split inside the launch caps."],
  ["dao", "DAO", "Runs holder votes for Evolve coins launched with DAO."],
  ["agentPass", "Agent Pass", "The pass an AI agent needs for agent-only coins."],
  ["poolManager", "Pool manager", "The Uniswap v4 contract that holds every pool."],
  ["weth", "Wrapped ETH", "ETH in token form. ETH pairs use it inside the pool."],
];

function Section(p: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={p.id} className="doc">
      <span className="dkicker">{groupOf(p.id)}</span>
      <h2>{p.title}</h2>
      <div className="prose">{p.children}</div>
    </section>
  );
}

/** Which section is on screen, for the list at the side. */
function useSpy(ids: readonly string[]) {
  const [at, setAt] = useState(ids[0]);
  useEffect(() => {
    const on = () => {
      let cur = ids[0];
      for (const id of ids) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < 140) cur = id; }
      setAt(cur);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [ids]);
  return at;
}
const IDS = SECTIONS.map((x) => x[0]);

async function loadTerms() {
  const [mcap, fee] = await Promise.all([
    pc.readContract({ address: A.factory, abi: factoryAbi, functionName: "INITIAL_MARKET_CAP_USD_8" }),
    pc.readContract({ address: A.factory, abi: factoryAbi, functionName: "LAUNCH_FEE" }),
  ]);
  return { mcapUsd: Number(mcap) / 1e8, launchFee: fee };
}

export function How() {
  const { data: terms } = useLoad(LIVE ? ["how", "terms"] : null, loadTerms);
  const base = FEES.baseBps / 100;
  const maxTotal = FEES.maxTotalBps / 100;
  const maxTax = maxTotal - base;
  const mcap = terms ? usd(terms.mcapUsd, false) : "…";
  const at = useSpy(IDS);
  const launchFee = !terms ? "…" : terms.launchFee === 0n ? "None" : `${amount(terms.launchFee, 18, 6)} ETH`;

  return (
    <main className="page how">
      <h1 className="title">How {BRAND.name} works, in one place.</h1>
      <p className="sub dsub">What a launch does, what every trade costs, and who can change what afterwards.</p>

      <div className="docs">
      <nav className="docnav" aria-label="On this page">
        {NAV_GROUPS.map((g) => (
          <div key={g}>
            <span className="dgroup">{g}</span>
            {SECTIONS.filter((x) => x[2] === g).map(([id, label]) => <a key={id} className={at === id ? "on" : ""} href={`#${id}`}>{label}</a>)}
          </div>
        ))}
      </nav>

      <div className="doccol">
        <Section id="launch" title="What a launch is">
          <p>
            A launch is <b>one transaction</b>. It creates the coin, opens its pool, switches on the hooks the creator picked and, if the creator wants, makes their first buy.
            When the transaction confirms, the coin is trading.
          </p>
          <div className="grid4" style={{ margin: "14px 0" }}>
            <div className="tile"><span>supply</span><b>1B</b></div>
            <div className="tile"><span>opening market cap</span><b>{mcap}</b></div>
            <div className="tile"><span>launch fee</span><b>{launchFee}</b></div>
            <div className="tile"><span>transactions</span><b>1</b></div>
          </div>
          <ul>
            <li><b>The coin.</b> 1,000,000,000 coins are created. That is the whole supply: the contract has no way to create more. Coins can be burned, which lowers the supply.</li>
            <li><b>The pool.</b> Every coin gets its own Uniswap v4 pool. The full supply goes into that pool. Nothing is set aside for the creator or for the platform.</li>
            <li><b>The price.</b> Every coin opens at a market cap of about {mcap}. Buying from the pool moves the price up. Selling back into it moves the price down.</li>
            <li><b>The hooks.</b> The creator picks the rules the coin follows on every trade. They are fixed in the launch transaction.</li>
            <li>
              <b>The dev buy.</b> Optional. The creator can buy inside the launch transaction, so nobody can trade before them.
              That buy pays the base fee and the hook tax like any other. It skips the opening tax, the buy gates and the max trade size.
            </li>
            <li><b>The cost.</b> {!terms ? "The network's gas, plus any launch fee." : terms.launchFee === 0n ? "There is no launch fee. You only pay the network's gas." : `The launch fee is ${launchFee}, plus the network's gas.`}</li>
          </ul>
          <p>All pools share one hook contract. It charges the fees and runs each coin's hooks on every trade.</p>
        </Section>

        <Section id="fees" title="Fees">
          <p>
            Fees are taken in the <b>pair asset only</b>: the asset the coin trades against, such as ETH. On a buy the fee comes out of what you pay.
            On a sell it comes out of what you receive. No fee is ever taken in the coin.
          </p>
          <div className="feebar" style={{ margin: "14px 0 8px" }} aria-hidden>
            <span style={{ width: `${(base / maxTotal) * FEES.creatorPct}%`, background: "var(--accent)" }} />
            <span style={{ width: `${(base / maxTotal) * FEES.platformPct}%`, background: "var(--ink-2)" }} />
            <span style={{ flex: 1, background: "var(--panel-2)" }} />
          </div>
          <div className="row wrap small" style={{ gap: "4px 16px" }}>
            <span className="legend"><i style={{ background: "var(--accent)" }} />Creator, {(base * FEES.creatorPct) / 100}%</span>
            <span className="legend"><i style={{ background: "var(--ink-2)" }} />Platform, {(base * FEES.platformPct) / 100}%</span>
            <span className="legend"><i style={{ background: "var(--panel-2)", border: "1px solid var(--line-2)" }} />Hook tax, 0% to {maxTax}%, into the coin's pot</span>
          </div>
          <p className="hint">The most one trade can cost outside the opening window: {maxTotal}%.</p>
          <ul>
            <li>
              <b>Base fee: {base}% of every buy and sell.</b> {FEES.creatorPct}% of it goes to the coin's creator and {FEES.platformPct}% to the platform.
              Every coin pays it and nobody can change it.
            </li>
            <li>
              <b>Hook tax: 0% to {maxTax}%, chosen at launch.</b> It goes into the coin's pot. The pot is spent by the coin's hooks:
              burning coins, adding liquidity, backing a floor, paying holders, running a game, or paying the creator.
            </li>
            <li><b>Surcharges.</b> A few hooks add a little to certain trades, such as a sell that dumps the price. The base fee, hook tax and surcharges together never pass {maxTotal}%.</li>
            <li>
              <b>Opening tax.</b> A coin launched with Anti-Snipe charges buyers an extra tax right after launch. It starts at the level the creator set, which can be very high,
              and falls to zero over a window of at most one hour. Sells never pay it. It is split like the base fee. The coin page shows the tax a buy would pay right now.
            </li>
          </ul>
          <p>
            Two hooks change where the creator's {FEES.creatorPct}% goes. With Creator → Hook it fills the pot instead. With Buyback Vesting it is held in a vault and unlocks over time or at market cap targets.
          </p>
          <p>
            The platform's share goes to an address the admin sets. Today that is the Furnace contract, which buys the platform coin and burns it.
          </p>
        </Section>

        <Section id="modules" title="Hooks">
          <p>
            A hook is a rule the coin follows on every trade. The creator picks any mix at launch. After that the set cannot be changed, by anyone.
            A coin with no hooks charges the {base}% base fee and nothing else.
          </p>
          {GROUPS.map((g) => {
            const list = MODULES.filter((m) => m.group === g.group);
            return (
              <div key={g.group} style={{ marginTop: 18 }}>
                <h3 className="h3">{g.title}</h3>
                <p className="hint" style={{ margin: "2px 0 8px" }}>{g.about}</p>
                <div className="mods">
                  {list.map((m) => <div key={m.key} className="mod"><b>{m.name}</b><span>{m.blurb}</span></div>)}
                </div>
              </div>
            );
          })}
          <p style={{ marginTop: 16 }}>
            Rewards depend on trading. A pot only fills when people trade, so a quiet coin pays little or nothing.
            Some hooks run as separate plugin contracts. The admin can switch a faulty plugin off, and coins that use it then trade without it.
          </p>
        </Section>

        <Section id="pairs" title="Several pairs and pool only">
          <p>
            <b>Several pairs.</b> A coin can launch against 2 to 5 pair assets at once, for example ETH and a stablecoin. Each pair is its own pool with the same hooks.
            The creator decides at launch how the supply is split between the pools. Fees in each pool are paid in that pool's pair asset, so a creator or holder can be owed several assets.
          </p>
          <p>
            Nothing ties the pools' prices together except traders who buy in one and sell in the other. The same coin can show a different price on each pair, and each pool is thinner than one combined pool would be.
          </p>
          <p>
            <b>Pool only.</b> A coin launched with this option trades on its own pool here and nowhere else. The coin refuses to be moved into other pools of the usual kinds,
            so every trade pays the coin's fees and feeds its hooks. Sending the coin from one wallet to another still works.
          </p>
          <p>
            The admin can switch the pool-only rule off for a coin if it ever breaks something. That works once: it cannot be switched back on.
          </p>
        </Section>

        <Section id="control" title="Who controls what">
          <Notice kind="warn">
            <b>Liquidity is not locked.</b> Every coin's launch liquidity is held by the launchpad contract. The platform admin can remove it, in part or in full, and send it to any wallet.
            If that happens to a coin, its holders may be unable to sell.
          </Notice>
          <p>
            The admin is one wallet{LIVE ? <>, <Addr value={dep.admin} /></> : ""}. It was set when the contracts were deployed and cannot be changed.
          </p>
          <div className="grid2" style={{ marginTop: 14 }}>
            <div>
              <h3 className="h3 warn" style={{ marginBottom: 8 }}>The platform admin can</h3>
              <ul>
                <li>Remove a coin's launch liquidity.</li>
                <li>Pause new launches. Coins that already exist keep trading.</li>
                <li>Choose where the platform's share of the fees goes.</li>
                <li>Approve, price or retire pair assets. The price on file sets the size of the opening pool for new coins.</li>
                <li>Set the flywheel's keeper, the coin it buys, and its pace.</li>
                <li>Switch a faulty plugin off, and back on.</li>
                <li>Switch a coin's pool-only rule off, once.</li>
              </ul>
            </div>
            <div>
              <h3 className="h3 up" style={{ marginBottom: 8 }}>Nobody can</h3>
              <ul>
                <li>
                  Change a coin's hooks or fees after launch. The one exception is a coin launched with Evolve: its decider can move the fee and its split,
                  only inside the caps fixed at launch. The decider is the creator, or the holders' vote on a DAO coin.
                </li>
                <li>Create more of a coin.</li>
                <li>Block a wallet from selling. There is no blocklist. Rules such as Max Tx and Anti-MEV apply to every wallet in the same way.</li>
              </ul>
            </div>
          </div>
          <p style={{ marginTop: 14 }}>
            A creator has no special powers over the coin. They can claim their fees, and that is all, unless the coin was launched with Evolve.
          </p>
        </Section>

        <Section id="risks" title="Risks">
          <ul>
            <li><b>Most coins go to zero.</b> Only put in money you can lose completely.</li>
            <li><b>Pools are thin.</b> A new coin has little in its pool, so one trade can move the price a lot. A large balance sells for much less than the value shown on screen.</li>
            <li><b>Copycats.</b> Anyone can launch a coin with any name, ticker and picture. Check the coin's address, not its name.</li>
            <li><b>The contracts are not audited.</b> No independent security review has been done. A bug could lose funds, and nobody could undo it.</li>
            <li><b>Liquidity is not locked.</b> See <a className="acc" href="#control">Who controls what</a>.</li>
            <li><b>Fees add up.</b> A coin can charge up to {maxTotal}% on each trade, and more on buys during the opening window. Check the fee on the coin page before you trade.</li>
          </ul>
          <p>Nothing on this site is financial advice.</p>
        </Section>

        <section id="contracts" className="doc">
          <span className="dkicker">Reference</span>
          <div style={{ marginBottom: 12 }}>
            <h2>Contracts</h2>
            <p className="hint mt-s">{LIVE ? `The addresses this site uses on ${chain.name}.` : `The contracts are not deployed on ${chain.name} yet.`}</p>
          </div>
          {LIVE && (
            <div className="table">
              <table>
                <thead><tr><th>Contract</th><th className="r">Address</th></tr></thead>
                <tbody>
                  {CONTRACTS.map(([key, name, what]) => (
                    <tr key={key}>
                      <td style={{ whiteSpace: "normal" }}><b>{name}</b><span className="hint" style={{ display: "block" }}>{what}</span></td>
                      <td className="r"><Addr value={A[key]} /></td>
                    </tr>
                  ))}
                  {MODULES.filter((m) => m.plugin).map((m) => (
                    <tr key={m.key}>
                      <td style={{ whiteSpace: "normal" }}><b>{m.name}</b><span className="hint" style={{ display: "block" }}>The plugin contract that runs the {m.name} hook.</span></td>
                      <td className="r"><Addr value={(PLUGINS as Record<string, string>)[m.plugin!]} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="row wrap">
          <Link to="/launch" className="btn primary">Launch a coin</Link>
          <Link to="/" className="btn">Explore coins</Link>
        </div>
      </div>
      </div>
    </main>
  );
}
