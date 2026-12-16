import { Drop, Fire, HandCoins, Ruler, ShieldCheck, Stack, User, type Icon } from "@phosphor-icons/react";

import type { CoinFees } from "../lib/client";
import { STOCKS } from "../lib/stocks";

export type MechKey = "lppos" | "holders" | "burn" | "lp" | "creator" | "mev" | "max";

/** The mechanics a creator can give a coin: what each is called, how it reads
 *  on a card, and whether a coin has it. */
export const MECHS: Record<MechKey, { label: string; title: string; color: string; Icon: Icon; say: string; how: string; has: (f: CoinFees) => boolean; detail: (f: CoinFees) => string }> = {
  lppos: {
    label: "LP coin", title: "LP positions", color: "#22D3EE", Icon: Stack,
    say: "Buying gives you a liquidity position that earns 1% of every trade.",
    how: "About half of what you pay buys the coin; both go into the pool as your position (an NFT). It earns 1% of every buy and sell in ETH, and you exit any time.",
    has: (f) => !!f.lpCoin, detail: () => "1% of every trade",
  },
  holders: {
    label: "Pays holders", title: "Pays holders", color: "#34D399", Icon: HandCoins,
    say: STOCKS.length > 0 ? "A share of every fee is sent to holders, in ETH or in the paired stock." : "A share of every fee is sent to holders' wallets in ETH.",
    how: "Split by how much each wallet holds, and sent to the wallet as trades happen. Nothing to claim.",
    has: (f) => f.holderPct > 0, detail: (f) => `${f.holderPct}% of the fee`,
  },
  burn: {
    label: "Burn", title: "Buyback and burn", color: "#FB923C", Icon: Fire,
    say: "The fee buys the coin back from its own pool and destroys it.",
    how: "Right after each trade, that share of the fee buys the coin in its pool. What it buys is burned, so supply only goes down.",
    has: (f) => f.burnPct > 0, detail: (f) => `${f.burnPct}% of the fee`,
  },
  lp: {
    label: "Deepen LP", title: "Deepen LP", color: "#60A5FA", Icon: Drop,
    say: "Part of the fee becomes pool liquidity nobody can remove.",
    how: "That share is added to the pool next to the price after each trade. It belongs to the pool for good: no wallet can take it out.",
    has: (f) => f.lpPct > 0, detail: (f) => `${f.lpPct}% of the fee`,
  },
  creator: {
    label: "Creator", title: "Creator share", color: "#F472B6", Icon: User,
    say: "A share of the fee goes to whoever launched the coin.",
    how: "It adds up in the coin and the creator claims it whenever they like. The share is fixed at launch.",
    has: (f) => f.creatorPct > 0, detail: (f) => `${f.creatorPct}% of the fee`,
  },
  mev: {
    label: "Anti-MEV", title: "Anti-MEV", color: "#A78BFA", Icon: ShieldCheck,
    say: "One wallet cannot buy and sell in the same block.",
    how: "It stops simple sandwich bots. A bot that uses two wallets can still get around it, and your own buy then sell must be a block apart.",
    has: (f) => f.antiMev, detail: () => "On",
  },
  max: {
    label: "Max swap", title: "Max swap", color: "#FACC15", Icon: Ruler,
    say: "Every buy and sell is capped at a share of the supply.",
    how: "Between 0.5% and 2.5% of supply per trade, set at launch. Bigger trades have to be split, so nobody takes a large bag in one go.",
    has: (f) => f.maxTxPct > 0, detail: (f) => `${f.maxTxPct}% of supply per trade`,
  },
};
export const MECH_KEYS = Object.keys(MECHS) as MechKey[];
export const mechsOf = (f: CoinFees) => MECH_KEYS.filter((k) => MECHS[k].has(f));

/** A coin's mechanics as small coloured tags. */
export function MechChips({ fees, max }: { fees: CoinFees; max?: number }) {
  const keys = mechsOf(fees);
  const shown = max ? keys.slice(0, max) : keys;
  if (keys.length === 0) return <div className="k-chips"><span className="k-chip plain">Plain coin</span></div>;
  return (
    <div className="k-chips">
      {shown.map((k) => { const m = MECHS[k]; return <span key={k} className="k-chip" style={{ ["--c" as string]: m.color }}><m.Icon weight="fill" />{k === "max" ? `Max ${fees.maxTxPct}%` : m.label}</span>; })}
      {keys.length > shown.length && <span className="k-chip plain">+{keys.length - shown.length}</span>}
    </div>
  );
}
