import { decodeEventLog, encodeEventTopics, type Abi, type Address, type Hex } from "viem";
import { ADDR, DEPLOY_BLOCK, feedAbi, LOGS_API, managerAbi, padAbi, poolIdOf, SUPPLY, tokenAbi } from "./config";
import { publicClient } from "./client";
import { capAt, floorCap, type PoolState } from "./math";

export type TokenMeta = { description?: string; image?: string };
export type LiveToken = {
  address: Address; name: string; symbol: string; uri: string; meta: TokenMeta;
  pool: PoolState; sqrtPrice: bigint; startTick: number;
  cap: number; floor: number; nextFloor: number; held: number; // OKB, OKB, OKB, share of supply held outside the pool
};
export type Swap = { block: bigint; t: number; isBuy: boolean; bnb: number; tokens: number; cap: number; sender: Address; tx: Hex; wallet?: Address };
export type Point = { t: number; mcap: number; floor: number };

/** Reads the picture and description a token's metadata link points to. Never throws. */
async function readMeta(uri: string): Promise<TokenMeta> {
  try {
    if (!uri) return {};
    let json: unknown;
    if (uri.startsWith("data:application/json")) {
      const body = uri.slice(uri.indexOf(",") + 1);
      json = JSON.parse(uri.includes(";base64,") ? new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0))) : decodeURIComponent(body));
    } else if (/^https:\/\//.test(uri)) {
      json = await (await fetch(uri, { signal: AbortSignal.timeout(6000) })).json();
    } else return {};
    const j = json as { description?: unknown; image?: unknown };
    const image = typeof j.image === "string" && /^https:\/\//.test(j.image) ? j.image : undefined;
    return { description: typeof j.description === "string" ? j.description.slice(0, 600) : undefined, image };
  } catch {
    return {};
  }
}

const metaCache = new Map<string, Promise<TokenMeta>>();
const cachedMeta = (uri: string) => { if (!metaCache.has(uri)) metaCache.set(uri, readMeta(uri)); return metaCache.get(uri)!; };

let startTickCache: number | null = null;
export async function startTick() {
  if (startTickCache === null) startTickCache = Number(await publicClient.readContract({ address: ADDR.pad, abi: padAbi, functionName: "startTick" }));
  return startTickCache;
}

export async function bnbUsd(): Promise<number> {
  const r = await publicClient.readContract({ address: ADDR.bnbUsd, abi: feedAbi, functionName: "latestRoundData" });
  return Number(r[1]) / 1e8;
}

export async function tokenAddresses(): Promise<Address[]> {
  const n = Number(await publicClient.readContract({ address: ADDR.pad, abi: padAbi, functionName: "count" }));
  return Promise.all(Array.from({ length: n }, (_, i) => publicClient.readContract({ address: ADDR.pad, abi: padAbi, functionName: "tokens", args: [BigInt(i)] })));
}

export async function loadToken(address: Address): Promise<LiveToken | null> {
  const st = await startTick();
  const [state, name, symbol, uri, inVault, inPad] = await Promise.all([
    publicClient.readContract({ address: ADDR.pad, abi: padAbi, functionName: "state", args: [address] }),
    publicClient.readContract({ address, abi: tokenAbi, functionName: "name" }).catch(() => ""),
    publicClient.readContract({ address, abi: tokenAbi, functionName: "symbol" }).catch(() => ""),
    publicClient.readContract({ address, abi: tokenAbi, functionName: "uri" }).catch(() => ""),
    publicClient.readContract({ address, abi: tokenAbi, functionName: "balanceOf", args: [ADDR.vault] }).catch(() => 0n),
    publicClient.readContract({ address, abi: tokenAbi, functionName: "balanceOf", args: [ADDR.pad] }).catch(() => 0n),
  ]);
  const [p, sqrtPrice] = state;
  if (p.creator === "0x0000000000000000000000000000000000000000") return null;
  const pool: PoolState = { ...p, createdAt: Number(p.createdAt), rung: Number(p.rung), synced: Number(p.synced), markAt: Number(p.markAt), vaultTick: Number(p.vaultTick) };
  return {
    address, name, symbol, uri, meta: await cachedMeta(uri), pool, sqrtPrice, startTick: st,
    cap: capAt(sqrtPrice), floor: floorCap(st, pool.rung), nextFloor: floorCap(st, pool.rung + 1),
    held: Number(SUPPLY - inVault - inPad) / Number(SUPPLY),
  };
}

export async function loadTokens(): Promise<LiveToken[]> {
  const all = await Promise.all((await tokenAddresses()).map((a) => loadToken(a)));
  return all.filter((t): t is LiveToken => t !== null);
}

// ---- Event history. X Layer's RPCs answer 100 blocks of events a request, and a day there is
// 86,400 blocks. A stretch the chain is past is read through the site's history address, one request
// for up to 5,000 blocks, kept at the edge after its first read; only the newest blocks go to the RPC.
const PIECE = 100n;
const WINDOW = 5000n;
/** About four and a half days of X Layer blocks; older trades need an indexer. */
const MAX_BLOCKS = 400_000n;

type RawLog = { data: Hex; topics: [Hex, ...Hex[]]; blockNumber: Hex; transactionHash: Hex; blockTimestamp?: Hex };
const hex = (n: bigint) => ("0x" + n.toString(16)) as Hex;
const direct = (address: Address, topics: (Hex | null)[], a: bigint, b: bigint) =>
  publicClient.request({ method: "eth_getLogs", params: [{ address, topics: topics as Hex[], fromBlock: hex(a), toBlock: hex(b) }] }) as unknown as Promise<RawLog[]>;

async function pieces(address: Address, topics: (Hex | null)[], from: bigint, to: bigint): Promise<RawLog[]> {
  const spans: [bigint, bigint][] = [];
  for (let a = from; a <= to; a += PIECE) spans.push([a, a + PIECE - 1n > to ? to : a + PIECE - 1n]);
  const out: RawLog[][] = [];
  for (let i = 0; i < spans.length; i += 10) out.push(...(await Promise.all(spans.slice(i, i + 10).map(([a, b]) => direct(address, topics, a, b)))));
  return out.flat();
}

/** One stretch on hundreds through the history address; through the RPC, piece by piece, if that fails. */
async function stretch(address: Address, topics: (Hex | null)[], a: bigint, b: bigint): Promise<RawLog[]> {
  const res = await fetch(`${LOGS_API}?address=${address}&topics=${encodeURIComponent(JSON.stringify(topics))}&from=${a}&to=${b}`).catch(() => null);
  if (res?.ok && (res.headers.get("content-type") ?? "").includes("json")) return res.json();
  return pieces(address, topics, a, b);
}

async function logsBetween(address: Address, topics: (Hex | null)[], from: bigint, to: bigint): Promise<RawLog[]> {
  const safe = to - 12n; // the chain is a few blocks past this: nothing before it will change
  const spans: [bigint, bigint][] = [];
  let rest = from - (from % PIECE);
  for (let a = from - (from % WINDOW); a + WINDOW - 1n <= safe; a += WINDOW) { spans.push([a, a + WINDOW - 1n]); rest = a + WINDOW; }
  const end = safe - (safe % PIECE) - 1n;
  if (end >= rest) { spans.push([rest, end]); rest = end + 1n; }
  const out: RawLog[][] = [];
  for (let i = 0; i < spans.length; i += 6) out.push(...(await Promise.all(spans.slice(i, i + 6).map(([a, b]) => stretch(address, topics, a, b)))));
  out.push(await pieces(address, topics, rest, to));
  return out.flat().filter((l) => BigInt(l.blockNumber) >= from);
}

/** Every swap in a token's pool, wherever it was routed from, with the floor steps alongside. */
export async function loadHistory(token: LiveToken): Promise<{ swaps: Swap[]; points: Point[]; truncated: boolean }> {
  const latest = await publicClient.getBlock();
  const earlier = await publicClient.getBlock({ blockNumber: latest.number - 5000n });
  const perBlock = Number(latest.timestamp - earlier.timestamp) / 5000;
  const estimate = (block: bigint) => (Number(latest.timestamp) - Number(latest.number - block) * perBlock) * 1000;
  // X Layer puts the block's time on each log; where it is missing the time is worked out from the block number
  const timeOf = (l: RawLog) => (l.blockTimestamp ? Number(BigInt(l.blockTimestamp)) * 1000 : estimate(BigInt(l.blockNumber)));
  const age = Number(latest.timestamp) - token.pool.createdAt;
  let from = latest.number - BigInt(Math.ceil(age / perBlock)) - 900n;
  if (from < DEPLOY_BLOCK) from = DEPLOY_BLOCK;
  const oldest = latest.number - MAX_BLOCKS;
  const truncated = from < oldest;
  if (truncated) from = oldest;

  const id = poolIdOf(token.address);
  const swapTopics = encodeEventTopics({ abi: managerAbi, eventName: "Swap", args: { id } }) as (Hex | null)[];
  const raiseTopics = encodeEventTopics({ abi: padAbi, eventName: "FloorRaised", args: { token: token.address } }) as (Hex | null)[];
  const [swapLogs, raiseLogs] = await Promise.all([logsBetween(ADDR.manager, swapTopics, from, latest.number), logsBetween(ADDR.pad, raiseTopics, from, latest.number)]);

  const swaps: Swap[] = swapLogs.map((l) => {
    const { args } = decodeEventLog({ abi: managerAbi as Abi, data: l.data, topics: l.topics }) as unknown as { args: { sender: Address; amount0: bigint; amount1: bigint; sqrtPriceX96: bigint } };
    const a0 = args.amount0, a1 = args.amount1;
    const isBuy = a0 < 0n; // OKB is currency0; a negative amount is what the swapper paid in
    return { block: BigInt(l.blockNumber), t: timeOf(l), isBuy, bnb: Number(isBuy ? -a0 : a0) / 1e18, tokens: Number(isBuy ? a1 : -a1) / 1e18, cap: capAt(args.sqrtPriceX96), sender: args.sender, tx: l.transactionHash };
  }).sort((a, b) => Number(a.block - b.block));

  // The floor at any block is the step of the last FloorRaised at or before it.
  const raises = raiseLogs.map((l) => {
    const { args } = decodeEventLog({ abi: padAbi as Abi, data: l.data, topics: l.topics }) as unknown as { args: { rung: bigint } };
    return { block: BigInt(l.blockNumber), step: Number(args.rung) };
  }).sort((a, b) => Number(a.block - b.block));
  const firstStep = raises.length ? raises[0].step - 1 : token.pool.rung;
  const stepAt = (block: bigint) => { let s = firstStep; for (const r of raises) if (r.block <= block) s = r.step; return s; };
  const points: Point[] = [];
  if (!truncated) points.push({ t: token.pool.createdAt * 1000, mcap: floorCap(token.startTick, 0), floor: floorCap(token.startTick, 0) });
  for (const s of swaps) points.push({ t: s.t, mcap: s.cap, floor: floorCap(token.startTick, stepAt(s.block)) });
  points.push({ t: Number(latest.timestamp) * 1000, mcap: token.cap, floor: token.floor });
  return { swaps: swaps.reverse(), points, truncated };
}

/** The wallets behind the most recent swaps: the swap event only names the router. */
export async function withWallets(swaps: Swap[], limit = 30): Promise<Swap[]> {
  const head = await Promise.all(swaps.slice(0, limit).map(async (s) => ({ ...s, wallet: (await publicClient.getTransaction({ hash: s.tx }).catch(() => null))?.from })));
  return [...head, ...swaps.slice(limit)];
}

export async function balances(token: Address, wallet: Address) {
  const [bnb, tokens] = await Promise.all([publicClient.getBalance({ address: wallet }), publicClient.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [wallet] })]);
  return { bnb, tokens };
}
