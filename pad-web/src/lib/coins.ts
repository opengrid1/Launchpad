import type { Address, Hex } from "viem";
import { chainNow } from "./clock";
import { A, dep, FLOOR, LIVE, NATIVE } from "../config";
import { floorAccount, floorCoins, floorCoinsOf, floorCreated, floorDetail, floorHoldings } from "./floor";
import { factoryAbi, hookAbi, lensAbi, holderAbi } from "../abi";
import { pc } from "./chain";

/** One pair a coin trades on, with its live pool state. */
export type Market = {
  quote: Address;
  quoteSymbol: string;
  quoteDecimals: number;
  poolId: Hex;
  coinIs0: boolean;
  sqrtPriceX96: bigint;
  tick: number;
  quoteUsd: number; // USD per whole unit of the pair asset
  fdvUsd: number;
  price: number; // pair asset per coin
  priceUsd: number;
  quoteReserve: bigint;
  launchLiquidity: bigint;
  hookTaxBps: number;
  dynMaxBps: number;
  snipeBpsNow: number;
  creatorFees: bigint;
  creatorFeesTotal: bigint;
  platformFees: bigint;
  burnedCoins: bigint;
  burnSpent: bigint;
  deepened: bigint;
  pendingBurn: bigint;
  pendingDeepen: bigint;
};

export type Coin = {
  address: Address;
  name: string;
  symbol: string;
  metadataURI: string;
  creator: Address;
  createdAt: number;
  modules: number;
  totalSupply: bigint;
  poolOnly: boolean;
  markets: Market[];
  /** Largest market by FDV-weighted depth: the one shown by default. */
  main: Market;
  fdvUsd: number;
  priceUsd: number;
};

export type CoinDetail = {
  coin: Coin;
  cfg: {
    launchedAt: number; hookTaxBps: number; dynMaxBps: number; dynSigmaBps: number; snipeBps: number; snipeWindow: number;
    maxTxBps: number; launchTick: number;
    /** Price ticks above launch where Max Tx lifts; 0 means it never does. */
    maxTxLiftTicks: number;
  };
  /** The cap is gone: the price reached the lift. */
  maxTxLifted: boolean;
  /** The market cap every coin opens at, in USD (what the lift is measured from). */
  startMcapUsd: number;
  sinks: { kind: number; bps: number; target: Address }[];
  plugins: Address[];
  floor: { cash: bigint; lent: bigint; priceX18: bigint; loans: boolean };
  airdrop: { mode: number; epoch: number; shares: bigint; unlockedBps: number };
  vest: { mode: number; start: number; duration: number; deposited: bigint; claimed: bigint; claimable: bigint; unlockedBps: number };
};

export type Account = {
  nativeBalance: bigint;
  coinBalance: bigint;
  coinAllowanceRouter: bigint;
  coinAllowanceFloor: bigint;
  holderShares: bigint;
  quoteBalances: bigint[];
  quoteAllowancesRouter: bigint[];
  holderRewards: bigint[];
  isCreator: boolean;
};

const Q96 = 2 ** 96;

/** Pair asset per coin, from the pool's sqrt price. */
export function priceFromSqrt(sqrtPriceX96: bigint, coinIs0: boolean, quoteDecimals: number): number {
  const r = Number(sqrtPriceX96) / Q96;
  const raw = r * r; // currency1 per currency0, in raw units
  const perCoinRaw = coinIs0 ? raw : raw === 0 ? 0 : 1 / raw;
  return perCoinRaw * 10 ** (18 - quoteDecimals);
}

function toMarket(m: any): Market {
  const quoteDecimals = Number(m.quoteDecimals);
  const quoteUsd = Number(m.quoteUsd8) / 1e8;
  const price = priceFromSqrt(m.sqrtPriceX96, m.coinIs0, quoteDecimals);
  return {
    // the pair is wrapped ETH on chain; people pay and are paid in ETH, so that is its name on every page
    quote: m.quote, quoteSymbol: LIVE && m.quote.toLowerCase() === A.weth.toLowerCase() ? NATIVE : m.quoteSymbol, quoteDecimals, poolId: m.poolId, coinIs0: m.coinIs0,
    sqrtPriceX96: m.sqrtPriceX96, tick: Number(m.tick), quoteUsd, fdvUsd: Number(m.fdvUsd8) / 1e8, price, priceUsd: price * quoteUsd,
    quoteReserve: m.quoteReserve, launchLiquidity: m.launchLiquidity, hookTaxBps: Number(m.hookTaxBps), dynMaxBps: Number(m.dynMaxBps),
    snipeBpsNow: Number(m.snipeBpsNow), creatorFees: m.creatorFees, creatorFeesTotal: m.creatorFeesTotal, platformFees: m.platformFees,
    burnedCoins: m.burnedCoins, burnSpent: m.burnSpent, deepened: m.deepened, pendingBurn: m.pendingBurn, pendingDeepen: m.pendingDeepen,
  };
}

function toCoin(v: any): Coin {
  const markets: Market[] = v.markets.map(toMarket);
  const main = markets[0];
  return {
    address: v.coin, name: v.name, symbol: v.symbol, metadataURI: v.metadataURI, creator: v.creator, createdAt: Number(v.createdAt),
    modules: Number(v.modules), totalSupply: v.totalSupply, poolOnly: v.poolOnly, markets, main,
    fdvUsd: main?.fdvUsd ?? 0, priceUsd: main?.priceUsd ?? 0,
  };
}

/** A page of coins, newest first. */
export async function loadCoins(offset = 0, limit = 100): Promise<{ coins: Coin[]; total: number }> {
  if (!LIVE) return { coins: [], total: 0 };
  if (FLOOR) return floorCoins(offset, limit);
  const [page, total] = await pc.readContract({ address: A.lens, abi: lensAbi, functionName: "coins", args: [BigInt(offset), BigInt(limit)] });
  // a deployment can leave coins out of the site's lists (a mistaken launch, say); they stay on chain and open by address
  const hidden = new Set((dep.hidden ?? []).map((a) => a.toLowerCase()));
  const coins = page.map(toCoin).filter((c) => !hidden.has(c.address.toLowerCase()));
  return { coins, total: Number(total) - (page.length - coins.length) };
}

export async function loadCoinsByAddress(list: Address[]): Promise<Coin[]> {
  if (!LIVE || list.length === 0) return [];
  if (FLOOR) return floorCoinsOf(list);
  const page = await pc.readContract({ address: A.lens, abi: lensAbi, functionName: "coinsOf", args: [list] });
  return page.map(toCoin);
}

export async function loadDetail(address: Address): Promise<CoinDetail> {
  if (FLOOR) return floorDetail(address);
  const d: any = await pc.readContract({ address: A.lens, abi: lensAbi, functionName: "detail", args: [address] });
  const lift = Number(d.cfg.maxTxLiftTicks ?? 0);
  // only a coin whose Max Tx can lift needs these two reads
  let maxTxLifted = false, startMcapUsd = 5000;
  if (lift > 0) {
    const [lifted, start] = await Promise.all([
      pc.readContract({ address: A.hook, abi: hookAbi, functionName: "maxTxLifted", args: [d.view_.markets[0].poolId] }),
      pc.readContract({ address: A.factory, abi: factoryAbi, functionName: "INITIAL_MARKET_CAP_USD_8" }),
    ]);
    maxTxLifted = lifted as boolean; startMcapUsd = Number(start) / 1e8;
  }
  return {
    coin: toCoin(d.view_),
    cfg: {
      launchedAt: Number(d.cfg.launchedAt), hookTaxBps: Number(d.cfg.hookTaxBps), dynMaxBps: Number(d.cfg.dynMaxBps),
      dynSigmaBps: Number(d.cfg.dynSigmaBps), snipeBps: Number(d.cfg.snipeBps), snipeWindow: Number(d.cfg.snipeWindow),
      maxTxBps: Number(d.cfg.maxTxBps), launchTick: Number(d.cfg.launchTick), maxTxLiftTicks: lift,
    },
    maxTxLifted, startMcapUsd,
    sinks: d.sinks.map((s: any) => ({ kind: Number(s.kind), bps: Number(s.bps), target: s.target })),
    plugins: [...d.plugins],
    floor: { cash: d.floorCash, lent: d.floorLent, priceX18: d.floorPriceX18, loans: d.loans },
    airdrop: { mode: Number(d.airdropMode), epoch: Number(d.airdropEpoch), shares: d.airdropShares, unlockedBps: Number(d.airdropUnlockedBps) },
    vest: {
      mode: Number(d.vestMode), start: Number(d.vestStart), duration: Number(d.vestDuration), deposited: d.vestDeposited,
      claimed: d.vestClaimed, claimable: d.vestClaimable, unlockedBps: Number(d.vestUnlockedBps),
    },
  };
}

function toAccount(a: any): Account {
  return {
    nativeBalance: a.nativeBalance, coinBalance: a.coinBalance, coinAllowanceRouter: a.coinAllowanceRouter,
    coinAllowanceFloor: a.coinAllowanceFloor, holderShares: a.holderShares, quoteBalances: [...a.quoteBalances],
    quoteAllowancesRouter: [...a.quoteAllowancesRouter], holderRewards: [...a.holderRewards], isCreator: a.isCreator,
  };
}

/**
 * A holder's rewards as a claim would pay them. The vault releases what it has received once per window, and only
 * when something touches it: a trade, or a claim. Between a quiet token's last trade and the next, the vault holds
 * rewards it has not released yet, and its own count of what a holder is owed leaves them out, though claiming
 * releases them first and pays them. This adds that part, so the page shows what pressing Claim sends.
 */
async function withUnreleased(coin: Address, a: Account): Promise<Account> {
  if (a.holderShares === 0n) return a;
  try {
    const vault = { address: A.holderVault, abi: holderAbi } as const;
    const [info, quotes, bps] = await Promise.all([
      pc.readContract({ ...vault, functionName: "coinOf", args: [coin] }),
      pc.readContract({ ...vault, functionName: "quotesOf", args: [coin] }),
      pc.readContract({ ...vault, functionName: "unlockedBps", args: [coin] }),
    ]);
    const [mode, epoch, total] = info;
    if (total === 0n) return a;
    const pots = await Promise.all(quotes.map((q) => pc.readContract({ ...vault, functionName: "potOf", args: [coin, q] })));
    const now = BigInt(Math.floor(chainNow()));
    const holderRewards = a.holderRewards.map((owed, i) => {
      const pot = pots[i];
      if (!pot) return owed;
      const [received, released, last] = pot;
      const unlocked = (received * bps) / 10_000n;
      if (unlocked <= released) return owed;
      if (mode === 0 && now < BigInt(last) + BigInt(epoch)) return owed; // the window is still running
      return owed + (a.holderShares * (unlocked - released)) / total;
    });
    return { ...a, holderRewards };
  } catch {
    return a;
  }
}

export async function loadAccount(coin: Address, user: Address): Promise<Account> {
  if (FLOOR) return floorAccount(coin, user);
  return withUnreleased(coin, toAccount(await pc.readContract({ address: A.lens, abi: lensAbi, functionName: "account", args: [coin, user] })));
}

export async function loadAccounts(coins: Address[], user: Address): Promise<Account[]> {
  if (coins.length === 0) return [];
  if (FLOOR) return Promise.all(coins.map((c) => floorAccount(c, user)));
  const list = await pc.readContract({ address: A.lens, abi: lensAbi, functionName: "accounts", args: [coins, user] });
  return Promise.all(list.map((a, i) => withUnreleased(coins[i], toAccount(a))));
}

/** Every coin a wallet holds, with its balance. */
export async function loadHoldings(user: Address): Promise<{ address: Address; balance: bigint }[]> {
  if (!LIVE) return [];
  if (FLOOR) return floorHoldings(user);
  const out: { address: Address; balance: bigint }[] = [];
  for (let offset = 0; ; offset += 500) {
    const [tokens, amounts] = await pc.readContract({ address: A.lens, abi: lensAbi, functionName: "balances", args: [user, BigInt(offset), 500n] });
    tokens.forEach((t, i) => { if (amounts[i] > 0n) out.push({ address: t, balance: amounts[i] }); });
    if (tokens.length < 500) break;
  }
  return out;
}

export async function loadCreated(user: Address): Promise<Address[]> {
  if (!LIVE) return [];
  if (FLOOR) return floorCreated(user);
  return [...(await pc.readContract({ address: A.lens, abi: lensAbi, functionName: "createdBy", args: [user] }))];
}
