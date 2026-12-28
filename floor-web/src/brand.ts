// One place for the name, chain and fixed launch rules shown across the site.
export const BRAND = {
  name: "Launchlab",
  wordmark: ["Launch", "lab"] as const,
  chain: "BNB Chain",
  chainShort: "BNB",
  native: "BNB",
  x: "",
};

export const RULES = {
  supply: 1_000_000_000,
  baseFeePct: 2, // 1% to the floor, 1% to the platform
  floorFeePct: 1,
  platformFeePct: 1,
  maxCreatorFeePct: 3,
  floorStepPct: 25,
  priceBufferX: 1.56,
  creatorFirstBuyCapPct: 3,
};
