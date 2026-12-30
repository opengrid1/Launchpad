import { encodeAbiParameters, keccak256, parseAbi, type Address, type Hex } from "viem";
import { A, LP, NATIVE, dep } from "../config";
import { lpAccount, lpBuy, lpCoins, lpCoinsOf, lpCreated, lpDetail, lpHoldings, lpPoolId, lpQuote, lpSell, lpTokenOf } from "./lp";
import { poolManagerAbi } from "../abi";
import { lc, pc, ranged } from "./chain";
import type { Account, Coin, CoinDetail, Market } from "./coins";

/**
 * The floor backend. A deployment whose `model` is "floor" has one contract, FloorFactory, in place of
 * the factory, hook, bank, router and lens: it makes a token and its Uniswap v4 pool against the native
 * coin, takes one flat pool fee and keeps a floor price under each token that only moves up.
 *
 * Everything here answers in the shapes the pages already read (a Coin with one Market, a CoinDetail,
 * an Account), so the pages are the same whichever backend a deployment has.
 */
export const floorAbi = parseAbi([
  "struct Pool { address creator; uint48 createdAt; uint16 rung; uint48 synced; uint48 markAt; uint160 mark; int24 vaultTick; uint128 vaultL; uint128 wallL; uint128 curveL; uint64 unlockAt; uint256 vault; uint256 idle; uint256 feeTokens; uint256 creatorFunds; }",
  "function state(address token) view returns (Pool p, uint160 sqrtPrice)",
  "function count() view returns (uint256)",
  "function tokens(uint256) view returns (address)",
  "function fees() view returns (uint256)",
  "function startTick() view returns (int24)",
  "function FEE() view returns (uint16)",
  "function create(string n, string s, string uri, uint256 minOut) payable returns (address token)",
  "function buy(address token, uint256 minOut, uint256 deadline) payable returns (uint256 out)",
  "function sell(address token, uint256 amount, uint256 minOut, uint256 deadline) returns (uint256 out)",
  "function sync(address token)",
  "function withdrawTreasury(address token, uint256 amount, address to)",
  "function claimFees()",
  // the platform admin's functions, and what they read
  "function admin() view returns (address)",
  "function feeRecipient() view returns (address)",
  "function launchesPaused() view returns (bool)",
  "function lpLock() view returns (uint32)",
  "function pause()",
  "function resume()",
  "function setFeeRecipient(address recipient)",
  "function setLpLock(uint32 lockSeconds)",
  "function collect(address token, uint16 liquidityBps, address recipient) returns (uint256 tokenAmount, uint256 pairAmount)",
  "event Created(address indexed token, address indexed creator, bytes32 indexed id, string name, string symbol, string uri, uint256 fee)",
  "event Trade(address indexed token, address indexed user, bool isBuy, uint256 eth, uint256 amount, uint160 sqrtPrice)",
  "event FloorRaised(address indexed token, uint256 rung, uint160 sqrtPrice)",
  "error Unknown()", "error Slippage()", "error Expired()", "error Zero()", "error TransferFailed()", "error NotCreator()", "error TooMuch()",
  "error NotAllowed()", "error LaunchesPaused()", "error InvalidParams()", "error NotProtocolAdmin()", "error LiquidityLocked()",
]);
const tokenAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function uri() view returns (string)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
]);
const feedAbi = parseAbi(["function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)"]);

/** FloorFactory: every address a floor deployment names for the factory, the hook, the bank and the router is this one. */
export const PAD = () => A.factory;
export const SEED = 10n ** 12n; // what every launch sends to start the floor
const SUPPLY = 10n ** 27n;
const SPACING = 60;
const STEP_TICKS = 2220; // one floor step, 25%
const MIN_TICK = -887220;
/** The pool fee in basis points: a third each to the floor, the platform and the creator. */
export const FLOOR_FEE_BPS = 300;
const Q96 = 2 ** 96;

/** The id Uniswap v4 gives a token's pool: the hash of its five-field pool key. */
export function floorPoolId(token: Address): Hex {
  if (LP) return lpPoolId(token);
  return keccak256(encodeAbiParameters(
    [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
    ["0x0000000000000000000000000000000000000000", token, FLOOR_FEE_BPS * 100, SPACING, PAD()],
  ));
}

// Display math. The pool stores the square root of (token units per native unit); a higher root is a cheaper token.
const sqrtAt = (tick: number) => Math.pow(1.0001, tick / 2);
const sqrtOf = (x96: bigint) => Number(x96) / Q96;
const nativeBetween = (a: number, b: number, liquidity: number) => (liquidity * (b - a)) / (a * b);
/** Native coin per whole token at a square-root price. */
const priceAt = (s: number) => (s === 0 ? 0 : 1 / (s * s));

let startTickSeen: number | null = null;
async function startTick(): Promise<number> {
  if (startTickSeen === null) startTickSeen = Number(await pc.readContract({ address: PAD(), abi: floorAbi, functionName: "startTick" }));
  return startTickSeen;
}

let usdSeen: { at: number; value: number } | null = null;
/** Dollars per native coin, from the deployment's price feed; kept for a minute. */
export async function nativeUsd(): Promise<number> {
  if (usdSeen && Date.now() - usdSeen.at < 60_000) return usdSeen.value;
  const feed = dep.nativeUsdFeed;
  if (!feed) return usdSeen?.value ?? 0;
  try {
    const r = await pc.readContract({ address: feed, abi: feedAbi, functionName: "latestRoundData" });
    usdSeen = { at: Date.now(), value: Number(r[1]) / 1e8 };
  } catch { /* the last price seen stands */ }
  return usdSeen?.value ?? 0;
}

type PoolState = {
  creator: Address; createdAt: number; rung: number; vaultTick: number; vaultL: bigint; wallL: bigint; curveL: bigint;
  unlockAt: bigint; vault: bigint; idle: bigint; feeTokens: bigint; creatorFunds: bigint;
};

/** The native coin a token's pool holds: what waits at the floor, the wall there, and what the curve has taken in above it. */
function reserveOf(p: PoolState, s: number, start: number): bigint {
  const g = start - p.rung * STEP_TICKS, c = sqrtAt(g);
  let have = Number(p.idle);
  if (p.wallL > 0n) have += nativeBetween(c, sqrtAt(g + SPACING), Number(p.wallL));
  if (s < c) have += nativeBetween(s, c, Number(p.curveL));
  if (p.vaultL > 0n) { const v = sqrtAt(p.vaultTick); if (s < v) have += nativeBetween(s, v, Number(p.vaultL)); }
  return BigInt(Math.max(0, Math.floor(have)));
}

type Read = { token: Address; name: string; symbol: string; uri: string; p: PoolState; sqrtPrice: bigint };

async function read(token: Address): Promise<Read | null> {
  const [state, name, symbol, uri] = await Promise.all([
    pc.readContract({ address: PAD(), abi: floorAbi, functionName: "state", args: [token] }),
    pc.readContract({ address: token, abi: tokenAbi, functionName: "name" }).catch(() => ""),
    pc.readContract({ address: token, abi: tokenAbi, functionName: "symbol" }).catch(() => ""),
    pc.readContract({ address: token, abi: tokenAbi, functionName: "uri" }).catch(() => ""),
  ]);
  const [q, sqrtPrice] = state;
  if (/^0x0{40}$/.test(q.creator)) return null;
  const p: PoolState = {
    creator: q.creator, createdAt: Number(q.createdAt), rung: Number(q.rung), vaultTick: Number(q.vaultTick), vaultL: q.vaultL, wallL: q.wallL,
    curveL: q.curveL, unlockAt: q.unlockAt, vault: q.vault, idle: q.idle, feeTokens: q.feeTokens, creatorFunds: q.creatorFunds,
  };
  return { token, name, symbol, uri, p, sqrtPrice };
}

const tokenOfPool = new Map<string, Address>();
/** The token a pool id belongs to, for pools this page has read. */
export const floorTokenOf = (poolId: string) => (LP ? lpTokenOf(poolId) : tokenOfPool.get(poolId.toLowerCase()));

/**
 * A Trade event as the pages count a trade: the native coin on the buyer's or seller's side before the fee,
 * the tokens, and the fee. A buy reports what was paid; a sell reports what came out, after the fee.
 */
export function floorTradeOf(isBuy: boolean, eth: bigint, amount: bigint) {
  const net = Number(eth) / 1e18, rate = FLOOR_FEE_BPS / 10_000;
  const quote = isBuy ? net : net / (1 - rate);
  return { quote, coins: Number(amount) / 1e18, fee: quote * rate };
}

function toCoin(r: Read, start: number, usd: number): Coin {
  tokenOfPool.set(floorPoolId(r.token).toLowerCase(), r.token);
  const s = sqrtOf(r.sqrtPrice);
  const price = priceAt(s);
  const market: Market = {
    // the pair is the chain's own coin; it is named as the wrapped coin is on the other backend, so every page treats it alike
    quote: A.weth, quoteSymbol: NATIVE, quoteDecimals: 18, poolId: floorPoolId(r.token), coinIs0: false,
    sqrtPriceX96: r.sqrtPrice, tick: Math.round(Math.log(s * s) / Math.log(1.0001)), quoteUsd: usd, fdvUsd: price * 1e9 * usd, price, priceUsd: price * usd,
    quoteReserve: reserveOf(r.p, s, start), launchLiquidity: r.p.curveL,
    // the pages add the 1% base to this: together they are the pool's flat fee
    hookTaxBps: FLOOR_FEE_BPS - 100, dynMaxBps: 0, snipeBpsNow: 0,
    creatorFees: r.p.creatorFunds, creatorFeesTotal: r.p.creatorFunds, platformFees: 0n,
    burnedCoins: 0n, burnSpent: 0n, deepened: 0n, pendingBurn: 0n, pendingDeepen: 0n,
  };
  return {
    address: r.token, name: r.name, symbol: r.symbol, metadataURI: r.uri, creator: r.p.creator, createdAt: r.p.createdAt,
    modules: 0, totalSupply: SUPPLY, poolOnly: false, markets: [market], main: market, fdvUsd: market.fdvUsd, priceUsd: market.priceUsd,
  };
}

async function allTokens(): Promise<Address[]> {
  const n = Number(await pc.readContract({ address: PAD(), abi: floorAbi, functionName: "count" }));
  return Promise.all(Array.from({ length: n }, (_, i) => pc.readContract({ address: PAD(), abi: floorAbi, functionName: "tokens", args: [BigInt(i)] })));
}

/** A page of coins, newest first. */
export async function floorCoins(offset: number, limit: number): Promise<{ coins: Coin[]; total: number }> {
  if (LP) return lpCoins(offset, limit);
  const all = (await allTokens()).reverse();
  const hidden = new Set((dep.hidden ?? []).map((a) => a.toLowerCase()));
  const shown = all.filter((a) => !hidden.has(a.toLowerCase()));
  return { coins: await floorCoinsOf(shown.slice(offset, offset + limit)), total: shown.length };
}

export async function floorCoinsOf(list: Address[]): Promise<Coin[]> {
  if (LP) return lpCoinsOf(list);
  if (list.length === 0) return [];
  const [start, usd, reads] = await Promise.all([startTick(), nativeUsd(), Promise.all(list.map(read))]);
  return reads.filter((r): r is Read => r !== null).map((r) => toCoin(r, start, usd));
}

export async function floorDetail(address: Address): Promise<CoinDetail> {
  if (LP) return lpDetail(address);
  const [start, usd, r] = await Promise.all([startTick(), nativeUsd(), read(address)]);
  if (!r) throw new Error("No token here has that address.");
  const coin = toCoin(r, start, usd);
  const g = start - r.p.rung * STEP_TICKS;
  return {
    coin,
    cfg: { launchedAt: r.p.createdAt, hookTaxBps: FLOOR_FEE_BPS - 100, dynMaxBps: 0, dynSigmaBps: 0, snipeBps: 0, snipeWindow: 0, maxTxBps: 0, launchTick: -start, maxTxLiftTicks: 0 },
    maxTxLifted: false,
    startMcapUsd: priceAt(sqrtAt(start)) * 1e9 * usd,
    sinks: [], plugins: [],
    // the floor price in the native coin per token, and what waits behind it
    floor: { cash: reserveOf(r.p, sqrtOf(r.sqrtPrice), start), lent: 0n, priceX18: BigInt(Math.floor(priceAt(sqrtAt(g)) * 1e18)), loans: false },
    airdrop: { mode: 0, epoch: 0, shares: 0n, unlockedBps: 0 },
    vest: { mode: 0, start: 0, duration: 0, deposited: 0n, claimed: 0n, claimable: 0n, unlockedBps: 0 },
  };
}

export async function floorAccount(coin: Address, user: Address): Promise<Account> {
  if (LP) return lpAccount(coin, user);
  const [nativeBalance, coinBalance, allowance, state] = await Promise.all([
    pc.getBalance({ address: user }),
    pc.readContract({ address: coin, abi: tokenAbi, functionName: "balanceOf", args: [user] }),
    pc.readContract({ address: coin, abi: tokenAbi, functionName: "allowance", args: [user, PAD()] }),
    pc.readContract({ address: PAD(), abi: floorAbi, functionName: "state", args: [coin] }),
  ]);
  return {
    nativeBalance, coinBalance, coinAllowanceRouter: allowance, coinAllowanceFloor: 0n, holderShares: 0n,
    quoteBalances: [nativeBalance], quoteAllowancesRouter: [2n ** 256n - 1n], holderRewards: [0n],
    isCreator: state[0].creator.toLowerCase() === user.toLowerCase(),
  };
}

/** Every coin a wallet holds, with its balance. */
export async function floorHoldings(user: Address): Promise<{ address: Address; balance: bigint }[]> {
  if (LP) return lpHoldings(user);
  const all = await allTokens();
  const bals = await Promise.all(all.map((t) => pc.readContract({ address: t, abi: tokenAbi, functionName: "balanceOf", args: [user] }).catch(() => 0n)));
  return all.map((address, i) => ({ address, balance: bals[i] })).filter((x) => x.balance > 0n);
}

export async function floorCreated(user: Address): Promise<Address[]> {
  if (LP) return lpCreated(user);
  const all = await allTokens();
  const states = await Promise.all(all.map((t) => pc.readContract({ address: PAD(), abi: floorAbi, functionName: "state", args: [t] })));
  return all.filter((_, i) => states[i][0].creator.toLowerCase() === user.toLowerCase());
}

/**
 * Every swap in these pools, oldest first, read from the pool manager: a trade made through another router
 * never passes the contract's own buy and sell, but it is still a swap in the pool. A question names at most
 * eight pools, which is what the history address takes.
 */
export async function floorSwaps(from: bigint, to: bigint, poolIds: Hex[]) {
  const groups: Hex[][] = [];
  for (let i = 0; i < poolIds.length; i += 8) groups.push(poolIds.slice(i, i + 8));
  const parts = await Promise.all(groups.map((ids) =>
    ranged(from, to, (a, b) => lc.getContractEvents({ address: A.poolManager, abi: poolManagerAbi, eventName: "Swap", args: { id: ids.length === 1 ? ids[0] : ids }, fromBlock: a, toBlock: b }))));
  return parts.flat().sort((x, y) => (x.blockNumber === y.blockNumber ? (x.logIndex ?? 0) - (y.logIndex ?? 0) : x.blockNumber < y.blockNumber ? -1 : 1));
}

/** A swap as the pages count a trade. The native coin is currency0: a negative amount of it is what a buyer paid in. */
export function floorSwapOf(amount0: bigint, amount1: bigint) {
  const isBuy = amount0 < 0n;
  return { isBuy, ...floorTradeOf(isBuy, isBuy ? -amount0 : amount0, isBuy ? amount1 : -amount1) };
}

const senders = new Map<string, Address>();
/** The wallet that sent each of these transactions: a swap names only the router it came through. Kept once read. */
export async function floorSenders(txs: Hex[]): Promise<(tx: Hex) => Address | undefined> {
  const need = [...new Set(txs)].filter((t) => !senders.has(t));
  for (let i = 0; i < need.length; i += 20) {
    await Promise.all(need.slice(i, i + 20).map(async (hash) => {
      const tx = await pc.getTransaction({ hash }).catch(() => null);
      if (tx) senders.set(hash, tx.from);
    }));
  }
  return (tx) => senders.get(tx);
}

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);

/**
 * What a trade would return right now. A buy is run on the live pool and undone. A sell can be run only
 * once the wallet has approved the contract; before that it is worked out from the price and the fee.
 */
export async function floorQuote(coin: Coin, isBuy: boolean, amountIn: bigint, account?: Address, allowance = 0n): Promise<{ out: bigint; exact: boolean }> {
  if (LP) return lpQuote(coin, isBuy, amountIn, account, allowance);
  if (isBuy) {
    const { result } = await pc.simulateContract({ address: PAD(), abi: floorAbi, functionName: "buy", args: [coin.address, 0n, deadline()], value: amountIn, account: account ?? A.poolManager });
    return { out: result, exact: true };
  }
  if (account && allowance >= amountIn) {
    const { result } = await pc.simulateContract({ address: PAD(), abi: floorAbi, functionName: "sell", args: [coin.address, amountIn, 0n, deadline()], account });
    return { out: result, exact: true };
  }
  const est = (Number(amountIn) / 1e18) * coin.main.price * (1 - FLOOR_FEE_BPS / 10_000);
  return { out: BigInt(Math.floor(est * 1e18)), exact: false };
}

// `to` is the wallet trading: the "lp" backend names who gets the position or the proceeds, the floor one pays the sender.
export const floorBuy = (coin: Address, value: bigint, minOut: bigint, to: Address) =>
  LP ? lpBuy(coin, value, minOut, to) : ({ address: PAD(), abi: floorAbi, functionName: "buy", args: [coin, minOut, deadline()], value }) as const;
export const floorSell = (coin: Address, amount: bigint, minOut: bigint, to: Address) =>
  LP ? lpSell(coin, amount, minOut, to) : ({ address: PAD(), abi: floorAbi, functionName: "sell", args: [coin, amount, minOut, deadline()] }) as const;
export { MIN_TICK as FLOOR_MIN_TICK };
