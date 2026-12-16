import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatEther, parseEther, type Address } from "viem";
import { useAccount } from "wagmi";
import { Drop, HandCoins, LockSimple, Swap } from "@phosphor-icons/react";

import { client, type LpPosition } from "../lib/client";
import { env } from "../lib/env";
import { hype, num, short, usd, wei } from "../lib/format";
import { runTx, useBalances, useFeeNow } from "../lib/hooks";
import { ensureWallet, openWalletModal } from "../lib/wallet";

export function useLpPositionsOf(account?: Address) {
  return useQuery({ queryKey: ["lpMine", account?.toLowerCase()], queryFn: () => client.lpPositionsOf(account!), enabled: !!account, refetchInterval: 20_000 });
}

export function useLpPositionsOfCoin(coin?: Address) {
  return useQuery({ queryKey: ["lpCoin", coin?.toLowerCase()], queryFn: () => client.lpPositionsOfCoin(coin!), enabled: !!coin, refetchInterval: 30_000 });
}

/** USD value of a position at the coin's price. */
export const posUsd = (p: LpPosition, priceEth: number, ethUsd: number) => (wei(p.eth) + wei(p.coins) * priceEth) * ethUsd;

/** Buy a position with ETH, or sell coins (from an exit) for ETH. */
export function LpTicket({ coin, symbol, priceEth, ethUsd, initial = "buy", empty = false, closed = false }: { coin: Address; symbol: string; priceEth: number; ethUsd: number; initial?: "buy" | "sell"; empty?: boolean; closed?: boolean }) {
  const { address: me, isConnected } = useAccount();
  const qc = useQueryClient();
  const [side, setSide] = useState<"buy" | "sell">(initial);
  const [amt, setAmt] = useState("");
  const { data: bal } = useBalances(me, coin);
  const { data: fee } = useFeeNow(coin);
  const amountWei = useMemo(() => { try { return amt && Number(amt) > 0 ? parseEther(amt as `${number}`) : 0n; } catch { return 0n; } }, [amt]);
  const { data: liq } = useQuery({
    queryKey: ["lpQuote", coin, amountWei.toString(), me],
    enabled: side === "buy" && amountWei > 0n && isConnected,
    queryFn: async () => { await ensureWallet().catch(() => undefined); return client.lpPreviewBuy(coin, amountWei); },
    staleTime: 8_000,
  });
  const { data: sellOut } = useQuery({
    queryKey: ["lpSellQuote", coin, amountWei.toString()],
    enabled: side === "sell" && amountWei > 0n,
    queryFn: () => client.lpQuoteSell(coin, amountWei),
    staleTime: 8_000,
  });
  const feeBps = fee?.total ?? 300;
  const surcharge = !!fee && fee.total > fee.base;
  const have = bal ? (side === "buy" ? bal.native : bal.token) : 0n;
  const over = !!bal && amountWei > have;
  const tooSmall = side === "buy" && amountWei > 0n && amountWei < parseEther("0.0001");
  // About half the ETH buys the coin and pays the fee on that half; the rest sits next to it.
  const feeEth = side === "buy" ? wei(amountWei) / 2 * feeBps / 10_000 : 0;
  const max = () => { if (!bal) return; if (side === "buy") { const keep = parseEther("0.0005"); setAmt(formatEther(bal.native > keep ? bal.native - keep : 0n)); } else setAmt(formatEther(bal.token)); };
  const go = async () => {
    if (!isConnected) return openWalletModal();
    await ensureWallet();
    const ok = side === "buy"
      ? await runTx(`Buy ${symbol} position`, () => client.lpBuy(coin, amountWei))
      : await runTx(`Sell ${symbol}`, () => client.lpSell(coin, amountWei));
    if (ok) { setAmt(""); qc.invalidateQueries(); }
  };
  return (
    <>
      <div className="seg" style={{ display: "flex" }}>
        <button style={{ flex: 1 }} className={side === "buy" ? "on up" : ""} onClick={() => { setSide("buy"); setAmt(""); }}>Buy</button>
        <button style={{ flex: 1 }} className={side === "sell" ? "on down" : ""} onClick={() => { setSide("sell"); setAmt(""); }}>Sell</button>
      </div>
      <div className="amount">
        <div className="lbl"><span>{side === "buy" ? "You pay" : "You sell"}</span><span>{bal ? (side === "buy" ? `${hype(wei(bal.native), 4)} ETH` : `${num(wei(bal.token))} ${symbol}`) : ""}</span></div>
        <div className="in"><input inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} /><span className="unit">{side === "buy" ? "ETH" : symbol}</span></div>
      </div>
      <div className="chips">
        {side === "buy" ? [0.005, 0.01, 0.05, 0.1].map((v) => <button key={v} onClick={() => setAmt(String(v))}>{v}</button>) : [0.25, 0.5, 0.75].map((v) => <button key={v} onClick={() => bal && setAmt(formatEther((bal.token * BigInt(Math.round(v * 100))) / 100n))}>{v * 100}%</button>)}
        <button onClick={max}>Max</button>
      </div>
      <dl className="quote">
        {side === "buy" ? (<>
          <dt>You get</dt><dd>{amountWei > 0n ? "LP position (NFT)" : "—"}</dd>
          <dt>Position worth</dt><dd>{amountWei > 0n ? `≈ ${usd((wei(amountWei) - feeEth) * ethUsd)}` : "—"}</dd>
          <dt>Fee</dt><dd className={surcharge ? "down" : ""}>{(feeBps / 100).toFixed(0)}% of the half swapped{surcharge ? " · launch surcharge" : ""}</dd>
          <dt>Earns</dt><dd>1% of every trade, shared by liquidity</dd>
        </>) : (<>
          <dt>You get</dt><dd>{amountWei > 0n && sellOut != null ? `≈ ${hype(wei(sellOut), 5)} ETH` : "—"}</dd>
          <dt>Value</dt><dd>{amountWei > 0n && sellOut != null ? usd(wei(sellOut) * ethUsd) : "—"}</dd>
          <dt>Fee</dt><dd>{(feeBps / 100).toFixed(0)}%</dd>
        </>)}
      </dl>
      {surcharge && <div className="warn">Anti-snipe: the fee is {(feeBps / 100).toFixed(0)}% right now and drops to 3% within 20 seconds of launch.</div>}
      {over && <div className="warn">More than you have.</div>}
      {closed && side === "buy" && <div className="warn">The launch liquidity of this coin was removed, so it takes no new positions. Positions can still exit and claim, and the coin can still be sold.</div>}
      {!closed && empty && side === "buy" && <div className="warn">This pool has no liquidity left, so it cannot be bought right now.</div>}
      {tooSmall && <div className="warn">The smallest position is 0.0001 ETH.</div>}
      {side === "sell" && bal && bal.token === 0n && <div className="warn">You hold no {symbol}. Coins come back to you when you exit a position with "ETH + coins".</div>}
      <button className={"big " + (side === "sell" ? "down" : "up")} disabled={isConnected && (amountWei === 0n || over || tooSmall || ((empty || closed) && side === "buy"))} onClick={go}>{!isConnected ? "Connect wallet" : side === "buy" ? "Buy position" : `Sell ${symbol}`}</button>
      <p className="note">{side === "buy" ? `About half buys ${symbol}, and both halves go into the pool as your position. As the price rises it turns into more ETH; as it falls, into more ${symbol}.` : "Slippage 2%."}</p>
    </>
  );
}

/** The connected wallet's positions in one coin: value, rewards, claim and exit. */
export function LpMine({ coin, symbol, priceEth, ethUsd }: { coin: Address; symbol: string; priceEth: number; ethUsd: number }) {
  const { address: me } = useAccount();
  const qc = useQueryClient();
  const { data } = useLpPositionsOf(me);
  const mine = (data ?? []).filter((p) => p.coin === coin.toLowerCase());
  if (!me || mine.length === 0) return null;
  const total = mine.reduce((s, p) => s + posUsd(p, priceEth, ethUsd), 0);
  const reward = mine.reduce((s, p) => s + p.reward, 0n);
  const act = (label: string, fn: () => Promise<`0x${string}`>) => async () => { await ensureWallet(); await runTx(label, fn, async () => { await qc.invalidateQueries(); }); };
  return (
    <section className="k-panel k-lpmine">
      <div className="k-lpmine-h"><div><span>Your positions</span><b>{usd(total)}</b></div><div><span>Rewards</span><b className="up">{hype(wei(reward), 6)} ETH</b></div></div>
      {mine.map((p) => (
        <div className="k-lppos" key={String(p.id)}>
          <div className="k-lppos-l"><b>#{String(p.id)}</b><span>{hype(wei(p.eth), 5)} ETH + {num(wei(p.coins))} {symbol}</span><em>{usd(posUsd(p, priceEth, ethUsd))}{p.reward > 0n ? ` · ${hype(wei(p.reward), 6)} ETH earned` : ""}</em></div>
          <div className="k-lppos-r">
            <button className="k-btn sm" disabled={p.reward === 0n} onClick={act("Claim rewards", () => client.lpClaim(p.id))}>Claim</button>
            <button className="k-btn sm p" onClick={act(`Exit #${p.id}`, () => client.lpExit(p.id, true))} title="Coins in the position are sold; you get ETH">Exit to ETH</button>
            <button className="k-btn sm" onClick={act(`Exit #${p.id}`, () => client.lpExit(p.id, false))} title="You get the ETH and the coins as they are">ETH + coins</button>
          </div>
        </div>
      ))}
      <p className="k-fine">Exit pays the position and its rewards. "Exit to ETH" sells the coins in it at the 3% fee.</p>
    </section>
  );
}

/** Every open position in a coin, largest first. */
export function LpPositions({ coin, symbol, priceEth, ethUsd, creator }: { coin: Address; symbol: string; priceEth: number; ethUsd: number; creator: string }) {
  const { data } = useLpPositionsOfCoin(coin);
  if (!data) return <div className="skeleton" style={{ height: 160 }} />;
  if (data.length === 0) return <div className="k-empty">No positions yet.</div>;
  const totalL = data.reduce((s, p) => s + p.liquidity, 0n);
  return (
    <div className="tbl"><table>
      <thead><tr><th>Position</th><th>Wallet</th><th className="num">ETH</th><th className="num">{symbol}</th><th className="num">Value</th><th className="num">Share</th><th className="num">Rewards</th></tr></thead>
      <tbody>{data.slice(0, 60).map((p) => (
        <tr key={String(p.id)}>
          <td>#{String(p.id)}</td>
          <td><a href={`${env.explorerUrl}/address/${p.owner}`} target="_blank" rel="noreferrer">{short(p.owner)}</a>{p.owner === creator.toLowerCase() ? <span className="faint"> creator</span> : ""}</td>
          <td className="num">{hype(wei(p.eth), 5)}</td>
          <td className="num">{num(wei(p.coins))}</td>
          <td className="num">{usd(posUsd(p, priceEth, ethUsd))}</td>
          <td className="num">{totalL > 0n ? `${(Number((p.liquidity * 10_000n) / totalL) / 100).toFixed(2)}%` : "—"}</td>
          <td className="num up">{hype(wei(p.reward), 6)}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

/** What an LP coin does, for its page. */
export function LpWhat({ symbol }: { symbol: string }) {
  const rows = [
    { Icon: Drop, c: "#60A5FA", t: "Buying gives you liquidity", d: `About half your ETH buys ${symbol}; both go into the pool as your position, an NFT you can transfer.` },
    { Icon: HandCoins, c: "#34D399", t: "Positions earn 1% of every trade", d: "Shared by liquidity, in ETH. Claim any time, or it is paid when you exit." },
    { Icon: Swap, c: "#FB923C", t: "It moves with the price", d: `As the price rises a position turns into more ETH; as it falls, into more ${symbol}.` },
    { Icon: LockSimple, c: "#A78BFA", t: "Positions belong to their holders", d: "Only the NFT holder can exit a position or claim its rewards. The launch liquidity is held by the launchpad: the platform admin can remove it, taking its ETH (its coins are burned). After that, sells land only on positions and the coin takes no new ones." },
  ];
  return (
    <section className="k-panel k-what">
      <h2>How this coin works</h2>
      <div className="k-what-fee"><b>3%</b><span>fee on every buy and sell, in ETH: 1% to positions, 2% to the platform</span></div>
      {rows.map((r) => (
        <div className="k-what-row" key={r.t} style={{ ["--c" as string]: r.c }}>
          <i><r.Icon weight="fill" /></i>
          <div><b>{r.t}</b><span>{r.d}</span></div>
        </div>
      ))}
      <div className="k-what-note">Buying here makes a position. The coin also trades in any other app (Uniswap, aggregators, bots) at the same 3%; a buy made there gets the coin, not a position.</div>
    </section>
  );
}

/** Portfolio: every LP position the wallet holds, across coins. */
export function LpPortfolio({ me, tokens, ethUsd }: { me: Address; tokens: { address: string; name: string; symbol: string; priceWei: string }[]; ethUsd: number }) {
  const qc = useQueryClient();
  const { data } = useLpPositionsOf(me);
  const act = (label: string, fn: () => Promise<`0x${string}`>) => async () => { await ensureWallet(); await runTx(label, fn, async () => { await qc.invalidateQueries(); }); };
  const coinOf = (a: string) => tokens.find((t) => t.address.toLowerCase() === a.toLowerCase());
  return (
    <section className="sec">
      <div className="sec-h"><h2>LP positions</h2></div>
      {!data ? <div className="skeleton" style={{ height: 100 }} /> : data.length === 0 ? <div className="panel"><div className="empty">No LP positions yet.</div></div> : (
        <div className="tbl"><table>
          <thead><tr><th>Coin</th><th>Position</th><th className="num">Holds</th><th className="num">Value</th><th className="num">Rewards</th><th></th></tr></thead>
          <tbody>{data.map((p) => { const t = coinOf(p.coin); const px = t ? Number(t.priceWei) / 1e18 : 0; return (
            <tr key={String(p.id)}>
              <td>{t ? <a href={`/t/${t.address}`}><b>{t.name}</b> <small className="faint">{t.symbol}</small></a> : short(p.coin)}</td>
              <td>#{String(p.id)}</td>
              <td className="num">{hype(wei(p.eth), 5)} ETH + {num(wei(p.coins))}</td>
              <td className="num">{usd(posUsd(p, px, ethUsd))}</td>
              <td className={"num " + (p.reward > 0n ? "up" : "faint")}>{hype(wei(p.reward), 6)} ETH</td>
              <td className="num"><button className="btn sm" disabled={p.reward === 0n} onClick={act("Claim rewards", () => client.lpClaim(p.id))}>Claim</button> <button className="btn acc sm" onClick={act(`Exit #${p.id}`, () => client.lpExit(p.id, true))}>Exit to ETH</button></td>
            </tr>); })}</tbody>
        </table></div>
      )}
    </section>
  );
}
