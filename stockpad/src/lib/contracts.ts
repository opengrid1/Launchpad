import * as v1 from "./abis";
import * as pad2 from "./abis-pad2";

/** Inkreum runs on the second contract set (contracts/v4/pad2): each coin has
 *  its own trade fee and its own division between creator, holders and
 *  buyback-and-burn. Everything the two sets share has the same signature, so
 *  the first set's types describe both; what only the second has is read
 *  through `pad2` directly. */
export const PAD2 = !!import.meta.env.VITE_INK || !!import.meta.env.VITE_PADBASE;
export const factoryAbi = (PAD2 ? pad2.factoryAbi : v1.factoryAbi) as unknown as typeof v1.factoryAbi;
export const tokenAbi = (PAD2 ? pad2.tokenAbi : v1.tokenAbi) as unknown as typeof v1.tokenAbi;
export const hookAbi = (PAD2 ? pad2.hookAbi : v1.hookAbi) as unknown as typeof v1.hookAbi;
export const routerAbi = v1.routerAbi;
export { pad2 };
