import { useSyncExternalStore } from "react";
import { getSettings, setSettings } from "./labSettings";

/**
 * What Launchlab's board and its top bar share: how the coins are sorted, cards or table, and
 * whether the board's own controls have scrolled under the bar. When they have, the bar shows them.
 */
export type BoardTab = "trending" | "new" | "top";
export const BOARD_TABS: { key: BoardTab; label: string; lead: string }[] = [
  { key: "top", label: "Market cap", lead: "Largest first" },
  { key: "trending", label: "Volume", lead: "Most traded in the last 24 hours" },
  { key: "new", label: "New", lead: "Newest first" },
];
/** `pair` is the asset the listed tokens must be paired with, or "" for any; `pairs` is what there is to choose from. */
type Board = { tab: BoardTab; view: "grid" | "list"; pinned: boolean; pair: string; pairs: string[] };

let state: Board = { tab: "top", view: getSettings().view, pinned: false, pair: "", pairs: [] };
const subs = new Set<() => void>();

export function setBoard(patch: Partial<Board>) {
  const next = { ...state, ...patch };
  if (next.tab === state.tab && next.view === state.view && next.pinned === state.pinned && next.pair === state.pair && next.pairs.join() === state.pairs.join()) return;
  if (next.view !== state.view) setSettings({ view: next.view });
  state = next;
  subs.forEach((f) => f());
}
export const useBoard = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);

/**
 * What a token's page and the top bar share. As the page scrolls, its name, its market cap and its tabs
 * pass under the bar one after another; the bar takes each of them on as it goes.
 */
export type TokenTab = "trades" | "holders";
export const TOKEN_TABS: { key: TokenTab; label: string }[] = [{ key: "trades", label: "Trades" }, { key: "holders", label: "Holders" }];
export type TokenBar = { address: `0x${string}`; name: string; symbol: string; uri: string; cap: string; change: number | null; tab: TokenTab; nameGone: boolean; capGone: boolean; tabsGone: boolean };
let token: TokenBar | null = null;
const tokenSubs = new Set<() => void>();
/** Sets some of it, or clears it with null when the page is left. The first call must name the token. */
export function setToken(patch: Partial<TokenBar> | null) {
  if (patch === null) { if (token === null) return; token = null; tokenSubs.forEach((f) => f()); return; }
  if (!token && !patch.address) return;
  const fresh = !token || (patch.address && patch.address !== token.address);
  const base: TokenBar = fresh ? { address: patch.address!, name: "", symbol: "", uri: "", cap: "", change: null, tab: "trades", nameGone: false, capGone: false, tabsGone: false } : token!;
  const next = { ...base, ...patch };
  if (!fresh && (Object.keys(next) as (keyof TokenBar)[]).every((k) => next[k] === token![k])) return;
  token = next;
  tokenSubs.forEach((f) => f());
}
export const useToken = () => useSyncExternalStore((f) => { tokenSubs.add(f); return () => { tokenSubs.delete(f); }; }, () => token);
