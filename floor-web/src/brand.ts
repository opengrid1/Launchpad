// One place for the name, chain and fixed launch rules shown across the site.
export const BRAND = {
  name: "Floorlab",
  wordmark: ["Floor", "lab"] as const,
  chain: "BNB Chain",
  chainShort: "BNB",
  native: "BNB",
};

// These mirror the deployed contract. They are shown, never enforced, by the site.
export const RULES = {
  supply: 1_000_000_000,
  feePct: 3, // what a trade pays in total
  floorFeePct: 0.87,
  platformFeePct: 0.87,
  creatorFeePct: 0.87,
  dexFeePct: 0.4, // PancakeSwap's own protocol fee
  floorStepPct: 25,
  priceBufferX: 1.56,
  creatorFirstBuyCapPct: 3,
};
