import { createPublicClient, custom, fallback, http, type Transport } from "viem";
import { chain, dep, DEMO } from "../config";
import { setChainTime } from "./clock";

type Rpc = { method: string; params?: unknown };
const keyOf = (r: Rpc) => JSON.stringify([r.method, r.params ?? []]);
const url = chain.rpcUrls.default.http[0];

// Preview builds answer every read from a recording (src/demo/snapshot.json, not committed). It is fetched
// only when a preview asks for it, so a live build never carries it.
const recordings = import.meta.glob("../demo/snapshot.json", { import: "default" }) as Record<string, () => Promise<Record<string, unknown>>>;
let snapshot: Promise<Record<string, unknown>> | undefined;
const recording = () => (snapshot ??= recordings["../demo/snapshot.json"]?.() ?? Promise.resolve({}));

async function replay(r: Rpc): Promise<unknown> {
  const hit = (await recording())[keyOf(r)];
  if (hit === undefined) throw new Error("This is a preview with sample data: quotes and trades are off.");
  return hit;
}

// VITE_RECORD=1: reads go to the chain as usual and are kept on window.__rpc, to build a snapshot.
let nextId = 1;
async function record(r: Rpc): Promise<unknown> {
  // one block number for the whole recording, so every log range is asked the same way on replay
  if (r.method === "eth_blockNumber") {
    const pinned = localStorage.getItem("pad.record.block");
    if (pinned) return ((window as unknown as { __rpc?: Record<string, unknown> }).__rpc ??= {})[keyOf(r)] = pinned;
  }
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, ...r }) });
  const j = await res.json();
  if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
  const w = window as unknown as { __rpc?: Record<string, unknown> };
  if (r.method === "eth_blockNumber") localStorage.setItem("pad.record.block", j.result);
  (w.__rpc ??= {})[keyOf(r)] = j.result;
  return j.result;
}

const RECORD = String(import.meta.env.VITE_RECORD ?? "") === "1";

// A public RPC has bad minutes: every read may fall over to the deployment's second RPC, and comes back by itself.
// With two, a failed request goes to the other at once and the pair is tried again; alone, one retries itself.
// An RPC refuses a batch that is too large: Ink's public one takes 100 calls, X Layer's only 10. A page that reads
// many things at once (every holder of a token, say) sends them in batches the deployment's RPC accepts.
// X Layer's answer only half of a batch ("over rate limit") yet take single calls side by side without complaint:
// a deployment that sets its batch to 1 sends no batches at all.
const BATCH = dep.rpcBatch ?? 50;
const one = (u: string, retryCount: number) => http(u, { batch: BATCH > 1 ? { batchSize: BATCH } : false, retryCount, timeout: 12_000 });
// Where the chain has Multicall3 and the deployment names it, reads made in the same moment travel as one call
// through it, so a page costs a handful of requests instead of dozens.
const together = !DEMO && !RECORD && dep.multicall ? { multicall: { wait: 16 } } : undefined;
/** Each way to the chain in turn: the two named first, then the deployment's others. With one, it is simply asked again. */
const both = (first: string, second?: string) => {
  const ways = [...new Set([first, second, ...(dep.fallbackRpcUrls ?? [])].filter((u): u is string => !!u))];
  return ways.length > 1 ? fallback(ways.map((u) => one(u, 0)), { retryCount: 2 }) : one(first, 2);
};

/** Reads go straight to the chain's RPC. */
export const pc = createPublicClient({
  chain,
  batch: together,
  transport: DEMO ? custom({ request: replay as never }) : RECORD ? custom({ request: record as never }) : both(url, dep.logsRpcUrl),
});

/**
 * Event history is read here. Public RPCs cap how many blocks one request may cover, and the caps differ:
 * a deployment can name a second RPC with a wider one. Preview and recording builds use the one client.
 */
const WINDOW = BigInt(dep.logsWindow ?? 5_000);
/** What the chain's own RPC answers in one request, and the grid the history address works on. */
const PIECE = 100n;
/**
 * Where the deployment has a history address of its own, a request for one whole window of events goes there
 * and not to the RPC. If it cannot answer, the request fails as "too wide", and `ranged` below reads the
 * window from the RPC in smaller pieces.
 */
const viaHistory = (inner: Transport): Transport => (opts) => {
  const t = inner(opts);
  return {
    ...t,
    request: (async (args: { method: string; params?: unknown }, o?: unknown) => {
      const f = args.method === "eth_getLogs" ? (args.params as { address?: unknown; topics?: unknown; fromBlock?: string; toBlock?: string }[])[0] : undefined;
      if (f && typeof f.address === "string" && typeof f.fromBlock === "string" && typeof f.toBlock === "string" && f.fromBlock.startsWith("0x") && f.toBlock.startsWith("0x")) {
        const a = BigInt(f.fromBlock), b = BigInt(f.toBlock);
        // a stretch on hundreds, longer than the RPC itself would answer and no longer than a window
        if (a % PIECE === 0n && (b + 1n) % PIECE === 0n && b - a + 1n > PIECE && b - a + 1n <= WINDOW) {
          const res = await fetch(`${dep.logsApi}?address=${f.address}&topics=${encodeURIComponent(JSON.stringify(f.topics ?? []))}&from=${a}&to=${b}`).catch(() => null);
          if (res?.ok) return res.json();
          throw new Error("block range limit: this window of history could not be read whole");
        }
      }
      return (t.request as (a: unknown, o?: unknown) => Promise<unknown>)(args, o);
    }) as typeof t.request,
  };
};
const HISTORY = !DEMO && !RECORD && !!dep.logsApi;
export const lc = DEMO || RECORD || (!dep.logsRpcUrl && !HISTORY) ? pc
  : createPublicClient({ chain, batch: together, transport: HISTORY ? viaHistory(both(dep.logsRpcUrl ?? url, url)) : both(dep.logsRpcUrl!, url) });

const said = (e: unknown) => String((e as { details?: string })?.details ?? "") + " " + String((e as Error)?.message ?? e);
/** The RPC is asking for a pause, not saying the question is wrong. */
const hurried = (e: unknown) => /rate limit|too many requests|\b429\b/i.test(said(e));
const tooWide = (e: unknown) => !hurried(e) && /range|limit|max|too many|exceed/i.test(said(e));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Event logs from block `from` to block `to`, asked for in chunks of `step` blocks, a few at a time and kept in
 * order. A chunk the RPC calls too wide is halved and asked again, so a tighter cap slows a read but does not break it.
 */
export async function ranged<T>(from: bigint, to: bigint, fetch: (a: bigint, b: bigint) => Promise<T[]>, step = BigInt(dep.logsRange ?? 9_000)): Promise<T[]> {
  // Whole windows come first, where the deployment has a history address: each is one request, kept at the edge
  // once it has been read. The first one may begin before `from`; what it holds from earlier blocks is dropped.
  const windows: [bigint, bigint][] = [];
  let rest = from;
  if (HISTORY) {
    const safe = to - 12n; // the chain is a few blocks past this: nothing before it will change
    for (let a = from - (from % WINDOW); a + WINDOW - 1n <= safe; a += WINDOW) { windows.push([a, a + WINDOW - 1n]); rest = a + WINDOW; }
    // then the stretch from there to the last hundred the chain is past, as one more request to the same address.
    // It begins on a hundred, so it too may begin before `from`.
    const begin = rest - (rest % PIECE), end = safe - (safe % PIECE) - 1n;
    if (end - begin + 1n > PIECE) { windows.push([begin, end]); rest = end + 1n; }
  }
  const chunks: [bigint, bigint][] = [];
  for (let a = rest; a <= to; a += step) chunks.push([a, a + step - 1n > to ? to : a + step - 1n]);
  const one = async (a: bigint, b: bigint, tries = 0): Promise<T[]> => {
    try {
      return await fetch(a, b);
    } catch (e) {
      // "over rate limit": wait a moment and ask again, a little longer each time
      if (hurried(e) && tries < 6) { await pause(250 * (tries + 1) + Math.random() * 200); return one(a, b, tries + 1); }
      if (b - a < 100n || !tooWide(e)) throw e;
      const mid = a + (b - a) / 2n;
      return [...(await one(a, mid)), ...(await one(mid + 1n, b))];
    }
  };
  const out: T[][] = [];
  for (let i = 0; i < windows.length; i += 6) out.push(...(await Promise.all(windows.slice(i, i + 6).map(([a, b]) => one(a, b)))));
  const group = HISTORY ? 20 : 6; // such a chain takes small questions side by side
  for (let i = 0; i < chunks.length; i += group) out.push(...(await Promise.all(chunks.slice(i, i + group).map(([a, b]) => one(a, b)))));
  const flat = out.flat();
  if (!windows.some(([a]) => a < from)) return flat;
  return flat.filter((l) => { const n = (l as { blockNumber?: bigint | null }).blockNumber; return n == null || n >= from; });
}

/** The block a moment in time fell in, give or take: counted back from the latest block, and a little earlier to be safe. */
export const blockNear = (unix: number, latest: bigint) => {
  const back = BigInt(Math.max(0, Math.ceil((Date.now() / 1000 - unix) / (dep.blockTime ?? 1)))) + 900n;
  const floor = BigInt(dep.startBlock);
  return latest > back && latest - back > floor ? latest - back : floor;
};

/** Keeps the app's clock on chain time. */
export async function syncClock() {
  try {
    setChainTime(Number((await pc.getBlock()).timestamp));
  } catch {
    /* the next tick tries again */
  }
}
if (typeof window !== "undefined") {
  void syncClock();
  if (!DEMO) setInterval(() => void syncClock(), 30_000);
}
