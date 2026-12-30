import { encodeAbiParameters, keccak256, type Address } from "viem";
import { A, dep } from "../config";
import { factoryAbi } from "../abi";
import { pc } from "./chain";

const extsloadAbi = [{ type: "function", name: "extsload", stateMutability: "view", inputs: [{ name: "slot", type: "bytes32" }], outputs: [{ type: "bytes32" }] }] as const;

type Hop = { currency0: string; currency1: string; fee: number; tickSpacing: number; hooks: string };

/** A Uniswap v4 pool's price as the PoolManager stores it. */
async function sqrtPriceOf(k: Hop): Promise<bigint> {
  const id = keccak256(encodeAbiParameters(
    [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
    [k.currency0 as Address, k.currency1 as Address, k.fee, k.tickSpacing, k.hooks as Address],
  ));
  // pools live in the manager's mapping at slot 6; the first word of a pool holds its price in the low 160 bits
  const slot = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [id, 6n]));
  const word = await pc.readContract({ address: A.poolManager, abi: extsloadAbi, functionName: "extsload", args: [slot] });
  return BigInt(word) & ((1n << 160n) - 1n);
}

/** True when the site knows pools from ETH to this asset, so its price can be read on chain. */
export const hasPoolPrice = (asset: string) => (dep.routes?.[asset.toLowerCase()]?.length ?? 0) > 0;

/**
 * What one whole unit of a pair asset is worth in USD right now, read from the pools between ETH and the asset
 * and the ETH price the factory uses. Null when there is no route or a pool on it is empty.
 */
export async function poolPriceUsd(asset: string, decimals: number): Promise<number | null> {
  const hops = dep.routes?.[asset.toLowerCase()];
  if (!hops?.length) return null;
  const [ethUsd8, sqrts] = await Promise.all([
    pc.readContract({ address: A.factory, abi: factoryAbi, functionName: "ethUsd8" }),
    Promise.all(hops.map(sqrtPriceOf)),
  ]);
  let cur = A.weth.toLowerCase();
  // the value of one raw unit of `cur` in raw WETH, times 1e36 to keep precision
  let weiPerUnitX36 = 10n ** 36n;
  for (let i = 0; i < hops.length; i++) {
    const sqrt = sqrts[i];
    if (sqrt === 0n) return null;
    const zeroForOne = hops[i].currency0.toLowerCase() === cur;
    // raw next per raw cur is sqrt² / 2^192 when cur is currency0, and the inverse otherwise
    weiPerUnitX36 = zeroForOne ? (weiPerUnitX36 * (1n << 192n)) / (sqrt * sqrt) : (weiPerUnitX36 * sqrt * sqrt) / (1n << 192n);
    cur = (zeroForOne ? hops[i].currency1 : hops[i].currency0).toLowerCase();
  }
  if (cur !== asset.toLowerCase()) return null;
  const usd8 = (weiPerUnitX36 * 10n ** BigInt(decimals) * BigInt(ethUsd8)) / 10n ** 36n / 10n ** 18n;
  return usd8 > 0n ? Number(usd8) / 1e8 : null;
}
