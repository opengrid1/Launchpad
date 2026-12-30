import { encodeAbiParameters, keccak256, parseAbi, type Address, type Hex } from "viem";
import { A, NATIVE, dep } from "../config";
import { pc } from "./chain";
import type { Account, Coin, CoinDetail, Market } from "./coins";

/**
 * The LP backend (Reservo). A deployment whose `model` is "lp" has one contract, ReservoHook, in place of the
 * factory, hook, bank, router and lens. It makes a token and its Uniswap v4 pool against the native coin. A buy
 * through it does not hand the buyer tokens: part of what is paid buys the token and the rest is paired with the
 * tokens bought as liquidity in the pool, and the buyer holds that position (an NFT). Every trade pays 3% on its
 * native side: 1% to the token's positions, 2% to the platform.
 *
 * Like the floor backend, everything here answers in the shapes the pages already read. The floor module hands its
 * calls on to this one when the deployment is "lp", so the pages name one backend.
 */
export const lpAbi = parseAbi([
  "function coins(address coin) view returns (address creator, int24 startTick, uint64 launchTime, bool closed, uint128 launchLiquidity, uint128 buyerLiquidity, uint256 accPerLiquidity)",
  "function coinCount() view returns (uint256)",
  "function allCoins(uint256) view returns (address)",
  "function feeBpsNow(address coin) view returns (uint16 total, uint16 base)",
  "function ethUsdPrice() view returns (uint256)",
  "function platformFees() view returns (uint256)",
  "function positions() view returns (address)",
  "function positionValue(uint256 id) view returns (address coin, uint128 liquidity, uint256 eth, uint256 coinAmount, uint256 reward)",
  "function launch(string name_, string symbol_, string uri_, uint256 minLiquidity) payable returns (address coin, uint256 id)",
  "function buy(address coin, address to, uint256 minLiquidity, uint256 deadline) payable returns (uint256 id, uint128 liquidity)",
  "function sell(address coin, uint256 amountIn, uint256 minEthOut, address to, uint256 deadline) returns (uint256 ethOut)",
  "function exit(uint256 id, bool toEth, uint256 minEth, uint256 minCoins, uint256 deadline) returns (uint256 ethOut, uint256 coinsOut, uint256 reward)",
  "function claim(uint256 id) returns (uint256 amount)",
  "function admin() view returns (address)",
  "function feeRecipient() view returns (address)",
  "function launchesPaused() view returns (bool)",
  "event Launched(address indexed coin, address indexed creator, bytes32 poolId, int24 startTick, uint256 ethUsd8, string name, string symbol, string metadataURI)",
  "event Bought(uint256 indexed id, address indexed buyer, address indexed to, address coin, uint256 ethIn, uint256 ethSwapped, uint128 liquidity, uint256 refund)",
  "error BadParams()", "error BuyTooSmall()", "error CoinClosed()", "error Expired()", "error LaunchesArePaused()", "error NoPrice()", "error NotOwner()",
  "error PayFailed()", "error Slippage()", "error UnknownCoin()", "error NotAdmin()",
]);
const coinAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function metadataURI() view returns (string)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
]);
const viewAbi = parseAbi(["function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);
const positionsAbi = parseAbi(["function idsOf(address owner) view returns (uint256[])"]);

/** ReservoHook: every address an "lp" deployment names for the factory, the hook, the bank and the router is this one. */
const HOOK = () => A.factory;
const SPACING = 60, MIN_TICK = -887220, MAX_TICK = 887220;
/** What a trade pays, in basis points: 1% to the token's positions, 2% to the platform. */
export const LP_FEE_BPS = 300;
/** The smallest buy the contract takes, in the native coin. */
export const LP_MIN_BUY = 10n ** 14n;
const Q96 = 2 ** 96;

/** The id Uniswap v4 gives a token's pool: the hash of its five-field pool key (the native coin, the token, no pool fee, the hook). */
export function lpPoolId(token: Address): Hex {
  return keccak256(encodeAbiParameters(
    [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
    ["0x0000000000000000000000000000000000000000", token, 0, SPACING, HOOK()],
  ));
}

// Display math, as on the floor backend: the pool stores the square root of (token units per native unit).
const sqrtAt = (tick: number) => Math.pow(1.0001, tick / 2);
const sqrtOf = (x96: bigint) => Number(x96) / Q96;
const nativeBetween = (a: number, b: number, liquidity: number) => (liquidity * (b - a)) / (a * b);
const priceAt = (s: number) => (s === 0 ? 0 : 1 / (s * s));

let usdSeen: { at: number; value: number } | null = null;
/** Dollars per native coin, as the contract itself prices it (its feed, or the admin's fallback); kept for a minute. */
async function nativeUsd(): Promise<number> {
  if (usdSeen && Date.now() - usdSeen.at < 60_000) return usdSeen.value;
  try {
    const v = await pc.readContract({ address: HOOK(), abi: lpAbi, functionName: "ethUsdPrice" });
    usdSeen = { at: Date.now(), value: Number(v) / 1e8 };
  } catch { /* the last price seen stands */ }
  return usdSeen?.value ?? 0;
}

type Read = {
  token: Address; name: string; symbol: string; uri: string; supply: bigint; sqrtPrice: bigint;
  creator: Address; startTick: number; launchedAt: number; closed: boolean; launchL: bigint; buyerL: bigint; feeTotal: number; feeBase: number;
};

async function read(token: Address): Promise<Read | null> {
  const [c, name, symbol, uri, supply, slot, fee] = await Promise.all([
    pc.readContract({ address: HOOK(), abi: lpAbi, functionName: "coins", args: [token] }),
    pc.readContract({ address: token, abi: coinAbi, functionName: "name" }).catch(() => ""),
    pc.readContract({ address: token, abi: coinAbi, functionName: "symbol" }).catch(() => ""),
    pc.readContract({ address: token, abi: coinAbi, functionName: "metadataURI" }).catch(() => ""),
    pc.readContract({ address: token, abi: coinAbi, functionName: "totalSupply" }).catch(() => 10n ** 27n),
    pc.readContract({ address: dep.stateView!, abi: viewAbi, functionName: "getSlot0", args: [lpPoolId(token)] }),
    pc.readContract({ address: HOOK(), abi: lpAbi, functionName: "feeBpsNow", args: [token] }).catch(() => [LP_FEE_BPS, LP_FEE_BPS] as const),
  ]);
  if (/^0x0{40}$/.test(c[0])) return null;
  return {
    token, name, symbol, uri, supply, sqrtPrice: slot[0], creator: c[0], startTick: Number(c[1]), launchedAt: Number(c[2]), closed: c[3],
    launchL: c[4], buyerL: c[5], feeTotal: Number(fee[0]), feeBase: Number(fee[1]),
  };
}

/**
 * The native coin a token's pool holds. The launch liquidity lies from the lowest price up to the launch price and
 * holds native coin only for the part of that range the price has passed; the buyers' positions lie over every price.
 */
function reserveOf(r: Read, s: number): bigint {
  const top = sqrtAt(r.startTick);
  let have = 0;
  if (s < top) have += nativeBetween(s, top, Number(r.launchL));
  have += nativeBetween(s, sqrtAt(MAX_TICK), Number(r.buyerL));
  return BigInt(Math.max(0, Math.floor(have)));
}

const tokenOfPool = new Map<string, Address>();
export const lpTokenOf = (poolId: string) => tokenOfPool.get(poolId.toLowerCase());

function toCoin(r: Read, usd: number): Coin {
  const poolId = lpPoolId(r.token);
  tokenOfPool.set(poolId.toLowerCase(), r.token);
  const s = sqrtOf(r.sqrtPrice), price = priceAt(s), whole = Number(r.supply) / 1e18;
  const market: Market = {
    quote: A.weth, quoteSymbol: NATIVE, quoteDecimals: 18, poolId, coinIs0: false,
    sqrtPriceX96: r.sqrtPrice, tick: Math.round(Math.log(s * s) / Math.log(1.0001)), quoteUsd: usd, fdvUsd: price * whole * usd, price, priceUsd: price * usd,
    quoteReserve: reserveOf(r, s), launchLiquidity: r.launchL,
    // the pages add the 1% base to this: together they are the 3% a trade pays
    hookTaxBps: LP_FEE_BPS - 100, dynMaxBps: 0, snipeBpsNow: Math.max(0, r.feeTotal - r.feeBase),
    creatorFees: 0n, creatorFeesTotal: 0n, platformFees: 0n,
    burnedCoins: 10n ** 27n > r.supply ? 10n ** 27n - r.supply : 0n, burnSpent: 0n, deepened: 0n, pendingBurn: 0n, pendingDeepen: 0n,
  };
  return {
    address: r.token, name: r.name, symbol: r.symbol, metadataURI: r.uri, creator: r.creator, createdAt: r.launchedAt,
    modules: 0, totalSupply: r.supply, poolOnly: false, markets: [market], main: market, fdvUsd: market.fdvUsd, priceUsd: market.priceUsd,
  };
}

async function allTokens(): Promise<Address[]> {
  const n = Number(await pc.readContract({ address: HOOK(), abi: lpAbi, functionName: "coinCount" }));
  return Promise.all(Array.from({ length: n }, (_, i) => pc.readContract({ address: HOOK(), abi: lpAbi, functionName: "allCoins", args: [BigInt(i)] })));
}

/** A page of coins, newest first. */
export async function lpCoins(offset: number, limit: number): Promise<{ coins: Coin[]; total: number }> {
  const all = (await allTokens()).reverse();
  const hidden = new Set((dep.hidden ?? []).map((a) => a.toLowerCase()));
  const shown = all.filter((a) => !hidden.has(a.toLowerCase()));
  return { coins: await lpCoinsOf(shown.slice(offset, offset + limit)), total: shown.length };
}

export async function lpCoinsOf(list: Address[]): Promise<Coin[]> {
  if (list.length === 0) return [];
  const [usd, reads] = await Promise.all([nativeUsd(), Promise.all(list.map(read))]);
  return reads.filter((r): r is Read => r !== null).map((r) => toCoin(r, usd));
}

export async function lpDetail(address: Address): Promise<CoinDetail> {
  const [usd, r] = await Promise.all([nativeUsd(), read(address)]);
  if (!r) throw new Error("No token here has that address.");
  return {
    coin: toCoin(r, usd),
    // the opening 20 seconds: the fee starts at 99% and falls to the plain 3%
    cfg: { launchedAt: r.launchedAt, hookTaxBps: LP_FEE_BPS - 100, dynMaxBps: 0, dynSigmaBps: 0, snipeBps: 9_900 - LP_FEE_BPS, snipeWindow: 20, maxTxBps: 0, launchTick: -r.startTick, maxTxLiftTicks: 0 },
    maxTxLifted: false,
    startMcapUsd: priceAt(sqrtAt(r.startTick)) * 1e9 * usd,
    sinks: [], plugins: [],
    floor: { cash: 0n, lent: 0n, priceX18: 0n, loans: false },
    airdrop: { mode: 0, epoch: 0, shares: 0n, unlockedBps: 0 },
    vest: { mode: 0, start: 0, duration: 0, deposited: 0n, claimed: 0n, claimable: 0n, unlockedBps: 0 },
  };
}

export async function lpAccount(coin: Address, user: Address): Promise<Account> {
  const [nativeBalance, coinBalance, allowance, c] = await Promise.all([
    pc.getBalance({ address: user }),
    pc.readContract({ address: coin, abi: coinAbi, functionName: "balanceOf", args: [user] }),
    pc.readContract({ address: coin, abi: coinAbi, functionName: "allowance", args: [user, HOOK()] }),
    pc.readContract({ address: HOOK(), abi: lpAbi, functionName: "coins", args: [coin] }),
  ]);
  return {
    nativeBalance, coinBalance, coinAllowanceRouter: allowance, coinAllowanceFloor: 0n, holderShares: 0n,
    quoteBalances: [nativeBalance], quoteAllowancesRouter: [2n ** 256n - 1n], holderRewards: [0n],
    isCreator: c[0].toLowerCase() === user.toLowerCase(),
  };
}

/** Every coin a wallet holds as tokens, with its balance. What it holds as positions is read apart ({@link lpPositions}). */
export async function lpHoldings(user: Address): Promise<{ address: Address; balance: bigint }[]> {
  const all = await allTokens();
  const bals = await Promise.all(all.map((t) => pc.readContract({ address: t, abi: coinAbi, functionName: "balanceOf", args: [user] }).catch(() => 0n)));
  return all.map((address, i) => ({ address, balance: bals[i] })).filter((x) => x.balance > 0n);
}

export async function lpCreated(user: Address): Promise<Address[]> {
  const all = await allTokens();
  const states = await Promise.all(all.map((t) => pc.readContract({ address: HOOK(), abi: lpAbi, functionName: "coins", args: [t] })));
  return all.filter((_, i) => states[i][0].toLowerCase() === user.toLowerCase());
}

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);

// A buy is priced by the liquidity it gets, and the page reads an amount of tokens: the last buy that was priced is
// kept, so the least liquidity to accept can be worked out from the least tokens the page asks for.
let lastBuy: { coin: string; value: bigint; liquidity: bigint; out: bigint } | null = null;

/**
 * What a trade would return right now, run on the live pool and undone. A buy answers with the tokens that go into
 * the buyer's position (about half of what is paid buys them; the rest of it sits beside them in the pool).
 * A sell can be run only once the wallet has approved the contract; before that it is worked out from the price and the fee.
 */
export async function lpQuote(coin: Coin, isBuy: boolean, amountIn: bigint, account?: Address, allowance = 0n): Promise<{ out: bigint; exact: boolean }> {
  if (isBuy) {
    const who = account ?? A.poolManager;
    const { result } = await pc.simulateContract({ address: HOOK(), abi: lpAbi, functionName: "buy", args: [coin.address, who, 0n, deadline()], value: amountIn, account: who });
    const liquidity = result[1];
    // a position over every price holds liquidity times the square-root price in tokens
    const out = BigInt(Math.floor(Number(liquidity) * sqrtOf(coin.main.sqrtPriceX96)));
    lastBuy = { coin: coin.address.toLowerCase(), value: amountIn, liquidity, out };
    return { out, exact: true };
  }
  if (account && allowance >= amountIn) {
    const { result } = await pc.simulateContract({ address: HOOK(), abi: lpAbi, functionName: "sell", args: [coin.address, amountIn, 0n, account, deadline()], account });
    return { out: result, exact: true };
  }
  const est = (Number(amountIn) / 1e18) * coin.main.price * (1 - LP_FEE_BPS / 10_000);
  return { out: BigInt(Math.floor(est * 1e18)), exact: false };
}

export function lpBuy(coin: Address, value: bigint, minOut: bigint, to: Address) {
  const q = lastBuy && lastBuy.coin === coin.toLowerCase() && lastBuy.value === value && lastBuy.out > 0n ? lastBuy : null;
  const minLiquidity = q ? (q.liquidity * minOut) / q.out : 0n;
  return { address: HOOK(), abi: lpAbi, functionName: "buy", args: [coin, to, minLiquidity, deadline()], value } as const;
}
export const lpSell = (coin: Address, amount: bigint, minOut: bigint, to: Address) =>
  ({ address: HOOK(), abi: lpAbi, functionName: "sell", args: [coin, amount, minOut, to, deadline()] }) as const;

/** One liquidity position: what it holds now and the trade fees it has earned and not yet claimed. */
export type LpPosition = { id: bigint; coin: Address; liquidity: bigint; native: bigint; coins: bigint; reward: bigint };

/** A wallet's positions, newest first; with `coin`, only that token's. */
export async function lpPositions(user: Address, coin?: Address): Promise<LpPosition[]> {
  if (!dep.positions) return [];
  const ids = await pc.readContract({ address: dep.positions, abi: positionsAbi, functionName: "idsOf", args: [user] });
  const values = await Promise.all(ids.map((id) => pc.readContract({ address: HOOK(), abi: lpAbi, functionName: "positionValue", args: [id] })));
  return ids.map((id, i) => ({ id, coin: values[i][0], liquidity: values[i][1], native: values[i][2], coins: values[i][3], reward: values[i][4] }))
    .filter((p) => p.liquidity > 0n && (!coin || p.coin.toLowerCase() === coin.toLowerCase()))
    .reverse();
}

export const lpClaim = (id: bigint) => ({ address: HOOK(), abi: lpAbi, functionName: "claim", args: [id] }) as const;
/**
 * Close a position. `toNative`: its tokens are sold in the same transaction and everything comes back as the native
 * coin; otherwise the native coin and the tokens come back as they are. The least to accept is what the position
 * holds now, less `slipBps`.
 */
export function lpExit(p: LpPosition, toNative: boolean, slipBps: number) {
  const least = (v: bigint) => (v * BigInt(10_000 - slipBps)) / 10_000n;
  return { address: HOOK(), abi: lpAbi, functionName: "exit", args: [p.id, toNative, least(p.native), toNative ? 0n : least(p.coins), deadline()] } as const;
}
export const lpLaunch = (name: string, symbol: string, uri: string, value: bigint) =>
  ({ address: HOOK(), abi: lpAbi, functionName: "launch", args: [name, symbol, uri, 0n], value }) as const;
