import { createPublicClient, http } from "viem";
import { chain } from "../config";
import { setChainTime } from "./clock";

/** Reads go straight to the chain's RPC. */
export const pc = createPublicClient({ chain, transport: http(chain.rpcUrls.default.http[0], { batch: true }) });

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
  setInterval(() => void syncClock(), 30_000);
}
