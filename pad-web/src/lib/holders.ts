import { parseAbiItem, type Address } from "viem";
import { A, dep } from "../config";
import { blockNear, lc, pc, ranged } from "./chain";
import type { Coin } from "./coins";
import type { Trade } from "./history";
import { sameAddr } from "./format";

/** One address that holds a token. `kind` says what the address is, when that is known. */
export type Holder = { address: Address; balance: number; share: number; kind?: "pool" | "creator" | "burned" };
export type Holders = { list: Holder[]; count: number; top10: number };

const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const ZERO = "0x0000000000000000000000000000000000000000";
const DEAD = "0x000000000000000000000000000000000000dead";
type Kept = { upTo: bigint; balances: Map<string, bigint> };
const memory = new Map<string, Kept>();

function shape(coin: Coin, balances: Map<string, number>): Holders {
  const supply = Number(coin.totalSupply) / 1e18;
  const list: Holder[] = [...balances].filter(([, v]) => v > 1e-9).map(([a, v]) => {
    const kind = sameAddr(a, A.poolManager) ? "pool" as const : a.toLowerCase() === DEAD ? "burned" as const : sameAddr(a, coin.creator) ? "creator" as const : undefined;
    return { address: a as Address, balance: v, share: supply > 0 ? v / supply : 0, kind };
  }).sort((x, y) => y.balance - x.balance);
  // "wallets" are everything but the pool and what was burned
  const wallets = list.filter((h) => h.kind !== "pool" && h.kind !== "burned");
  return { list, count: wallets.length, top10: wallets.slice(0, 10).reduce((n, h) => n + h.share, 0) };
}

/**
 * Who holds a token, worked out from its Transfer events since the token was made. The events read
 * so far are kept, so a later call only reads the blocks that came after.
 */
export async function loadHolders(coin: Coin): Promise<Holders> {
  const latest = await pc.getBlockNumber();
  const key = coin.address.toLowerCase();
  // a token's transfers begin when the token did
  const kept = memory.get(key) ?? { upTo: blockNear(coin.createdAt, latest) - 1n, balances: new Map<string, bigint>() };
  if (kept.upTo < latest) {
    const logs = await ranged(kept.upTo + 1n, latest, (a, b) => lc.getLogs({ address: coin.address, event: transfer, fromBlock: a, toBlock: b }));
    for (const l of logs) {
      const from = l.args.from!.toLowerCase(), to = l.args.to!.toLowerCase(), v = l.args.value!;
      if (from !== ZERO) kept.balances.set(from, (kept.balances.get(from) ?? 0n) - v);
      if (to !== ZERO) kept.balances.set(to, (kept.balances.get(to) ?? 0n) + v);
    }
    kept.upTo = latest;
    memory.set(key, kept);
  }
  return shape(coin, new Map([...kept.balances].map(([a, v]) => [a, Number(v) / 1e18])));
}

/**
 * The preview has no Transfer events to read. There, holders are worked out from the sample trades: what
 * each trader bought less what they sold, and the rest in the pool.
 */
export function holdersFromTrades(coin: Coin, trades: Trade[]): Holders {
  const net = new Map<string, number>();
  for (const t of trades) net.set(t.trader.toLowerCase(), (net.get(t.trader.toLowerCase()) ?? 0) + (t.isBuy ? t.coins : -t.coins));
  const held = [...net].filter(([, v]) => v > 0);
  const supply = Number(coin.totalSupply) / 1e18;
  const out = new Map<string, number>(held);
  out.set(A.poolManager.toLowerCase(), Math.max(0, supply - held.reduce((n, [, v]) => n + v, 0)));
  return shape(coin, out);
}
