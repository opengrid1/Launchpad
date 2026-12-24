import { createPublicClient, custom, http } from "viem";
import { chain, DEMO } from "../config";
import { setChainTime } from "./clock";

type Rpc = { method: string; params?: unknown };
const keyOf = (r: Rpc) => JSON.stringify([r.method, r.params ?? []]);
const url = chain.rpcUrls.default.http[0];

// Preview builds answer every read from a recording (src/demo/snapshot.json, not committed).
const recorded = import.meta.glob("../demo/snapshot.json", { eager: true, import: "default" }) as Record<string, Record<string, unknown>>;
const snapshot = recorded["../demo/snapshot.json"] ?? {};

async function replay(r: Rpc): Promise<unknown> {
  const hit = snapshot[keyOf(r)];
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

/** Reads go straight to the chain's RPC. */
export const pc = createPublicClient({
  chain,
  transport: DEMO ? custom({ request: replay as never }) : RECORD ? custom({ request: record as never }) : http(url, { batch: true }),
});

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
