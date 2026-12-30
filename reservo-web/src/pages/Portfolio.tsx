import { IconUser } from "../components/icons";
import { LAB } from "../lib/skin";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { A, chain, FLOOR, LIVE, LP } from "../config";
import { LpPositions } from "../components/lab/Positions";
import { PAD, floorAbi } from "../lib/floor";
import { bankAbi, holderAbi, vestAbi } from "../abi";
import { Addr, Badge, Button, CoinLogo, Empty, Skeleton } from "../components/ui";
import type { Coin } from "../lib/coins";
import { amount, usd } from "../lib/format";
import { loadPortfolio, type Holding, type Launched, type Owed } from "../lib/portfolio";
import { useLoad } from "../lib/query";
import { connect, sendTx, useWallet, SIGN_IN } from "../lib/wallet";
import { PATHS } from "../lib/paths";

/** "0.0123 WETH" lines, one per pair asset. */
function Amounts({ list, none = "—", digits = 6 }: { list: Owed[]; none?: string; digits?: number }) {
  if (list.length === 0) return <span className="faint">{none}</span>;
  return (
    <span className="num">
      {list.map((o) => (
        <span key={o.market.poolId} style={{ display: "block" }}>
          {amount(o.amount, o.market.quoteDecimals, digits)} {o.market.quoteSymbol}
        </span>
      ))}
    </span>
  );
}

const NOUN = LAB ? "token" : "coin";

/** True on a phone-width screen, where the tables become stacked cards so the claim buttons stay in view. */
function useNarrow() {
  const query = "(max-width: 680px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

const text = (list: Owed[]) => list.map((o) => `${amount(o.amount, o.market.quoteDecimals, 6)} ${o.market.quoteSymbol}`).join(" · ");

function HoldingAction({ h }: { h: Holding }) {
  if (h.rewards.length === 0) return <Link className="btn sm" to={PATHS.coin(h.coin.address)}>Trade</Link>;
  return (
    <Button small kind="primary" title={`Sends your unclaimed ${h.coin.symbol} holder rewards to your wallet`}
      onClick={() => sendTx(`Claim ${h.coin.symbol} holder rewards`, { address: A.holderVault, abi: holderAbi, functionName: "claim", args: [h.coin.address] })}>
      Claim rewards
    </Button>
  );
}

function LaunchedAction({ l }: { l: Launched }) {
  if (l.vesting) {
    return (
      <Button small kind="primary" disabled={l.vestClaimable.length === 0} title="Sends the unlocked part of your vesting creator fees to your wallet" onClick={() => claimVested(l)}>
        Claim unlocked fees
      </Button>
    );
  }
  return (
    <Button small kind="primary" disabled={l.fees.length === 0} title={`Sends your ${l.coin.symbol} creator fees to your wallet`}
      onClick={() => sendTx(`Claim ${l.coin.symbol} creator fees`, FLOOR ? { address: PAD(), abi: floorAbi, functionName: "withdrawTreasury", args: [l.coin.address, l.coin.main.creatorFees, l.coin.creator] } : { address: A.bank, abi: bankAbi, functionName: "claimCreatorFees", args: [l.coin.address] })}>
      Claim fees
    </Button>
  );
}

const noFees = (l: Launched) => (l.feedsPot ? "Goes to the pot" : l.vesting ? "Nothing unlocked" : "Nothing yet");

/** One coin as a stacked card: used instead of a table row on a phone. */
function MobileRow(p: { coin: Coin; right: ReactNode; lines: [string, ReactNode][]; action: ReactNode }) {
  const nav = useNavigate();
  return (
    <div className="col gap-s" style={{ padding: "12px 14px", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => nav(PATHS.coin(p.coin.address))}>
      <div className="spread">
        <CoinCell coin={p.coin} />
        <div className="right">{p.right}</div>
      </div>
      {p.lines.map(([k, v]) => <div key={k} className="spread small"><span className="faint">{k}</span><span className="right">{v}</span></div>)}
      <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", justifyContent: "flex-end" }}>{p.action}</div>
    </div>
  );
}

function CoinCell({ coin }: { coin: Coin }) {
  return (
    <div className="coincell">
      <CoinLogo address={coin.address} uri={coin.metadataURI} symbol={coin.symbol} />
      <div><b>{coin.name}</b><small>${coin.symbol}</small></div>
    </div>
  );
}

/** Stops a click on a row's button from also opening the coin page. */
function Cell({ children }: { children: ReactNode }) {
  return <td className="r" onClick={(e) => e.stopPropagation()}>{children}</td>;
}

function HoldingsTable({ rows }: { rows: Holding[] }) {
  const nav = useNavigate();
  const narrow = useNarrow();
  if (narrow) {
    return (
      <div>
        {rows.map((h) => (
          <MobileRow
            key={h.coin.address} coin={h.coin} action={<HoldingAction h={h} />}
            right={<><b className="num">{usd(h.valueUsd)}</b><span className="faint small num" style={{ display: "block" }}>{amount(h.balance, 18, 2)}</span></>}
            lines={h.paysHolders ? [["Unclaimed holder rewards", h.rewards.length ? <span className="num">{text(h.rewards)}</span> : <span className="faint">Nothing yet</span>]] : []}
          />
        ))}
      </div>
    );
  }
  return (
    <div className="table">
      <table>
        <thead>
          <tr><th>{LAB ? "Token" : "Coin"}</th><th>Pair</th><th className="r">Balance</th><th className="r">Value</th><th className="r">Unclaimed holder rewards</th><th className="r" /></tr>
        </thead>
        <tbody>
          {rows.map((h) => (
            <tr key={h.coin.address} className="link" onClick={() => nav(PATHS.coin(h.coin.address))}>
              <td><CoinCell coin={h.coin} /></td>
              <td className="muted">{h.coin.markets.map((m) => m.quoteSymbol).join(" · ")}</td>
              <td className="r num">{amount(h.balance, 18, 2)}</td>
              <td className="r num">{usd(h.valueUsd)}</td>
              <td className="r"><Amounts list={h.rewards} none={h.paysHolders ? "Nothing yet" : "—"} /></td>
              <Cell><HoldingAction h={h} /></Cell>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One claim per market: the vesting vault keeps a separate balance for each pool. */
async function claimVested(l: Launched) {
  for (const o of l.vestClaimable) {
    const label = `Claim unlocked ${l.coin.symbol} fees${l.vestClaimable.length > 1 ? ` in ${o.market.quoteSymbol}` : ""}`;
    const hash = await sendTx(label, { address: A.buybackVault, abi: vestAbi, functionName: "claim", args: [o.market.poolId] });
    if (!hash) return;
  }
}

function LaunchedTable({ rows }: { rows: Launched[] }) {
  const nav = useNavigate();
  const narrow = useNarrow();
  if (narrow) {
    return (
      <div>
        {rows.map((l) => {
          const owed = l.vesting ? l.vestClaimable : l.fees;
          return (
            <MobileRow
              key={l.coin.address} coin={l.coin} action={<LaunchedAction l={l} />}
              right={<><b className="num">{usd(l.coin.fdvUsd)}</b><span className="faint small" style={{ display: "block" }}>market cap</span></>}
              lines={[
                [l.vesting ? "Unlocked creator fees" : "Creator fees to claim", owed.length ? <span className="num">{text(owed)}</span> : <span className="faint">{noFees(l)}</span>],
                ...(l.vestLocked.length ? [["Still locked", <span className="num">{text(l.vestLocked)}</span>] as [string, ReactNode]] : []),
                ["Creator fees since launch", <span className="num">{l.lifetime.length ? text(l.lifetime) : "0"}</span>],
              ]}
            />
          );
        })}
      </div>
    );
  }
  return (
    <div className="table">
      <table>
        <thead>
          <tr><th>{LAB ? "Token" : "Coin"}</th><th className="r">Market cap</th><th className="r">Creator fees to claim</th><th className="r">Creator fees since launch</th><th className="r" /></tr>
        </thead>
        <tbody>
          {rows.map((l) => {
            const owed = l.vesting ? l.vestClaimable : l.fees;
            return (
              <tr key={l.coin.address} className="link" onClick={() => nav(PATHS.coin(l.coin.address))}>
                <td>
                  <div className="row">
                    <CoinCell coin={l.coin} />
                    {l.vesting && <Badge title="The creator's fees go to a vault and unlock over time or at market cap targets.">Vesting</Badge>}
                  </div>
                </td>
                <td className="r num">{usd(l.coin.fdvUsd)}</td>
                <td className="r">
                  <Amounts list={owed} none={noFees(l)} />
                  {l.vestLocked.length > 0 && (
                    <span className="faint small num" style={{ display: "block" }}>
                      {text(l.vestLocked)} still locked
                    </span>
                  )}
                </td>
                <td className="r"><Amounts list={l.lifetime} none="0" /></td>
                <Cell><LaunchedAction l={l} /></Cell>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Portfolio() {
  const w = useWallet();
  // lower case: reads then work whatever checksum the wallet reported
  const user = w.address?.toLowerCase() as `0x${string}` | undefined;
  const { data, error, loading } = useLoad(user ? ["portfolio", user] : null, () => loadPortfolio(user!), { every: 20_000 });

  if (!w.address) {
    return (
      <main className="page pfolio">
        <div className="phead"><span className="pava"><IconUser size={22} /></span><h1>Portfolio</h1></div>
        <p className="psub">{LAB ? "The tokens you hold, the tokens you launched, and what you can claim." : "The coins you hold, the coins you launched, and what you can claim."}</p>
        <section className="card phero idle">
          <span>Your wallet</span>
          <b>Not connected</b>
          <div style={{ marginTop: 16 }}><Button kind="primary" disabled={w.connecting} onClick={() => connect()}>{SIGN_IN ? "Sign in" : "Connect wallet"}</Button></div>
        </section>
      </main>
    );
  }

  return (
    <main className="page pfolio">
      <div className="phead">
        <span className="pava" style={{ background: `linear-gradient(135deg, hsl(${parseInt(w.address.slice(2, 8), 16) % 360} 80% 60%), hsl(${(parseInt(w.address.slice(2, 8), 16) + 70) % 360} 75% 45%))` }} />
        <h1>Portfolio</h1>
      </div>
      <p className="psub"><Addr value={w.address} /> on {chain.name}</p>

      <section className="card phero">
        <span>Value of holdings</span>
        <b>{data ? usd(data.valueUsd) : "…"}</b>
        <div className="pfigs">
          <div><span>Claimable now</span><b>{data ? usd(data.claimableUsd) : "…"}</b></div>
          <div><span>{LAB ? "Tokens held" : "Coins held"}</span><b>{data ? data.holdings.length : "…"}</b></div>
          <div><span>{LAB ? "Tokens launched" : "Coins launched"}</span><b>{data ? data.launched.length : "…"}</b></div>
        </div>
      </section>

      {!LIVE ? (
        <section className="card"><Empty title={`Launching on ${chain.name} soon`}>{LAB ? "Your tokens will show here once the contracts are live." : "Your coins will show here once the contracts are live."}</Empty></section>
      ) : error && !data ? (
        <section className="card"><Empty title="Could not load your portfolio">{error}</Empty></section>
      ) : !data ? (
        <div className="col">{loading && <><Skeleton height={160} /><Skeleton height={160} /></>}</div>
      ) : (
        <div className="stack">
          {LP && (
            <section className="card">
              <div className="card-h"><h3>Liquidity positions</h3><span className="faint small">what your buys hold in the pools, and what they have earned</span></div>
              <LpPositions />
            </section>
          )}
          <section className="card flush">
            <div className="card-h" style={{ padding: "14px 14px 0" }}>
              <h3>Holdings</h3>
              <span className="faint small">{data.holdings.length} {data.holdings.length === 1 ? NOUN : NOUN + "s"}</span>
            </div>
            {data.holdings.length === 0 ? (
              <Empty title={LAB ? "You hold no tokens yet" : "You hold no coins yet"}>Buy one from the <Link className="acc" to={PATHS.home}>{LAB ? "Launches" : "Explore"}</Link> page.</Empty>
            ) : <HoldingsTable rows={data.holdings} />}
            <p className="hint" style={{ padding: "0 14px 14px" }}>
              Value uses the current pool price. Selling moves the price, so a large balance sells for less than shown.
              {LAB ? "Holder rewards are paid in the pair asset, only on tokens launched with fees shared with holders. They are released every few minutes." : "Holder rewards are paid in the pair asset, only on coins launched with Holder Airdrop."}
            </p>
          </section>

          <section className="card flush">
            <div className="card-h" style={{ padding: "14px 14px 0" }}>
              <h3>Launched by you</h3>
              <span className="faint small">{data.launched.length} {data.launched.length === 1 ? NOUN : NOUN + "s"}</span>
            </div>
            {data.launched.length === 0 ? (
              <Empty title={LAB ? "You have not launched a token" : "You have not launched a coin"}>A launch is one transaction. <Link className="acc" to={PATHS.launch}>{LAB ? "Create a token" : "Launch a coin"}</Link></Empty>
            ) : <LaunchedTable rows={data.launched} />}
            <p className="hint" style={{ padding: "0 14px 14px" }}>
              {LAB ? "Creator fees are your share of the 1% trade fee, plus the creator fee if the token has one. They are paid in the pair asset." : "Creator fees are your share of the 1% base fee, plus any share of the pot the coin sends to its creator. They are paid in the pair asset."}
              {LAB ? " On a token with buyback and vest on, they buy the token back and what is bought is released to you over time." : " On a coin with Buyback Vesting they unlock over time or at market cap targets before you can claim them."}
            </p>
          </section>
        </div>
      )}
    </main>
  );
}
