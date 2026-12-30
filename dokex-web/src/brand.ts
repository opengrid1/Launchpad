// One place for the name, chain and fixed launch rules shown across the site.
export const BRAND = {
  name: "Dokex",
  wordmark: ["DOKEX", ""] as const,
  chain: "X Layer",
  chainShort: "X Layer",
  native: "OKB",
  x: "https://x.com/dokex_fun",
  tagline: "Launch a token on X Layer with a price floor built into its pool.",
};

// These mirror the deployed contract. They are shown, never enforced, by the site.
export const RULES = {
  supply: 1_000_000_000,
  feePct: 3, // what a trade pays in total
  floorFeePct: 1,
  platformFeePct: 1,
  creatorFeePct: 1,
  dexFeePct: 0, // Uniswap v4 takes no protocol fee from these pools
  floorStepPct: 25,
  priceBufferX: 1.56,
  creatorFirstBuyCapPct: 3,
};
