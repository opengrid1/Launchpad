import { encodeAbiParameters, type Hex } from "viem";
import { dep } from "../config";

/**
 * ETH routes to pair assets that are not ETH. A route is a list of Uniswap v4
 * pools from WETH to the asset; the router swaps along it so a coin paired with
 * a stock or a dollar can be bought and sold with ETH. The pools come from the
 * deployment file, keyed by the asset's address in lower case.
 */
export type Hop = { currency0: `0x${string}`; currency1: `0x${string}`; fee: number; tickSpacing: number; hooks: `0x${string}` };

const ROUTES: Record<string, Hop[]> = Object.fromEntries(
  Object.entries(((dep as { routes?: Record<string, Hop[]> }).routes ?? {})).map(([asset, hops]) => [asset.toLowerCase(), hops]),
);

/** The pools from WETH to an asset, or undefined when there is no route. */
export const hopsTo = (asset: string): Hop[] | undefined => {
  const hops = ROUTES[asset.toLowerCase()];
  return hops && hops.length > 0 ? hops : undefined;
};

/** A route as the router and the flywheel take it: (bytes v3Path, address[] unused, PoolKey[] hops). */
export function routeTo(asset: string): Hex | null {
  const hops = hopsTo(asset);
  if (!hops) return null;
  return encodeAbiParameters(
    [
      { type: "bytes" },
      { type: "address[]" },
      { type: "tuple[]", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] },
    ],
    ["0x", [], hops],
  );
}
