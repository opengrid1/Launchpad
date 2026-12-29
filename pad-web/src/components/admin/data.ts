import type { Address, Hex } from "viem";
import { A, PERMANENT, PLUGINS, ZERO, dep } from "../../config";
import { bankAbi, coinAbi, erc20Abi, factoryAbi, furnaceAbi, holderAbi, hookAbi } from "../../abi";
import { lc, pc, ranged } from "../../lib/chain";
import { loadCoins, type Coin } from "../../lib/coins";
import { MODULES } from "../../lib/modules";
import { loadDue } from "../../lib/portfolio";

/** Reads for the admin console. No Multicall3 on every chain: the RPC transport batches these. */

const factory = { address: A.factory, abi: factoryAbi } as const;
const furnace = { address: A.furnace, abi: furnaceAbi } as const;

export type Info = {
  admin: Address; owner: Address; hook: Address; bank: Address; router: Address; feeRecipient: Address;
  paused: boolean; platformBps: number; ethUsd: number; totalCoins: number; startMcapUsd: number; launchFee: bigint;
  /** Seconds a new launch's liquidity stays locked; null on a deployment that has no lock. */
  lpLock: number | null;
};

export async function loadInfo(): Promise<Info> {
  const [admin, owner, hook, bank, router, feeRecipient, paused, platformBps, ethUsd8, total, startMcap, launchFee] = await Promise.all([
    pc.readContract({ ...factory, functionName: "admin" }),
    pc.readContract({ ...factory, functionName: "owner" }),
    pc.readContract({ ...factory, functionName: "hook" }),
    pc.readContract({ ...factory, functionName: "bank" }),
    pc.readContract({ ...factory, functionName: "converter" }),
    pc.readContract({ ...factory, functionName: "feeRecipient" }),
    pc.readContract({ ...factory, functionName: "launchesPaused" }),
    pc.readContract({ ...factory, functionName: "PLATFORM_BPS" }),
    pc.readContract({ ...factory, functionName: "ethUsd8" }),
    pc.readContract({ ...factory, functionName: "totalTokens" }),
    pc.readContract({ ...factory, functionName: "INITIAL_MARKET_CAP_USD_8" }),
    pc.readContract({ ...factory, functionName: "LAUNCH_FEE" }),
  ]);
  const lpLock = PERMANENT ? null : await pc.readContract({ ...factory, functionName: "lpLock" }).then(Number).catch(() => null);
  return {
    admin, owner, hook, bank, router, feeRecipient, paused, platformBps: Number(platformBps), ethUsd: Number(ethUsd8) / 1e8,
    totalCoins: Number(total), startMcapUsd: Number(startMcap) / 1e8, launchFee, lpLock,
  };
}

export type Fly = {
  admin: Address; keeper: Address; router: Address; coin: Address; coinSymbol: string; swapRouter: Address;
  maxPerBurn: bigint; minInterval: number; floorBps: number; lastBurn: number;
  pending: bigint; burned: bigint; spent: bigint; burns: bigint;
};

export async function loadFly(): Promise<Fly> {
  const [admin, keeper, router, coin, swapRouter, maxPerBurn, minInterval, floorBps, lastBurn, pending, burned, spent, burns] = await Promise.all([
    pc.readContract({ ...furnace, functionName: "admin" }),
    pc.readContract({ ...furnace, functionName: "keeper" }),
    pc.readContract({ ...furnace, functionName: "router" }),
    pc.readContract({ ...furnace, functionName: "coin" }),
    pc.readContract({ ...furnace, functionName: "swapRouter" }),
    pc.readContract({ ...furnace, functionName: "maxPerBurn" }),
    pc.readContract({ ...furnace, functionName: "minInterval" }),
    pc.readContract({ ...furnace, functionName: "floorBps" }),
    pc.readContract({ ...furnace, functionName: "lastBurn" }),
    pc.readContract({ ...furnace, functionName: "pending" }),
    pc.readContract({ ...furnace, functionName: "burned" }),
    pc.readContract({ ...furnace, functionName: "spent" }),
    pc.readContract({ ...furnace, functionName: "burns" }),
  ]);
  const coinSymbol = coin === ZERO ? "" : await pc.readContract({ address: coin, abi: erc20Abi, functionName: "symbol" }).catch(() => "");
  return {
    admin, keeper, router, coin, coinSymbol, swapRouter, maxPerBurn, minInterval: Number(minInterval), floorBps: Number(floorBps),
    lastBurn: Number(lastBurn), pending, burned, spent, burns,
  };
}

/** One burn of a coin: coins sent to the zero address, which lowers the supply for good. */
export type Burn = { tx: `0x${string}`; from: Address; amount: bigint; time: number };

/** Every burn of `coin` since the deployment started, newest first, and its supply now. */
export async function loadBurns(coin: Address): Promise<{ burns: Burn[]; burned: bigint; supply: bigint }> {
  const latest = await pc.getBlockNumber();
  const [logs, supply] = await Promise.all([
    ranged(BigInt(dep.startBlock), latest, (from, to) => lc.getContractEvents({ address: coin, abi: coinAbi, eventName: "Transfer", args: { to: ZERO }, fromBlock: from, toBlock: to })),
    pc.readContract({ address: coin, abi: coinAbi, functionName: "totalSupply" }),
  ]);
  const blocks = [...new Set(logs.map((l) => l.blockNumber))];
  const times = new Map<bigint, number>();
  await Promise.all(blocks.map(async (b) => times.set(b, Number((await pc.getBlock({ blockNumber: b })).timestamp))));
  const burns = logs
    .filter((l) => l.args.from && l.args.from !== ZERO && (l.args.value ?? 0n) > 0n)
    .map((l) => ({ tx: l.transactionHash, from: l.args.from as Address, amount: l.args.value as bigint, time: times.get(l.blockNumber) ?? 0 }))
    .reverse();
  return { burns, burned: burns.reduce((sum, b) => sum + b.amount, 0n), supply };
}

/** A coin as the admin sees it: the lens view plus the platform share already collected. */
export type AdminCoin = Coin & {
  /** Platform fees already sent to the fee recipient. A raw sum: only meaningful on a coin with one market. */
  collected: bigint;
  feesWaiting: boolean;
  /** When the coin's launch liquidity can first be removed, in seconds; 0 where there is no lock. */
  unlockAt: number;
};

/** Every coin, newest first. */
export async function loadAdminCoins(): Promise<AdminCoin[]> {
  const PAGE = 100;
  const first = await loadCoins(0, PAGE);
  const coins = [...first.coins];
  for (let offset = PAGE; offset < first.total; offset += PAGE) coins.push(...(await loadCoins(offset, PAGE)).coins);
  const totals = await Promise.all(coins.map((c) =>
    pc.readContract({ address: A.bank, abi: bankAbi, functionName: "platformFeesTotal", args: [c.address] }).catch(() => 0n)));
  const unlocks = PERMANENT ? coins.map(() => 0) : await Promise.all(coins.map((c) =>
    pc.readContract({ ...factory, functionName: "lpUnlockAt", args: [c.address] }).then(Number).catch(() => 0)));
  return coins.map((c, i) => {
    const waiting = c.markets.reduce((s, m) => s + m.platformFees, 0n);
    return { ...c, collected: totals[i] > waiting ? totals[i] - waiting : 0n, feesWaiting: waiting > 0n, unlockAt: unlocks[i] };
  });
}

export type Pair = {
  address: Address; symbol: string; name: string; decimals: number; approved: boolean;
  /** USD price stored by the admin, as a number and in the contracts' 8 decimals. */
  fileUsd: number;
  fileUsd8: bigint;
  /** USD price the contracts use now: the feed when it is set and fresh, else the price on file. */
  liveUsd: number;
  feed: Address;
  /** Bytes of the Furnace's swap route from this asset to ETH; empty when none is set. */
  route: Hex;
};

export async function loadPairs(): Promise<Pair[]> {
  const n = Number(await pc.readContract({ ...factory, functionName: "quoteCount" }));
  const addrs = await Promise.all(Array.from({ length: n }, (_, i) => pc.readContract({ ...factory, functionName: "quoteList", args: [BigInt(i)] })));
  return Promise.all(addrs.map(async (address): Promise<Pair> => {
    const erc = { address, abi: erc20Abi } as const;
    const [q, live, symbol, name, decimals, route] = await Promise.all([
      pc.readContract({ ...factory, functionName: "quoteAssets", args: [address] }),
      pc.readContract({ ...factory, functionName: "quoteUsd8", args: [address] }),
      pc.readContract({ ...erc, functionName: "symbol" }).catch(() => "?"),
      pc.readContract({ ...erc, functionName: "name" }).catch(() => ""),
      pc.readContract({ ...erc, functionName: "decimals" }).catch(() => 18),
      pc.readContract({ ...furnace, functionName: "routeOf", args: [address] }).catch(() => "0x" as Hex),
    ]);
    return { address, symbol, name, decimals: Number(decimals), approved: q[0], fileUsd: Number(q[2]) / 1e8, fileUsd8: q[2], liveUsd: Number(live) / 1e8, feed: q[3], route };
  }));
}

export type PluginRow = { key: string; name: string; address: Address; halted: boolean };

/** The plugin contracts of this deployment, with the module each one runs and whether it is switched off. */
export async function loadPlugins(): Promise<PluginRow[]> {
  const entries = Object.entries(PLUGINS) as [string, Address][];
  const halted = await Promise.all(entries.map(([, address]) => pc.readContract({ address: A.hook, abi: hookAbi, functionName: "halted", args: [address] })));
  return entries.map(([key, address], i) => ({ key, address, halted: halted[i], name: MODULES.find((m) => m.plugin === key)?.name ?? key }));
}

export async function isHalted(plugin: Address): Promise<boolean> {
  return pc.readContract({ address: A.hook, abi: hookAbi, functionName: "halted", args: [plugin] });
}

/** Every wallet that ever received the coin, read from its Transfer events. */
export async function holdersOf(coin: Address): Promise<Address[]> {
  const latest = await pc.getBlockNumber();
  const seen = new Set<Address>();
  const logs = await ranged(BigInt(dep.startBlock), latest, (from, to) => lc.getContractEvents({ address: coin, abi: coinAbi, eventName: "Transfer", fromBlock: from, toBlock: to }));
  for (const l of logs) if (l.args.to) seen.add(l.args.to);
  return [...seen];
}

/**
 * The holders a push would pay: those with booked rewards in any pair asset,
 * plus, when a release is due, every holder with a share of it.
 */
export async function holdersOwed(coin: Coin): Promise<Address[]> {
  const [holders, due] = await Promise.all([holdersOf(coin.address), loadDue(coin)]);
  const releaseDue = due.amounts.some((a) => a > 0n);
  const vault = { address: A.holderVault, abi: holderAbi } as const;
  const owed: Address[] = [];
  for (let i = 0; i < holders.length; i += 100) {
    const part = holders.slice(i, i + 100);
    const rows = await Promise.all(part.map(async (h) => {
      const [shares, ...booked] = await Promise.all([
        pc.readContract({ ...vault, functionName: "shares", args: [coin.address, h] }),
        ...coin.markets.map((m) => pc.readContract({ ...vault, functionName: "pendingRewardsIn", args: [coin.address, m.quote, h] })),
      ]);
      return booked.some((b) => b > 0n) || (releaseDue && shares > 0n);
    }));
    rows.forEach((yes, j) => { if (yes) owed.push(part[j]); });
  }
  return owed;
}

/** One buyback: what the burn contract spent and what it burned. */
export type Buyback = { time: number; eth: number; coins: number; tx: `0x${string}` };

/** Every buyback the burn contract has made since the deployment started, oldest first. */
export async function loadBuybacks(): Promise<Buyback[]> {
  const latest = await pc.getBlockNumber();
  const logs = await ranged(BigInt(dep.startBlock), latest, (from, to) => lc.getContractEvents({ ...furnace, eventName: "Burned", fromBlock: from, toBlock: to }));
  const times = new Map<bigint, number>();
  await Promise.all([...new Set(logs.map((l) => l.blockNumber))].map(async (b) => times.set(b, Number((await pc.getBlock({ blockNumber: b })).timestamp))));
  return logs.map((l) => ({ time: times.get(l.blockNumber) ?? 0, eth: Number(l.args.ethSpent ?? 0n) / 1e18, coins: Number(l.args.coinsBurned ?? 0n) / 1e18, tx: l.transactionHash }));
}
