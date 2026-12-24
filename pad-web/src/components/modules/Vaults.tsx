import type { ReactNode } from "react";
import { A } from "../../config";
import { holderAbi, vestAbi } from "../../abi";
import { pc } from "../../lib/chain";
import { amount, duration, pct, usd } from "../../lib/format";
import { useLoad, useNow } from "../../lib/query";
import { sendTx } from "../../lib/wallet";
import { Bar, Card, KV } from "../ui";
import { Act, left, Mine, Q, span, type Ctx } from "./shared";

/** Holder Airdrop: a share of the pot paid to holders, in each pair asset. */
export function AirdropCard({ c }: { c: Ctx }) {
  const a = c.detail.airdrop;
  const now = useNow();
  const markets = c.coin.markets;
  const pots = useLoad(["mod-airdrop", c.coin.address], async () => {
    const [info, ...rows] = await Promise.all([
      pc.readContract({ address: A.holderVault, abi: holderAbi, functionName: "coinOf", args: [c.coin.address] }),
      ...markets.map((m) => pc.readContract({ address: A.holderVault, abi: holderAbi, functionName: "potOf", args: [c.coin.address, m.quote] })),
    ]);
    return { fdvHigh: Number(info[3]) / 1e8, pots: rows.map((r) => ({ received: r[0], released: r[1], lastRelease: Number(r[2]) })) };
  }, { every: 15_000 });

  const rewards = c.account?.holderRewards ?? [];
  const anything = rewards.some((r) => r > 0n);
  const share = c.account && a.shares > 0n ? Number((c.account.holderShares * 1_000_000n) / a.shares) / 10_000 : 0;

  return (
    <Card title="Holder Airdrop">
      <KV rows={[
        ["Released", a.mode === 0 ? <span>every <span className="num">{span(a.epoch)}</span></span> : <span>when the FDV reaches its targets</span>],
        a.mode === 1 && ["Unlocked so far", <span className="num">{pct(a.unlockedBps)}</span>],
        a.mode === 1 && pots.data != null && ["Highest FDV seen", <span className="num">{usd(pots.data.fdvHigh)}</span>],
        ...markets.flatMap((m, i) => {
          const p = pots.data?.pots[i];
          if (!p) return [];
          const waiting = p.received - p.released;
          const rows: [ReactNode, ReactNode][] = [
            [`Paid to holders, ${m.quoteSymbol}`, <span className="num">{amount(p.released, m.quoteDecimals, 5)}</span>],
          ];
          if (waiting > 0n) {
            rows.push([
              `Waiting, ${m.quoteSymbol}`,
              <span className="num">
                {amount(waiting, m.quoteDecimals, 5)}
                {a.mode === 0 && <span className="faint"> · {left(p.lastRelease + a.epoch, now, "next trade")}</span>}
              </span>,
            ]);
          }
          return rows;
        }),
      ]} />
      {a.mode === 1 && a.unlockedBps < 10_000 && <div className="mt-s"><Bar value={a.unlockedBps / 10_000} /></div>}
      <p className="hint mt-s">
        Holders earn pro rata to what they hold, in the pair asset. Pools and vaults hold no share.
        {a.mode === 0 ? " What waits is released with the first trade or claim after each window." : " What is still locked is released as the FDV passes each target."}
      </p>

      <Mine ask="Connect a wallet to see what it has earned.">
        <KV rows={[
          ["Your share of holders", <span className="num">{share.toFixed(share < 1 ? 3 : 2)}%</span>],
          ...markets.map((m, i): [ReactNode, ReactNode] => [
            `Unclaimed, ${m.quoteSymbol}`,
            <span className={`num ${(rewards[i] ?? 0n) > 0n ? "up" : ""}`}>{amount(rewards[i], m.quoteDecimals, 6)}</span>,
          ]),
        ]} />
        <div className="mt">
          <Act block kind={anything ? "primary" : "default"} disabled={!anything}
            onClick={() => sendTx("Claim holder rewards", { address: A.holderVault, abi: holderAbi, functionName: "claim", args: [c.coin.address] })}>
            {anything ? "Claim holder rewards" : "Nothing to claim yet"}
          </Act>
        </div>
      </Mine>
    </Card>
  );
}

/** Buyback Vesting: the creator's fees unlock over time or at FDV targets. */
export function VestingCard({ c }: { c: Ctx }) {
  const v = c.detail.vest;
  const now = useNow();
  const end = v.start + v.duration;
  // the unlocked share between two reads, on the chain's clock
  const unlockedBps = v.mode === 0 && v.duration > 0 ? Math.min(10_000, Math.floor((Math.max(0, now - v.start) * 10_000) / v.duration)) : v.unlockedBps;
  const isCreator = !!c.account?.isCreator;

  return (
    <Card title="Buyback Vesting">
      <KV rows={[
        ["Unlocks", v.mode === 0 ? <span>evenly over <span className="num">{span(v.duration)}</span></span> : <span>when the FDV reaches its targets</span>],
        ["Deposited", <Q c={c} v={v.deposited} />],
        ["Unlocked", <span className="num">{pct(Math.max(unlockedBps, v.unlockedBps))}</span>],
        v.mode === 0 && ["Fully unlocked", <span className="num">{end > now ? `in ${duration(end - now)}` : "yes"}</span>],
        ["Claimed by the creator", <Q c={c} v={v.claimed} />],
        ["Claimable now", <Q c={c} v={v.claimable} digits={6} className={v.claimable > 0n ? "up" : ""} />],
      ]} />
      <div className="mt-s"><Bar value={Math.max(unlockedBps, v.unlockedBps) / 10_000} /></div>
      <p className="hint mt-s">The creator's fees wait here instead of being paid at once. Only the creator can claim, and only what has unlocked.</p>
      {isCreator && (
        <div className="mt">
          <Act block kind={v.claimable > 0n ? "primary" : "default"} disabled={v.claimable === 0n}
            onClick={() => sendTx("Claim vested fees", { address: A.buybackVault, abi: vestAbi, functionName: "claim", args: [c.id] })}>
            {v.claimable > 0n ? `Claim ${amount(v.claimable, c.dec, 6)} ${c.sym}` : "Nothing unlocked to claim"}
          </Act>
        </div>
      )}
    </Card>
  );
}
