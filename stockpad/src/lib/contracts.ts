import * as v1 from "./abis";
import * as pad2 from "./abis-pad2";
import * as pad3 from "./abis-pad3";

/** Inkreum runs on the second contract set (contracts/v4/pad2): each coin has
 *  its own trade fee and its own division between creator, holders and
 *  buyback-and-burn. Everything the two sets share has the same signature, so
 *  the first set's types describe both; what only the second has is read
 *  through `pad2` directly. */
/** The modular contract set (contracts/v4/pad3): a 1% base fee on every coin plus the modules its
 *  creator switched on. It keeps the second set's reads, so it also counts as PAD2 below; what
 *  differs (the launch call, a pool's settings, the live fee) is read through `pad3`. */
export const PAD3 = !!import.meta.env.VITE_PAD3;
export const PAD2 = !!import.meta.env.VITE_INK || !!import.meta.env.VITE_PADBASE || PAD3;
export const factoryAbi = (PAD3 ? pad3.factoryAbi : PAD2 ? pad2.factoryAbi : v1.factoryAbi) as unknown as typeof v1.factoryAbi;
export const tokenAbi = (PAD3 ? pad3.tokenAbi : PAD2 ? pad2.tokenAbi : v1.tokenAbi) as unknown as typeof v1.tokenAbi;
export const hookAbi = (PAD3 ? pad3.hookAbi : PAD2 ? pad2.hookAbi : v1.hookAbi) as unknown as typeof v1.hookAbi;
export const routerAbi = v1.routerAbi;
export { pad2, pad3 };
