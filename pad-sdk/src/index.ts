import {
  createPublicClient, createWalletClient, decodeEventLog, defineChain, encodeAbiParameters, encodeFunctionData, http, parseUnits,
  type Abi, type Account, type Address, type Chain, type Hex, type PublicClient, type Transport, type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  agentPassAbi as agentPassAbiRaw, erc20Abi as erc20AbiRaw, factoryAbi as factoryAbiRaw, lensAbi as lensAbiRaw,
  nftStrategyAbi as nftStrategyAbiRaw, routerAbi as routerAbiRaw,
} from "../../pad-web/src/abi";
import { buildParams, check, defaultForm, facts, modulesOfParams, type LaunchCtx, type LaunchForm, type LaunchParams, type Problem, type QuoteInfo } from "../../pad-web/src/lib/launch";
import { M, MODULES, modulesOf, type ModuleInfo } from "../../pad-web/src/lib/modules";
import { encodeMeta, type CoinMeta } from "../../pad-web/src/lib/meta";
import { errorText } from "../../pad-web/src/lib/errors";
import inkDeployment from "../../pad-web/src/deployments/ink.json";

// The ABIs are used as plain `Abi`: the SDK types its own results below.
const factoryAbi = factoryAbiRaw as unknown as Abi, lensAbi = lensAbiRaw as unknown as Abi, routerAbi = routerAbiRaw as unknown as Abi;
const erc20Abi = erc20AbiRaw as unknown as Abi, agentPassAbi = agentPassAbiRaw as unknown as Abi;
const nftStrategyAbi = nftStrategyAbiRaw as unknown as Abi;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One hop of an ETH route: a Uniswap v4 pool. */
export type Hop = { currency0: string; currency1: string; fee: number; tickSpacing: number; hooks: string };

/** The addresses of one deployment. `ink` is the launchpad on Ink; a local test chain has its own file. */
export type Deployment = {
  chainId: number; chainName: string; rpcUrl: string; explorerUrl: string; startBlock: number;
  admin: string; cronWallet: string; officialCoin: string;
  contracts: Record<"hook" | "bank" | "factory" | "router" | "furnace" | "floorVault" | "holderVault" | "buybackVault" | "evolve" | "dao" | "agentPass" | "poolManager" | "weth" | "lens", string>;
  plugins: Record<string, string>;
  /** ETH routes to pair assets that are not ETH, by the asset's address. */
  routes?: Record<string, Hop[]>;
};

/** One pair a coin trades on, with its live pool state. */
export type Market = {
  pair: Address; pairSymbol: string; pairDecimals: number; poolId: Hex;
  /** Pair asset per coin. */
  price: number; priceUsd: number; marketCapUsd: number;
  /** USD per whole unit of the pair asset. */
  pairUsd: number;
  hookTaxBps: number;
  /** The opening tax a buy pays right now, in basis points. Zero outside the opening window. */
  snipeBpsNow: number;
  pairReserve: bigint; burnedCoins: bigint;
};

export type Coin = {
  address: Address; name: string; symbol: string; creator: Address; createdAt: number;
  description?: string; image?: string; website?: string; x?: string; telegram?: string;
  /** The hooks this coin runs, as keys from `hooks()`. */
  hooks: string[];
  totalSupply: bigint; poolOnly: boolean;
  markets: Market[];
  priceUsd: number; marketCapUsd: number;
};

export type CoinDetail = Coin & {
  launchedAt: number;
  /** The largest trade allowed, in basis points of the supply. Zero means no cap. */
  maxTxBps: number;
  /** Where the hook pot goes: kind names from `SINKS`, in basis points of the pot. */
  pot: { kind: string; bps: number }[];
};

export type Terms = {
  /** Assets a coin can be paired with. ETH is the wrapped-ETH address. */
  pairs: { address: Address; symbol: string; decimals: number; usd: number; isEth: boolean; hasEthRoute: boolean }[];
  launchFee: bigint; paused: boolean;
  /** The market cap every coin opens at, in USD. */
  startMarketCapUsd: number;
};

/** An amount: wei as a bigint, or a decimal string in whole units ("0.01"). */
export type Amount = bigint | string;

export type TradeInput = {
  coin: Address;
  /** What you put in: ETH or the pair asset for a buy, coins for a sell. */
  amount: Amount;
  /** Which of the coin's pairs to trade on: an address or a symbol. Defaults to its main pair. */
  pair?: string;
  /** Pay (buy) or be paid (sell) in ETH or in the pair asset itself. Defaults to ETH when the pair has a route to it. */
  settle?: "eth" | "pair";
  /** How far the price may move against you before the trade reverts. Default 100 (1%). */
  slippageBps?: number;
  /** Who receives. Defaults to the sender. */
  to?: Address;
};

export type Quote = {
  side: "buy" | "sell"; amountIn: bigint;
  /** What the trade returns at the current price, after fees. */
  amountOut: bigint;
  /** The least the trade may return with the slippage given. */
  minOut: bigint;
  inSymbol: string; outSymbol: string; inDecimals: number; outDecimals: number;
  pair: Address; settle: "eth" | "pair";
};

/** A transaction that has not been signed: send these in order. */
export type Step = { label: string; to: Address; data: Hex; value: bigint };

export type LaunchInput = Partial<LaunchForm> & { name: string; symbol: string };
export type LaunchCheck = {
  /** Reasons the launch would fail. Empty means it can be sent. */
  problems: Problem[];
  /** The hooks the coin would run. */
  hooks: string[];
  /** ETH sent with the launch: the launch fee plus a dev buy paid in ETH. */
  value: bigint;
  params: LaunchParams;
};

export type OriginkOptions = {
  /** Defaults to the launchpad on Ink. */
  deployment?: Deployment;
  /** Overrides the deployment's RPC URL. */
  rpcUrl?: string;
  transport?: Transport;
  /** A wallet for sending transactions: a viem Account or a private key. Without it the SDK only reads and prepares. */
  account?: Account | Hex;
};

export const SINKS = ["burn", "deepen", "floor", "airdrop", "creator", "plugin"] as const;
/** The launchpad on Ink. Its addresses are zero until the contracts are deployed. */
export const ink = inkDeployment as unknown as Deployment;
export { M, MODULES, defaultForm, encodeMeta };
export type { CoinMeta, LaunchForm, LaunchParams, ModuleInfo, Problem };

const ZERO = "0x0000000000000000000000000000000000000000";
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const Q96 = 2 ** 96;

/** Raised for what the caller can fix: a missing wallet, a coin that does not exist, a launch that would fail. */
export class OriginkError extends Error {
  constructor(message: string, readonly problems: Problem[] = []) { super(message); this.name = "OriginkError"; }
}

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

export interface Origink {
  deployment: Deployment;
  chain: Chain;
  /** False while the deployment has no contract addresses. Everything that touches the chain then throws. */
  live: boolean;
  publicClient: PublicClient;
  walletClient?: WalletClient;
  /** The wallet's address, when the client was given one. */
  address?: Address;
  /** The hooks a coin can be launched with. */
  hooks(): ModuleInfo[];
  /** What the factory allows right now: pair assets, the launch fee, whether launches are open. */
  terms(): Promise<Terms>;
  /** A page of coins, newest first. */
  coins(page?: { offset?: number; limit?: number }): Promise<{ coins: Coin[]; total: number }>;
  /** One coin with its settings. */
  coin(address: Address): Promise<CoinDetail>;
  /** Every coin a wallet holds. Defaults to the client's own wallet. */
  holdings(user?: Address): Promise<{ coin: Address; balance: bigint }[]>;
  /** What a trade would return right now. Sends nothing. */
  quote(side: "buy" | "sell", trade: TradeInput): Promise<Quote>;
  /** Buys a coin. Needs a wallet. */
  buy(trade: TradeInput): Promise<{ hash: Hex; quote: Quote }>;
  /** Sells a coin, approving the router first when it has to. Needs a wallet. */
  sell(trade: TradeInput): Promise<{ hash: Hex; quote: Quote }>;
  /** Checks a launch against the contracts' rules without sending it. */
  checkLaunch(input: LaunchInput, creator?: Address): Promise<LaunchCheck>;
  /** Launches a coin and returns its address. Needs a wallet. */
  launch(input: LaunchInput): Promise<{ hash: Hex; coin: Address; hooks: string[] }>;
  /** Unsigned transactions, for a wallet that signs elsewhere. Send the steps in order. */
  prepare: {
    buy(trade: TradeInput, from: Address): Promise<{ quote: Quote; steps: Step[] }>;
    sell(trade: TradeInput, from: Address): Promise<{ quote: Quote; steps: Step[] }>;
    launch(input: LaunchInput, creator: Address): Promise<{ steps: Step[]; check: LaunchCheck }>;
  };
  /** Signs and sends steps in order, waiting for each to confirm. Returns the hash of the last one. */
  send(steps: Step[]): Promise<Hex>;
}

export function createOrigink(options: OriginkOptions = {}): Origink {
  const dep = options.deployment ?? ink;
  const A = dep.contracts as Record<keyof Deployment["contracts"], Address>;
  const live = !same(A.factory, ZERO) && !same(A.lens, ZERO);
  const rpcUrl = options.rpcUrl ?? dep.rpcUrl;
  const chain: Chain = defineChain({
    id: dep.chainId, name: dep.chainName, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    blockExplorers: dep.explorerUrl ? { default: { name: "Explorer", url: dep.explorerUrl } } : undefined,
  });
  const transport = options.transport ?? http(rpcUrl);
  const pc = createPublicClient({ chain, transport }) as PublicClient;
  const account: Account | undefined = typeof options.account === "string" ? privateKeyToAccount(options.account) : options.account;
  const wc: WalletClient | undefined = account ? createWalletClient({ chain, transport, account }) : undefined;

  const needLive = () => { if (!live) throw new OriginkError(`Origink is not deployed on ${dep.chainName} yet: this deployment has no contract addresses.`); };
  const needWallet = (): Account => { if (!account || !wc) throw new OriginkError("This needs a wallet. Pass `account` to createOrigink, or use the prepare functions and sign elsewhere."); return account; };
  const read = (address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) => pc.readContract({ address, abi, functionName, args }) as Promise<any>;

  const routes: Record<string, Hop[]> = Object.fromEntries(Object.entries(dep.routes ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  /** A route as the router takes it: (bytes v3Path, address[] unused, PoolKey[] hops). */
  const routeTo = (asset: string): Hex | null => {
    const hops = routes[asset.toLowerCase()];
    if (!hops || hops.length === 0) return null;
    return encodeAbiParameters(
      [{ type: "bytes" }, { type: "address[]" }, { type: "tuple[]", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] }],
      ["0x", [], hops as any],
    );
  };

  // ---- reading ----

  const toMarket = (m: any): Market => {
    const pairDecimals = Number(m.quoteDecimals), pairUsd = Number(m.quoteUsd8) / 1e8;
    const r = Number(m.sqrtPriceX96) / Q96, raw = r * r;
    const price = (m.coinIs0 ? raw : raw === 0 ? 0 : 1 / raw) * 10 ** (18 - pairDecimals);
    return {
      pair: m.quote, pairSymbol: same(m.quote, A.weth) ? "ETH" : m.quoteSymbol, pairDecimals, poolId: m.poolId, price, priceUsd: price * pairUsd,
      marketCapUsd: Number(m.fdvUsd8) / 1e8, pairUsd, hookTaxBps: Number(m.hookTaxBps), snipeBpsNow: Number(m.snipeBpsNow),
      pairReserve: m.quoteReserve, burnedCoins: m.burnedCoins,
    };
  };
  const metaOf = (uri: string): CoinMeta => {
    try { if (uri.startsWith("data:application/json")) { const body = uri.slice(uri.indexOf(",") + 1); return JSON.parse(uri.includes(";base64,") ? atob(body) : decodeURIComponent(body)); } } catch { /* not ours to fix */ }
    return {};
  };
  const toCoin = (v: any): Coin => {
    const markets: Market[] = v.markets.map(toMarket), main = markets[0], meta = metaOf(v.metadataURI);
    return {
      address: v.coin, name: v.name, symbol: v.symbol, creator: v.creator, createdAt: Number(v.createdAt),
      description: meta.description, image: meta.image, website: meta.website, x: meta.x, telegram: meta.telegram,
      hooks: modulesOf(Number(v.modules)).map((m) => m.key), totalSupply: v.totalSupply, poolOnly: v.poolOnly, markets,
      priceUsd: main?.priceUsd ?? 0, marketCapUsd: main?.marketCapUsd ?? 0,
    };
  };

  /** The hooks a coin can be launched with. */
  const hooks = (): ModuleInfo[] => MODULES;

  /** A page of coins, newest first. */
  async function coins(page: { offset?: number; limit?: number } = {}): Promise<{ coins: Coin[]; total: number }> {
    needLive();
    const [list, total] = await read(A.lens, lensAbi, "coins", [BigInt(page.offset ?? 0), BigInt(page.limit ?? 50)]);
    return { coins: list.map(toCoin), total: Number(total) };
  }

  /** One coin with its settings. */
  async function coin(address: Address): Promise<CoinDetail> {
    needLive();
    let d: any;
    try { d = await read(A.lens, lensAbi, "detail", [address]); } catch { throw new OriginkError(`${address} is not a coin launched here.`); }
    return {
      ...toCoin(d.view_), launchedAt: Number(d.cfg.launchedAt), maxTxBps: Number(d.cfg.maxTxBps),
      pot: d.sinks.map((s: any) => ({ kind: SINKS[Number(s.kind)] ?? "plugin", bps: Number(s.bps) })),
    };
  }

  /** What the factory allows right now. */
  async function terms(): Promise<Terms> {
    needLive();
    const [count, launchFee, paused, start] = await Promise.all([
      read(A.factory, factoryAbi, "quoteCount"), read(A.factory, factoryAbi, "LAUNCH_FEE"), read(A.factory, factoryAbi, "launchesPaused"), read(A.factory, factoryAbi, "INITIAL_MARKET_CAP_USD_8"),
    ]);
    const addrs: Address[] = await Promise.all(Array.from({ length: Number(count) }, (_, i) => read(A.factory, factoryAbi, "quoteList", [BigInt(i)])));
    const all = await Promise.all(addrs.map(async (address) => {
      const [asset, usd8, symbol, decimals] = await Promise.all([
        read(A.factory, factoryAbi, "quoteAssets", [address]), read(A.factory, factoryAbi, "quoteUsd8", [address]),
        read(address, erc20Abi, "symbol").catch(() => "?"), read(address, erc20Abi, "decimals").catch(() => 18),
      ]);
      const isEth = same(address, A.weth);
      // approved, and priced: an asset with no price cannot open a pool
      return asset[0] && usd8 > 0n ? { address, symbol: isEth ? "ETH" : String(symbol), decimals: Number(decimals), usd: Number(usd8) / 1e8, isEth, hasEthRoute: isEth || routeTo(address) !== null, usd8: usd8 as bigint } : null;
    }));
    const pairs = all.filter((p): p is NonNullable<typeof p> => p !== null);
    return { pairs: pairs.map(({ usd8: _u, ...p }) => p), launchFee, paused, startMarketCapUsd: Number(start) / 1e8 };
  }

  /** Every coin a wallet holds. */
  async function holdings(user?: Address): Promise<{ coin: Address; balance: bigint }[]> {
    needLive();
    const who = user ?? needWallet().address;
    const out: { coin: Address; balance: bigint }[] = [];
    for (let offset = 0; ; offset += 500) {
      const [tokens, amounts] = await read(A.lens, lensAbi, "balances", [who, BigInt(offset), 500n]);
      tokens.forEach((t: Address, i: number) => { if (amounts[i] > 0n) out.push({ coin: t, balance: amounts[i] }); });
      if (tokens.length < 500) break;
    }
    return out;
  }

  // ---- trading ----

  async function resolve(side: "buy" | "sell", t: TradeInput) {
    const c = await coin(t.coin);
    const market = t.pair ? c.markets.find((m) => same(m.pair, t.pair) || m.pairSymbol.toLowerCase() === t.pair!.toLowerCase()) : c.markets[0];
    if (!market) throw new OriginkError(`${c.symbol} has no ${t.pair} pair. It trades on: ${c.markets.map((m) => m.pairSymbol).join(", ")}.`);
    const isEth = same(market.pair, A.weth), route = isEth ? null : routeTo(market.pair);
    const settle = t.settle ?? (isEth || route ? "eth" : "pair");
    if (settle === "eth" && !isEth && !route) throw new OriginkError(`${market.pairSymbol} has no ETH route on this deployment. Use settle: "pair".`);
    const ethSide = settle === "eth" || isEth;
    const inDecimals = side === "sell" ? 18 : ethSide ? 18 : market.pairDecimals;
    const amountIn = typeof t.amount === "bigint" ? t.amount : parseUnits(t.amount.trim(), inDecimals);
    if (amountIn <= 0n) throw new OriginkError("The amount must be more than zero.");
    const slippageBps = t.slippageBps ?? 100;
    if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 5_000) throw new OriginkError("slippageBps must be a whole number from 0 to 5000.");
    const moneySymbol = ethSide ? "ETH" : market.pairSymbol, moneyDecimals = ethSide ? 18 : market.pairDecimals;
    return { c, market, isEth, route, routed: !isEth && settle === "eth", settle: (isEth ? "eth" : settle) as "eth" | "pair", amountIn, slippageBps, moneySymbol, moneyDecimals };
  }

  async function quoteOf(side: "buy" | "sell", t: TradeInput, from?: Address): Promise<Quote & { r: Awaited<ReturnType<typeof resolve>> }> {
    const r = await resolve(side, t);
    let amountOut: bigint;
    if (r.routed) {
      // the router runs the whole path and undoes it
      const { result } = await pc.simulateContract({ address: A.router, abi: routerAbi, functionName: "previewVia", args: [r.c.address, r.market.pair, r.route!, side === "buy", r.amountIn], account: from });
      amountOut = result as bigint;
    } else {
      const { result } = await pc.simulateContract({ address: A.lens, abi: lensAbi, functionName: "quote", args: [r.c.address, r.market.pair, side === "buy", -r.amountIn], account: from });
      const [pairAmount, coinAmount] = result as [bigint, bigint];
      amountOut = side === "buy" ? coinAmount : pairAmount;
    }
    return {
      side, amountIn: r.amountIn, amountOut, minOut: (amountOut * BigInt(10_000 - r.slippageBps)) / 10_000n,
      inSymbol: side === "buy" ? r.moneySymbol : r.c.symbol, outSymbol: side === "buy" ? r.c.symbol : r.moneySymbol,
      inDecimals: side === "buy" ? r.moneyDecimals : 18, outDecimals: side === "buy" ? 18 : r.moneyDecimals,
      pair: r.market.pair, settle: r.settle, r,
    };
  }

  /** What a trade would return right now. Sends nothing. */
  async function quote(side: "buy" | "sell", t: TradeInput): Promise<Quote> {
    const { r: _r, ...q } = await quoteOf(side, t, account?.address);
    return q;
  }

  const call = (to: Address, abi: Abi, functionName: string, args: readonly unknown[], label: string, value = 0n): Step => ({ label, to, data: encodeFunctionData({ abi, functionName, args }), value });
  async function approval(token: Address, owner: Address, spender: Address, amount: bigint, symbol: string): Promise<Step[]> {
    const allowance: bigint = await read(token, erc20Abi, "allowance", [owner, spender]);
    return allowance >= amount ? [] : [call(token, erc20Abi, "approve", [spender, amount], `Approve ${symbol}`)];
  }

  /** The unsigned transactions of a buy or a sell, for a wallet that signs elsewhere. */
  async function prepareTrade(side: "buy" | "sell", t: TradeInput, from: Address): Promise<{ quote: Quote; steps: Step[] }> {
    const { r, ...q } = await quoteOf(side, t, from);
    const to = t.to ?? from, coinAddr = r.c.address, pair = r.market.pair, steps: Step[] = [];
    if (side === "buy") {
      if (r.isEth) steps.push(call(A.router, routerAbi, "buy", [coinAddr, q.minOut, to], `Buy ${r.c.symbol}`, r.amountIn));
      else if (r.routed) steps.push(call(A.router, routerAbi, "buyVia", [coinAddr, pair, r.route!, q.minOut, to], `Buy ${r.c.symbol}`, r.amountIn));
      else { steps.push(...await approval(pair, from, A.router, r.amountIn, r.market.pairSymbol)); steps.push(call(A.router, routerAbi, "buyOn", [coinAddr, pair, r.amountIn, q.minOut, to], `Buy ${r.c.symbol}`)); }
    } else {
      steps.push(...await approval(coinAddr, from, A.router, r.amountIn, r.c.symbol));
      if (r.isEth) steps.push(call(A.router, routerAbi, "sell", [coinAddr, r.amountIn, q.minOut, to], `Sell ${r.c.symbol}`));
      else if (r.routed) steps.push(call(A.router, routerAbi, "sellVia", [coinAddr, pair, r.amountIn, r.route!, q.minOut, to], `Sell ${r.c.symbol}`));
      else steps.push(call(A.router, routerAbi, "sellOn", [coinAddr, pair, r.amountIn, q.minOut, to], `Sell ${r.c.symbol}`));
    }
    return { quote: q, steps };
  }

  /** Signs and sends steps in order, waiting for each to confirm. Returns the hash of the last one. */
  async function send(steps: Step[]): Promise<Hex> {
    const acct = needWallet();
    let hash: Hex = "0x";
    for (const s of steps) {
      hash = await wc!.sendTransaction({ account: acct, chain, to: s.to, data: s.data, value: s.value });
      const receipt = await pc.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new OriginkError(`${s.label} reverted (${hash}).`);
    }
    return hash;
  }

  /** Buys a coin. Returns the transaction hash and the quote it was sent with. */
  async function buy(t: TradeInput): Promise<{ hash: Hex; quote: Quote }> {
    const { quote: q, steps } = await prepareTrade("buy", t, needWallet().address);
    return { hash: await send(steps), quote: q };
  }
  /** Sells a coin. Approves the router first when it has to. */
  async function sell(t: TradeInput): Promise<{ hash: Hex; quote: Quote }> {
    const { quote: q, steps } = await prepareTrade("sell", t, needWallet().address);
    return { hash: await send(steps), quote: q };
  }

  // ---- launching ----

  const PLUGIN_BITS = [M.GATED_BUY, M.AGENT_ONLY, M.NFT_STRATEGY, M.FEE_FORWARD, M.BOSS_RAID, M.KING_OF_HILL, M.ATH_BREAKER, M.MEMORY, M.BUILDER_CODE, M.VELOCITY_FEE];

  async function launchCtx(form: LaunchForm, creator?: Address): Promise<LaunchCtx> {
    const [t, pluginAddrs] = await Promise.all([terms(), Promise.all(PLUGIN_BITS.map((bit) => read(A.factory, factoryAbi, "pluginOf", [bit])))]);
    const quotes: QuoteInfo[] = t.pairs.map((p) => ({ address: p.address, symbol: p.symbol, decimals: p.decimals, usd8: BigInt(Math.round(p.usd * 1e8)) }));
    const ctx: LaunchCtx = {
      weth: A.weth, quotes, launchFee: t.launchFee, startMcapUsd: t.startMarketCapUsd, paused: t.paused, creator,
      missingPlugins: PLUGIN_BITS.filter((_, i) => same(pluginAddrs[i], ZERO)),
    };
    if (creator) {
      const pair = (form.multi ? form.markets[0]?.quote : form.quote) || A.weth, isEth = same(pair, A.weth);
      const nft = dep.plugins.NftStrategy as Address | undefined, collection = form.nft.collection.trim();
      const [native, isAgent, pairBalance, nftListed] = await Promise.all([
        pc.getBalance({ address: creator }),
        read(A.agentPass, agentPassAbi, "isAgent", [creator]).catch(() => false),
        isEth ? undefined : read(pair as Address, erc20Abi, "balanceOf", [creator]).catch(() => undefined),
        form.nft.on && nft && /^0x[0-9a-fA-F]{40}$/.test(collection) ? read(nft, nftStrategyAbi, "collectionListed", [collection]).catch(() => false) : undefined,
      ]);
      Object.assign(ctx, { nativeBalance: native, creatorIsAgent: isAgent, pairBalance, nftListed });
    }
    return ctx;
  }

  /** Accepts a pair by symbol as well as by address. */
  async function formOf(input: LaunchInput): Promise<LaunchForm> {
    const form: LaunchForm = { ...defaultForm(), ...input };
    const q = form.quote.trim();
    if (q && !/^0x[0-9a-fA-F]{40}$/.test(q)) {
      const t = await terms(), hit = t.pairs.find((p) => p.symbol.toLowerCase() === q.toLowerCase());
      if (!hit) throw new OriginkError(`${q} is not a pair asset here. Choose from: ${t.pairs.map((p) => p.symbol).join(", ")}.`);
      form.quote = hit.isEth ? "" : hit.address;
    }
    return form;
  }

  /** Checks a launch against the contracts' rules without sending it. */
  async function checkLaunch(input: LaunchInput, creator?: Address): Promise<LaunchCheck> {
    needLive();
    const form = await formOf(input), ctx = await launchCtx(form, creator ?? account?.address);
    const { params, value } = buildParams(form, ctx);
    return { problems: check(form, ctx), hooks: modulesOf(modulesOfParams(params)).map((m) => m.key), value, params };
  }

  /** The unsigned transactions of a launch. Throws with the list of problems when the launch would fail. */
  async function prepareLaunch(input: LaunchInput, creator: Address): Promise<{ steps: Step[]; check: LaunchCheck }> {
    const c = await checkLaunch(input, creator);
    if (c.problems.length > 0) throw new OriginkError(`This launch would fail: ${[...new Set(c.problems.map((p) => p.text))].join(" ")}`, c.problems);
    const steps: Step[] = [], p = c.params, form = await formOf(input);
    // a dev buy on a pair that is not ETH is paid in that asset, which the factory pulls
    if (p.devBuy > 0n && !same(p.quote, A.weth)) steps.push(...await approval(p.quote, creator, A.factory, p.devBuy, facts(form, await launchCtx(form)).symbol));
    steps.push(call(A.factory, factoryAbi, "launch", [p], `Launch ${p.symbol}`, c.value));
    return { steps, check: c };
  }

  /** Launches a coin and returns its address. */
  async function launch(input: LaunchInput): Promise<{ hash: Hex; coin: Address; hooks: string[] }> {
    const acct = needWallet();
    const { steps, check: c } = await prepareLaunch(input, acct.address);
    const hash = await send(steps);
    const receipt = await pc.getTransactionReceipt({ hash });
    for (const log of receipt.logs) {
      if (!same(log.address, A.factory)) continue;
      try { const ev = decodeEventLog({ abi: factoryAbi, data: log.data, topics: log.topics }) as any; if (ev.eventName === "Launched") return { hash, coin: ev.args.token, hooks: c.hooks }; } catch { /* another event */ }
    }
    throw new OriginkError(`The launch confirmed (${hash}) but its Launched event was not found.`);
  }

  // whatever the chain or the wallet throws comes out as one readable line
  const plain = <A extends unknown[], R>(fn: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    try { return await fn(...args); } catch (err) { throw err instanceof OriginkError ? err : new OriginkError(errorText(err)); }
  };

  return {
    deployment: dep, chain, live, publicClient: pc, walletClient: wc, address: account?.address,
    hooks, terms: plain(terms), coins: plain(coins), coin: plain(coin), holdings: plain(holdings),
    quote: plain(quote), buy: plain(buy), sell: plain(sell), checkLaunch: plain(checkLaunch), launch: plain(launch),
    prepare: {
      buy: plain((t: TradeInput, from: Address) => prepareTrade("buy", t, from)),
      sell: plain((t: TradeInput, from: Address) => prepareTrade("sell", t, from)),
      launch: plain(prepareLaunch),
    },
    send: plain(send),
  };
}
