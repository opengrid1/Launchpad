import { ethers, network } from "hardhat";
import { BASE_PAIRS } from "./base-pairs";

// The deployment of the pad launchpad, shared by scripts/deploy-pad.ts and the
// Ink fork test, so the test rehearses exactly what the script sends.

export const INK = {
  chainId: 57073,
  poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
  weth: "0x4200000000000000000000000000000000000006",
  ethUsdFeed: "0x963d5d3aD2Dfd3fe759d376fF62A0963176DBdF5",
  admin: "0x5dddea56774f01fc9d207bbd7b7633596a2f4a0b",
  keeper: "0x00a683a7ffae5c3fac1914750cb3d5326f392d26",
};

/**
 * Pair assets on Ink that a coin can launch against, each checked on chain
 * (symbol, decimals). `feed` is its Chainlink USD feed on Ink where one exists;
 * `usd` is the price kept on file, used when there is no feed or it is stale.
 * The admin lists each one with PadFactory.setQuoteAsset(address, true, usd8, feed).
 */
export const INK_PAIRS: { symbol: string; address: string; decimals: number; feed: string; usd: number; kind: "stable" | "crypto" | "stock" }[] = [
  { symbol: "USDT0", address: "0x0200C29006150606B650577BBE7B6248F58470c1", decimals: 6, feed: "0x5aF168556BaA3Bd5c232261F7D7C662a2Ed0Db85", usd: 1, kind: "stable" },
  { symbol: "USDG", address: "0xe343167631d89B6Ffc58B88d6b7fB0228795491D", decimals: 6, feed: "0xdb3B1fa77CF2c9597f9d4871Bed1Df03D096fdf3", usd: 1, kind: "stable" },
  { symbol: "kBTC", address: "0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98", decimals: 8, feed: "0x671A7714C8366F7E8732A230bfEFB69B2ab6f016", usd: 48000, kind: "crypto" },
  { symbol: "kHYPE", address: "0xAd09Cd20e513E4d8cB78036F77Ab9AfdE8555929", decimals: 18, feed: "0x2185F386Dfe04BB0EfCCC3FDF55854E835dBD4F8", usd: 69, kind: "crypto" },
  { symbol: "wSPYx", address: "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540", decimals: 18, feed: "0x713e7F6f38779DC38a64B26862f2CfF1C10cADbf", usd: 743, kind: "stock" },
  { symbol: "wNVDAx", address: "0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5", decimals: 18, feed: "0x2328B6602e93d07f69099a8b120846409B9D3047", usd: 139, kind: "stock" },
  { symbol: "wQQQx", address: "0x4C1AE29c159838fC1b224636E28E086EB69101f7", decimals: 18, feed: "0x36E2BeFa7Ec599Bd30536c5F0f699818FDFE1Dd7", usd: 682, kind: "stock" },
  // no USD feed on Ink for these: the price on file is all there is, and the admin has to keep it current
  { symbol: "wSPCXx", address: "0x8e2eeD8b8B5E13Ea7BF38e50d7821d2C57309072", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wPLTRx", address: "0x4A2df09536F62341C9f946427D16414C04e21342", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wAAPLx", address: "0x943BF64D566c32A2Bcd41AC92FB63C111cC9De8f", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wMSTRx", address: "0x30987adF0B11dc698438a99BA04ec3a1AB2c7EaB", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wNFLXx", address: "0x7d87fD6A379714194a797c0bBB8B40c30D250856", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wTSLAx", address: "0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wANTx", address: "0xabec6AeAb037b77c09a2a99264F9C81a35B02649", decimals: 18, feed: "", usd: 0, kind: "stock" },
];

/**
 * The stock venue on Ink keeps its markets in Uniswap v4 pools that share one
 * hook, a dynamic fee and a tick spacing of 1. A coin paired with a stock or a
 * dollar can be traded with ETH by swapping through those pools: WETH to USDC
 * to USDG, then for most stocks through the S&P 500 token to the stock.
 */
export const INK_VENUE = { hooks: "0xe449e013004db4a5681e9622ca10c5ba0ea610cc", fee: 0x800000, tickSpacing: 1 };
const USDC = "0x2D270e6886d130D724215A266106e6832161EAEd";
const USDG = "0xe343167631d89B6Ffc58B88d6b7fB0228795491D";
const SPY = "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540";

export type RouteHop = { currency0: string; currency1: string; fee: number; tickSpacing: number; hooks: string };
const hop = (a: string, b: string): RouteHop => {
  const [currency0, currency1] = BigInt(a) < BigInt(b) ? [a, b] : [b, a];
  return { currency0, currency1, fee: INK_VENUE.fee, tickSpacing: INK_VENUE.tickSpacing, hooks: INK_VENUE.hooks };
};
const hopsThrough = (tokens: string[]) => tokens.slice(1).map((t, i) => hop(tokens[i], t));

/** Stocks the venue lists, and the token each one's deepest pool is against. */
export const INK_STOCKS: { symbol: string; ticker: string; address: string; via: "USDG" | "SPY" | "" }[] = [
  { symbol: "wSPYx", ticker: "SPY", address: SPY, via: "USDG" },
  { symbol: "wQQQx", ticker: "QQQ", address: "0x4C1AE29c159838fC1b224636E28E086EB69101f7", via: "USDG" },
  { symbol: "wMSTRx", ticker: "MSTR", address: "0x30987adF0B11dc698438a99BA04ec3a1AB2c7EaB", via: "SPY" },
  { symbol: "wSPCXx", ticker: "SPCX", address: "0x8e2eeD8b8B5E13Ea7BF38e50d7821d2C57309072", via: "SPY" },
  { symbol: "wANTx", ticker: "ANT", address: "0xabec6AeAb037b77c09a2a99264F9C81a35B02649", via: "SPY" },
  { symbol: "wNFLXx", ticker: "NFLX", address: "0x7d87fD6A379714194a797c0bBB8B40c30D250856", via: "SPY" },
  { symbol: "wPLTRx", ticker: "PLTR", address: "0x4A2df09536F62341C9f946427D16414C04e21342", via: "SPY" },
  { symbol: "wNVDAx", ticker: "NVDA", address: "0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5", via: "SPY" },
  { symbol: "wTSLAx", ticker: "TSLA", address: "0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171", via: "SPY" },
  // listed by the venue but with no pool deep enough to route through: these trade in the stock itself
  { symbol: "wAAPLx", ticker: "AAPL", address: "0x943BF64D566c32A2Bcd41AC92FB63C111cC9De8f", via: "" },
];

/** The pools from WETH to each asset that has a route, keyed by the asset's symbol. */
export const INK_ROUTES: Record<string, { asset: string; hops: RouteHop[] }> = {
  USDG: { asset: USDG, hops: hopsThrough([INK.weth, USDC, USDG]) },
  ...Object.fromEntries(INK_STOCKS.filter((k) => k.via).map((k) => [
    k.symbol,
    { asset: k.address, hops: hopsThrough(k.via === "USDG" || k.address === SPY ? [INK.weth, USDC, USDG, k.address] : [INK.weth, USDC, USDG, SPY, k.address]) },
  ])),
};

/** Base mainnet: the same Uniswap v4 design, another PoolManager and feed. Checked on chain. */
export const BASE = {
  chainId: 8453,
  poolManager: "0x498581ff718922c3f8e6a244956af099b2652b2b",
  weth: "0x4200000000000000000000000000000000000006",
  ethUsdFeed: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70",
  admin: INK.admin,
  keeper: INK.keeper,
};

/**
 * X Layer (chain 196). Gas is paid in OKB, so the wrapped coin the launchpad pairs with is WOKB, and the feed is
 * OKB/USD. Each address below was read on chain: the token's symbol and decimals, and the feed's description
 * and latest answer.
 */
export const XLAYER = {
  chainId: 196,
  poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
  weth: "0xe538905cf8410324e03A5A23C1c177a474D59b2b", // WOKB
  ethUsdFeed: "0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE", // Chainlink OKB / USD
  admin: INK.admin,
  keeper: INK.keeper,
};

/**
 * Pair assets on X Layer the deploy lists, beside OKB: the three dollars that Uniswap v4 trades most there, each
 * with its Chainlink USD feed. Tokenized stocks have feeds on X Layer too and can be listed later by the admin.
 */
export const XLAYER_PAIRS: typeof INK_PAIRS = [
  { symbol: "USD₮0", address: "0x779Ded0c9e1022225f8E0630b35a9b54bE713736", decimals: 6, feed: "0x673b428Fd1df93a6F77fA7ea1F8eeD8A4Ff36b9f", usd: 1, kind: "stable" },
  { symbol: "USDG", address: "0x4ae46a509F6b1D9056937BA4500cb143933D2dc8", decimals: 6, feed: "0x385C6bDDE06b0E438319bF4ddBfFe51C521ABf3D", usd: 1, kind: "stable" },
  { symbol: "USDC", address: "0xB6CEceAB302E2E4948951eE7843FC24E92933061", decimals: 6, feed: "0xB8a08c178D96C315FbFB5661ABD208477391BC40", usd: 1, kind: "stable" },
];

/**
 * Where a Base launch keeps its liquidity: as a standard Uniswap v4 position NFT in a third-party locker
 * (GoPlus's UniV4LiquidityLocker, source verified on Basescan), under the locker's fee plan with no flat fee.
 */
export const BASE_LP = {
  positionManager: "0x7C5f5A4bBd8fD63184577525326123B519429bDc",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  locker: "0xf5CDAdD3cB89A69Ab72da3CFD93c505c1B9Fcca1",
  feePlan: "LLP",
};

/**
 * Pair assets on Base, in ./base-pairs.ts: USDC, cbBTC, cbZEC and the Coinbase tokenized stocks that
 * either have a Chainlink feed or a pool of at least $10,000 against USDC, WETH or cbBTC. The stocks
 * and cbZEC are B20 tokens, native to Base: their addresses hold a one-byte stub, not a contract, and
 * a local fork cannot run them, so they are checked on the live chain (symbol, decimals, feed, and a
 * simulated transfer out of the Uniswap v4 PoolManager). Unlike Ink, these are listed by the deploy
 * itself (PadFactory.seedQuoteAssets), before the deployer gives up ownership.
 */
export { BASE_PAIRS };

/** The pair assets a deploy lists by itself: those with a price to list them at. */
export const seedable = (pairs: { address: string; usd: number; feed: string }[]) =>
  pairs.filter((q) => q.usd > 0 || q.feed).map((q) => ({ address: q.address, usd8: BigInt(Math.round(q.usd * 1e8)), feed: q.feed || ethers.ZeroAddress }));

/**
 * What the deploy script and the website need to know about each chain. `blockTime` is in seconds
 * and `logsRange` is how many blocks one event query may cover on `logsRpcUrl`.
 */
export const NETS: Record<number, typeof INK & {
  name: string; rpcUrl: string; logsRpcUrl: string; explorerUrl: string; blockTime: number; logsRange: number;
  pairs: typeof INK_PAIRS; routes: typeof INK_ROUTES;
  /** The coin gas is paid in, where it is not ETH. */
  native?: { name: string; symbol: string };
  /** How many calls the website sends the RPC in one batch, where it is not the usual 50; 1 sends none. */
  rpcBatch?: number;
  /** Multicall3, where the website should send its reads through it. */
  multicall?: string;
  /** The website's own address for event history (pad-web/api/logs.js), and how many blocks one of its windows covers. */
  logsApi?: string; logsWindow?: number;
  /** More ways to the chain for the website, tried in order when its first two fail. */
  fallbackRpcUrls?: string[];
}> = {
  196: {
    // X Layer's public RPCs answer event queries over 100 blocks at most
    ...XLAYER, name: "X Layer", rpcUrl: "https://rpc.xlayer.tech", logsRpcUrl: "https://xlayerrpc.okx.com",
    explorerUrl: "https://www.oklink.com/x-layer", blockTime: 1, logsRange: 100, pairs: XLAYER_PAIRS, routes: {},
    native: { name: "OKB", symbol: "OKB" },
    // and only half of a batch: the website sends no batches there, and its reads go through Multicall3
    rpcBatch: 1, multicall: "0xcA11bde05977b3631167028862bE2a173976CA11",
    // event history comes whole windows at a time from the website's own function, which the edge keeps
    logsApi: "/api/logs", logsWindow: 5000,
    // a third RPC, and the website's own address that passes a reading question on from the host (pad-web/api/rpc.js)
    fallbackRpcUrls: ["https://xlayer.drpc.org", "/api/rpc"],
  },
  57073: {
    ...INK, name: "Ink", rpcUrl: "https://rpc-gel.inkonchain.com", logsRpcUrl: "https://rpc-qnd.inkonchain.com",
    explorerUrl: "https://explorer.inkonchain.com", blockTime: 1, logsRange: 9_000, pairs: INK_PAIRS, routes: INK_ROUTES,
  },
  8453: {
    ...BASE, name: "Base", rpcUrl: "https://mainnet.base.org", logsRpcUrl: "https://base-rpc.publicnode.com",
    explorerUrl: "https://basescan.org", blockTime: 0.2, logsRange: 45_000, pairs: BASE_PAIRS, routes: {},
  },
};

/** A route as the router and the flywheel take it; null when the asset has none. */
export function routeFor(symbol: string): string | null {
  const r = INK_ROUTES[symbol];
  if (!r) return null;
  return ethers.AbiCoder.defaultAbiCoder().encode(
    ["bytes", "address[]", "tuple(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)[]"],
    ["0x", [], r.hops],
  );
}

// beforeInitialize, beforeSwap, afterSwap, and both swap return-delta flags
export const HOOK_FLAGS = (1n << 13n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;

export const BIT = {
  GATED_BUY: 1 << 5, AGENT_ONLY: 1 << 6, NFT_STRATEGY: 1 << 9, FEE_FORWARD: 1 << 12, BOSS_RAID: 1 << 17,
  KING_OF_HILL: 1 << 18, ATH_BREAKER: 1 << 19, MEMORY: 1 << 20, BUILDER_CODE: 1 << 21, VELOCITY_FEE: 1 << 24,
};

export type StackConfig = {
  poolManager: string;
  weth: string;
  wethFeed: string; // ETH/USD feed, or the zero address
  wethUsd8: bigint; // ETH price kept on file, used when the feed is missing or stale
  admin: string;
  attester: string;
  startMcapUsd8: bigint;
  launchFee: bigint;
  platformBps: number;
  swapRouter: string;
  /** Keep launch liquidity as position NFTs in a locker (Base). Left out, the factory holds it itself. */
  lp?: { positionManager: string; permit2: string; locker: string; feePlan: string };
  /** The shortest liquidity lock the admin may set, in seconds. 30 days unless a trial says otherwise. */
  minLpLock?: number;
  /** Which factory to deploy: "PadFactory" (a lock, then the admin can recover liquidity) or "PadFactoryPermanent" (no way to take liquidity out). */
  factory?: "PadFactory" | "PadFactoryPermanent";
  /** Pair assets to list during wiring, while the deployer still owns the factory. */
  pairs?: { address: string; usd8: bigint; feed: string }[];
  log?: (line: string) => void;
};

export const addr = (v: string) => ethers.getAddress(v.toLowerCase());

/** Deploys and wires every contract, then renounces the factory's ownership. */
export async function deployStack(cfg: StackConfig) {
  const [signer] = await ethers.getSigners();
  // On a live chain the transactions go out through a signer that counts its own nonces. A public RPC
  // is several nodes behind one address, and the one that answers next may not have seen the last
  // transaction yet: asked for the nonce, it gives a stale one and the send is refused.
  const live = network.name !== "hardhat" && network.name !== "localhost";
  const sender: any = live ? new ethers.NonceManager(signer) : signer;
  const log = cfg.log ?? (() => {});
  let gasUsed = 0n;
  const count = async (tx: any) => {
    const rc = await tx.wait();
    gasUsed += rc.gasUsed;
    return rc;
  };
  const d = async (name: string, ...args: any[]) => {
    const c = await (await ethers.getContractFactory(name, sender)).deploy(...args);
    await c.waitForDeployment();
    await count(c.deploymentTransaction());
    log(`${name.padEnd(16)} ${await c.getAddress()}`);
    return c as any;
  };
  const PM = addr(cfg.poolManager), WETH = addr(cfg.weth), admin = addr(cfg.admin);

  // 1. the hook, at an address whose low bits carry its permissions
  const c2 = await d("HookDeployer");
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("PadHook");
  const initCode = ethers.concat([
    Hook.bytecode,
    ethers.AbiCoder.defaultAbiCoder().encode(["address", "address"], [PM, signer.address]),
  ]);
  const hash = ethers.keccak256(initCode);
  let salt = "", HOOK = "";
  for (let i = 0n; i < 5_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { salt = s; HOOK = a; break; }
  }
  if (!HOOK) throw new Error("no hook salt found");
  await count(await c2.deploy(salt, initCode));
  log(`${"PadHook".padEnd(16)} ${HOOK}`);
  const hook: any = await ethers.getContractAt("PadHook", HOOK, sender);

  // 2. bank, vaults, governance
  const bank = await d("PadBank", PM, HOOK, cfg.platformBps);
  const BANK = await bank.getAddress();
  const floor = await d("FloorVault", BANK);
  const holders = await d("HolderVault", BANK);
  const vest = await d("BuybackVault", BANK);
  const evolve = await d("Evolve", HOOK, BANK);
  const dao = await d("PadDAO", await evolve.getAddress(), PM);
  const coinDeployer = await d("PadCoinDeployer");
  const agentPass = await d("AgentPass", admin, addr(cfg.attester));
  const PASS = await agentPass.getAddress();

  // 3. plugins
  const pl: Record<string, any> = {
    GatedBuy: await d("GatedBuy", HOOK, BANK),
    AgentGate: await d("AgentGate", HOOK, BANK, PASS),
    NftStrategy: await d("NftStrategy", HOOK, BANK, WETH, admin),
    FeeForward: await d("FeeForward", HOOK, BANK),
    BossRaid: await d("BossRaid", HOOK, BANK),
    KingOfHill: await d("KingOfHill", HOOK, BANK),
    AthBreaker: await d("AthBreaker", HOOK, BANK),
    MemoryHook: await d("MemoryHook", HOOK, BANK, PASS),
    BuilderCode: await d("BuilderCode", HOOK, BANK, WETH, admin),
    VelocityFee: await d("VelocityFee", HOOK, BANK),
  };
  const order: [string, number][] = [
    ["GatedBuy", BIT.GATED_BUY], ["AgentGate", BIT.AGENT_ONLY], ["NftStrategy", BIT.NFT_STRATEGY], ["FeeForward", BIT.FEE_FORWARD],
    ["BossRaid", BIT.BOSS_RAID], ["KingOfHill", BIT.KING_OF_HILL], ["AthBreaker", BIT.ATH_BREAKER], ["MemoryHook", BIT.MEMORY],
    ["BuilderCode", BIT.BUILDER_CODE], ["VelocityFee", BIT.VELOCITY_FEE],
  ];
  const plugins: Record<string, string> = {};
  for (const [name] of order) plugins[name] = await pl[name].getAddress();

  // 4. Furnace (the fee recipient) and the factory
  const furnace = await d("Furnace", admin, WETH, addr(cfg.swapRouter), ethers.ZeroAddress, ethers.ZeroAddress);
  const FURNACE = await furnace.getAddress();
  const lp = cfg.lp ? await d("PadLp", addr(cfg.lp.positionManager), addr(cfg.lp.permit2), addr(cfg.lp.locker), cfg.lp.feePlan) : null;
  const deps = {
    lp: lp ? await lp.getAddress() : ethers.ZeroAddress, minLpLock: cfg.factory === "PadFactoryPermanent" ? 0 : cfg.minLpLock ?? 30 * 86400,
    poolManager: PM, hook: HOOK, bank: BANK, weth: WETH, coinDeployer: await coinDeployer.getAddress(),
    floorVault: await floor.getAddress(), holderVault: await holders.getAddress(), buybackVault: await vest.getAddress(),
    evolve: await evolve.getAddress(), dao: await dao.getAddress(),
    wethUsd8: cfg.wethUsd8, wethFeed: addr(cfg.wethFeed),
  };
  const factory = await d(
    cfg.factory ?? "PadFactory", signer.address, admin, deps, FURNACE, cfg.startMcapUsd8, cfg.launchFee,
    order.map(([, bit]) => bit), order.map(([name]) => plugins[name]),
  );
  const FACTORY = await factory.getAddress();

  // 5. one-time wiring, then the deployer keeps no power
  await count(await hook.init(FACTORY, BANK, deps.evolve));
  await count(await bank.init(FACTORY, deps.floorVault, deps.holderVault, deps.buybackVault));
  for (const c of [floor, holders, vest, evolve, dao, coinDeployer, ...(lp ? [lp] : [])]) await count(await c.init(FACTORY));
  const router = await d("PadRouter", PM, FACTORY, WETH);
  const ROUTER = await router.getAddress();
  await count(await factory.setConverter(ROUTER));
  // the pair assets the deployment starts with, a batch at a time
  const pairs = cfg.pairs ?? [];
  for (let i = 0; i < pairs.length; i += 25) {
    const part = pairs.slice(i, i + 25);
    await count(await factory.seedQuoteAssets(part.map((q) => addr(q.address)), part.map((q) => q.usd8), part.map((q) => addr(q.feed))));
  }
  if (pairs.length) log(`listed ${pairs.length} pair assets`);
  await count(await factory.renounceOwnership());
  // read-only views for the website
  const lens = await d("PadLens", FACTORY);

  return {
    gasUsed,
    contracts: { hook, bank, floor, holders, vest, evolve, dao, coinDeployer, agentPass, furnace, factory, router, lens, lp, ...pl },
    addresses: {
      hookDeployer: c2Addr, hook: HOOK, bank: BANK, factory: FACTORY, router: ROUTER, furnace: FURNACE,
      floorVault: deps.floorVault, holderVault: deps.holderVault, buybackVault: deps.buybackVault,
      evolve: deps.evolve, dao: deps.dao, coinDeployer: deps.coinDeployer, agentPass: PASS,
      poolManager: PM, weth: WETH, lens: await lens.getAddress(),
    },
    plugins,
  };
}

/** ETH/USD from a Chainlink-style feed, 8 decimals; 0 when it cannot be read. */
export async function readFeedUsd8(feed: string): Promise<bigint> {
  if (feed === ethers.ZeroAddress) return 0n;
  try {
    const f = new ethers.Contract(
      feed,
      ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)", "function decimals() view returns (uint8)"],
      ethers.provider,
    );
    const [, answer] = await f.latestRoundData();
    const dec = Number(await f.decimals());
    return dec >= 8 ? BigInt(answer) / 10n ** BigInt(dec - 8) : BigInt(answer) * 10n ** BigInt(8 - dec);
  } catch {
    return 0n;
  }
}
