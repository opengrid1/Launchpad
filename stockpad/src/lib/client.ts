import { createPublicClient, encodeAbiParameters, encodeFunctionData, fallback, http, keccak256, parseAbi, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import type { Candle, CandleInterval, HolderRecord, TokenSummary, TradeRecord } from "@launchpad/sdk";
import { INTERVAL_SECONDS } from "@launchpad/sdk";

import { factoryAbi, hookAbi, PAD2, pad2, routerAbi, tokenAbi } from "./contracts";
import { ADDRESSES, AUTO_SEND, chain, env, FEES, LP_ON, LP_START_BLOCK } from "./env";
import { lpCoinAbi, lpHookAbi, lpPositionsAbi } from "./abis-lp";
import { hasEthRoute, pairDecimals, routeFor, stockByAddress, WETH } from "./stocks";

/** Pair amounts are shown at 18 decimals everywhere; an 8-decimal pair (cbBTC, Coinbase stocks) is scaled up when read. */
const pairScale = (pair: string): bigint => 10n ** BigInt(18 - pairDecimals(pair));

export const publicClient = createPublicClient({
  chain,
  transport: fallback(
    env.rpcUrls.map((url) => http(url, { retryCount: 1, retryDelay: 200, timeout: 8_000, batch: { wait: 16, batchSize: 20 } })),
    { rank: { interval: 30_000, sampleCount: 5 } },
  ),
  pollingInterval: 12_000,
  batch: { multicall: { wait: 24 } },
}) as PublicClient;

/** Read-only client for eth_getLogs: the ranked public RPCs cap log ranges at
 *  about 100 blocks, so scans go to endpoints that allow wide ranges. */
export const logClient = createPublicClient({
  chain,
  transport: fallback(env.logRpcUrls.map((url) => http(url, { retryCount: 2, retryDelay: 500, timeout: 30_000, batch: false }))),
}) as PublicClient;

const Q96 = 2n ** 96n;
const TOTAL_SUPPLY = 1_000_000_000n * 10n ** 18n;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;
// Log scans ask for wide spans and halve any span an endpoint refuses (range or
// result caps), so the whole history comes back in a handful of requests.
// Base's free endpoints serve at most 10,000 blocks per log query.
const LOG_SPAN = env.chainId === 8453 ? 10_000n : 100_000n;
const LOG_SPAN_MIN = 1_000n;
const LOG_PARALLEL = 6;
/** Saved history is thrown away and rescanned after this long. */
const HISTORY_TTL_MS = 7 * 86_400_000;
const HISTORY_VERSION = 1;

type LogFilter = { address: Address | Address[]; event: any; args?: any };

async function scanSpan(filter: LogFilter, from: bigint, to: bigint): Promise<any[]> {
  try {
    return (await logClient.getLogs({ ...filter, fromBlock: from, toBlock: to } as any)) as any[];
  } catch (err) {
    if (to - from < LOG_SPAN_MIN) throw err;
    const mid = from + (to - from) / 2n;
    const head = await scanSpan(filter, from, mid);
    return head.concat(await scanSpan(filter, mid + 1n, to));
  }
}

/** Every log matching the filter in [from, to], in chain order. */
async function scanLogs(filter: LogFilter, from: bigint, to: bigint): Promise<any[]> {
  if (from > to) return [];
  const spans: [bigint, bigint][] = [];
  for (let f = from; f <= to; f += LOG_SPAN) spans.push([f, f + LOG_SPAN - 1n > to ? to : f + LOG_SPAN - 1n]);
  const out: any[][] = new Array(spans.length);
  let next = 0, failed = false;
  const worker = async () => {
    while (!failed && next < spans.length) {
      const i = next++;
      try { out[i] = await scanSpan(filter, spans[i][0], spans[i][1]); } catch (err) { failed = true; throw err; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(LOG_PARALLEL, spans.length) }, worker));
  return out.flat();
}

/** Gas added on top of a swap's estimate, for the holders it may pay: up to 25 on Ink, 15 on Base, 3 on Ethereum. */
const SWAP_GAS_ROOM = PAD2 ? 2_500_000n : env.chainId === 8453 ? 1_600_000n : 350_000n;
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
const multicall3Abi = parseAbi(["struct Call3 { address target; bool allowFailure; bytes callData; }", "struct Result { bool success; bytes returnData; }", "function aggregate3(Call3[] calldata calls) payable returns (Result[] memory returnData)"]);
const stateViewAbi = parseAbi(["function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);
const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function decimals() view returns (uint8)",
  "function allowance(address, address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
]);
const transferEvent = {
  type: "event", name: "Transfer",
  inputs: [{ name: "from", type: "address", indexed: true }, { name: "to", type: "address", indexed: true }, { name: "value", type: "uint256", indexed: false }],
} as const;
const swapEvent = {
  type: "event", name: "Swap",
  inputs: [
    { name: "id", type: "bytes32", indexed: true }, { name: "sender", type: "address", indexed: true },
    { name: "amount0", type: "int128", indexed: false }, { name: "amount1", type: "int128", indexed: false },
    { name: "sqrtPriceX96", type: "uint160", indexed: false }, { name: "liquidity", type: "uint128", indexed: false },
    { name: "tick", type: "int24", indexed: false }, { name: "fee", type: "uint24", indexed: false },
  ],
} as const;

/** A coin's pair asset: ETH (native) or a tokenized stock. */
export interface PairInfo {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  usd: number;
  isNative: boolean;
  /** ETH can be routed into and out of this pair on-chain. */
  ethRoute: boolean;
}

/** An approved pair on the factory, joined with the roster's liquidity data. */
export interface QuoteView extends PairInfo {
  approved: boolean;
  liqUsd: number;
  vol24Usd: number;
}

/** A coin's trade fee and how it is divided, in percent (the shares are of the fee). */
export interface CoinFees {
  taxPct: number; creatorPct: number; holderPct: number; burnPct: number; platformPct: number;
  /** Share of the fee added to the pool as liquidity nobody can remove. */
  lpPct: number;
  /** Largest swap, percent of supply (0 = no cap). */
  maxTxPct: number;
  /** One wallet cannot buy and sell in the same block. */
  antiMev: boolean;
  /** An LP coin: buying gives a liquidity position, which earns `positionsPct` of the fee. */
  lpCoin?: boolean;
  positionsPct?: number;
}

/** Every LP coin: 3% of the ETH side of each trade, a third of it (1% of the trade) to the coin's positions, the rest to the platform. */
export const LP_FEES: CoinFees = { taxPct: 3, creatorPct: 0, holderPct: 0, burnPct: 0, lpPct: 0, platformPct: 66.67, maxTxPct: 0, antiMev: false, lpCoin: true, positionsPct: 33.33 };
const LP_TICK_SPACING = 60;
const DEAD = "0x000000000000000000000000000000000000dEaD" as Address;
const LP_MIN_TICK = -887_220;
const LP_MAX_TICK = 887_220;

/** One LP position: its NFT id, owner, what it holds at the current price, and its unclaimed rewards (ETH wei). */
export interface LpPosition { id: bigint; coin: Address; owner: Address; liquidity: bigint; eth: bigint; coins: bigint; reward: bigint }
/** What a creator chooses at launch on the second contract set, in bps. */
export interface LaunchFees { taxBps: number; creatorBps: number; holderBps: number; burnBps: number; lpBps: number; maxTxBps: number; antiMev: boolean }

export type StockToken = TokenSummary & {
  fees: CoinFees;
  /** Buyback and burn so far: pair asset spent and coins destroyed, in wei. */
  burn?: { spent: bigint; coins: bigint };
  /** Pair asset the hook has added to the pool as liquidity, in wei. */
  lpAdded?: bigint;
  pair: PairInfo;
  poolId: Hex;
  launchBlock: number;
  /** Lifetime pair-asset paid to holders / creator / platform. */
  rewards?: { holders: bigint; creator: bigint; platform: bigint };
  /** What actually sits in the pool right now: pair asset and coin, in wei. */
  reserves?: { pair: bigint; token: bigint };
  /** LP coin whose launch liquidity the admin removed: it takes no new positions. */
  lpClosed?: boolean;
};

export interface RewardsView {
  pending: bigint;
  creatorFees: bigint;
  platformFees: bigint;
  totalHolder: bigint;
  totalCreator: bigint;
  totalPlatform: bigint;
  isCreator: boolean;
  balance: bigint;
}

export interface ConfigView {
  admin: Address;
  owner: Address;
  feeRecipient: Address;
  paused: boolean;
  taxBps: number;
  creatorBps: number;
  holderBps: number;
  /** Second contract set: the platform's fixed share of every fee; each coin sets the rest. */
  platformBps?: number;
  ethUsd: number;
  converter: Address;
  totalTokens: number;
}

interface Core {
  address: Address;
  creator: Address;
  pair: Address;
  taxBps: number;
  poolId: Hex;
  launchBlock: bigint;
  createdAt: number;
  name: string;
  symbol: string;
  metadata: Record<string, unknown>;
  tokenIsCurrency0: boolean;
  fees: CoinFees;
  /** An LP coin (contracts/v4/lp), on the LP hook. */
  lp?: boolean;
}

/** Backend-free client for the mainnet stockpad: reads coins, prices, trades
 *  and rewards straight from the factory, the V4 PoolManager and the coins;
 *  trades and launches go through the router and factory. */
export class StockPadClient {
  readonly pc: PublicClient;
  private wc?: WalletClient;
  private cores = new Map<string, Core>();
  private coresUpTo = 0n;
  private coresInflight: Promise<Core[]> | null = null;
  // Trades and holder balances of every coin come from one shared log scan
  // (two requests per span for all coins together), kept in the browser
  // between visits so a return visit only reads the new blocks.
  private trades = new Map<string, TradeRecord[]>();
  private balances = new Map<string, Map<string, bigint>>();
  /** Coins whose history is complete through historyUpTo. */
  private indexed = new Set<string>();
  private historyUpTo = 0n;
  private historyInflight: Promise<void> | null = null;
  private historyRestored = false;
  private historySavedAt = 0;
  private historySavedUpTo = 0n;
  /** True once trades and balances are complete through a recent block. */
  historyReady = false;
  /** False while the last coin list was built before the history scan had landed. */
  listComplete = false;
  private pairUsdCache = new Map<string, { v: number; at: number }>();
  private pairMeta = new Map<string, { symbol: string; name: string; decimals: number }>();
  private blockAnchor?: { block: bigint; ts: number };

  constructor(pc: PublicClient) {
    this.pc = pc;
  }

  connectWallet(wc: WalletClient) {
    this.wc = wc;
  }
  private wallet(): WalletClient {
    if (!this.wc) throw new Error("No wallet connected");
    return this.wc;
  }
  private me(): Address {
    const a = this.wc?.account?.address;
    if (!a) throw new Error("No wallet connected");
    return a;
  }

  // -- discovery ---------------------------------------------------------

  private loadCores(): Promise<Core[]> {
    if (this.coresInflight) return this.coresInflight;
    this.coresInflight = this.loadCoresInner().finally(() => (this.coresInflight = null));
    return this.coresInflight;
  }

  private async loadCoresInner(): Promise<Core[]> {
    const latest = await this.pc.getBlockNumber().catch(() => 0n);
    if (latest === 0n || (this.coresUpTo !== 0n && latest <= this.coresUpTo)) return [...this.cores.values()];
    const total = Number(await this.pc.readContract({ address: ADDRESSES.factory, abi: factoryAbi, functionName: "totalTokens" }).catch(() => 0n));
    const padCount = [...this.cores.values()].filter((c) => !c.lp).length;
    if (total > padCount) {
      const addrs = (await this.pc.multicall({
        allowFailure: false,
        contracts: Array.from({ length: total }, (_, i) => ({ address: ADDRESSES.factory, abi: factoryAbi, functionName: "allTokens", args: [BigInt(i)] })),
      })) as Address[];
      const fresh = addrs.filter((a) => !this.cores.has(a.toLowerCase())).map((a) => a.toLowerCase() as Address);
      // Launch blocks come from the Launched logs; without them the deployment start block stands in.
      const launchBlocks = new Map<string, bigint>();
      const launched = fresh.length
        ? scanLogs({ address: ADDRESSES.factory, event: factoryAbi.find((f) => f.type === "event" && f.name === "Launched") }, env.startBlock, latest)
          .then((logs) => { for (const l of logs) launchBlocks.set(String(l.args.token).toLowerCase(), l.blockNumber as bigint); })
          .catch(() => undefined)
        : Promise.resolve();
      const read = await Promise.all(fresh.map(async (token) => {
        try {
          const [listing, name, symbol, metaURI] = (await this.pc.multicall({
            allowFailure: false,
            contracts: [
              { address: ADDRESSES.factory, abi: factoryAbi, functionName: "listings", args: [token] },
              { address: token, abi: tokenAbi, functionName: "name" },
              { address: token, abi: tokenAbi, functionName: "symbol" },
              { address: token, abi: tokenAbi, functionName: "metadataURI" },
            ],
          })) as [readonly [Address, Address, number, bigint, Hex], string, string, string];
          let metadata: Record<string, unknown> = {};
          try { metadata = JSON.parse(metaURI); } catch { metadata = { description: metaURI }; }
          // Second contract set: the division of the fee is the coin's own.
          let split: { creator: number; holder: number; burn: number; lp: number; maxTx: number; antiMev: boolean } | undefined;
          if (PAD2) {
            const [creator, holder, cfg] = (await this.pc.multicall({ allowFailure: false, contracts: [
              { address: token, abi: pad2.tokenAbi, functionName: "creatorBps" },
              { address: token, abi: pad2.tokenAbi, functionName: "holderBps" },
              { address: ADDRESSES.hook, abi: pad2.hookAbi, functionName: "config", args: [listing[4]] },
            ] })) as [number, number, { burnBps: number; lpBps: number; maxTxBps: number; antiMev: boolean }];
            split = { creator: Number(creator), holder: Number(holder), burn: Number(cfg.burnBps), lp: Number(cfg.lpBps), maxTx: Number(cfg.maxTxBps), antiMev: cfg.antiMev };
          }
          return { token, listing, name, symbol, metadata, split };
        } catch { return null; /* picked up next refresh */ }
      }));
      await launched;
      for (const r of read) {
        if (!r) continue;
        const pair = r.listing[1].toLowerCase() as Address;
        this.cores.set(r.token, {
          address: r.token, creator: r.listing[0].toLowerCase() as Address, pair, taxBps: Number(r.listing[2]), poolId: r.listing[4],
          launchBlock: launchBlocks.get(r.token) ?? env.startBlock, createdAt: Number(r.listing[3]), name: r.name, symbol: r.symbol, metadata: r.metadata,
          tokenIsCurrency0: BigInt(r.token) < BigInt(pair),
          fees: r.split
            ? { taxPct: Number(r.listing[2]) / 100, creatorPct: r.split.creator / 100, holderPct: r.split.holder / 100, burnPct: r.split.burn / 100, lpPct: r.split.lp / 100,
                platformPct: (10_000 - r.split.creator - r.split.holder - r.split.burn - r.split.lp) / 100, maxTxPct: r.split.maxTx / 100, antiMev: r.split.antiMev }
            : { ...FEES, burnPct: 0, lpPct: 0, maxTxPct: 0, antiMev: false },
        });
      }
      // A coin whose read failed is retried on the next call rather than at the next new block.
      if (read.some((r) => !r)) return [...this.cores.values()];
    }
    if (!(await this.loadLpCores(latest))) return [...this.cores.values()];
    this.coresUpTo = latest;
    return [...this.cores.values()];
  }

  /** LP coins from the LP hook. False when a read failed (retried on the next call). */
  private async loadLpCores(latest: bigint): Promise<boolean> {
    if (!LP_ON) return true;
    const n = Number(await this.pc.readContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "coinCount" }).catch(() => -1n));
    if (n < 0) return false;
    const have = [...this.cores.values()].filter((c) => c.lp).length;
    if (n <= have) return true;
    const calls = Array.from({ length: n }, (_, i) => ({ address: ADDRESSES.lpHook, abi: lpHookAbi as any, functionName: "allCoins", args: [BigInt(i)] }));
    const addrs = (await this.pc.multicall({ allowFailure: false, contracts: calls as any })) as unknown as Address[];
    const fresh = addrs.map((a) => a.toLowerCase() as Address).filter((a) => !this.cores.has(a));
    if (fresh.length === 0) return true;
    const blocks = new Map<string, bigint>();
    await scanLogs({ address: ADDRESSES.lpHook, event: lpHookAbi.find((f) => f.type === "event" && f.name === "Launched") }, LP_START_BLOCK, latest)
      .then((logs) => { for (const l of logs) blocks.set(String(l.args.coin).toLowerCase(), l.blockNumber as bigint); })
      .catch(() => undefined);
    let ok = true;
    await Promise.all(fresh.map(async (coin) => {
      try {
        const [c, name, symbol, uri] = (await this.pc.multicall({ allowFailure: false, contracts: [
          { address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "coins", args: [coin] },
          { address: coin, abi: lpCoinAbi, functionName: "name" },
          { address: coin, abi: lpCoinAbi, functionName: "symbol" },
          { address: coin, abi: lpCoinAbi, functionName: "metadataURI" },
        ] })) as [readonly [Address, number, bigint, boolean, bigint, bigint, bigint], string, string, string];
        let metadata: Record<string, unknown> = {};
        try { metadata = JSON.parse(uri); } catch { metadata = { description: uri }; }
        this.cores.set(coin, {
          address: coin, creator: c[0].toLowerCase() as Address, pair: WETH.toLowerCase() as Address, taxBps: 300, poolId: this.lpPoolId(coin),
          launchBlock: blocks.get(coin) ?? LP_START_BLOCK, createdAt: Number(c[2]), name, symbol, metadata, tokenIsCurrency0: false, fees: LP_FEES, lp: true,
        });
      } catch { ok = false; }
    }));
    return ok;
  }

  /** An LP coin's pool: native ETH and the coin, no pool fee, spacing 60, the LP hook. */
  lpPoolId(coin: Address): Hex {
    return keccak256(encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [ZERO, coin, 0, LP_TICK_SPACING, ADDRESSES.lpHook],
    ));
  }

  /** True for an LP coin. */
  async isLp(token: Address): Promise<boolean> {
    await this.loadCores();
    return !!this.cores.get(token.toLowerCase())?.lp;
  }

  private async blockTs(block: bigint, latest: bigint): Promise<number> {
    if (!this.blockAnchor || this.blockAnchor.block !== latest) {
      const b = await this.pc.getBlock({ blockNumber: latest }).catch(() => null);
      this.blockAnchor = { block: latest, ts: b ? Number(b.timestamp) : Math.floor(Date.now() / 1000) };
    }
    return this.blockAnchor.ts - Number(latest - block) * env.secondsPerBlock;
  }

  // -- pricing ------------------------------------------------------------

  /** Pair-wei (at 18 decimals) per whole coin from a pool sqrtPriceX96. */
  private priceFromSqrt(sqrtP: bigint, tokenIsCurrency0: boolean, pair: string): bigint {
    if (sqrtP === 0n) return 0n;
    const k = 10n ** 18n * pairScale(pair);
    return tokenIsCurrency0 ? (sqrtP * sqrtP * k) / (Q96 * Q96) : (Q96 * Q96 * k) / (sqrtP * sqrtP);
  }

  private async slot0(poolId: Hex): Promise<bigint> {
    try {
      const [sqrtP] = (await this.pc.readContract({ address: ADDRESSES.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] })) as readonly [bigint, number, number, number];
      return sqrtP;
    } catch {
      return 0n;
    }
  }

  /** USD per whole pair token from the factory (Chainlink feed or admin price). */
  async assetUsdPrice(asset: Address): Promise<number> {
    const key = (asset === ZERO ? WETH : asset).toLowerCase();
    const hit = this.pairUsdCache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return hit.v;
    let v = 0;
    try {
      v = Number(await this.pc.readContract({ address: ADDRESSES.factory, abi: factoryAbi, functionName: "pairUsdPrice", args: [key as Address] })) / 1e8;
    } catch {
      v = stockByAddress(key)?.usd ?? 0;
    }
    if (v > 0) this.pairUsdCache.set(key, { v, at: Date.now() });
    return v;
  }

  ethUsd(): Promise<number> {
    return this.assetUsdPrice(WETH);
  }

  async pairInfo(pair: Address): Promise<PairInfo> {
    const key = pair.toLowerCase() as Address;
    const isNative = key === WETH;
    const usd = await this.assetUsdPrice(key);
    if (isNative) return { address: key, symbol: "ETH", name: "Ether", decimals: 18, usd, isNative: true, ethRoute: true };
    const s = stockByAddress(key);
    let meta = this.pairMeta.get(key);
    if (!meta) {
      if (s) meta = { symbol: s.ticker, name: s.name, decimals: 18 };
      else {
        try {
          const [symbol, name, decimals] = (await this.pc.multicall({ allowFailure: false, contracts: [
            { address: key, abi: erc20Abi, functionName: "symbol" }, { address: key, abi: erc20Abi, functionName: "name" }, { address: key, abi: erc20Abi, functionName: "decimals" },
          ] })) as [string, string, number];
          meta = { symbol, name, decimals: Number(decimals) };
        } catch { meta = { symbol: key.slice(0, 8), name: "", decimals: 18 }; }
      }
      this.pairMeta.set(key, meta);
    }
    return { address: key, ...meta, usd, isNative: false, ethRoute: hasEthRoute(key) };
  }

  /** A coin's pair asset. */
  async pairOf(token: Address): Promise<PairInfo> {
    await this.loadCores();
    const core = this.cores.get(token.toLowerCase());
    return this.pairInfo(core?.pair ?? WETH);
  }

  /** Every pair the factory knows, ETH first, then by real liquidity. */
  async quotes(): Promise<QuoteView[]> {
    const n = Number(await this.pc.readContract({ address: ADDRESSES.factory, abi: factoryAbi, functionName: "quoteCount" }).catch(() => 0n));
    const addrs = n === 0 ? [WETH] : ((await this.pc.multicall({
      allowFailure: true,
      contracts: Array.from({ length: n }, (_, i) => ({ address: ADDRESSES.factory, abi: factoryAbi, functionName: "quoteList", args: [BigInt(i)] })),
    })).filter((r) => r.status === "success").map((r) => (r.result as Address).toLowerCase() as Address));
    const rows = await this.pc.multicall({
      allowFailure: true,
      contracts: addrs.map((a) => ({ address: ADDRESSES.factory, abi: factoryAbi, functionName: "quoteAssets", args: [a] })),
    });
    const out: QuoteView[] = [];
    const infos = await Promise.all(addrs.map((a) => this.pairInfo(a)));
    for (let i = 0; i < addrs.length; i++) {
      const qa: readonly [boolean, bigint, Address] = rows[i].status === "success" ? (rows[i].result as unknown as readonly [boolean, bigint, Address]) : [false, 0n, ZERO];
      const approved: boolean = qa[0];
      const usd8: bigint = qa[1];
      const s = stockByAddress(addrs[i]);
      const info = infos[i];
      if (!(info.usd > 0) && usd8 > 0n) info.usd = Number(usd8) / 1e8;
      out.push({ ...info, approved, liqUsd: s?.liqUsd ?? 0, vol24Usd: s?.vol24Usd ?? 0 });
    }
    return out.sort((a, b) => (a.isNative ? -1 : b.isNative ? 1 : b.liqUsd - a.liqUsd));
  }

  // -- trades -------------------------------------------------------------

  /** Bring trades and balances of every coin up to the latest block. Never rejects. */
  private syncHistory(): Promise<void> {
    if (this.historyInflight) return this.historyInflight;
    this.historyInflight = this.syncHistoryInner().catch(() => undefined).finally(() => (this.historyInflight = null));
    return this.historyInflight;
  }

  private async syncHistoryInner(): Promise<void> {
    const cores = await this.loadCores();
    if (cores.length === 0) { this.historyReady = true; return; } // nothing launched yet
    if (!this.historyRestored) { this.historyRestored = true; this.restoreHistory(); }
    const latest = await this.pc.getBlockNumber();
    const firstLaunch = (list: Core[]) => list.reduce((m, c) => (c.launchBlock < m ? c.launchBlock : m), list[0].launchBlock);
    let added = 0;
    if (this.historyUpTo === 0n) {
      // First visit: every coin, from the first launch.
      added += await this.scanInto(cores, firstLaunch(cores), latest);
    } else {
      // Coins launched since the last scan first catch up to the indexed height on their own.
      const fresh = cores.filter((c) => !this.indexed.has(c.address));
      if (fresh.length) {
        added += await this.scanInto(fresh, firstLaunch(fresh), this.historyUpTo);
        for (const c of fresh) this.indexed.add(c.address);
      }
      if (latest > this.historyUpTo) added += await this.scanInto(cores, this.historyUpTo + 1n, latest);
    }
    for (const c of cores) this.indexed.add(c.address);
    if (latest > this.historyUpTo) this.historyUpTo = latest;
    this.historyReady = true;
    if (added > 0 || this.historyUpTo - this.historySavedUpTo > 300n) this.saveHistory();
  }

  /** Read the swaps and transfers of these coins in [from, to] and fold them
   *  into the trade lists and balances. Nothing is applied if a read fails. */
  private async scanInto(cores: Core[], from: bigint, to: bigint): Promise<number> {
    if (from > to || cores.length === 0) return 0;
    const byPool = new Map(cores.map((c) => [c.poolId.toLowerCase(), c]));
    const [swaps, transfers] = await Promise.all([
      scanLogs({ address: ADDRESSES.poolManager, event: swapEvent, args: { id: cores.map((c) => c.poolId) } }, from, to),
      scanLogs({ address: cores.map((c) => c.address), event: transferEvent }, from, to),
    ]);
    const abs = (v: bigint) => (v < 0n ? -v : v);
    const fresh: TradeRecord[] = [];
    for (const log of swaps) {
      const core = byPool.get(String(log.args.id).toLowerCase());
      if (!core) continue;
      const a0 = log.args.amount0 as bigint, a1 = log.args.amount1 as bigint;
      const pairDelta = (core.tokenIsCurrency0 ? a1 : a0) * pairScale(core.pair);
      const tokenDelta = core.tokenIsCurrency0 ? a0 : a1;
      fresh.push({
        id: `${log.transactionHash}-${log.logIndex}`, token: core.address, trader: String(log.args.sender).toLowerCase() as Address,
        isBuy: tokenDelta > 0n, nativeAmountWei: abs(pairDelta).toString(), tokenAmount: abs(tokenDelta).toString(),
        feeWei: ((abs(pairDelta) * BigInt(core.taxBps)) / 10_000n).toString(),
        priceWei: this.priceFromSqrt(log.args.sqrtPriceX96 as bigint, core.tokenIsCurrency0, core.pair).toString(),
        blockNumber: Number(log.blockNumber), txHash: log.transactionHash, timestamp: log.blockTimestamp ? Number(BigInt(log.blockTimestamp)) : 0,
      });
    }
    if (fresh.length) {
      // Block times: from the log when the endpoint sends them, else from the
      // block (bounded), else the 12s estimate.
      const untimed = [...new Set(fresh.filter((r) => !r.timestamp).map((r) => r.blockNumber))].slice(-400);
      if (untimed.length) {
        const stamps = new Map<number, number>();
        const got = await Promise.allSettled(untimed.map((b) => this.pc.getBlock({ blockNumber: BigInt(b) })));
        got.forEach((r, i) => { if (r.status === "fulfilled") stamps.set(untimed[i], Number(r.value.timestamp)); });
        for (const r of fresh) if (!r.timestamp) r.timestamp = stamps.get(r.blockNumber) ?? (await this.blockTs(BigInt(r.blockNumber), to));
      }
      // The Swap sender is our router; attribute trades to the wallet that sent the tx.
      // Bounded to the newest 200 transactions of each coin; older rows keep the router.
      const perCoin = new Map<string, Set<string>>();
      for (let i = fresh.length - 1; i >= 0; i--) {
        const set = perCoin.get(fresh[i].token) ?? new Set<string>();
        if (!perCoin.has(fresh[i].token)) perCoin.set(fresh[i].token, set);
        if (set.size < 200) set.add(fresh[i].txHash);
      }
      const hashes = [...new Set([...perCoin.values()].flatMap((set) => [...set]))];
      const sender = new Map<string, Address>();
      for (let i = 0; i < hashes.length; i += 200) {
        const part = hashes.slice(i, i + 200);
        const txs = await Promise.allSettled(part.map((h) => this.pc.getTransaction({ hash: h as Hex })));
        txs.forEach((r, j) => { if (r.status === "fulfilled" && r.value?.from) sender.set(part[j], r.value.from.toLowerCase() as Address); });
      }
      for (const r of fresh) r.trader = sender.get(r.txHash) ?? r.trader;
    }
    // Reads are done: apply.
    for (const r of fresh) {
      const list = this.trades.get(r.token) ?? [];
      if (!this.trades.has(r.token)) this.trades.set(r.token, list);
      list.push(r);
    }
    for (const l of transfers) {
      const key = String(l.address).toLowerCase();
      let bal = this.balances.get(key);
      if (!bal) this.balances.set(key, (bal = new Map()));
      const f = String(l.args.from).toLowerCase(), t = String(l.args.to).toLowerCase(), v = l.args.value as bigint;
      bal.set(f, (bal.get(f) ?? 0n) - v);
      bal.set(t, (bal.get(t) ?? 0n) + v);
    }
    return fresh.length + transfers.length;
  }

  private historyKey(): string {
    return `stonkreum:history:${ADDRESSES.factory.toLowerCase()}`;
  }

  /** Pick up the history saved by an earlier visit, if it is recent enough. */
  private restoreHistory(): void {
    try {
      const raw = globalThis.localStorage?.getItem(this.historyKey());
      if (!raw) return;
      const saved = JSON.parse(raw) as { v: number; at: number; upTo: string; coins: Record<string, { t: any[][]; b: [string, string][] }> };
      if (saved.v !== HISTORY_VERSION || !(Date.now() - saved.at < HISTORY_TTL_MS)) return;
      const upTo = BigInt(saved.upTo);
      if (upTo <= 0n) return;
      const trades = new Map<string, TradeRecord[]>(), balances = new Map<string, Map<string, bigint>>(), indexed = new Set<string>();
      for (const [token, c] of Object.entries(saved.coins)) {
        if (!this.cores.has(token)) continue;
        trades.set(token, c.t.map(([txHash, logIndex, trader, isBuy, nativeAmountWei, tokenAmount, feeWei, priceWei, blockNumber, timestamp]) => ({
          id: `${txHash}-${logIndex}`, token: token as Address, trader, isBuy: !!isBuy, nativeAmountWei, tokenAmount, feeWei, priceWei, blockNumber, txHash, timestamp,
        })));
        balances.set(token, new Map(c.b.map(([a, v]) => [a, BigInt(v)])));
        indexed.add(token);
      }
      this.trades = trades; this.balances = balances; this.indexed = indexed;
      this.historyUpTo = upTo; this.historySavedUpTo = upTo; this.historySavedAt = saved.at;
    } catch { /* unreadable: scan from the start */ }
  }

  private saveHistory(): void {
    try {
      const store = globalThis.localStorage;
      if (!store) return;
      const coins: Record<string, { t: any[][]; b: [string, string][] }> = {};
      for (const token of this.indexed) {
        coins[token] = {
          t: (this.trades.get(token) ?? []).map((r) => [r.txHash, r.id.slice(r.id.lastIndexOf("-") + 1), r.trader, r.isBuy ? 1 : 0, r.nativeAmountWei, r.tokenAmount, r.feeWei, r.priceWei, r.blockNumber, r.timestamp]),
          b: [...(this.balances.get(token) ?? new Map<string, bigint>()).entries()].filter(([, v]) => v !== 0n).map(([a, v]) => [a, v.toString()]),
        };
      }
      // `at` is when the full scan was made, so a saved history is rebuilt from the chain once a week.
      const at = this.historySavedAt || Date.now();
      try {
        store.setItem(this.historyKey(), JSON.stringify({ v: HISTORY_VERSION, at, upTo: this.historyUpTo.toString(), coins }));
        this.historySavedAt = at; this.historySavedUpTo = this.historyUpTo;
      } catch { store.removeItem(this.historyKey()); /* over quota: go without */ }
    } catch { /* storage unavailable */ }
  }

  private async loadTrades(token: Address): Promise<TradeRecord[]> {
    await this.syncHistory();
    return this.trades.get(token.toLowerCase()) ?? [];
  }

  // -- summaries ----------------------------------------------------------

  private async summarize(core: Core): Promise<StockToken> {
    const [sqrtP, pair] = await Promise.all([this.slot0(core.poolId), this.pairInfo(core.pair)]);
    // Volume, change and holders read the shared history as it stands; before the first scan lands they are blank.
    const trades = this.trades.get(core.address) ?? [];
    const priceWei = sqrtP > 0n ? this.priceFromSqrt(sqrtP, core.tokenIsCurrency0, core.pair) : trades.length ? BigInt(trades[trades.length - 1].priceWei) : 0n;
    const pricePair = Number(priceWei) / 1e18;
    const priceUsd = pricePair * pair.usd;
    const mcap = priceUsd * 1e9;
    const dayAgo = Math.floor(Date.now() / 1000) - 86400;
    const day = trades.filter((t) => t.timestamp >= dayAgo);
    const vol24 = day.reduce((a, t) => a + BigInt(t.nativeAmountWei), 0n);
    const volTotal = trades.reduce((a, t) => a + BigInt(t.nativeAmountWei), 0n);
    const ref = [...trades].reverse().find((t) => t.timestamp <= dayAgo) ?? trades[0];
    const refP = ref ? Number(ref.priceWei) : 0;
    const change = refP > 0 && trades.length > 1 ? ((Number(priceWei) - refP) / refP) * 100 : null;
    const bal = this.balances.get(core.address);
    const holderCount = bal ? this.holderEntries(bal).length : new Set(trades.filter((t) => t.isBuy).map((t) => t.trader)).size;

    // Liquidity: both legs of the pool position valued at the live price, in pair units
    // (the coin leg is converted at the spot price, the way Dexscreener reports it).
    let liquidityWei = 0n;
    let reserves: StockToken["reserves"];
    let lpClosed: boolean | undefined;
    let lpBurned = 0n;
    if (core.lp) {
      // The launch liquidity (from the lowest tick up to the launch tick) and every position (full range).
      try {
        const [c, burned] = (await Promise.all([
          this.pc.readContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "coins", args: [core.address] }),
          this.pc.readContract({ address: core.address, abi: lpCoinAbi, functionName: "balanceOf", args: [DEAD] }).catch(() => 0n),
        ])) as [readonly [Address, number, bigint, boolean, bigint, bigint, bigint], bigint];
        lpClosed = c[3];
        lpBurned = burned;
        if (sqrtP > 0n) {
          const sp = Number(sqrtP) / 2 ** 96;
          const leg = (L: number, lo: number, hi: number) => {
            const sa = Math.sqrt(1.0001 ** lo), sb = Math.sqrt(1.0001 ** hi);
            if (sp <= sa) return [(L * (sb - sa)) / (sa * sb), 0];
            if (sp >= sb) return [0, L * (sb - sa)];
            return [(L * (sb - sp)) / (sp * sb), L * (sp - sa)];
          };
          const [e1, k1] = leg(Number(c[4]), LP_MIN_TICK, Number(c[1]));
          const [e2, k2] = leg(Number(c[5]), LP_MIN_TICK, LP_MAX_TICK);
          const eth = e1 + e2, coins = k1 + k2;
          liquidityWei = BigInt(Math.max(0, Math.round(eth + coins * pricePair)));
          reserves = { pair: BigInt(Math.max(0, Math.round(eth))), token: BigInt(Math.max(0, Math.round(coins))) };
        }
      } catch { /* dash */ }
    }
    if (!core.lp) try {
      const pos = (await this.pc.readContract({ address: ADDRESSES.factory, abi: factoryAbi, functionName: "positions", args: [core.address] })) as readonly [number, number, bigint];
      const L = Number(pos[2]);
      if (L > 0 && sqrtP > 0n) {
        const sp = Number(sqrtP) / 2 ** 96, sa = Math.sqrt(1.0001 ** pos[0]), sb = Math.sqrt(1.0001 ** pos[1]);
        let amount0 = 0, amount1 = 0;
        if (sp <= sa) amount0 = (L * (sb - sa)) / (sa * sb);
        else if (sp >= sb) amount1 = L * (sb - sa);
        else { amount0 = (L * (sb - sp)) / (sp * sb); amount1 = L * (sp - sa); }
        const pairUnits = (core.tokenIsCurrency0 ? amount1 : amount0) * Number(pairScale(core.pair));
        const tokenUnits = core.tokenIsCurrency0 ? amount0 : amount1;
        liquidityWei = BigInt(Math.max(0, Math.round(pairUnits + tokenUnits * pricePair)));
        reserves = { pair: BigInt(Math.max(0, Math.round(pairUnits))), token: BigInt(Math.max(0, Math.round(tokenUnits))) };
      }
    } catch { /* dash */ }

    let rewards: StockToken["rewards"];
    if (!core.lp) try {
      const [h, c, p] = (await this.pc.multicall({ allowFailure: false, contracts: [
        { address: core.address, abi: tokenAbi, functionName: "totalHolderRewards" },
        { address: core.address, abi: tokenAbi, functionName: "totalCreatorFees" },
        { address: core.address, abi: tokenAbi, functionName: "totalPlatformFees" },
      ] })) as [bigint, bigint, bigint];
      const k = pairScale(core.pair);
      rewards = { holders: h * k, creator: c * k, platform: p * k };
    } catch { /* optional */ }
    let burn: StockToken["burn"];
    let lpAdded: bigint | undefined;
    if (PAD2 && (core.fees.burnPct > 0 || core.fees.lpPct > 0)) {
      try {
        const [spent, coins, lp] = (await this.pc.multicall({ allowFailure: false, contracts: (["totalBurnSpent", "totalBurned", "totalLpAdded"] as const).map((functionName) => ({ address: core.address, abi: pad2.tokenAbi, functionName })) })) as [bigint, bigint, bigint];
        const k = pairScale(core.pair);
        if (core.fees.burnPct > 0) burn = { spent: spent * k, coins };
        if (core.fees.lpPct > 0) lpAdded = lp * k;
      } catch { /* optional */ }
    }

    return {
      address: core.address, name: core.name, symbol: core.symbol, creator: core.creator, pool: ADDRESSES.poolManager, feeTier: core.taxBps,
      createdAt: core.createdAt, featured: false, metadata: core.metadata as any, totalSupply: TOTAL_SUPPLY.toString(),
      priceWei: priceWei.toString(), priceUsd: String(priceUsd), marketCapUsd: String(lpBurned > 0n ? priceUsd * (1e9 - Number(lpBurned) / 1e18) : mcap), liquidityWei: liquidityWei.toString(),
      volume24hWei: vol24.toString(), volumeTotalWei: volTotal.toString(), txCount24h: day.length, holderCount,
      limitsActive: false, remainingToGraduationUsd: "0", priceChange24hPct: change,
      pair, poolId: core.poolId, launchBlock: Number(core.launchBlock), rewards, reserves, fees: core.fees, burn: burn ?? (lpBurned > 0n ? { spent: 0n, coins: lpBurned } : undefined), lpAdded, lpClosed,
    };
  }

  async getTokens(opts?: { sort?: string; limit?: number }): Promise<StockToken[]> {
    const cores = await this.loadCores();
    // The list never waits long for history: coins show with live prices at
    // once, and volume and holders fill in when the scan lands.
    await Promise.race([this.syncHistory(), new Promise((r) => setTimeout(r, this.historyReady ? 5_000 : 2_500))]);
    const complete = this.historyReady;
    const settled = await Promise.allSettled(cores.map((c) => this.summarize(c)));
    this.listComplete = complete;
    const list = settled.filter((r): r is PromiseFulfilledResult<StockToken> => r.status === "fulfilled").map((r) => r.value);
    if (opts?.sort === "mcap") list.sort((a, b) => Number(b.marketCapUsd) - Number(a.marketCapUsd));
    else list.sort((a, b) => b.createdAt - a.createdAt);
    return list.slice(0, opts?.limit ?? 120);
  }

  async getToken(token: string): Promise<StockToken | null> {
    await this.loadCores();
    const core = this.cores.get(token.toLowerCase());
    if (!core) return null;
    await this.syncHistory();
    return this.summarize(core);
  }

  async getTrades(token: string, opts?: { limit?: number }): Promise<TradeRecord[]> {
    const t = await this.loadTrades(token as Address);
    return [...t].reverse().slice(0, opts?.limit ?? 60);
  }

  async getCandles(token: string, interval: CandleInterval, opts?: { limit?: number }): Promise<Candle[]> {
    const trades = await this.loadTrades(token as Address);
    const span = INTERVAL_SECONDS[interval];
    const buckets = new Map<number, Candle>();
    for (const t of trades) {
      const b = Math.floor(t.timestamp / span) * span;
      const price = Number(t.priceWei) / 1e18, vol = Number(t.nativeAmountWei) / 1e18;
      const c = buckets.get(b);
      if (!c) buckets.set(b, { time: b, open: String(price), high: String(price), low: String(price), close: String(price), volume: String(vol) });
      else { c.high = String(Math.max(Number(c.high), price)); c.low = String(Math.min(Number(c.low), price)); c.close = String(price); c.volume = String(Number(c.volume) + vol); }
    }
    const arr = [...buckets.values()].sort((a, b) => a.time - b.time);
    if (arr.length === 0) return arr;
    const limit = opts?.limit ?? 400;
    const now = Math.max(Math.floor(Date.now() / 1000 / span) * span, arr[arr.length - 1].time);
    const start = Math.max(arr[0].time, now - span * (limit - 1));
    let prev = arr[0].open;
    for (const c of arr) { if (c.time < start) prev = c.close; else break; }
    const filled: Candle[] = [];
    let i = arr.findIndex((c) => c.time >= start);
    if (i < 0) i = arr.length;
    for (let t = start; t <= now; t += span) {
      const c = i < arr.length && arr[i].time === t ? arr[i++] : null;
      if (c) { c.open = prev; c.high = String(Math.max(Number(c.high), Number(prev))); c.low = String(Math.min(Number(c.low), Number(prev))); filled.push(c); prev = c.close; }
      else filled.push({ time: t, open: prev, high: prev, low: prev, close: prev, volume: "0" });
    }
    return filled.slice(-limit);
  }

  /** Wallet balances from Transfer logs, pool and zero address included (holderEntries drops them). */
  private async loadBalances(token: Address): Promise<Map<string, bigint>> {
    await this.syncHistory();
    return this.balances.get(token.toLowerCase()) ?? new Map();
  }

  private holderEntries(bal: Map<string, bigint>): [string, bigint][] {
    // Not holders: the pool, and the launchpad's own contracts (the factory keeps a few wei of rounding dust).
    const skip = new Set([ADDRESSES.poolManager, ADDRESSES.factory, ADDRESSES.hook, ADDRESSES.router, ADDRESSES.lpHook, ZERO].map((a) => a.toLowerCase()));
    return [...bal.entries()].filter(([a, b]) => b > 0n && !skip.has(a)).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
  }

  async getHolders(token: string, opts?: { limit?: number }): Promise<HolderRecord[]> {
    const [bal, supply] = await Promise.all([this.loadBalances(token as Address), this.pc.readContract({ address: token as Address, abi: tokenAbi, functionName: "totalSupply" }) as Promise<bigint>]);
    const total = Number(supply) / 1e18 || 1e9;
    return this.holderEntries(bal).slice(0, opts?.limit ?? 30)
      .map(([address, b]) => ({ address: address as Address, balance: b.toString(), pct: (Number(b) / 1e18 / total) * 100 }));
  }

  subscribeToTrades(token: string, cb: (t: TradeRecord) => void): () => void {
    const seen = new Set<string>();
    let seeded = false;
    const tick = () => this.loadTrades(token as Address).then((tr) => {
      if (!seeded) { for (const r of tr) seen.add(r.id); seeded = true; return; }
      for (const r of tr) if (!seen.has(r.id)) { seen.add(r.id); cb(r); }
    }).catch(() => undefined);
    void tick();
    const id = setInterval(tick, 15_000);
    return () => clearInterval(id);
  }

  // -- rewards ------------------------------------------------------------

  async rewards(token: Address, account?: Address): Promise<RewardsView> {
    const who = account ?? ZERO;
    const [pending, creatorFees, platformFees, th, tc, tp, creator, balance] = (await this.pc.multicall({ allowFailure: false, contracts: [
      { address: token, abi: tokenAbi, functionName: "pendingRewards", args: [who] },
      { address: token, abi: tokenAbi, functionName: "creatorFees" },
      { address: token, abi: tokenAbi, functionName: "platformFees" },
      { address: token, abi: tokenAbi, functionName: "totalHolderRewards" },
      { address: token, abi: tokenAbi, functionName: "totalCreatorFees" },
      { address: token, abi: tokenAbi, functionName: "totalPlatformFees" },
      { address: token, abi: tokenAbi, functionName: "creator" },
      { address: token, abi: tokenAbi, functionName: "balanceOf", args: [who] },
    ] })) as [bigint, bigint, bigint, bigint, bigint, bigint, Address, bigint];
    await this.loadCores();
    const k = pairScale(this.cores.get(token.toLowerCase())?.pair ?? WETH);
    return { pending: pending * k, creatorFees: creatorFees * k, platformFees: platformFees * k, totalHolder: th * k, totalCreator: tc * k, totalPlatform: tp * k, isCreator: !!account && creator.toLowerCase() === account.toLowerCase(), balance };
  }

  private async routeOf(token: Address): Promise<{ pair: Address; route: Hex | null }> {
    await this.loadCores();
    const pair = this.cores.get(token.toLowerCase())?.pair ?? WETH;
    return { pair, route: routeFor(pair) };
  }

  async claimRewards(token: Address, asEth: boolean): Promise<Hex> {
    const wc = this.wallet();
    const { route } = await this.routeOf(token);
    if (asEth && route === null) throw new Error("No ETH route for this pair; claim in the stock instead.");
    return asEth
      ? wc.writeContract({ address: token, abi: tokenAbi, functionName: "claimRewardsAsEth", args: [0n, route!], chain: wc.chain, account: wc.account! })
      : wc.writeContract({ address: token, abi: tokenAbi, functionName: "claimRewards", chain: wc.chain, account: wc.account! });
  }

  async claimCreatorFees(token: Address, asEth: boolean): Promise<Hex> {
    const wc = this.wallet();
    const { route } = await this.routeOf(token);
    if (asEth && route === null) throw new Error("No ETH route for this pair; claim in the stock instead.");
    return wc.writeContract({ address: token, abi: tokenAbi, functionName: "claimCreatorFees", args: [asEth, 0n, asEth ? route! : "0x"], chain: wc.chain, account: wc.account! });
  }

  async claimPlatformFees(token: Address): Promise<Hex> {
    const wc = this.wallet();
    return wc.writeContract({ address: token, abi: tokenAbi, functionName: "claimPlatformFees", chain: wc.chain, account: wc.account! });
  }

  /** Push the platform share of many coins to the fee recipient in one transaction. */
  async pushPlatformFees(tokens: Address[]): Promise<Hex> {
    const wc = this.wallet();
    return wc.writeContract({ address: ADDRESSES.factory, abi: factoryAbi, functionName: "pushPlatformFees", args: [tokens], chain: wc.chain, account: wc.account! });
  }

  /** Platform fees waiting in each coin, in its pair asset. */
  async platformWaiting(tokens: Address[]): Promise<Map<string, bigint>> {
    if (tokens.length === 0) return new Map();
    const res = await this.pc.multicall({ allowFailure: true, contracts: tokens.map((t) => ({ address: t, abi: tokenAbi, functionName: "platformFees" as const })) });
    await this.loadCores();
    const k = (t: Address) => pairScale(this.cores.get(t.toLowerCase())?.pair ?? WETH);
    return new Map(tokens.map((t, i) => [t.toLowerCase(), res[i].status === "success" ? (res[i].result as bigint) * k(t) : 0n]));
  }

  // -- trading ------------------------------------------------------------

  private async ensureAllowance(erc: Address, spender: Address, amount: bigint) {
    const me = this.me();
    const have = (await this.pc.readContract({ address: erc, abi: erc20Abi, functionName: "allowance", args: [me, spender] })) as bigint;
    if (have >= amount) return;
    const wc = this.wallet();
    const h = await wc.writeContract({ address: erc, abi: erc20Abi, functionName: "approve", args: [spender, 2n ** 256n - 1n], chain: wc.chain, account: wc.account! });
    await this.pc.waitForTransactionReceipt({ hash: h });
  }

  /** Simulate a buy (ETH in) or sell (coins in), returning the exact fill.
   *  Pair-denominated when the pair has no ETH route. */
  async previewSwapOut(token: Address, side: "buy" | "sell", amountIn: bigint): Promise<bigint | null> {
    if (amountIn <= 0n) return 0n;
    const me = this.wc?.account?.address as Address | undefined;
    if (!me) return null;
    const { pair, route } = await this.routeOf(token);
    try {
      if (side === "buy") {
        if (route === null) {
          const { result } = await this.pc.simulateContract({ address: ADDRESSES.router, abi: routerAbi, functionName: "buyWithPair", args: [token, amountIn, 0n], account: me });
          return result as bigint;
        }
        const { result } = await this.pc.simulateContract({ address: ADDRESSES.router, abi: routerAbi, functionName: "buy", args: [token, route, 0n], value: amountIn, account: me });
        return result as bigint;
      }
      if (route === null) {
        const { result } = await this.pc.simulateContract({ address: ADDRESSES.router, abi: routerAbi, functionName: "sellForPair", args: [token, amountIn, 0n], account: me });
        return result as bigint;
      }
      const { result } = await this.pc.simulateContract({ address: ADDRESSES.router, abi: routerAbi, functionName: "sell", args: [token, amountIn, route, 0n], account: me });
      return result as bigint;
    } catch {
      pair;
      return null;
    }
  }

  /** Gas limit for a swap. On coins that pay holders themselves a swap also
   *  pays the next holders in rotation, and who is due can change between the
   *  estimate and the block the trade lands in, so the estimate gets room on
   *  top (unused gas is not charged). Undefined leaves it to the wallet. */
  private async swapGas(call: { functionName: string; args: readonly unknown[]; value?: bigint }): Promise<bigint | undefined> {
    if (!AUTO_SEND) return undefined;
    try {
      const estimate = await this.pc.estimateContractGas({ address: ADDRESSES.router, abi: routerAbi, account: this.me(), ...call } as any);
      return estimate + SWAP_GAS_ROOM;
    } catch {
      return undefined;
    }
  }

  /** Buy with ETH along the pair's route, or with the pair asset when it has none. */
  async buyToken(token: Address, amountIn: bigint, minOut: bigint): Promise<Hex> {
    const wc = this.wallet();
    const { pair, route } = await this.routeOf(token);
    if (route === null) {
      await this.ensureAllowance(pair, ADDRESSES.router, amountIn);
      const call = { functionName: "buyWithPair" as const, args: [token, amountIn, minOut] as const };
      return wc.writeContract({ address: ADDRESSES.router, abi: routerAbi, ...call, gas: await this.swapGas(call), chain: wc.chain, account: wc.account! });
    }
    const call = { functionName: "buy" as const, args: [token, route, minOut] as const, value: amountIn };
    return wc.writeContract({ address: ADDRESSES.router, abi: routerAbi, ...call, gas: await this.swapGas(call), chain: wc.chain, account: wc.account! });
  }

  /** Sell for ETH along the pair's route, or for the pair asset when it has none. */
  async sellToken(token: Address, amountIn: bigint, minOut: bigint): Promise<Hex> {
    const wc = this.wallet();
    const { route } = await this.routeOf(token);
    await this.ensureAllowance(token, ADDRESSES.router, amountIn);
    if (route === null) {
      const call = { functionName: "sellForPair" as const, args: [token, amountIn, minOut] as const };
      return wc.writeContract({ address: ADDRESSES.router, abi: routerAbi, ...call, gas: await this.swapGas(call), chain: wc.chain, account: wc.account! });
    }
    const call = { functionName: "sell" as const, args: [token, amountIn, route, minOut] as const };
    return wc.writeContract({ address: ADDRESSES.router, abi: routerAbi, ...call, gas: await this.swapGas(call), chain: wc.chain, account: wc.account! });
  }

  // -- launch -------------------------------------------------------------

  /** The launch call's first argument: on the second contract set it carries the creator's fee choices. */
  private launchParams(p: { name: string; symbol: string; metadataURI: string; fees?: LaunchFees }, pair: Address) {
    const base = { name: p.name, symbol: p.symbol, metadataURI: p.metadataURI, pair };
    if (!PAD2) return base;
    if (!p.fees) throw new Error("Choose the trade fee and how it is divided.");
    return { ...base, ...p.fees };
  }

  async createToken(p: { name: string; symbol: string; metadataURI: string; pair: Address; devBuyWei?: bigint; fees?: LaunchFees }): Promise<Hex> {
    const wc = this.wallet();
    const pair = p.pair.toLowerCase() as Address;
    const route = routeFor(pair);
    const dev = p.devBuyWei ?? 0n;
    if (dev > 0n && route === null) throw new Error("This pair has no ETH route, so a first buy is not possible. Launch without one.");
    const salt = new Uint8Array(32);
    crypto.getRandomValues(salt);
    const saltHex = `0x${Array.from(salt, (b) => b.toString(16).padStart(2, "0")).join("")}` as Hex;
    return wc.writeContract({
      address: ADDRESSES.factory, abi: (PAD2 ? pad2.factoryAbi : factoryAbi) as typeof factoryAbi, functionName: "launch",
      args: [this.launchParams(p, pair), saltHex, route ?? "0x"],
      value: dev > 0n ? dev : undefined, chain: wc.chain, account: wc.account!,
    });
  }

  /** Gas estimate for a launch, so the form can warn before a wallet prompt. */
  async estimateLaunch(p: { name: string; symbol: string; metadataURI: string; pair: Address; devBuyWei?: bigint; fees?: LaunchFees }, from: Address): Promise<bigint> {
    const pair = p.pair.toLowerCase() as Address;
    return this.pc.estimateContractGas({
      address: ADDRESSES.factory, abi: (PAD2 ? pad2.factoryAbi : factoryAbi) as typeof factoryAbi, functionName: "launch",
      args: [this.launchParams(p, pair), `0x${"11".repeat(32)}` as Hex, routeFor(pair) ?? "0x"],
      value: p.devBuyWei ?? 0n, account: from,
    });
  }

  // -- admin --------------------------------------------------------------

  async config(): Promise<ConfigView> {
    if (PAD2) {
      const [admin, owner, feeRecipient, paused, platformBps, converter, total] = (await this.pc.multicall({ allowFailure: false, contracts: (["admin", "owner", "feeRecipient", "launchesPaused", "PLATFORM_BPS", "converter", "totalTokens"] as const).map((functionName) => ({ address: ADDRESSES.factory, abi: pad2.factoryAbi, functionName })) })) as [Address, Address, Address, boolean, number, Address, bigint];
      return { admin, owner, feeRecipient, paused, taxBps: 0, creatorBps: 0, holderBps: 0, platformBps: Number(platformBps), ethUsd: await this.ethUsd(), converter, totalTokens: Number(total) };
    }
    const [admin, owner, feeRecipient, paused, taxBps, creatorBps, holderBps, converter, total] = (await this.pc.multicall({ allowFailure: false, contracts: [
      { address: ADDRESSES.factory, abi: factoryAbi, functionName: "admin" },
      { address: ADDRESSES.factory, abi: factoryAbi, functionName: "owner" },
      { address: ADDRESSES.factory, abi: factoryAbi, functionName: "feeRecipient" },
      { address: ADDRESSES.factory, abi: factoryAbi, functionName: "launchesPaused" },
      { address: ADDRESSES.factory, abi: factoryAbi, functionName: "TAX_BPS" },
      { address: ADDRESSES.factory, abi: factoryAbi, functionName: "CREATOR_BPS" },
      { address: ADDRESSES.factory, abi: factoryAbi, functionName: "HOLDER_BPS" },
      { address: ADDRESSES.factory, abi: factoryAbi, functionName: "converter" },
      { address: ADDRESSES.factory, abi: factoryAbi, functionName: "totalTokens" },
    ] })) as [Address, Address, Address, boolean, number, number, number, Address, bigint];
    return { admin, owner, feeRecipient, paused, taxBps: Number(taxBps), creatorBps: Number(creatorBps), holderBps: Number(holderBps), ethUsd: await this.ethUsd(), converter, totalTokens: Number(total) };
  }

  async adminCall(fn: "pause" | "resume" | "setFeeRecipient" | "setQuoteAsset" | "collect", args: unknown[] = []): Promise<Hex> {
    const wc = this.wallet();
    return wc.writeContract({ address: ADDRESSES.factory, abi: factoryAbi, functionName: fn as any, args: args as any, chain: wc.chain, account: wc.account! });
  }

  /** Holders of a coin with unclaimed rewards, largest first (in pair-asset wei). */
  async holdersWithPending(token: Address): Promise<{ address: Address; pending: bigint }[]> {
    const holders = await this.getHolders(token, { limit: 2000 });
    if (holders.length === 0) return [];
    const out: { address: Address; pending: bigint }[] = [];
    for (let i = 0; i < holders.length; i += 200) {
      const chunk = holders.slice(i, i + 200);
      const res = (await this.pc.multicall({ allowFailure: true, contracts: chunk.map((h) => ({ address: token, abi: tokenAbi, functionName: "pendingRewards", args: [h.address] })) })) as { status: string; result?: bigint }[];
      await this.loadCores();
      const k = pairScale(this.cores.get(token.toLowerCase())?.pair ?? WETH);
      res.forEach((r, j) => { if (r.status === "success" && (r.result ?? 0n) > 0n) out.push({ address: chunk[j].address, pending: r.result! * k }); });
    }
    return out.sort((a, b) => (b.pending > a.pending ? 1 : b.pending < a.pending ? -1 : 0));
  }

  /** Push rewards to many holders in one transaction via Multicall3 (claimFor is permissionless). */
  async pushRewards(token: Address, holders: Address[]): Promise<Hex> {
    const wc = this.wallet();
    const calls = (allowFailure: boolean) => holders.map((h) => ({ target: token, allowFailure, callData: encodeFunctionData({ abi: tokenAbi, functionName: "claimFor", args: [h] }) }));
    // One holder's failure must not undo the rest, so failures are allowed. A
    // wallet's own gas estimate for such a call comes out too low (it settles
    // for an amount at which the claims run out of gas and "fail" quietly), so
    // the gas is measured with failures not allowed, or budgeted per holder.
    let gas: bigint;
    try {
      gas = ((await this.pc.estimateContractGas({ address: MULTICALL3, abi: multicall3Abi, functionName: "aggregate3", args: [calls(false)], account: wc.account! })) * 13n) / 10n + 50_000n;
    } catch {
      gas = 150_000n + 160_000n * BigInt(holders.length);
    }
    return wc.writeContract({ address: MULTICALL3, abi: multicall3Abi, functionName: "aggregate3", args: [calls(true)], gas, chain: wc.chain, account: wc.account! });
  }

  // -- LP coins -------------------------------------------------------------

  private deadline(): bigint {
    return BigInt(Math.floor(Date.now() / 1000) + 20 * 60);
  }

  /** Positions by id: what each holds now and its unclaimed rewards. */
  private async lpRead(ids: bigint[]): Promise<LpPosition[]> {
    if (ids.length === 0) return [];
    const out: LpPosition[] = [];
    for (let i = 0; i < ids.length; i += 150) {
      const part = ids.slice(i, i + 150);
      const calls = part.flatMap((id) => [
        { address: ADDRESSES.lpHook, abi: lpHookAbi as any, functionName: "positionValue", args: [id] },
        { address: ADDRESSES.lpPositions, abi: lpPositionsAbi as any, functionName: "ownerOf", args: [id] },
      ]);
      const res = (await this.pc.multicall({ allowFailure: true, contracts: calls as any })) as { status: string; result?: unknown }[];
      part.forEach((id, j) => {
        const v = res[2 * j], o = res[2 * j + 1];
        if (v.status !== "success" || o.status !== "success") return;
        const [coin, liquidity, eth, coins, reward] = v.result as readonly [Address, bigint, bigint, bigint, bigint];
        if (liquidity === 0n) return;
        out.push({ id, coin: coin.toLowerCase() as Address, owner: (o.result as Address).toLowerCase() as Address, liquidity, eth, coins, reward });
      });
    }
    return out;
  }

  /** The LP positions a wallet holds, across every LP coin. */
  async lpPositionsOf(account: Address): Promise<LpPosition[]> {
    if (!LP_ON) return [];
    const ids = (await this.pc.readContract({ address: ADDRESSES.lpPositions, abi: lpPositionsAbi, functionName: "idsOf", args: [account] })) as readonly bigint[];
    return this.lpRead([...ids]);
  }

  /** Every open position in one LP coin, largest first (the newest 600 positions overall are searched). */
  async lpPositionsOfCoin(coin: Address): Promise<LpPosition[]> {
    if (!LP_ON) return [];
    const next = (await this.pc.readContract({ address: ADDRESSES.lpPositions, abi: lpPositionsAbi, functionName: "nextId" })) as bigint;
    const from = next > 601n ? next - 600n : 1n;
    const all: bigint[] = [];
    for (let id = from; id < next; id++) all.push(id);
    const rows = (await this.pc.multicall({ allowFailure: true, contracts: all.map((id) => ({ address: ADDRESSES.lpHook, abi: lpHookAbi as any, functionName: "positionOf", args: [id] })) as any })) as { status: string; result?: unknown }[];
    const mine = all.filter((_, i) => rows[i].status === "success" && String((rows[i].result as readonly [Address, bigint, bigint])[0]).toLowerCase() === coin.toLowerCase() && (rows[i].result as readonly [Address, bigint, bigint])[1] > 0n);
    const list = await this.lpRead(mine);
    return list.sort((a, b) => (b.liquidity > a.liquidity ? 1 : b.liquidity < a.liquidity ? -1 : 0));
  }

  /** Simulate a position buy: the liquidity it would get, or null when it would fail. */
  async lpPreviewBuy(coin: Address, value: bigint): Promise<bigint | null> {
    const me = this.wc?.account?.address as Address | undefined;
    if (!me || value <= 0n) return null;
    try {
      const { result } = await this.pc.simulateContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "buy", args: [coin, me, 0n, this.deadline()], value, account: me });
      return (result as readonly [bigint, bigint])[1];
    } catch { return null; }
  }

  /** Buy an LP position with `value` ETH. The buy is simulated first and sent
   *  with a 1% floor on the liquidity, so a sandwich makes it fail instead of costing the buyer. */
  async lpBuy(coin: Address, value: bigint): Promise<Hex> {
    const wc = this.wallet();
    const sim = await this.lpPreviewBuy(coin, value);
    if (!sim) throw new Error("Could not quote this buy. Try again in a moment.");
    return wc.writeContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "buy", args: [coin, this.me(), (sim * 99n) / 100n, this.deadline()], value, chain: wc.chain, account: wc.account! });
  }

  /** Coins out to ETH at the spot price, less the 3% fee (a sell moves the price, so the fill is a little lower). */
  async lpQuoteSell(coin: Address, amount: bigint): Promise<bigint> {
    const sqrtP = await this.slot0(this.lpPoolId(coin));
    if (sqrtP === 0n) return 0n;
    return (amount * Q96 * Q96 / (sqrtP * sqrtP)) * 97n / 100n;
  }

  /** Sell coins for ETH through the LP hook (approves it first when needed); simulated, then sent with a 2% floor. */
  async lpSell(coin: Address, amount: bigint): Promise<Hex> {
    const wc = this.wallet();
    await this.ensureAllowance(coin, ADDRESSES.lpHook, amount);
    const { result } = await this.pc.simulateContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "sell", args: [coin, amount, 0n, this.me(), this.deadline()], account: this.me() });
    const floor = ((result as bigint) * 98n) / 100n;
    return wc.writeContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "sell", args: [coin, amount, floor, this.me(), this.deadline()], chain: wc.chain, account: wc.account! });
  }

  /** Close a position: its ETH and coins (or all of it as ETH) and its rewards go to the owner.
   *  Simulated first and sent with a 2% floor on what comes out, so a sandwich makes it fail. */
  async lpExit(id: bigint, toEth: boolean): Promise<Hex> {
    const wc = this.wallet();
    const { result } = await this.pc.simulateContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "exit", args: [id, toEth, 0n, 0n, this.deadline()], account: this.me() });
    const [eth, coins] = result as readonly [bigint, bigint, bigint];
    return wc.writeContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "exit", args: [id, toEth, (eth * 98n) / 100n, (coins * 98n) / 100n, this.deadline()], chain: wc.chain, account: wc.account! });
  }

  async lpClaim(id: bigint): Promise<Hex> {
    const wc = this.wallet();
    return wc.writeContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "claim", args: [id], chain: wc.chain, account: wc.account! });
  }

  /** Launch an LP coin; ETH sent is the creator's first position. */
  async lpLaunch(p: { name: string; symbol: string; metadataURI: string; devBuyWei?: bigint }): Promise<Hex> {
    const wc = this.wallet();
    const value = p.devBuyWei ?? 0n;
    return wc.writeContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "launch", args: [p.name, p.symbol, p.metadataURI, 0n], value: value > 0n ? value : undefined, chain: wc.chain, account: wc.account! });
  }

  async lpEstimateLaunch(p: { name: string; symbol: string; metadataURI: string; devBuyWei?: bigint }, from: Address): Promise<bigint> {
    return this.pc.estimateContractGas({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "launch", args: [p.name, p.symbol, p.metadataURI, 0n], value: p.devBuyWei ?? 0n, account: from });
  }

  /** The LP hook's settings and what it holds, for the admin page. */
  async lpConfig(): Promise<{ admin: Address; feeRecipient: Address; paused: boolean; platformFees: bigint; fallbackUsd: number; ethUsd: number; coins: number; positions: number; balance: bigint }> {
    const h = { address: ADDRESSES.lpHook, abi: lpHookAbi as any };
    const r = (await this.pc.multicall({ allowFailure: true, contracts: [
      { ...h, functionName: "admin" }, { ...h, functionName: "feeRecipient" }, { ...h, functionName: "launchesPaused" }, { ...h, functionName: "platformFees" },
      { ...h, functionName: "ethUsdFallback8" }, { ...h, functionName: "ethUsdPrice" }, { ...h, functionName: "coinCount" },
      { address: ADDRESSES.lpPositions, abi: lpPositionsAbi as any, functionName: "nextId" },
    ] as any })) as { status: string; result?: unknown }[];
    const v = (i: number, d: unknown) => (r[i].status === "success" ? r[i].result : d);
    return {
      admin: v(0, ZERO) as Address, feeRecipient: v(1, ZERO) as Address, paused: !!v(2, false), platformFees: v(3, 0n) as bigint,
      fallbackUsd: Number(v(4, 0n)) / 1e8, ethUsd: Number(v(5, 0n)) / 1e8, coins: Number(v(6, 0n)), positions: Math.max(0, Number(v(7, 1n)) - 1),
      balance: await this.pc.getBalance({ address: ADDRESSES.lpHook }),
    };
  }

  /** Admin-only LP hook settings; collectPlatformFees anyone may call (it pays the fee recipient). */
  async lpAdminCall(fn: "setLaunchesPaused" | "setFeeRecipient" | "setEthUsdFallback" | "collectPlatformFees" | "collect", args: unknown[] = []): Promise<Hex> {
    const wc = this.wallet();
    return wc.writeContract({ address: ADDRESSES.lpHook, abi: lpHookAbi as any, functionName: fn, args: args as any, chain: wc.chain, account: wc.account! });
  }

  /** Live fee bps for a coin right now (base plus any anti-snipe surcharge). */
  async feeNow(token: Address): Promise<{ total: number; base: number }> {
    await this.loadCores();
    const core = this.cores.get(token.toLowerCase());
    if (!core) return { total: 0, base: 0 };
    if (core.lp) {
      const [t, b] = (await this.pc.readContract({ address: ADDRESSES.lpHook, abi: lpHookAbi, functionName: "feeBpsNow", args: [core.address] })) as readonly [number, number];
      return { total: Number(t), base: Number(b) };
    }
    const [total, base] = (await this.pc.readContract({ address: ADDRESSES.hook, abi: hookAbi, functionName: "feeBpsNow", args: [core.poolId, ADDRESSES.router] })) as readonly [number, number];
    return { total: Number(total), base: Number(base) };
  }
}

export let client = new StockPadClient(publicClient);
/** Swap the live client for another (the preview build's sample-data client). */
export function setClient(c: StockPadClient) { client = c; }
