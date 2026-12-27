import { NATIVE } from "../config";
import { keccak256, toBytes, type Abi } from "viem";
import * as abis from "../abi";

/** What a known contract error means to a person. Anything not listed shows its name. */
const FRIENDLY: Record<string, string> = {
  Slippage: "The price moved past your slippage limit. Try again or raise it.",
  LaunchesPaused: "New launches are paused right now.",
  PairNotAllowed: "That pair asset is not approved.",
  BadValue: `The ${NATIVE} sent does not match the launch fee plus the dev buy.`,
  InvalidParams: "The launch settings do not add up. Check names, markets and shares.",
  BadPlugin: "A plugin hook is set up wrong (Velocity takes exactly 10% of the pot when there is a hook tax).",
  BadSinks: "The pot destinations must add up to 100%.",
  NotEligible: "This coin is gated: your wallet is not on the list while the window is open.",
  NotAnAgent: "Only AI agents can buy this coin while its window is open.",
  CapExceeded: "That is over what your wallet may buy during the gated window.",
  ExactInputOnly: "During the gated window, set the amount you pay, not the amount you receive.",
  ExactOutputBuy: "Set the amount you pay, not the amount you receive, for this coin right now.",
  MaxTxExceeded: "That is over this coin's maximum size for one trade. Split it.",
  SandwichBlocked: "Anti-MEV: this wallet already traded the other way in this block. Try again in a moment.",
  VenueOnly: "This coin only moves through the PoolManager for a trade on its own pool.",
  PoolOnly: "This coin is pool only: it cannot be sent to another pool.",
  NotCreator: "Only the coin's creator can do this.",
  NotProtocolAdmin: "Only the platform admin can do this.",
  NotDecider: "Only the coin's decider can do this.",
  NotEnoughCash: "The floor does not hold enough cash for that right now.",
  LoansOff: "This coin has no loans.",
  BadTerm: "Loans run from 7 to 90 days.",
  NotDue: "This loan has not expired yet.",
  TooSoon: "Too soon: wait for the pace to allow it.",
  NoticeRunning: "The 1 hour notice is still running.",
  NothingPending: "Nothing is announced.",
  FeeAboveCap: "That fee is above the cap set at launch.",
  BadSplit: "The split must add up to 100%, with the creator at 20% at most.",
  BelowThreshold: "Your wallet holds too little of the coin to propose.",
  AlreadyVoted: "This wallet already voted.",
  VotingClosed: "Voting is closed.",
  VotingOpen: "Voting is still open.",
  NotPassed: "The proposal did not pass.",
  Insufficient: "Not enough balance for that.",
  NotEnoughGas: "The transaction needs more gas. Try again.",
  ERC20InsufficientBalance: "Not enough balance.",
  ERC20InsufficientAllowance: "Approve the token first.",
};

// selector -> error name, over every contract of the app
const bySelector = new Map<string, string>();
for (const abi of Object.values(abis) as unknown as Abi[]) {
  for (const item of abi) {
    if (item.type !== "error") continue;
    const sig = `${item.name}(${item.inputs.map((i) => i.type).join(",")})`;
    bySelector.set(keccak256(toBytes(sig)).slice(2, 10), item.name);
  }
}

/** Finds a known custom error anywhere in revert data, including one a v4 hook wrapped. */
function findError(hex: string): string | undefined {
  const h = hex.toLowerCase().replace(/^0x/, "");
  const direct = bySelector.get(h.slice(0, 8));
  if (direct) return direct;
  for (const [sel, name] of bySelector) {
    // an inner error sits at a 32-byte word boundary after the wrapper's 4-byte selector
    for (let i = h.indexOf(sel); i !== -1; i = h.indexOf(sel, i + 1)) {
      if ((i - 8) % 64 === 0) return name;
    }
  }
}

/** One readable line for anything a wallet or the chain throws. */
export function errorText(err: unknown): string {
  const e = err as { shortMessage?: string; message?: string; walk?: (f: (x: unknown) => boolean) => unknown; code?: number };
  // a revert the wallet library could not name keeps its data on an inner error: read it from there too
  let inner = "";
  try { e?.walk?.((x) => { const d = x as { raw?: unknown; data?: unknown }; for (const v of [d?.raw, d?.data]) if (typeof v === "string" && v.startsWith("0x")) inner += ` ${v}`; return false; }); } catch { /* not a chained error */ }
  const raw = String(e?.message ?? err) + inner;
  if (e?.code === 4001 || /user rejected|denied transaction|rejected the request/i.test(raw)) return "Rejected in the wallet.";
  if (/insufficient funds/i.test(raw)) return `Not enough ${NATIVE} for this transaction and its gas.`;
  // the preview build answers from a recording and says so itself
  const preview = raw.match(/This is a preview with sample data[^\n.]*\./);
  if (preview) return preview[0];
  const data = raw.match(/0x[0-9a-fA-F]{8,}/g) ?? [];
  for (const d of data.sort((a, b) => b.length - a.length)) {
    const name = findError(d);
    if (name) return FRIENDLY[name] ?? name.replace(/([a-z])([A-Z])/g, "$1 $2");
  }
  for (const name of bySelector.values()) {
    if (new RegExp(`\\b${name}\\(`).test(raw)) return FRIENDLY[name] ?? name.replace(/([a-z])([A-Z])/g, "$1 $2");
  }
  const line = (e?.shortMessage ?? raw).split("\n")[0];
  return line.length > 180 ? line.slice(0, 180) + "…" : line;
}
