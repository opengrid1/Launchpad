import { createPublicClient, decodeEventLog, encodeAbiParameters, encodeEventTopics, fallback, http, pad, parseAbi, type Address, type Hex } from "viem";
import abis from "./abis.json";
import dep from "./deployment.json";
import { PAIRS } from "../pairs";
import { ETH_USD, RULES, setEthUsd, SUPPLY, type CoinView, type Ev, type Pace, type Tick } from "../sim/engine";

/** The Inkbeat contracts on Ink (contracts/deployments/ink-inkbeat.json). */
export const ADDR = {
  hook: dep.hook as Address,
  factory: dep.factory as Address,
  router: dep.router as Address,
  poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32" as Address,
  stateView: "0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990" as Address,
  /** The programmable fees contract (InkbeatFees), or empty while there is none. */
  fees: ((dep as { fees?: string }).fees ?? "") as Address | "",
};
/** One set of the launchpad's contracts. `locked`: its factory cannot take a coin's launch liquidity out. */
export interface ContractSet { hook: Address; factory: Address; router: Address; fees: Address | ""; locked: boolean }
type RawSet = { hook: string; factory: string; router: string; fees?: string; locked?: boolean };
const asSet = (r: RawSet): ContractSet => ({ hook: r.hook as Address, factory: r.factory as Address, router: r.router as Address, fees: (r.fees ?? "") as Address | "", locked: !!r.locked });
/** The set coins are launched on now, then the earlier sets whose coins are still shown and traded here. */
export const SETS: ContractSet[] = [asSet(dep as RawSet), ...(((dep as { earlier?: RawSet[] }).earlier ?? []).map(asSet))];
export const HIDDEN = new Set<string>(dep.hidden);
/** The launchpad's own coin, in lower case. */
export const OFFICIAL: string = (dep as { official?: string }).official ?? "";
export const ZERO = "0x0000000000000000000000000000000000000000" as Address;
export const EXPLORER = "https://explorer.inkonchain.com";
export const ABI = abis as { hook: any[]; factory: any[]; router: any[]; token: any[]; admin: any[]; fees: any[] };

const RPC = "https://rpc-gel.inkonchain.com", LOG_RPC = "https://rpc-qnd.inkonchain.com";
const chain = { id: 57073, name: "Ink", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;
/** Reads go out together, one request for a coin's whole state. */
export const client = createPublicClient({ chain, transport: fallback([http(RPC, { batch: { wait: 20 } }), http(LOG_RPC, { batch: { wait: 20 } })]) });

const SWAP = parseAbi(["event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)"]);
const STATE = parseAbi(["function getLiquidity(bytes32 poolId) view returns (uint128)"]);
const SWAP_TOPIC = encodeEventTopics({ abi: SWAP, eventName: "Swap" })[0] as Hex;
const HOOK_EVENTS = ["Ticked", "Caught", "Burned", "Released"] as const;
const HOOK_TOPICS = HOOK_EVENTS.map((eventName) => encodeEventTopics({ abi: ABI.hook, eventName })[0] as Hex);

/** The log endpoint that allows this much serves 10,000 blocks a query; the other one, 1,000. */
const SPAN = 10_000n;
/** Coins sent here can never be moved: no one holds its key. */
export const DEAD = "0x000000000000000000000000000000000000dEaD" as Address;

/** A coin's trades are read from this far back at most: two days of one-second blocks. */
const WINDOW = 172_800n;

/** What has been read once is not asked for again: a span of past blocks does not change. */
const logCache = new Map<string, any[]>();

async function rpcLogs(url: string, filter: { address: Address; topics: (Hex | Hex[] | null)[] }, from: bigint, to: bigint): Promise<any[]> {
  const key = `${filter.address}${JSON.stringify(filter.topics)}${from}-${to}`, hit = logCache.get(key);
  if (hit) return hit;
  // A public endpoint refuses a request now and then (429), a phone's more often: wait and ask again, up to four times.
  for (let i = 0; ; i++) {
    let res: Response | undefined;
    try { res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ ...filter, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }] }) }); } catch (e) { if (i >= 3) throw e; }
    if (res?.ok) {
      const body = await res.json();
      if (body.error) throw new Error(body.error.message ?? "log query refused");
      if (logCache.size > 4000) logCache.clear();
      logCache.set(key, body.result);
      return body.result;
    }
    if (i >= 3) throw new Error(`log query refused (${res?.status ?? "no answer"})`);
    await new Promise((r) => setTimeout(r, 400 * 2 ** i + Math.random() * 300));
  }
}

/** Every matching log in [from, to], in chain order. */
async function logs(filter: { address: Address; topics: (Hex | Hex[] | null)[] }, from: bigint, to: bigint): Promise<any[]> {
  if (from > to) return [];
  const spans: [bigint, bigint][] = [];
  for (let a = from; a <= to; a += SPAN) spans.push([a, a + SPAN - 1n > to ? to : a + SPAN - 1n]);
  const out: any[][] = new Array(spans.length);
  let next = 0;
  const work = async () => {
    for (let i = next++; i < spans.length; i = next++) {
      try { out[i] = await rpcLogs(LOG_RPC, filter, spans[i][0], spans[i][1]); }
      catch {
        // The narrower endpoint, a thousand blocks at a time.
        const part: any[] = [];
        for (let a = spans[i][0]; a <= spans[i][1]; a += 1000n) part.push(...(await rpcLogs(RPC, filter, a, a + 999n > spans[i][1] ? spans[i][1] : a + 999n)));
        out[i] = part;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, spans.length) }, work));
  return out.flat();
}

const num = (v: bigint) => Number(v) / 1e18;
const Q96 = 2 ** 96;

/** What the site knows of a launched coin that never changes. */
export interface Listing {
  address: Address; name: string; symbol: string; about: string; image: string; x: string; site: string; tg: string;
  creator: Address; pair: Address; pairTicker: string; taxBps: number; createdAt: number; poolId: Hex; pairIs0: boolean;
  /** The set of contracts the coin lives on. */
  set: ContractSet;
}

const safeUrl = (v: unknown) => (typeof v === "string" && /^https:\/\/[^\s"'<>]{3,200}$/.test(v) ? v : "");
const safeImage = (v: unknown) => (typeof v === "string" && (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) || /^https:\/\/[^\s"'<>]{3,300}$/.test(v)) ? v : "");

export async function readListing(address: Address, set: ContractSet): Promise<Listing> {
  const token = { address, abi: ABI.token } as const;
  const [name, symbol, uri, listing, px] = await Promise.all([
    client.readContract({ ...token, functionName: "name" }) as Promise<string>,
    client.readContract({ ...token, functionName: "symbol" }) as Promise<string>,
    client.readContract({ ...token, functionName: "metadataURI" }) as Promise<string>,
    client.readContract({ address: set.factory, abi: ABI.factory, functionName: "listings", args: [address] }) as Promise<[Address, Address, number, bigint, Hex]>,
    client.readContract({ address: set.hook, abi: ABI.hook, functionName: "sqrtPriceOf", args: [address] }) as Promise<[bigint, boolean]>,
  ]);
  // The coin's own text is whatever its creator wrote: it is shown as text, and only https links and images are kept.
  let meta: Record<string, unknown> = {};
  try { const parsed = JSON.parse(uri); if (parsed && typeof parsed === "object") meta = parsed; } catch { /* not JSON: no description */ }
  const pair = listing[1];
  return {
    address, name: String(name).slice(0, 40), symbol: String(symbol).slice(0, 12),
    about: typeof meta.description === "string" ? meta.description.slice(0, 500) : "",
    image: safeImage(meta.image), x: safeUrl(meta.x), site: safeUrl(meta.website), tg: safeUrl(meta.telegram),
    creator: listing[0], pair, pairTicker: pair === ZERO ? "ETH" : PAIRS.find((p) => p.address.toLowerCase() === pair.toLowerCase())?.ticker ?? "stock",
    taxBps: Number(listing[2]), createdAt: Number(listing[3]), poolId: listing[4], pairIs0: px[1], set,
  };
}

/** Every coin the factories have launched, the earliest set first and oldest first within a set, without the test launches. */
export async function readCoinAddresses(): Promise<{ address: Address; set: ContractSet }[]> {
  const perSet = await Promise.all([...SETS].reverse().map(async (set) => {
    const n = Number(await client.readContract({ address: set.factory, abi: ABI.factory, functionName: "totalTokens" }));
    const all = await Promise.all(Array.from({ length: n }, (_, i) => client.readContract({ address: set.factory, abi: ABI.factory, functionName: "allTokens", args: [BigInt(i)] }) as Promise<Address>));
    return all.filter((a) => !HIDDEN.has(a.toLowerCase())).map((address) => ({ address, set }));
  }));
  return perSet.flat();
}

/** USD per ETH and per whole pair token, as the factory prices them. Asked once a minute at most. */
const usd = new Map<string, { at: number; v: number }>();
async function pairUsd(pair: Address, factory: Address = ADDR.factory): Promise<number> {
  const key = factory + pair, hit = usd.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.v;
  const v = Number(await client.readContract({ address: factory, abi: ABI.factory, functionName: "pairUsdPrice", args: [pair] })) / 1e8;
  usd.set(key, { at: Date.now(), v });
  if (pair === ZERO) setEthUsd(v);
  return v;
}

/** The router's route from ETH to a pair: empty for ETH itself; through Ink's stock pools otherwise; null when there is none. */
export function routeFor(pair: Address): Hex | null {
  if (pair === ZERO) return "0x";
  const WETH = "0x4200000000000000000000000000000000000006", USDC = "0x2d270e6886d130d724215a266106e6832161eaed", USDG = "0xe343167631d89b6ffc58b88d6b7fb0228795491d";
  const SPY = "0xe7e553cd128f0011777323a0b44a7b96ea1cb540", QQQ = "0x4c1ae29c159838fc1b224636e28e086eb69101f7", HOOK = "0xe449e013004db4a5681e9622ca10c5ba0ea610cc";
  const p = pair.toLowerCase();
  if (!PAIRS.find((x) => x.address.toLowerCase() === p)?.ethRoute) return null;
  // SPY and QQQ trade against USDG, the other stocks against SPY, and ETH reaches USDG through USDC.
  const tokens = [WETH, USDC, USDG, ...(p === SPY || p === QQQ ? [] : [SPY]), p];
  const path = tokens.slice(1).map((t, i) => { const [currency0, currency1] = (BigInt(tokens[i]) < BigInt(t) ? [tokens[i], t] : [t, tokens[i]]) as [Address, Address]; return { currency0, currency1, fee: 0x800000, tickSpacing: 1, hooks: HOOK as Address }; });
  return encodeAbiParameters([{ type: "bytes" }, { type: "address[]" }, { type: "tuple[]", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] }], ["0x", [], path]);
}

/**
 * A launched coin as the chain has it: its pool, its reserve and its trades. It has the same face as the
 * simulation of a sample coin, so the pages draw both alike. Every amount is in ETH: a coin paired with a
 * stock is shown in ETH at the factory's prices of the two.
 */
export class ChainCoin implements CoinView {
  price = 0;
  burned = 0;
  reserveEth = 0;
  reserveCoins = 0;
  burnBudget = 0;
  tot = { fees: 0, toReserve: 0, creator: 0, platform: 0, burnSpent: 0, volPeople: 0, volReserve: 0, trades: 0, catches: 0, releases: 0, burns: 0, ticks: 0 };
  events: Ev[] = [];
  ticks: Tick[] = [];
  /** Whether the trades shown go back to the coin's launch (or only two days). */
  whole = true;
  loaded = false;

  /** ETH per unit of the pair. */
  private k = 1;
  private liquidity = 0;
  private sqrt = 0;
  private r = { lastTick: 0, lastPeople: 0, buyWindowUntil: 0, caughtAt: 0, refLo: 0, refHi: 0 };
  private releaseMinBuy: number = RULES.releaseMinBuy;
  private nextBlock = 0n;
  private busy: Promise<void> | null = null;

  constructor(readonly listing: Listing) {}

  /** `burned` is everything out of circulation for good: destroyed coins and coins at the dead address. */
  destroyed = 0;
  dead = 0;
  get supplyLeft() { return SUPPLY - this.destroyed; }
  get marketCapUsd() { return this.price * this.supplyLeft * ETH_USD; }
  get reserveCoinValue() { return this.reserveCoins * this.price; }

  /** The coin's price in ETH at a sqrt price of its pool. */
  private priceAt(sqrtX96: bigint | number) {
    const s = Number(sqrtX96) / Q96, ratio = s * s;
    return (this.listing.pairIs0 ? 1 / ratio : ratio) * this.k;
  }

  /** Read the coin's state and the trades since the last read. One read at a time. */
  refresh(): Promise<void> {
    this.busy ??= this.read().finally(() => { this.busy = null; });
    return this.busy;
  }

  private async read() {
    const { address, pair, poolId, set } = this.listing;
    const token = { address, abi: ABI.token } as const;
    const [ethUsd, pUsd, head, reserve, px, supply, fr, fc, fp, liq, limits, atDead] = await Promise.all([
      pairUsd(ZERO, set.factory), pairUsd(pair, set.factory), client.getBlock(),
      client.readContract({ address: set.hook, abi: ABI.hook, functionName: "reserveOf", args: [address] }) as Promise<[any, bigint]>,
      client.readContract({ address: set.hook, abi: ABI.hook, functionName: "sqrtPriceOf", args: [address] }) as Promise<[bigint, boolean]>,
      client.readContract({ ...token, functionName: "totalSupply" }) as Promise<bigint>,
      client.readContract({ ...token, functionName: "totalReserveFees" }) as Promise<bigint>,
      client.readContract({ ...token, functionName: "totalCreatorFees" }) as Promise<bigint>,
      client.readContract({ ...token, functionName: "totalPlatformFees" }) as Promise<bigint>,
      client.readContract({ address: ADDR.stateView, abi: STATE, functionName: "getLiquidity", args: [poolId] }) as Promise<bigint>,
      client.readContract({ address: set.hook, abi: ABI.hook, functionName: "limitsOf", args: [address] }) as Promise<any>,
      client.readContract({ ...token, functionName: "balanceOf", args: [DEAD] }) as Promise<bigint>,
    ]);
    this.k = pUsd / ethUsd;
    const k = this.k, r = reserve[0];

    // The trades, from where the last read stopped.
    const to = head.number;
    if (this.nextBlock === 0n) {
      const launch = to - BigInt(Math.max(0, Number(head.timestamp) - this.listing.createdAt)) - 5n;
      const floor = to > WINDOW ? to - WINDOW : 0n;
      this.whole = launch >= floor;
      this.nextBlock = this.whole ? (launch > 0n ? launch : 0n) : floor;
    }
    const tokenTopic = pad(address);
    const [swaps, own] = await Promise.all([
      logs({ address: ADDR.poolManager, topics: [SWAP_TOPIC, poolId] }, this.nextBlock, to),
      logs({ address: set.hook, topics: [HOOK_TOPICS, tokenTopic] }, this.nextBlock, to),
    ]);
    this.nextBlock = to + 1n;
    const all = [...swaps, ...own].sort((a, b) => Number(BigInt(a.blockNumber) - BigInt(b.blockNumber)) || Number(BigInt(a.logIndex) - BigInt(b.logIndex)));
    const tax = this.listing.taxBps / 10_000, hook = set.hook.toLowerCase();
    let last = this.ticks.length ? this.ticks[this.ticks.length - 1].p : 0;
    for (const l of all) {
      const t = Number(BigInt(l.blockTimestamp ?? "0x0")) || Number(head.timestamp) - Number(to - BigInt(l.blockNumber));
      const id = Number(BigInt(l.blockNumber)) * 10_000 + Number(BigInt(l.logIndex));
      const push = (kind: Ev["kind"], dir: 1 | -1, eth: number, coins: number, price: number, by = "") => {
        this.events.push({ id, t, kind, dir, eth, coins, price, move: last > 0 ? price / last - 1 : 0, by });
        if (kind === "buy" || kind === "sell") { this.tot.volPeople += eth; this.tot.trades++; } else this.tot.volReserve += eth;
      };
      if (l.address.toLowerCase() === ADDR.poolManager.toLowerCase()) {
        const { args } = decodeEventLog({ abi: SWAP, data: l.data, topics: l.topics }) as any;
        const price = this.priceAt(args.sqrtPriceX96);
        // The reserve's own swaps are told by the hook's events that follow them; here they only move the price.
        if (String(args.sender).toLowerCase() !== hook) {
          const dPair = this.listing.pairIs0 ? args.amount0 : args.amount1, dCoin = this.listing.pairIs0 ? args.amount1 : args.amount0;
          const paid = num(dPair < 0n ? -dPair : dPair) * k, coins = num(dCoin < 0n ? -dCoin : dCoin);
          // A buyer's fee came off before the pool saw the rest; a seller's comes off what the pool paid out.
          if (dPair < 0n) push("buy", 1, paid / (1 - tax), coins, price); else if (dPair > 0n) push("sell", -1, paid, coins, price);
        }
        this.ticks.push({ t, p: price });
        last = price;
      } else {
        const { eventName, args } = decodeEventLog({ abi: ABI.hook, data: l.data, topics: l.topics }) as any;
        if (eventName === "Ticked") { push("tick", args.buy ? 1 : -1, num(args.pairAmount) * k, num(args.coinAmount), last); this.tot.ticks++; }
        else if (eventName === "Caught") { push("catch", 1, num(args.pairSpent) * k, num(args.coinsBought), last); this.tot.catches++; }
        else if (eventName === "Released") { push("release", -1, num(args.pairReceived) * k, num(args.coinsSold), last); this.tot.releases++; }
        else if (eventName === "Burned") { push("burn", 1, num(args.pairSpent) * k, num(args.coinsBought), last); this.tot.burns++; this.tot.burnSpent += num(args.pairSpent) * k; }
      }
    }
    if (this.events.length > 14_000) this.events.splice(0, this.events.length - 12_000);
    if (this.ticks.length > 30_000) this.ticks.splice(0, this.ticks.length - 26_000);

    this.sqrt = Number(px[0]) / Q96;
    this.liquidity = num(liq);
    this.price = this.priceAt(px[0]);
    // A coin nobody has traded still has a price: one point, at its launch.
    if (!this.ticks.length) this.ticks.push({ t: this.listing.createdAt, p: this.price });
    this.destroyed = SUPPLY - num(supply);
    this.dead = num(atDead);
    this.burned = this.destroyed + this.dead;
    this.reserveEth = num(r.cash) * k;
    this.reserveCoins = num(r.coins);
    this.burnBudget = num(r.burnBudget) * k;
    this.tot.toReserve = num(fr) * k; this.tot.creator = num(fc) * k; this.tot.platform = num(fp) * k;
    this.tot.fees = this.tot.toReserve + this.tot.creator + this.tot.platform;
    this.r = { lastTick: Number(r.lastTick), lastPeople: Number(r.lastPeople), buyWindowUntil: Number(r.buyWindowUntil), caughtAt: Number(r.caughtAt), refLo: this.priceAt(r.refLo), refHi: this.priceAt(r.refHi) };
    this.releaseMinBuy = num(limits.releaseMinBuy) * k;
    this.loaded = true;
  }

  /** How often the reserve ticks at time `t`, by the contract's own rule, from the trades read so far. */
  pace(t: number): Pace {
    const seconds = new Set<number>();
    let mine = 0, theirs = 0;
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i];
      if (e.t <= t - 600) break;
      if (e.kind === "tick") mine += e.eth;
      else if (e.kind === "buy" || e.kind === "sell") { theirs += e.eth; if (e.t > t - 60) seconds.add(Math.floor(e.t)); }
    }
    const activeSeconds = seconds.size, share = theirs > 0 ? mine / theirs : mine > 0 ? Infinity : 0, since = t - this.r.lastPeople;
    if (activeSeconds >= RULES.activeSeconds) return share >= RULES.tickVolumeCap ? { every: RULES.tickSlowed, level: "slowed", activeSeconds, share } : { every: RULES.tickActive, level: "active", activeSeconds, share };
    if (since <= 60) return { every: RULES.tickRecent, level: "recent", activeSeconds, share };
    if (since <= 3600) return { every: RULES.tickHour, level: "calm", activeSeconds, share };
    return { every: RULES.tickIdle, level: "idle", activeSeconds, share };
  }

  nextTick() { return this.r.lastTick + this.pace(Date.now() / 1000).every; }

  /** The trade fee right now: the coin's own, plus the surcharge of its first 20 seconds. */
  feeNow(t = Date.now() / 1000) {
    const base = this.listing.taxBps / 10_000, age = t - this.listing.createdAt;
    return age >= 20 ? base : base + (0.99 - base) * (1 - Math.max(0, age) / 20);
  }

  /**
   * What a trade would do now: `amount` is ETH for a buy and coins for a sell. Within its one range of liquidity
   * the pool is a constant product of two virtual balances, L / sqrt(P) and L * sqrt(P), so this is the pool's own
   * arithmetic; the reserve's answer is estimated from its rules.
   */
  quote(side: "buy" | "sell", amount: number) {
    const none = { kind: "none" as const, eth: 0 }, k = this.k, tax = this.feeNow(), now = Date.now() / 1000;
    const v0 = this.liquidity / this.sqrt, v1 = this.liquidity * this.sqrt;
    const pairV = this.listing.pairIs0 ? v0 : v1, coinV = this.listing.pairIs0 ? v1 : v0, p0 = (pairV / coinV) * k;
    if (!(pairV > 0) || !(coinV > 0)) return { out: 0, fee: 0, move: 0, reserve: none };
    const total = this.reserveEth + this.reserveCoinValue, share = total > 0 ? this.reserveCoinValue / total : 0;
    if (side === "buy") {
      const fee = amount * tax, pairAfter = pairV + (amount - fee) / k, coinAfter = (pairV * coinV) / pairAfter;
      const after = (pairAfter / coinAfter) * k, move = after / p0 - 1;
      const sells = now >= this.r.buyWindowUntil && share > RULES.releaseMinCoinShare && (move >= RULES.releaseTrigger || amount >= this.releaseMinBuy) && after > this.r.refHi;
      const worth = Math.min(this.reserveCoinValue, amount * RULES.releaseShare);
      return { out: coinV - coinAfter, fee, move, reserve: sells && worth > 1e-9 ? { kind: "release" as const, eth: worth } : none };
    }
    const coinAfter = coinV + amount, pairAfter = (pairV * coinV) / coinAfter, gross = (pairV - pairAfter) * k;
    const fee = gross * tax, after = (pairAfter / coinAfter) * k, move = after / p0 - 1;
    // A fall is measured from the lower of the price now and the coin's low reference price.
    const fell = 1 - after / Math.min(p0, this.r.refLo || p0);
    const room = RULES.maxCoinShare * total - this.reserveCoinValue;
    const spend = Math.max(0, Math.min(gross * RULES.catchShare, this.reserveEth * RULES.catchMaxCash, room));
    const caught = fell >= RULES.catchTrigger && now - this.r.caughtAt >= RULES.catchWindow && spend > 1e-9;
    return { out: gross - fee, fee, move, reserve: caught ? { kind: "catch" as const, eth: spend } : none };
  }
}
