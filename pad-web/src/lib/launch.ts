import { NATIVE } from "../config";
import { encodeAbiParameters, type Address, type Hex } from "viem";
import { encodeMeta } from "./meta";
import { M, MODULES, SINK } from "./modules";

/**
 * The launch form: its state, the rules the contracts enforce (so a launch
 * never reverts for something the form could have caught), and the exact
 * `LaunchParams` the factory takes. No React and no app config in here: what
 * the form needs to know about the chain comes in through `LaunchCtx`.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type FeeMode = "none" | "fixed" | "dynamic" | "evolve";
export type Step = "coin" | "pair" | "protection" | "fees" | "pot" | "review";
export type Problem = { step: Step; text: string };

/** One FDV target: the FDV in millions of USD and the share it unlocks, in percent. */
export type Rung = { fdv: string; pct: string };
export type MarketRow = { quote: string; pct: string };
export type Target = { to: string; pct: string };
export type PluginKey = "boss" | "king" | "ath" | "forward" | "builder" | "nft" | "memory";

/** Everything the user types. Numbers stay text until they are checked. */
export type LaunchForm = {
  // 1. coin
  name: string; symbol: string; description: string; image: string; website: string; x: string; telegram: string;
  // 2. pair
  quote: string; // the pair asset's address; empty means ETH
  multi: boolean; markets: MarketRow[];
  poolOnly: boolean;
  // 3. protection
  antiSnipe: boolean; snipePct: string; snipeSeconds: string;
  antiMev: boolean;
  maxTx: boolean; maxTxPct: string;
  /** Market cap in USD where Max Tx lifts for good; empty means it never lifts. */
  maxTxLiftUsd: string;
  gate: "none" | "list" | "agents";
  gateMinutes: string; gateCap: string; gateWallets: string;
  // 4. fees
  feeMode: FeeMode;
  fixedPct: string;
  dynMinPct: string; dynMaxPct: string; dynSatPct: string;
  evoStartPct: string; evoCapPct: string; evoBurn: string; evoDeepen: string; evoHolders: string; evoCreator: string;
  dao: boolean; daoProposePct: string; daoQuorumPct: string;
  velocity: boolean; velocityPreset: number; velocityMalusPct: string;
  creatorToHook: boolean;
  vesting: boolean; vestMode: "time" | "fdv"; vestDays: string; vestRungs: Rung[];
  // 5. where the pot goes (percent of the pot)
  burnPct: string; deepenPct: string; floorPct: string; airdropPct: string; creatorPct: string;
  loan: boolean;
  airdropMode: "time" | "fdv"; airdropMinutes: string; airdropRungs: Rung[];
  boss: { on: boolean; share: string; hp: string; growth: string; ceiling: string; walletCapPct: string; lastHitPct: string; timeoutHours: string; minBuy: string };
  king: { on: boolean; share: string; countdown: number; split: number };
  ath: { on: boolean; share: string; preset: number };
  forward: { on: boolean; share: string; targets: Target[] };
  builder: { on: boolean; share: string; code: string };
  nft: { on: boolean; share: string; collection: string; mode: number };
  memory: { on: boolean; share: string; capPct: string; reservePct: string; route: number; dailyLimit: string };
  // 6. review
  devBuy: string;
};

export type QuoteInfo = { address: Address; symbol: string; decimals: number; usd8: bigint };

/** What the form needs to know about the chain and the connected wallet. */
/**
 * The Max Tx lift as the contracts take it: how far above the launch price, in
 * price ticks (1.0001 each), the cap goes away. The launch price is the opening
 * market cap, so a market cap in USD turns into ticks with a logarithm.
 */
export function liftTicks(liftUsd: string | undefined, startMcapUsd: number): number {
  const lift = Number((liftUsd ?? "").trim() || 0);
  if (!isFinite(lift) || lift <= startMcapUsd) return 0;
  return Math.max(1_800, Math.min(100_000, Math.round(Math.log(lift / startMcapUsd) / Math.log(1.0001))));
}
/** The market cap a number of ticks above launch stands for. */
export const liftUsdOf = (ticks: number, startMcapUsd: number) => startMcapUsd * 1.0001 ** ticks;

export type LaunchCtx = {
  weth: Address;
  /** Approved pair assets with a price, in the factory's order. */
  quotes: QuoteInfo[];
  launchFee: bigint;
  /** The market cap every coin opens at, in USD. */
  startMcapUsd?: number;
  paused?: boolean;
  creator?: Address;
  /** The connected wallet holds an Agent Pass (needed by Memory). */
  creatorIsAgent?: boolean;
  /** `form.nft.collection` is a collection NFT Strategy has listed. */
  nftListed?: boolean;
  /** Module bits that have no plugin on this deployment. */
  missingPlugins?: number[];
  nativeBalance?: bigint;
  /** The wallet's balance of the (first) pair asset, when it is not ETH. */
  pairBalance?: bigint;
};

export type LaunchParams = {
  name: string; symbol: string; metadataURI: string; quote: Address;
  markets: { quote: Address; supplyBps: number }[];
  modules: number; hookTaxBps: number; dynMaxBps: number; dynSigmaBps: number; snipeBps: number; snipeWindow: number; maxTxBps: number; maxTxLiftTicks: number;
  sinks: { kind: number; bps: number }[];
  plugins: { module: number; potBps: number; data: Hex }[];
  vesting: Hex; airdrop: Hex; evolve: Hex; dao: Hex; devBuy: bigint;
};

// ---------------------------------------------------------------------------
// Limits (the contracts' own, plus a few the form adds to keep things readable)
// ---------------------------------------------------------------------------

export const LIMITS = {
  name: 32, symbol: 10, description: 600, url: 300,
  markets: { min: 2, max: 5 },
  snipePct: { min: 1, max: 99 }, snipeSeconds: { min: 1, max: 3600 },
  maxTxBps: { min: 10, max: 250 },
  gateMinutes: { min: 5, max: 1440 }, gateWallets: 200,
  taxBps: { min: 1, max: 900 }, totalBps: 1000, baseBps: 100,
  malusBps: { min: 100, max: 900 },
  evoCreatorBps: 2000,
  daoProposeBps: { min: 1, max: 500 }, daoQuorumBps: { min: 100, max: 2000 },
  vestDays: { min: 7, max: 1825 }, vestFdvM: 10,
  airdropMinutes: { min: 1, max: 10080 }, airdropFdvM: 5,
  rungs: 6, forwardTargets: 4, plugins: 8,
  bossGrowth: { min: 10_000, max: 30_000 }, bossLastHitBps: 5000, bossTimeoutHours: { min: 1, max: 8760 },
  memoryCapBps: 300,
  velocityPotBps: 1000,
} as const;

export const VELOCITY_PRESETS = [
  { value: 0, label: "Gentle", note: "starts when a sell takes the price about 14% under the 4 h average" },
  { value: 1, label: "Balanced", note: "starts about 10% under the 4 h average" },
  { value: 2, label: "Strong", note: "starts about 5% under the 4 h average" },
];
export const ATH_PRESETS = [
  { value: 0, label: "Gentle", note: "a new high 10% above the last winner wins 10% of the pot; 4 h between primes" },
  { value: 1, label: "Standard", note: "5% above the last winner wins 20% of the pot; 1 h between primes" },
  { value: 2, label: "Aggressive", note: "3% above the last winner wins 30% of the pot; 30 min between primes" },
];
export const KING_COUNTDOWNS = [{ value: 300, label: "5 min" }, { value: 600, label: "10 min" }, { value: 3600, label: "1 hour" }];
export const KING_SPLITS = [
  { value: 0, label: "King takes all", note: "the last king wins the whole pot" },
  { value: 1, label: "Balanced", note: "60% to the last king, 25% to the 4 kings before, 15% starts the next round" },
  { value: 2, label: "Community", note: "40% to the last king, 40% to the 4 kings before, 20% starts the next round" },
];
/** Where Memory sends what it does not keep for give-backs (a SinkKind). */
export const MEMORY_ROUTES = [{ value: SINK.BURN, label: "Burn" }, { value: SINK.DEEPEN, label: "Deepen LPs" }, { value: SINK.AIRDROP, label: "Holders" }];

export const PLUGIN_BIT: Record<PluginKey, number> = {
  boss: M.BOSS_RAID, king: M.KING_OF_HILL, ath: M.ATH_BREAKER, forward: M.FEE_FORWARD, builder: M.BUILDER_CODE, nft: M.NFT_STRATEGY, memory: M.MEMORY,
};
export const PLUGIN_KEYS: PluginKey[] = ["boss", "king", "ath", "forward", "builder", "nft", "memory"];
export const moduleName = (bit: number) => MODULES.find((m) => m.bit === bit)?.name ?? "Hook";

export function defaultForm(): LaunchForm {
  return {
    name: "", symbol: "", description: "", image: "", website: "", x: "", telegram: "",
    quote: "", multi: false, markets: [], poolOnly: false,
    antiSnipe: false, snipePct: "50", snipeSeconds: "60",
    antiMev: false,
    maxTx: false, maxTxPct: "1", maxTxLiftUsd: "30000",
    gate: "none", gateMinutes: "60", gateCap: "", gateWallets: "",
    feeMode: "none", fixedPct: "2",
    dynMinPct: "1", dynMaxPct: "5", dynSatPct: "100",
    evoStartPct: "1", evoCapPct: "3", evoBurn: "50", evoDeepen: "30", evoHolders: "20", evoCreator: "0",
    dao: false, daoProposePct: "0.1", daoQuorumPct: "3",
    velocity: false, velocityPreset: 1, velocityMalusPct: "3",
    creatorToHook: false,
    vesting: false, vestMode: "time", vestDays: "30", vestRungs: [{ fdv: "10", pct: "100" }],
    burnPct: "", deepenPct: "", floorPct: "", airdropPct: "", creatorPct: "",
    loan: false,
    airdropMode: "time", airdropMinutes: "5", airdropRungs: [{ fdv: "5", pct: "100" }],
    boss: { on: false, share: "", hp: "", growth: "1.25", ceiling: "", walletCapPct: "20", lastHitPct: "10", timeoutHours: "24", minBuy: "" },
    king: { on: false, share: "", countdown: 600, split: 1 },
    ath: { on: false, share: "", preset: 1 },
    forward: { on: false, share: "", targets: [{ to: "", pct: "100" }] },
    builder: { on: false, share: "", code: "" },
    nft: { on: false, share: "", collection: "", mode: 0 },
    memory: { on: false, share: "", capPct: "2", reservePct: "50", route: SINK.BURN, dailyLimit: "50" },
    devBuy: "",
  };
}

// ---------------------------------------------------------------------------
// Reading what was typed
// ---------------------------------------------------------------------------

const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const BPS = 10_000;
const isAddr = (s: string | undefined): s is Address => /^0x[0-9a-fA-F]{40}$/.test((s ?? "").trim());
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** A percent with at most two decimals, as basis points: "2.5" is 250. Null when it is not that. */
export function toBps(text: string): number | null {
  const t = (text ?? "").trim();
  if (!/^(\d{1,7}(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  return Number(w || "0") * 100 + Number((f + "00").slice(0, 2));
}

/** A whole number. Null when it is not one. */
export function toInt(text: string): number | null {
  const t = (text ?? "").trim();
  return /^\d{1,12}$/.test(t) ? Number(t) : null;
}

/** A decimal amount in token units. Null when it is not a number. */
export function toUnits(text: string, decimals: number): bigint | null {
  const t = (text ?? "").trim().replace(/,/g, "");
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  const [whole, frac = ""] = t.split(".");
  if (frac.length > decimals && /[1-9]/.test(frac.slice(decimals))) return null;
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** The wallets pasted into the gated-buy list: the valid ones (once each) and the entries that are not addresses. */
export function parseWallets(text: string): { wallets: Address[]; bad: string[] } {
  const seen = new Set<string>();
  const wallets: Address[] = [];
  const bad: string[] = [];
  for (const raw of (text ?? "").split(/[\s,;]+/)) {
    const s = raw.trim();
    if (!s) continue;
    if (!isAddr(s)) bad.push(s);
    else if (!seen.has(s.toLowerCase())) {
      seen.add(s.toLowerCase());
      wallets.push(s.toLowerCase() as Address);
    }
  }
  return { wallets, bad };
}

const u16 = (n: number | null) => Math.max(0, Math.min(65_535, Math.round(n ?? 0)));
const u32 = (n: number | null) => Math.max(0, Math.min(4_294_967_295, Math.round(n ?? 0)));
const pct = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;
const isBlank = (s: string) => (s ?? "").trim() === "";
/** A share field: blank counts as 0. */
const share = (text: string) => (isBlank(text) ? 0 : toBps(text));

// ---------------------------------------------------------------------------
// What the choices add up to
// ---------------------------------------------------------------------------

export type PotRow = { key: string; label: string; bps: number; kind: number; module?: number; locked?: boolean };

/** Facts derived from the form that both the page and the checks use. */
export function facts(form: LaunchForm, ctx: LaunchCtx) {
  const evo = form.feeMode === "evolve";
  const taxed = form.feeMode === "fixed" || form.feeMode === "dynamic";
  /** The pot receives money, so its shares matter and step 5 is shown. */
  const funded = taxed || evo || form.creatorToHook || form.velocity;
  const multi = form.multi;
  const quoteAddrs = multi ? form.markets.map((m) => m.quote || ctx.weth) : [form.quote || ctx.weth];
  const primaryAddr = quoteAddrs[0] ?? ctx.weth;
  const primary = ctx.quotes.find((q) => same(q.address, primaryAddr));
  const pairIsWeth = same(primaryAddr, ctx.weth);
  const allWeth = quoteAddrs.length > 0 && quoteAddrs.every((a) => same(a, ctx.weth));
  const pairSymbol = (q?: QuoteInfo) => (!q ? "?" : same(q.address, ctx.weth) ? NATIVE : q.symbol);

  // the hook tax a trade pays: fixed, the dynamic minimum, or Evolve's starting fee
  const taxBps = form.feeMode === "fixed" ? toBps(form.fixedPct) ?? 0 : form.feeMode === "dynamic" ? toBps(form.dynMinPct) ?? 0 : evo ? toBps(form.evoStartPct) ?? 0 : 0;
  // the most the hook tax can be: the dynamic maximum, or Evolve's cap
  const maxTaxBps = form.feeMode === "dynamic" ? toBps(form.dynMaxPct) ?? taxBps : evo ? toBps(form.evoCapPct) ?? taxBps : taxBps;
  const malusBps = form.velocity ? toBps(form.velocityMalusPct) ?? 0 : 0;
  // Velocity pays its buy rebates from a fixed 10% of the pot; with no hook tax there is nothing to give back
  const velocityBps = form.velocity && (taxed || evo) ? LIMITS.velocityPotBps : 0;

  const pluginOn = (k: PluginKey) => funded && form[k].on;
  const pluginBps = (k: PluginKey) => (pluginOn(k) ? share(form[k].share) ?? 0 : 0);
  const pluginsBps = PLUGIN_KEYS.reduce((s, k) => s + pluginBps(k), 0) + velocityBps;

  const builtIn = {
    burn: funded && !evo ? share(form.burnPct) ?? 0 : 0,
    deepen: funded && !evo ? share(form.deepenPct) ?? 0 : 0,
    floor: funded && !evo ? share(form.floorPct) ?? 0 : 0,
    airdrop: funded && !evo ? share(form.airdropPct) ?? 0 : 0,
    creator: funded && !evo ? share(form.creatorPct) ?? 0 : 0,
  };
  const builtInBps = builtIn.burn + builtIn.deepen + builtIn.floor + builtIn.airdrop + builtIn.creator;
  const loan = builtIn.floor > 0 && form.loan;
  /** The coin pays holders: a Holder Airdrop share, or Evolve (which always registers it). */
  const airdropOn = evo || builtIn.airdrop > 0;

  return {
    evo, taxed, funded, multi, quoteAddrs, primaryAddr, primary, pairIsWeth, allWeth, pairSymbol,
    taxBps, maxTaxBps, malusBps, velocityBps, pluginOn, pluginBps, pluginsBps, builtIn, builtInBps, loan, airdropOn,
    totalBps: evo ? pluginsBps : builtInBps + pluginsBps,
    dao: evo && form.dao,
    decimals: primary?.decimals ?? 18,
    symbol: pairSymbol(primary),
  };
}

/** Evolve's own arithmetic: hooks take their shares first, the split spends the rest. */
export function evolveSinks(split: { burn: number; deepen: number; holders: number; creator: number }, hookShares: number[]) {
  const hooks = hookShares.reduce((s, b) => s + b, 0);
  const rest = BPS - hooks;
  const parts: [number, number][] = [[SINK.BURN, split.burn], [SINK.DEEPEN, split.deepen], [SINK.AIRDROP, split.holders], [SINK.CREATOR, split.creator]];
  const out: { kind: number; bps: number }[] = [];
  let used = hooks;
  for (const [kind, part] of parts) {
    const bps = rest > 0 ? Math.floor((rest * part) / BPS) : 0;
    if (bps === 0) continue;
    out.push({ kind, bps });
    used += bps;
  }
  if (used < BPS && out.length) out[out.length - 1].bps += BPS - used;
  return { hooks, rest, sinks: out, ok: hooks <= BPS && (rest === 0 || out.length > 0) };
}

/** Where the pot goes, one row per destination, in the order the contracts store them. */
export function potRows(form: LaunchForm, ctx: LaunchCtx): PotRow[] {
  const f = facts(form, ctx);
  if (!f.funded) return [];
  const rows: PotRow[] = [];
  const plugins: PotRow[] = [];
  if (f.velocityBps > 0) plugins.push({ key: "velocity", label: "Velocity Fee rebates", bps: f.velocityBps, kind: SINK.PLUGIN, module: M.VELOCITY_FEE, locked: true });
  for (const k of PLUGIN_KEYS) {
    if (f.pluginBps(k) > 0) plugins.push({ key: k, label: moduleName(PLUGIN_BIT[k]), bps: f.pluginBps(k), kind: SINK.PLUGIN, module: PLUGIN_BIT[k] });
  }
  if (f.evo) {
    const e = evolveSinks(evoSplit(form), plugins.map((p) => p.bps));
    const label: Record<number, string> = { [SINK.BURN]: "Buy back and burn", [SINK.DEEPEN]: "Deepen LPs", [SINK.AIRDROP]: "Holders", [SINK.CREATOR]: "Creator" };
    return [...plugins, ...e.sinks.map((s) => ({ key: `evo${s.kind}`, label: label[s.kind], bps: s.bps, kind: s.kind }))];
  }
  if (f.builtIn.burn > 0) rows.push({ key: "burn", label: "Buy back and burn", bps: f.builtIn.burn, kind: SINK.BURN });
  if (f.builtIn.deepen > 0) rows.push({ key: "deepen", label: "Deepen LPs", bps: f.builtIn.deepen, kind: SINK.DEEPEN });
  if (f.builtIn.floor > 0) rows.push({ key: "floor", label: "Backed Floor", bps: f.builtIn.floor, kind: SINK.FLOOR });
  if (f.builtIn.airdrop > 0) rows.push({ key: "airdrop", label: "Holder Airdrop", bps: f.builtIn.airdrop, kind: SINK.AIRDROP });
  if (f.builtIn.creator > 0) rows.push({ key: "creator", label: "Creator", bps: f.builtIn.creator, kind: SINK.CREATOR });
  return [...rows, ...plugins];
}

const evoSplit = (form: LaunchForm) => ({
  burn: toBps(form.evoBurn) ?? 0, deepen: toBps(form.evoDeepen) ?? 0, holders: toBps(form.evoHolders) ?? 0, creator: toBps(form.evoCreator) ?? 0,
});

// ---------------------------------------------------------------------------
// Options that exclude each other
// ---------------------------------------------------------------------------

export type Opt =
  | "multi" | "poolOnly" | "evolve" | "floor" | "gateCap" | "vesting" | "creatorToHook" | "creatorShare" | "velocity" | "dao"
  | PluginKey;

/** Names as they read in the middle of a sentence. */
const OPT_NAME: Record<Opt, string> = {
  multi: "Several pairs", poolOnly: "Pool only", evolve: "Evolve", floor: "Backed Floor", gateCap: "a Gated Buy wallet cap", vesting: "Buyback Vesting",
  creatorToHook: "Creator → Hook", creatorShare: "a Creator share of the pot", velocity: "Velocity Fee", dao: "DAO",
  boss: "Boss Raid", king: "King of the Hill", ath: "ATH Breaker", forward: "Fee Forward", builder: "Builder Code", nft: "NFT Strategy", memory: "Memory",
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Pairs of options the contracts (or, where noted, the form) refuse together, and why. */
const EXCLUDES: [Opt, Opt, string][] = [
  ["multi", "poolOnly", "a pool-only coin trades on one pool"],
  ["multi", "evolve", "Evolve runs one fee for one pool"],
  ["multi", "floor", "a floor is backed by one pair asset"],
  ["multi", "ath", "an all-time high needs one price"],
  ["multi", "nft", "NFT Strategy needs a single ETH pair"],
  ["multi", "builder", "Builder Code needs a single ETH pair"],
  // the form's own rule: these take one amount in the pair asset, and pairs count in different units
  ["multi", "boss", "the boss has one size, counted in one pair asset"],
  ["multi", "gateCap", "the cap is one amount, counted in one pair asset"],
  ["evolve", "king", "its pot cannot be re-split by Evolve"],
  ["evolve", "ath", "its pot cannot be re-split by Evolve"],
  ["nft", "king", "they cannot share a coin"],
  ["nft", "ath", "they cannot share a coin"],
  ["memory", "velocity", "both change the fee a trade pays"],
  ["memory", "dao", "Memory needs an AI agent as the decider, and a DAO coin's decider is the DAO"],
  ["vesting", "creatorToHook", "with Creator → Hook there are no creator fees left to vest"],
  ["creatorShare", "creatorToHook", "the creator cannot both fund the pot and be paid from it"],
];

/** The names of everything an option cannot be combined with. */
export function excludesOf(opt: Opt): string[] {
  return EXCLUDES.filter(([a, b]) => a === opt || b === opt).map(([a, b]) => OPT_NAME[a === opt ? b : a]);
}

/** Which options are switched on, counting only what this launch will really use. */
export function active(form: LaunchForm, ctx: LaunchCtx): Record<Opt, boolean> {
  const f = facts(form, ctx);
  return {
    multi: f.multi, poolOnly: form.poolOnly, evolve: f.evo, floor: f.builtIn.floor > 0,
    gateCap: form.gate === "list" && !isBlank(form.gateCap) && toUnits(form.gateCap, 18) !== 0n,
    vesting: form.vesting, creatorToHook: form.creatorToHook, creatorShare: f.builtIn.creator > 0, velocity: form.velocity, dao: f.dao,
    boss: f.pluginOn("boss"), king: f.pluginOn("king"), ath: f.pluginOn("ath"), forward: f.pluginOn("forward"),
    builder: f.pluginOn("builder"), nft: f.pluginOn("nft"), memory: f.pluginOn("memory"),
  };
}

/**
 * Why each option cannot be used right now, or nothing when it can. The page
 * greys out an option that is off and blocked, and warns on one that is on.
 */
export function blocked(form: LaunchForm, ctx: LaunchCtx): Partial<Record<Opt, string>> {
  const on = active(form, ctx);
  const f = facts(form, ctx);
  const out: Partial<Record<Opt, string>> = {};
  const add = (k: Opt, why: string) => {
    if (!out[k]) out[k] = why;
  };
  // what an option needs comes first, then what it cannot sit next to
  if (!f.evo) add("memory", "Evolve coins only. Pick Evolve in the fees step.");
  else if (ctx.creatorIsAgent !== true) add("memory", "Agent coins only: the launching wallet must hold an Agent Pass.");
  if (!f.multi && !f.pairIsWeth) {
    add("nft", "ETH pair only.");
    add("builder", "ETH pair only.");
  }
  for (const [a, b, why] of EXCLUDES) {
    if (on[b]) add(a, `Not with ${OPT_NAME[b]}: ${why}.`);
    if (on[a]) add(b, `Not with ${OPT_NAME[a]}: ${why}.`);
  }
  for (const k of PLUGIN_KEYS) {
    if (ctx.missingPlugins?.includes(PLUGIN_BIT[k])) out[k] = "Not available on this network.";
  }
  if (ctx.missingPlugins?.includes(M.VELOCITY_FEE)) out.velocity = "Not available on this network.";
  return out;
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

function checkRungs(rungs: Rung[], minM: number, what: string, step: Step, out: Problem[]) {
  if (rungs.length < 1 || rungs.length > LIMITS.rungs) {
    out.push({ step, text: `${what}: set 1 to ${LIMITS.rungs} FDV targets.` });
    return;
  }
  let sum = 0;
  let last = -1n;
  for (let i = 0; i < rungs.length; i++) {
    const fdv = toUnits(rungs[i].fdv, 6);
    const b = toBps(rungs[i].pct);
    if (fdv == null || fdv < BigInt(minM) * 10n ** 6n) out.push({ step, text: `${what}: target ${i + 1} must be an FDV of $${minM}M or more.` });
    else if (fdv <= last) out.push({ step, text: `${what}: target ${i + 1} must be higher than the one before it.` });
    if (fdv != null) last = fdv;
    if (b == null || b <= 0) out.push({ step, text: `${what}: target ${i + 1} needs a share above 0%.` });
    sum += b ?? 0;
  }
  if (sum !== BPS) out.push({ step, text: `${what}: the target shares add up to ${pct(sum)}. They must add up to 100%.` });
}

/** Every problem that would make the launch revert (or that the form refuses), tagged with its step. */
export function check(form: LaunchForm, ctx: LaunchCtx): Problem[] {
  const out: Problem[] = [];
  const bad = (step: Step, text: string) => out.push({ step, text });
  const f = facts(form, ctx);
  const on = active(form, ctx);
  const approved = (a: string) => ctx.quotes.some((q) => same(q.address, a));
  const missing = (bit: number) => ctx.missingPlugins?.includes(bit) ?? false;

  // ---- coin ----
  const name = form.name.trim();
  const symbol = form.symbol.trim();
  if (!name) bad("coin", "Give the coin a name.");
  else if (name.length > LIMITS.name) bad("coin", `The name is longer than ${LIMITS.name} characters.`);
  if (!symbol) bad("coin", "Give the coin a symbol.");
  else if (symbol.length > LIMITS.symbol) bad("coin", `The symbol is longer than ${LIMITS.symbol} characters.`);
  else if (!/^[A-Za-z0-9]+$/.test(symbol)) bad("coin", "The symbol can only use letters and digits.");
  if (form.description.length > LIMITS.description) bad("coin", `The description is longer than ${LIMITS.description} characters.`);
  const image = form.image.trim();
  if (image && !/^(https:\/\/|ipfs:\/\/)\S+$/i.test(image)) bad("coin", "The logo must be a link that starts with https:// or ipfs://.");
  if (image.length > LIMITS.url) bad("coin", `The logo link is longer than ${LIMITS.url} characters.`);
  for (const [label, v] of [["website", form.website], ["X", form.x], ["Telegram", form.telegram]] as const) {
    const s = v.trim();
    if (s && !/^https?:\/\/\S+$/i.test(s)) bad("coin", `The ${label} link must start with https://.`);
    if (s.length > LIMITS.url) bad("coin", `The ${label} link is longer than ${LIMITS.url} characters.`);
  }

  // ---- pair ----
  if (!f.multi) {
    if (!approved(f.primaryAddr)) bad("pair", "Pick a pair asset from the approved list.");
  } else {
    const rows = form.markets;
    if (rows.length < LIMITS.markets.min || rows.length > LIMITS.markets.max) bad("pair", "Several pairs means 2 to 5 pair assets.");
    const seen = new Set<string>();
    let sum = 0;
    rows.forEach((r, i) => {
      const a = (r.quote || ctx.weth).toLowerCase();
      if (!approved(a)) bad("pair", `Pair ${i + 1}: pick a pair asset from the approved list.`);
      if (seen.has(a)) bad("pair", `Pair ${i + 1} repeats a pair asset. Use each one once.`);
      seen.add(a);
      const b = toBps(r.pct);
      if (b == null || b <= 0) bad("pair", `Pair ${i + 1} needs a share of the supply above 0%.`);
      sum += b ?? 0;
    });
    if (sum !== BPS) bad("pair", `The supply shares add up to ${pct(sum)}. They must add up to 100%.`);
  }

  // options that exclude each other, each pair reported once
  const stepOf: Partial<Record<Opt, Step>> = { multi: "pair", poolOnly: "pair", evolve: "fees", dao: "fees", vesting: "fees", creatorToHook: "fees", velocity: "fees", gateCap: "protection" };
  for (const [a, b, why] of EXCLUDES) {
    if (on[a] && on[b]) bad(stepOf[b] ?? "pot", `${cap(OPT_NAME[a])} and ${OPT_NAME[b]} cannot be used together: ${why}. Switch one off.`);
  }

  // ---- protection ----
  if (form.antiSnipe) {
    const b = toBps(form.snipePct);
    if (b == null || b < LIMITS.snipePct.min * 100 || b > LIMITS.snipePct.max * 100) bad("protection", "Anti-Snipe: the starting tax must be 1% to 99%.");
    const s = toInt(form.snipeSeconds);
    if (s == null || s < LIMITS.snipeSeconds.min || s > LIMITS.snipeSeconds.max) bad("protection", "Anti-Snipe: the window must be 1 to 3600 seconds.");
  }
  if (form.maxTx) {
    const b = toBps(form.maxTxPct);
    if (b == null || b < LIMITS.maxTxBps.min || b > LIMITS.maxTxBps.max) bad("protection", "Max Tx: the cap must be 0.1% to 2.5% of the supply.");
  }
  if (form.maxTx && (form.maxTxLiftUsd ?? "").trim() !== "") {
    const lift = Number(form.maxTxLiftUsd);
    const start = ctx.startMcapUsd ?? 5000;
    const money = (n: number) => "$" + Math.ceil(n).toLocaleString("en-US");
    if (!isFinite(lift) || lift < start * 1.2 || lift > start * 20_000) {
      bad("protection", "Max Tx: the market cap where it lifts must be between " + money(start * 1.2) + " and " + money(start * 20_000) + ". Leave it empty for a cap that never lifts.");
    }
  }
  if (form.gate !== "none") {
    const label = form.gate === "list" ? "Gated Buy" : "AI agent only";
    const m = toInt(form.gateMinutes);
    if (m == null || m < LIMITS.gateMinutes.min || m > LIMITS.gateMinutes.max) bad("protection", `${label}: the window must be 5 minutes to 24 hours (5 to 1440 minutes).`);
    if (missing(form.gate === "list" ? M.GATED_BUY : M.AGENT_ONLY)) bad("protection", `${label} is not available on this network.`);
  }
  if (form.gate === "list") {
    if (!isBlank(form.gateCap)) {
      const cap = toUnits(form.gateCap, f.decimals);
      if (cap == null) bad("protection", `Gated Buy: the wallet cap is not an amount in ${f.symbol}. Leave it empty for no cap.`);
    }
    const { wallets, bad: wrong } = parseWallets(form.gateWallets);
    if (wrong.length) bad("protection", `Gated Buy: ${wrong.length === 1 ? "1 entry is not a wallet address" : `${wrong.length} entries are not wallet addresses`} (${wrong[0].slice(0, 14)}${wrong[0].length > 14 ? "…" : ""}).`);
    if (wallets.length > LIMITS.gateWallets) bad("protection", `Gated Buy: at most ${LIMITS.gateWallets} wallets fit in the launch. Add the rest from the coin page after launch.`);
  }

  // ---- fees ----
  if (form.feeMode === "fixed") {
    const b = toBps(form.fixedPct);
    if (b == null || b < LIMITS.taxBps.min || b > LIMITS.taxBps.max) bad("fees", "Fixed fee: the hook tax must be 0.01% to 9%.");
  }
  if (form.feeMode === "dynamic") {
    const lo = toBps(form.dynMinPct);
    const hi = toBps(form.dynMaxPct);
    const sat = toBps(form.dynSatPct);
    if (lo == null || lo > LIMITS.taxBps.max) bad("fees", "Dynamic fee: the minimum must be 0% to 9%.");
    if (hi == null || hi < LIMITS.taxBps.min || hi > LIMITS.taxBps.max) bad("fees", "Dynamic fee: the maximum must be 0.01% to 9%.");
    if (lo != null && hi != null && hi < lo) bad("fees", "Dynamic fee: the maximum cannot be below the minimum.");
    if (sat == null || sat < 1 || sat > BPS) bad("fees", "Dynamic fee: the saturation must be 0.01% to 100% of the pool's depth.");
  }
  if (f.evo) {
    const start = toBps(form.evoStartPct);
    const cap = toBps(form.evoCapPct);
    if (cap == null || cap < LIMITS.taxBps.min || cap > LIMITS.taxBps.max) bad("fees", "Evolve: the fee cap must be 0.01% to 9%.");
    if (start == null) bad("fees", "Evolve: set the starting fee (0% is allowed).");
    else if (start > (cap ?? LIMITS.taxBps.max) || start > LIMITS.taxBps.max) bad("fees", "Evolve: the starting fee cannot be above the fee cap.");
    const parts = [form.evoBurn, form.evoDeepen, form.evoHolders, form.evoCreator].map((t) => share(t));
    if (parts.some((p) => p == null)) bad("fees", "Evolve: each part of the split must be a percent with at most 2 decimals.");
    const sum = parts.reduce((s: number, p) => s + (p ?? 0), 0);
    if (sum !== BPS) bad("fees", `Evolve: the split adds up to ${pct(sum)}. It must add up to 100%.`);
    if ((parts[3] ?? 0) > LIMITS.evoCreatorBps) bad("fees", "Evolve: the creator's part of the split can be 20% at most.");
    if (form.dao) {
      const p = toBps(form.daoProposePct);
      const q = toBps(form.daoQuorumPct);
      if (p == null || p < LIMITS.daoProposeBps.min || p > LIMITS.daoProposeBps.max) bad("fees", "DAO: the share of the supply needed to propose must be 0.01% to 5%.");
      if (q == null || q < LIMITS.daoQuorumBps.min || q > LIMITS.daoQuorumBps.max) bad("fees", "DAO: the quorum must be 1% to 20% of the supply.");
    }
  }
  if (form.velocity) {
    if (missing(M.VELOCITY_FEE)) bad("fees", "Velocity Fee is not available on this network.");
    const m = toBps(form.velocityMalusPct);
    if (m == null || m < LIMITS.malusBps.min || m > LIMITS.malusBps.max) bad("fees", "Velocity Fee: the highest malus must be 1% to 9%.");
    else if (LIMITS.baseBps + f.taxBps + m > LIMITS.totalBps) {
      bad("fees", `Fees are too high: 1% base + ${pct(f.taxBps)} hook tax + ${pct(m)} malus is ${pct(LIMITS.baseBps + f.taxBps + m)}. The most a trade can pay is 10%.`);
    }
    if (![0, 1, 2].includes(form.velocityPreset)) bad("fees", "Velocity Fee: pick Gentle, Balanced or Strong.");
  }
  if (form.vesting) {
    if (form.vestMode === "time") {
      const d = toInt(form.vestDays);
      if (d == null || d < LIMITS.vestDays.min || d > LIMITS.vestDays.max) bad("fees", "Buyback Vesting: the time must be 7 days to 5 years (7 to 1825 days).");
    } else checkRungs(form.vestRungs, LIMITS.vestFdvM, "Buyback Vesting", "fees", out);
  }
  const airdropStep: Step = f.evo ? "fees" : "pot";
  if (f.airdropOn) {
    const label = f.evo ? "Holder payouts" : "Holder Airdrop";
    if (form.airdropMode === "time") {
      const m = toInt(form.airdropMinutes);
      if (m == null || m < LIMITS.airdropMinutes.min || m > LIMITS.airdropMinutes.max) bad(airdropStep, `${label}: the release window must be 1 minute to 7 days (1 to 10080 minutes).`);
    } else checkRungs(form.airdropRungs, LIMITS.airdropFdvM, label, airdropStep, out);
  }

  // ---- where the pot goes ----
  if (f.funded) {
    if (!f.evo) {
      for (const [label, text] of [["Burn", form.burnPct], ["Deepen LPs", form.deepenPct], ["Backed Floor", form.floorPct], ["Holder Airdrop", form.airdropPct], ["Creator", form.creatorPct]] as const) {
        const b = share(text);
        if (b == null || b > BPS) bad("pot", `${label}: the share must be a percent from 0 to 100, with at most 2 decimals.`);
      }
    }
    let count = (form.gate !== "none" ? 1 : 0) + (form.velocity ? 1 : 0);
    for (const k of PLUGIN_KEYS) {
      if (!form[k].on) continue;
      count++;
      const label = OPT_NAME[k];
      const b = share(form[k].share);
      if (b == null || b > BPS) bad("pot", `${label}: the share must be a percent from 0 to 100, with at most 2 decimals.`);
      else if (b === 0 && k !== "memory") bad("pot", `${label} is on but has no share. Give it a share or switch it off.`);
      if (missing(PLUGIN_BIT[k])) bad("pot", `${label} is not available on this network.`);
    }
    if (count > LIMITS.plugins) bad("pot", `A coin can carry at most ${LIMITS.plugins} plugin hooks. This one has ${count}.`);

    if (form.boss.on) {
      const d = f.decimals;
      const hp = toUnits(form.boss.hp, d);
      if (hp == null || hp === 0n) bad("pot", `Boss Raid: set the boss's HP, in ${f.symbol}.`);
      const g = toBps(form.boss.growth);
      if (g == null || g * 100 < LIMITS.bossGrowth.min || g * 100 > LIMITS.bossGrowth.max) bad("pot", "Boss Raid: the next boss must be 1 to 3 times the size of the last one.");
      if (!isBlank(form.boss.ceiling)) {
        const c = toUnits(form.boss.ceiling, d);
        if (c == null || c === 0n) bad("pot", `Boss Raid: the HP ceiling is not an amount in ${f.symbol}. Leave it empty for no ceiling.`);
        else if (hp != null && c < hp) bad("pot", "Boss Raid: the HP ceiling cannot be below the first boss's HP.");
      }
      const w = toBps(form.boss.walletCapPct);
      if (w == null || w < 1 || w > BPS) bad("pot", "Boss Raid: the damage one wallet can deal must be 0.01% to 100% of the boss's HP.");
      const l = toBps(form.boss.lastHitPct);
      if (l == null || l < 1 || l > LIMITS.bossLastHitBps) bad("pot", "Boss Raid: the last-hit bonus must be 0.01% to 50% of the kill pay.");
      const t = toInt(form.boss.timeoutHours);
      if (t == null || t < LIMITS.bossTimeoutHours.min || t > LIMITS.bossTimeoutHours.max) bad("pot", "Boss Raid: the time to kill a boss must be 1 to 8760 hours.");
      if (!isBlank(form.boss.minBuy) && toUnits(form.boss.minBuy, d) == null) bad("pot", `Boss Raid: the smallest buy that counts is not an amount in ${f.symbol}.`);
    }
    if (form.king.on) {
      if (![300, 600, 3600].includes(form.king.countdown)) bad("pot", "King of the Hill: the countdown must be 5 minutes, 10 minutes or 1 hour.");
      if (![0, 1, 2].includes(form.king.split)) bad("pot", "King of the Hill: pick how the pot is shared.");
    }
    if (form.ath.on && ![0, 1, 2].includes(form.ath.preset)) bad("pot", "ATH Breaker: pick Gentle, Standard or Aggressive.");
    if (form.forward.on) {
      const t = form.forward.targets;
      if (t.length < 1 || t.length > LIMITS.forwardTargets) bad("pot", "Fee Forward: set 1 to 4 addresses.");
      let sum = 0;
      t.forEach((x, i) => {
        if (!isAddr(x.to) || same(x.to, ZERO)) bad("pot", `Fee Forward: address ${i + 1} is not a valid address.`);
        const b = toBps(x.pct);
        if (b == null || b <= 0) bad("pot", `Fee Forward: address ${i + 1} needs a part above 0%.`);
        sum += b ?? 0;
      });
      if (sum !== BPS) bad("pot", `Fee Forward: the parts add up to ${pct(sum)}. They must add up to 100%.`);
    }
    if (form.builder.on) {
      if (!/^\d{1,77}$/.test(form.builder.code.trim())) bad("pot", "Builder Code: the code must be a whole number.");
      if (!f.multi && !f.pairIsWeth) bad("pot", "Builder Code works on ETH pairs only.");
    }
    if (form.nft.on) {
      if (!f.multi && !f.pairIsWeth) bad("pot", "NFT Strategy works on ETH pairs only.");
      if (!isAddr(form.nft.collection)) bad("pot", "NFT Strategy: paste the collection's contract address.");
      else if (ctx.nftListed !== true) bad("pot", "NFT Strategy: this collection is not on the platform's list. Only listed collections can be used.");
      if (form.nft.mode !== 0 && form.nft.mode !== 1) bad("pot", "NFT Strategy: pick raffle or resale.");
      if (form.nft.mode === 1 && !f.evo) bad("pot", "NFT Strategy: resale needs an Evolve coin. Pick raffle, or pick Evolve in the fees step.");
    }
    if (form.memory.on) {
      if (!f.evo) bad("pot", "Memory works on Evolve coins only. Pick Evolve in the fees step or switch Memory off.");
      else if (!f.dao && ctx.creatorIsAgent !== true) bad("pot", "Memory is for agent coins: the launching wallet must hold an Agent Pass.");
      const c = toBps(form.memory.capPct);
      if (c == null || c > LIMITS.memoryCapBps) bad("pot", "Memory: the extra fee cap must be 0% to 3%.");
      const r = toBps(form.memory.reservePct);
      if (r == null || r > BPS) bad("pot", "Memory: the part kept for give-backs must be 0% to 100%.");
      if (!MEMORY_ROUTES.some((x) => x.value === form.memory.route)) bad("pot", "Memory: pick where the rest goes.");
      const d = toInt(form.memory.dailyLimit);
      if (d == null || d < 1 || d > 100_000) bad("pot", "Memory: the daily trade limit must be a whole number from 1 to 100000.");
    }

    if (f.evo) {
      const e = evolveSinks(evoSplit(form), potRows(form, ctx).filter((r) => r.kind === SINK.PLUGIN).map((r) => r.bps));
      if (e.hooks > BPS) bad("pot", `The plugin shares add up to ${pct(e.hooks)}. Together they can take 100% of the fee at most.`);
      else if (!e.ok) bad("pot", "The plugins leave too little for the built-in split. Give them 100%, or leave at least 1%.");
    } else if (f.totalBps !== BPS) {
      const left = BPS - f.totalBps;
      const tail = f.velocityBps > 0 ? ` That counts the ${pct(f.velocityBps)} Velocity Fee keeps for rebates.` : "";
      bad("pot", f.totalBps === 0
        ? "The pot has no destination yet. Its shares must add up to 100%."
        : `The pot's shares add up to ${pct(f.totalBps)}: ${left > 0 ? `${pct(left)} is still unassigned` : `${pct(-left)} too much`}. They must add up to exactly 100%.${tail}`);
    }
  }

  // ---- review ----
  let devBuy = 0n;
  if (!isBlank(form.devBuy)) {
    const v = toUnits(form.devBuy, f.decimals);
    if (v == null) bad("review", `The dev buy is not an amount in ${f.symbol}.`);
    else devBuy = v;
  }
  const value = ctx.launchFee + (f.pairIsWeth ? devBuy : 0n);
  if (ctx.nativeBalance != null && ctx.nativeBalance < value) bad("review", `Your wallet does not hold enough ${NATIVE} for the launch fee and the dev buy.`);
  if (!f.pairIsWeth && devBuy > 0n && ctx.pairBalance != null && ctx.pairBalance < devBuy) bad("review", `Your wallet does not hold enough ${f.symbol} for the dev buy.`);
  if (ctx.paused) bad("review", "New launches are paused right now.");
  return out;
}

/** The problems as plain sentences. Empty means the launch can go. */
export function validate(form: LaunchForm, ctx: LaunchCtx): string[] {
  return [...new Set(check(form, ctx).map((p) => p.text))];
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

const hex0 = "0x" as Hex;
// lower case on purpose: an address pasted with the wrong capital letters must still encode
const addr = (s: string): Address => (isAddr(s) ? (s.trim().toLowerCase() as Address) : ZERO);

/** FDV targets as the vaults read them: abi.encode(uint8 mode, uint32 seconds, uint256[] fdvUsd8, uint16[] bps). */
function encodeSchedule(mode: "time" | "fdv", seconds: number, rungs: Rung[]): Hex {
  const types = [{ type: "uint8" }, { type: "uint32" }, { type: "uint256[]" }, { type: "uint16[]" }] as const;
  if (mode === "time") return encodeAbiParameters(types, [0, u32(seconds), [], []]);
  // millions of USD to USD with 8 decimals
  return encodeAbiParameters(types, [1, 0, rungs.map((r) => (toUnits(r.fdv, 6) ?? 0n) * 10n ** 8n), rungs.map((r) => u16(toBps(r.pct)))]);
}

function pluginData(k: PluginKey, form: LaunchForm, decimals: number): Hex {
  if (k === "boss") {
    const b = form.boss;
    const amt = (t: string) => toUnits(t, decimals) ?? 0n;
    return encodeAbiParameters(
      [{ type: "uint256" }, { type: "uint16" }, { type: "uint256" }, { type: "uint16" }, { type: "uint16" }, { type: "uint32" }, { type: "uint256" }],
      [amt(b.hp), u16((toBps(b.growth) ?? 0) * 100), isBlank(b.ceiling) ? 0n : amt(b.ceiling), u16(toBps(b.walletCapPct)), u16(toBps(b.lastHitPct)), u32((toInt(b.timeoutHours) ?? 0) * 3600), isBlank(b.minBuy) ? 0n : amt(b.minBuy)],
    );
  }
  if (k === "king") return encodeAbiParameters([{ type: "uint32" }, { type: "uint8" }], [u32(form.king.countdown), form.king.split & 255]);
  if (k === "ath") return encodeAbiParameters([{ type: "uint8" }], [form.ath.preset & 255]);
  if (k === "forward") {
    return encodeAbiParameters([{ type: "address[]" }, { type: "uint16[]" }], [form.forward.targets.map((t) => addr(t.to)), form.forward.targets.map((t) => u16(toBps(t.pct)))]);
  }
  if (k === "builder") return encodeAbiParameters([{ type: "uint256" }], [/^\d{1,77}$/.test(form.builder.code.trim()) ? BigInt(form.builder.code.trim()) : 0n]);
  if (k === "nft") return encodeAbiParameters([{ type: "address" }, { type: "uint8" }], [addr(form.nft.collection), form.nft.mode & 255]);
  const m = form.memory;
  return encodeAbiParameters([{ type: "uint16" }, { type: "uint16" }, { type: "uint8" }, { type: "uint32" }], [u16(toBps(m.capPct)), u16(toBps(m.reservePct)), m.route & 255, u32(toInt(m.dailyLimit))]);
}

/**
 * The exact struct `factory.launch` takes, and the ETH to send with it: the
 * launch fee, plus the dev buy when the pair is ETH. It never throws: a form
 * that fails `validate` still encodes, and the contracts would refuse it.
 */
export function buildParams(form: LaunchForm, ctx: LaunchCtx): { params: LaunchParams; value: bigint } {
  const f = facts(form, ctx);
  let modules = 0;
  if (form.antiSnipe) modules |= M.ANTI_SNIPE;
  if (form.antiMev) modules |= M.ANTI_MEV;
  if (form.maxTx) modules |= M.MAX_TX;
  if (form.poolOnly) modules |= M.POOL_ONLY;
  if (form.feeMode === "fixed") modules |= M.FIXED_FEES;
  if (form.feeMode === "dynamic") modules |= M.DYNAMIC_FEES;
  if (f.evo) modules |= M.EVOLVE;
  if (f.dao) modules |= M.DAO;
  if (form.creatorToHook) modules |= M.CREATOR_TO_HOOK;
  if (form.vesting) modules |= M.BUYBACK_VESTING;
  if (f.loan) modules |= M.LOAN;

  const plugins: LaunchParams["plugins"] = [];
  if (form.gate === "list") {
    const cap = isBlank(form.gateCap) ? 0n : toUnits(form.gateCap, f.decimals) ?? 0n;
    plugins.push({
      module: M.GATED_BUY, potBps: 0,
      data: encodeAbiParameters([{ type: "uint32" }, { type: "uint256" }, { type: "address[]" }], [u32((toInt(form.gateMinutes) ?? 0) * 60), cap, parseWallets(form.gateWallets).wallets]),
    });
  }
  if (form.gate === "agents") {
    plugins.push({ module: M.AGENT_ONLY, potBps: 0, data: encodeAbiParameters([{ type: "uint32" }], [u32((toInt(form.gateMinutes) ?? 0) * 60)]) });
  }
  if (form.velocity) {
    plugins.push({
      module: M.VELOCITY_FEE, potBps: f.velocityBps,
      data: encodeAbiParameters([{ type: "uint8" }, { type: "uint16" }], [form.velocityPreset & 255, u16(toBps(form.velocityMalusPct))]),
    });
  }
  for (const k of PLUGIN_KEYS) {
    if (f.pluginOn(k)) plugins.push({ module: PLUGIN_BIT[k], potBps: u16(f.pluginBps(k)), data: pluginData(k, form, f.decimals) });
  }

  // On Evolve coins the split is Evolve's, set below; elsewhere the built-in sinks go here and the plugins bring their own.
  const sinks = f.evo ? [] : potRows(form, ctx).filter((r) => r.kind !== SINK.PLUGIN).map((r) => ({ kind: r.kind, bps: u16(r.bps) }));

  const split = evoSplit(form);
  const devBuy = isBlank(form.devBuy) ? 0n : toUnits(form.devBuy, f.decimals) ?? 0n;
  const params: LaunchParams = {
    name: form.name.trim(),
    symbol: form.symbol.trim(),
    metadataURI: encodeMeta({ description: form.description.trim(), image: form.image.trim(), website: form.website.trim(), x: form.x.trim(), telegram: form.telegram.trim() }),
    quote: addr(f.primaryAddr),
    markets: f.multi ? form.markets.map((m) => ({ quote: addr(m.quote || ctx.weth), supplyBps: u16(toBps(m.pct)) })) : [],
    modules,
    hookTaxBps: u16(f.taxBps),
    dynMaxBps: form.feeMode === "dynamic" ? u16(toBps(form.dynMaxPct)) : 0,
    dynSigmaBps: form.feeMode === "dynamic" ? u16(toBps(form.dynSatPct)) : 0,
    snipeBps: form.antiSnipe ? u16(toBps(form.snipePct)) : 0,
    snipeWindow: form.antiSnipe ? u32(toInt(form.snipeSeconds)) : 0,
    maxTxBps: form.maxTx ? u16(toBps(form.maxTxPct)) : 0,
    maxTxLiftTicks: form.maxTx ? liftTicks(form.maxTxLiftUsd, ctx.startMcapUsd ?? 5000) : 0,
    sinks,
    plugins,
    vesting: form.vesting ? encodeSchedule(form.vestMode, (toInt(form.vestDays) ?? 0) * 86_400, form.vestRungs) : hex0,
    airdrop: f.airdropOn ? encodeSchedule(form.airdropMode, (toInt(form.airdropMinutes) ?? 0) * 60, form.airdropRungs) : hex0,
    evolve: f.evo
      ? encodeAbiParameters(
          [{ type: "uint16" }, { type: "tuple", components: [{ type: "uint16", name: "burn" }, { type: "uint16", name: "deepen" }, { type: "uint16", name: "holders" }, { type: "uint16", name: "creator" }] }],
          [u16(toBps(form.evoCapPct)), { burn: u16(split.burn), deepen: u16(split.deepen), holders: u16(split.holders), creator: u16(split.creator) }],
        )
      : hex0,
    dao: f.dao ? encodeAbiParameters([{ type: "uint16" }, { type: "uint16" }], [u16(toBps(form.daoProposePct)), u16(toBps(form.daoQuorumPct))]) : hex0,
    devBuy,
  };
  return { params, value: ctx.launchFee + (f.pairIsWeth ? devBuy : 0n) };
}

/** The module bits the coin will carry: the factory's own arithmetic over the params. */
export function modulesOfParams(p: LaunchParams): number {
  const pluginMask = M.GATED_BUY | M.AGENT_ONLY | M.NFT_STRATEGY | M.FEE_FORWARD | M.BOSS_RAID | M.KING_OF_HILL | M.ATH_BREAKER | M.MEMORY | M.BUILDER_CODE | M.VELOCITY_FEE;
  let m = p.modules & ~(pluginMask | M.MULTI_PAIR);
  if (p.markets.length > 1) m |= M.MULTI_PAIR;
  if (m & M.LOAN) m |= M.BACKED_FLOOR;
  if (m & M.DAO) m |= M.EVOLVE;
  if (m & M.EVOLVE) m |= M.HOLDER_AIRDROP;
  const bySink = [M.AUTO_BURN, M.DEEPEN_LPS, M.BACKED_FLOOR, M.HOLDER_AIRDROP, M.HOOK_TO_CREATOR];
  for (const s of p.sinks) m |= bySink[s.kind] ?? 0;
  for (const pl of p.plugins) m |= pl.module;
  return m >>> 0;
}
