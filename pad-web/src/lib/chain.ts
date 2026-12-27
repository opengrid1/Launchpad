import { createPublicClient, custom, fallback, http } from "viem";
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
const one = (u: string, retryCount: number) => http(u, { batch: { batchSize: dep.rpcBatch ?? 50 }, retryCount, timeout: 12_000 });
// Where the chain has Multicall3 and the deployment names it, reads made in the same moment travel as one call
// through it, so a page costs a handful of requests instead of dozens.
const together = !DEMO && !RECORD && dep.multicall ? { multicall: { wait: 16 } } : undefined;
const both = (first: string, second?: string) => (second && second !== first ? fallback([one(first, 0), one(second, 0)], { retryCount: 2 }) : one(first, 2));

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
export const lc = DEMO || RECORD || !dep.logsRpcUrl ? pc : createPublicClient({ chain, batch: together, transport: both(dep.logsRpcUrl, url) });

const tooWide = (e: unknown) => /range|limit|max|too many|exceed/i.test(String((e as Error)?.message ?? e));

/**
 * Event logs from block `from` to block `to`, asked for in chunks of `step` blocks, a few at a time and kept in
 * order. A chunk the RPC calls too wide is halved and asked again, so a tighter cap slows a read but does not break it.
 */
export async function ranged<T>(from: bigint, to: bigint, fetch: (a: bigint, b: bigint) => Promise<T[]>, step = BigInt(dep.logsRange ?? 9_000)): Promise<T[]> {
  const chunks: [bigint, bigint][] = [];
  for (let a = from; a <= to; a += step) chunks.push([a, a + step - 1n > to ? to : a + step - 1n]);
  const one = async (a: bigint, b: bigint): Promise<T[]> => {
    try {
      return await fetch(a, b);
    } catch (e) {
      if (b - a < 100n || !tooWide(e)) throw e;
      const mid = a + (b - a) / 2n;
      return [...(await one(a, mid)), ...(await one(mid + 1n, b))];
    }
  };
  const out: T[][] = [];
  for (let i = 0; i < chunks.length; i += 6) out.push(...(await Promise.all(chunks.slice(i, i + 6).map(([a, b]) => one(a, b)))));
  return out.flat();
}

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
