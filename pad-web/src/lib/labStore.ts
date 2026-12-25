import { useSyncExternalStore } from "react";

/**
 * What Launchlab's board and its top bar share: how the coins are sorted, cards or table, and
 * whether the board's own controls have scrolled under the bar. When they have, the bar shows them.
 */
export type BoardTab = "trending" | "new" | "top";
export const BOARD_TABS: { key: BoardTab; label: string; lead: string }[] = [
  { key: "trending", label: "Trending", lead: "Most traded in the last 24 hours" },
  { key: "top", label: "Market cap", lead: "Largest first" },
  { key: "new", label: "New", lead: "Newest first" },
];
type Board = { tab: BoardTab; view: "grid" | "list"; pinned: boolean };

let state: Board = { tab: "trending", view: "grid", pinned: false };
const subs = new Set<() => void>();

export function setBoard(patch: Partial<Board>) {
  const next = { ...state, ...patch };
  if (next.tab === state.tab && next.view === state.view && next.pinned === state.pinned) return;
  state = next;
  subs.forEach((f) => f());
}
export const useBoard = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
