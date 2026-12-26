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
