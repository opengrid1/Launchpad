import type { Address } from "viem";
import { A } from "../config";
import { holderAbi, vestAbi } from "../abi";
import { pc } from "./chain";
import { loadAccounts, loadCoinsByAddress, loadCreated, loadHoldings, type Coin, type Market } from "./coins";
import { units } from "./format";
import { M, has } from "./modules";

/** An amount of one pair asset, with the market it belongs to. */
export type Owed = { market: Market; amount: bigint };

/** A coin the wallet holds. */
export type Holding = {
  coin: Coin;
  balance: bigint;
  valueUsd: number;
  /** True when the coin pays holder rewards at all. */
  paysHolders: boolean;
  /** Unclaimed holder rewards, one entry per pair asset that owes something. */
  rewards: Owed[];
  rewardsUsd: number;
};

/** A coin the wallet launched. */
export type Launched = {
  coin: Coin;
  /** Creator fees that can be claimed from the bank now. */
  fees: Owed[];
  /** Creator fees earned since launch, claimed or not. */
  lifetime: Owed[];
  /** With Buyback Vesting the creator's cut goes to a vault and unlocks over time or at FDV targets. */
  vesting: boolean;
  vestClaimable: Owed[];
  vestLocked: Owed[];
  /** The creator's cut of the base fee fills the pot instead of being paid out. */
  feedsPot: boolean;
  claimableUsd: number;
};

export type PortfolioData = { holdings: Holding[]; launched: Launched[]; valueUsd: number; claimableUsd: number };

const usdOf = (list: Owed[]) => list.reduce((s, o) => s + units(o.amount, o.market.quoteDecimals) * o.market.quoteUsd, 0);

/** What the next release of a coin's holder pot would hand out, per market, and the shares it is split over. */
export type Due = { totalShares: bigint; amounts: bigint[] };

/**
 * A claim first releases what the coin's window (or its FDV targets) allows.
 * This reads how much that is right now, one entry per market, in market order.
 */
export async function loadDue(coin: Coin): Promise<Due> {
  const base = { address: A.holderVault, abi: holderAbi } as const;
  const [block, info, unlockedBps, ...pots] = await Promise.all([
    pc.getBlock(),
    pc.readContract({ ...base, functionName: "coinOf", args: [coin.address] }),
    pc.readContract({ ...base, functionName: "unlockedBps", args: [coin.address] }),
    ...coin.markets.map((m) => pc.readContract({ ...base, functionName: "potOf", args: [coin.address, m.quote] })),
  ]);
  const [mode, epoch, totalShares] = info;
  // the chain's own clock: a release is due by block time, not by this computer's
  const now = Number(block.timestamp);
  const amounts = pots.map(([received, released, lastRelease]) => {
    const unlocked = (received * unlockedBps) / 10_000n;
    if (totalShares === 0n || unlocked <= released) return 0n;
    if (mode === 0 && now < Number(lastRelease) + Number(epoch)) return 0n;
    return unlocked - released;
  });
  return { totalShares, amounts };
}

/** A holder's part of that release, on top of the rewards already booked to them. */
export const shareOfDue = (due: Due, shares: bigint) =>
  due.amounts.map((a) => (due.totalShares === 0n ? 0n : (a * shares) / due.totalShares));

/** Everything the portfolio page shows for one wallet. */
export async function loadPortfolio(user: Address): Promise<PortfolioData> {
  const [held, created] = await Promise.all([loadHoldings(user), loadCreated(user)]);
  const addresses = [...new Set([...held.map((h) => h.address), ...created].map((a) => a.toLowerCase()))] as Address[];
  const heldAddrs = held.map((h) => h.address);
  const [coins, accounts] = await Promise.all([loadCoinsByAddress(addresses), loadAccounts(heldAddrs, user)]);
  const byAddr = new Map(coins.map((c) => [c.address.toLowerCase(), c]));

  const holdings = await Promise.all(held.map(async (h, i): Promise<Holding | null> => {
    const coin = byAddr.get(h.address.toLowerCase());
    const account = accounts[i];
    if (!coin || !account) return null;
    const paysHolders = has(coin.modules, M.HOLDER_AIRDROP);
    const extra = paysHolders && account.holderShares > 0n
      ? await loadDue(coin).then((due) => shareOfDue(due, account.holderShares)).catch(() => [])
      : [];
    const rewards = coin.markets
      .map((market, j) => ({ market, amount: (account.holderRewards[j] ?? 0n) + (extra[j] ?? 0n) }))
      .filter((o) => o.amount > 0n);
    return { coin, balance: h.balance, valueUsd: units(h.balance) * coin.priceUsd, paysHolders, rewards, rewardsUsd: usdOf(rewards) };
  }));

  const launched = await Promise.all(created.map(async (address): Promise<Launched | null> => {
    const coin = byAddr.get(address.toLowerCase());
    if (!coin) return null;
    const vesting = has(coin.modules, M.BUYBACK_VESTING);
    let vestClaimable: Owed[] = [];
    let vestLocked: Owed[] = [];
    if (vesting) {
      const base = { address: A.buybackVault, abi: vestAbi } as const;
      const rows = await Promise.all(coin.markets.map(async (market) => {
        const [claimable, vest] = await Promise.all([
          pc.readContract({ ...base, functionName: "claimable", args: [market.poolId] }),
          pc.readContract({ ...base, functionName: "vestOf", args: [market.poolId] }),
        ]);
        const deposited = vest[5], claimed = vest[6];
        return { market, claimable, locked: deposited - claimed - claimable };
      }));
      vestClaimable = rows.filter((r) => r.claimable > 0n).map((r) => ({ market: r.market, amount: r.claimable }));
      vestLocked = rows.filter((r) => r.locked > 0n).map((r) => ({ market: r.market, amount: r.locked }));
    }
    const fees = coin.markets.filter((m) => m.creatorFees > 0n).map((market) => ({ market, amount: market.creatorFees }));
    const lifetime = coin.markets.filter((m) => m.creatorFeesTotal > 0n).map((market) => ({ market, amount: market.creatorFeesTotal }));
    return {
      coin, fees, lifetime, vesting, vestClaimable, vestLocked,
      feedsPot: has(coin.modules, M.CREATOR_TO_HOOK),
      claimableUsd: usdOf(fees) + usdOf(vestClaimable),
    };
  }));

  const h = holdings.filter((x): x is Holding => x !== null).sort((a, b) => b.valueUsd - a.valueUsd);
  const l = launched.filter((x): x is Launched => x !== null).sort((a, b) => b.coin.createdAt - a.coin.createdAt);
  return {
    holdings: h,
    launched: l,
    valueUsd: h.reduce((s, x) => s + x.valueUsd, 0),
    claimableUsd: h.reduce((s, x) => s + x.rewardsUsd, 0) + l.reduce((s, x) => s + x.claimableUsd, 0),
  };
}
