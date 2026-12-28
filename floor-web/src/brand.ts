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
  // One flat trade fee for every token, split three ways. The three parts must add up to feePct.
  feePct: 3,
  floorFeePct: 1,
  platformFeePct: 1,
  creatorFeePct: 1,
  floorStepPct: 25,
  priceBufferX: 1.56,
  creatorFirstBuyCapPct: 3,
};
