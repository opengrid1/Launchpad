import type { Address, Hex } from "viem";
import { ADDR, DEPLOY_BLOCK, feedAbi, managerAbi, padAbi, poolIdOf, SUPPLY, tokenAbi } from "./config";
import { publicClient } from "./client";
import { capAt, floorCap, type PoolState } from "./math";

export type TokenMeta = { description?: string; image?: string };
export type LiveToken = {
  address: Address; name: string; symbol: string; uri: string; meta: TokenMeta;
  pool: PoolState; sqrtPrice: bigint; startTick: number;
  cap: number; floor: number; nextFloor: number; held: number; // BNB, BNB, BNB, share of supply held outside the pool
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
    publicClient.readContract({ address, abi: tokenAbi, functionName: "contractURI" }).catch(() => ""),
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

const CHUNK = 5000n;
const MAX_CHUNKS = 40; // about a day of BNB Chain blocks; older trades need an indexer

/** Every swap in a token's pool, wherever it was routed from, with the floor steps alongside. */
export async function loadHistory(token: LiveToken): Promise<{ swaps: Swap[]; points: Point[]; truncated: boolean }> {
  const latest = await publicClient.getBlock();
  const earlier = await publicClient.getBlock({ blockNumber: latest.number - 5000n });
  const perBlock = Number(latest.timestamp - earlier.timestamp) / 5000;
  const timeOf = (block: bigint) => (Number(latest.timestamp) - Number(latest.number - block) * perBlock) * 1000;
  const age = Number(latest.timestamp) - token.pool.createdAt;
  let from = latest.number - BigInt(Math.ceil(age / perBlock)) - 2000n;
  if (from < DEPLOY_BLOCK) from = DEPLOY_BLOCK;
  const oldest = latest.number - CHUNK * BigInt(MAX_CHUNKS);
  const truncated = from < oldest;
  if (truncated) from = oldest;

  const ranges: [bigint, bigint][] = [];
  for (let a = from; a <= latest.number; a += CHUNK) ranges.push([a, a + CHUNK - 1n > latest.number ? latest.number : a + CHUNK - 1n]);
  const id = poolIdOf(token.address);
  const swapEvent = managerAbi[0];
  const raisedEvent = padAbi.find((x) => x.type === "event" && x.name === "FloorRaised") as Extract<(typeof padAbi)[number], { name: "FloorRaised" }>;
  const [swapLogs, raiseLogs] = await Promise.all([
    Promise.all(ranges.map(([a, b]) => publicClient.getLogs({ address: ADDR.manager, event: swapEvent, args: { id }, fromBlock: a, toBlock: b }))).then((x) => x.flat()),
    Promise.all(ranges.map(([a, b]) => publicClient.getLogs({ address: ADDR.pad, event: raisedEvent, args: { token: token.address }, fromBlock: a, toBlock: b }))).then((x) => x.flat()),
  ]);

  const swaps: Swap[] = swapLogs.map((l) => {
    const a0 = l.args.amount0!, a1 = l.args.amount1!;
    const isBuy = a0 < 0n; // BNB is currency0; a negative amount is what the swapper paid in
    return { block: l.blockNumber, t: timeOf(l.blockNumber), isBuy, bnb: Number(isBuy ? -a0 : a0) / 1e18, tokens: Number(isBuy ? a1 : -a1) / 1e18, cap: capAt(l.args.sqrtPriceX96!), sender: l.args.sender!, tx: l.transactionHash };
  });

  // The floor at any block is the step of the last FloorRaised at or before it.
  const raises = raiseLogs.map((l) => ({ block: l.blockNumber, step: Number(l.args.rung) })).sort((a, b) => Number(a.block - b.block));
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
