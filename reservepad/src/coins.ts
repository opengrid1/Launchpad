import { useSyncExternalStore } from "react";
import type { Address } from "viem";
import { ChainCoin, OFFICIAL, readCoinAddresses, readListing, SETS, type Listing } from "./chain/coin";
import type { CoinView } from "./sim/engine";
import type { CoinDef } from "./sim/store";

export type { CoinDef } from "./sim/store";

/** A coin on a page: what it is, and its figures, read from the chain. */
export interface Shown { def: CoinDef; sim: CoinView; version: number }

/** A hue from a coin's address, for the disc of a coin without a picture. */
const hueOf = (a: string) => parseInt(a.slice(2, 8), 16) % 360;

function defOf(l: Listing): CoinDef {
  return {
    id: l.address.toLowerCase(), name: l.name, symbol: l.symbol, seed: 0, hue: hueOf(l.address), hours: Math.max(0, (Date.now() / 1000 - l.createdAt) / 3600), trades: 0,
    about: l.about, taxBps: l.taxBps, live: true, official: l.address.toLowerCase() === OFFICIAL, router: l.set.router, factory: l.set.factory.toLowerCase(), lpLocked: l.set.locked, address: l.address, image: l.image, pairTicker: l.pairTicker, pair: l.pair, creator: l.creator, x: l.x, site: l.site, tg: l.tg, createdAt: l.createdAt,
  };
}

interface Live { def: CoinDef; coin: ChainCoin; version: number }
type Status = "loading" | "ready" | "failed";
const state = { status: "loading" as Status, coins: new Map<string, Live>(), order: [] as string[], version: 0 };
const listeners = new Set<() => void>();
const watched = new Map<string, number>();
let timer: ReturnType<typeof setInterval> | undefined, round = 0, listing: Promise<void> | null = null;
const bump = () => { state.version++; listeners.forEach((f) => f()); };

/** Ink's public endpoints refuse a request now and then, a phone's more often: ask up to three times. */
async function again<T>(go: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) { try { return await go(); } catch (e) { if (i >= 2) throw e; await new Promise((r) => setTimeout(r, 700 * (i + 1))); } }
}

/** Find the coins the factory has launched and read each one that is new. */
function loadList(): Promise<void> {
  listing ??= (async () => {
    try {
      const all = await again(() => readCoinAddresses());
      // Newest last: by launch time, whichever set a coin is on.
      const order = () => { state.order = all.map((a) => a.address.toLowerCase()).filter((a) => state.coins.has(a)).sort((a, b) => (state.coins.get(a)!.def.createdAt ?? 0) - (state.coins.get(b)!.def.createdAt ?? 0)); };
      // Each coin on its own: one that cannot be read now does not hold back the others, and is asked for again
      // on the next round. A coin is shown as soon as it has been read.
      let missed = 0;
      await Promise.all(all.filter((a) => !state.coins.has(a.address.toLowerCase())).map(async (a) => {
        try {
          const l = await again(() => readListing(a.address, a.set)), coin = new ChainCoin(l);
          await again(() => coin.refresh());
          state.coins.set(a.address.toLowerCase(), { def: defOf(l), coin, version: 0 });
          order(); state.status = "ready"; bump();
        } catch (e) { missed++; console.warn("could not read a coin", a.address, e); }
      }));
      order();
      if (state.coins.size > 0 || all.length === 0) state.status = "ready";
      else if (state.status === "loading") state.status = "failed";
      if (missed) setTimeout(() => void loadList(), 4000);
    } catch (e) {
      console.warn("could not read the coins", e);
      if (state.status === "loading") state.status = "failed";
      // Ask again soon, not at the next half minute.
      if (state.coins.size === 0) setTimeout(() => void loadList(), 4000);
    }
    bump();
  })().finally(() => { listing = null; });
  return listing;
}

/** While a page is open: the coins it shows are read again every few seconds, and the list every half minute. */
function subscribe(ids: string[] | "all", f: () => void) {
  listeners.add(f);
  const key = ids === "all" ? ["*"] : ids;
  key.forEach((id) => watched.set(id, (watched.get(id) ?? 0) + 1));
  if (!timer) {
    void loadList();
    timer = setInterval(async () => {
      if (document.hidden) return;
      if (++round % 8 === 0) void loadList();
      const all = watched.has("*");
      await Promise.all([...state.coins.entries()].filter(([id]) => (all ? round % 3 === 0 : false) || watched.has(id)).map(async ([, l]) => {
        const before = l.coin.events.length + l.coin.price + l.coin.reserveEth + l.coin.burned;
        try { await l.coin.refresh(); } catch { return; }
        if (l.coin.events.length + l.coin.price + l.coin.reserveEth + l.coin.burned !== before) { l.version++; state.version++; }
      }));
      listeners.forEach((g) => g());
    }, 4000);
  }
  return () => {
    listeners.delete(f);
    key.forEach((id) => { const n = (watched.get(id) ?? 1) - 1; if (n > 0) watched.set(id, n); else watched.delete(id); });
    if (!listeners.size) { clearInterval(timer); timer = undefined; }
  };
}

/** Read a coin by its address when the list does not have it: a test launch, or a coin launched a moment ago. */
const asked = new Set<string>();
async function one(address: Address) {
  if (asked.has(address)) return;
  asked.add(address);
  try {
    // Whichever set lists it.
    let l: Listing | undefined;
    for (const set of SETS) { const found = await readListing(address, set).catch(() => undefined); if (found?.createdAt) { l = found; break; } }
    if (!l) return;
    const coin = new ChainCoin(l);
    await coin.refresh();
    state.coins.set(address, { def: defOf(l), coin, version: 0 });
    bump();
  } catch { asked.delete(address); }
}

/** Read one coin again now (after the visitor's own trade). */
export async function refreshCoin(id: string) {
  const l = state.coins.get(id.toLowerCase());
  if (!l) return;
  await l.coin.refresh();
  l.version++; bump();
}

/** Make a coin that was just launched appear without waiting for the next look at the list. */
export const refreshList = () => loadList();

const isAddress = (id: string) => /^0x[0-9a-fA-F]{40}$/.test(id);

/** The coins on chain, newest first, and whether the list has been read. */
export function useLiveCoins(): { status: Status; coins: Shown[] } {
  useSyncExternalStore((f) => subscribe("all", f), () => state.version);
  return { status: state.status, coins: [...state.order].reverse().map((id) => state.coins.get(id)!).map((l) => ({ def: l.def, sim: l.coin, version: l.version })) };
}

/** One coin, by its address. `status` is for an address still being looked up. */
export function useCoin(id: string): { coin?: Shown; status: Status } {
  const live = isAddress(id), key = id.toLowerCase();
  useSyncExternalStore((f) => (live ? subscribe([key], f) : () => {}), () => (live ? state.version : 0));
  if (!live) return { status: "ready" };
  const l = state.coins.get(key);
  if (!l && state.status === "ready") void one(key as Address);
  return { coin: l ? { def: l.def, sim: l.coin, version: l.version } : undefined, status: state.status };
}

export type { Address };
