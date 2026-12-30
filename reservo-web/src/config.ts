import { defineChain, type Address, type Chain } from "viem";
import { BLUE, LAB, OK } from "./lib/skin";

/** Addresses and chain settings of one deployment (src/deployments/<name>.json). */
export type Deployment = {
  /** ETH routes to non-ETH pair assets: Uniswap v4 pools from WETH to the asset, by asset address. */
  routes?: Record<string, { currency0: string; currency1: string; fee: number; tickSpacing: number; hooks: string }[]>;
  /**
   * Which contracts stand behind the site. Left out: the factory, hook, bank, router and lens. "floor": one
   * contract, FloorFactory, named in every one of those places; it launches tokens against the native coin with
   * one flat fee and a floor price under each (src/lib/floor.ts).
   */
  model?: "floor" | "lp";
  /** The "lp" backend only: the position NFTs, and Uniswap v4's state viewer (it reads a pool's price). */
  positions?: Address;
  stateView?: Address;
  /** The native coin's price in dollars, 8 decimals, read where the backend has no price of its own on file. Optional. */
  nativeUsdFeed?: Address;
  chainId: number;
  chainName: string;
  rpcUrl: string;
  /** An RPC that answers event history over wider block ranges than `rpcUrl` does. Optional. */
  logsRpcUrl?: string;
  /** Seconds between blocks (1 when left out). Ink makes a block a second, Base five. */
  blockTime?: number;
  /** How many blocks one event query may cover on the history RPC (9,000 when left out). */
  logsRange?: number;
  /**
   * This site's own address for event history, where the chain's RPCs give too little at a time (X Layer: 100
   * blocks). It answers a whole window of `logsWindow` blocks at once and is kept at the edge. Optional.
   */
  logsApi?: string;
  /**
   * More ways to the chain, tried in order when the first two fail: other RPCs, or this site's own address that
   * passes a reading question on (pad-web/api/rpc.js), which leaves from the host and not from the visitor's
   * connection. Optional.
   */
  fallbackRpcUrls?: string[];
  /** How many blocks one window of `logsApi` covers (5,000 when left out). */
  logsWindow?: number;
  /** How many calls go to the RPC in one batch (50 when left out); 1 sends no batches. X Layer's RPCs answer only half of a batch, so its is 1. */
  rpcBatch?: number;
  /** Multicall3 on this chain. When named, reads made together go out as one call through it. */
  multicall?: Address;
  explorerUrl: string;
  /** The coin gas is paid in, where it is not ETH: X Layer's is OKB. Optional. */
  native?: { name: string; symbol: string };
  /**
   * What the docs say about launch liquidity. Left out: it is not locked and the platform can withdraw it (the
   * factory with the admin's recovery). "permanent": nobody can withdraw it (PadFactoryPermanent). "unsaid": the
   * docs say neither. That is for a test deployment that is about to be replaced by the permanent factory and that
   * nobody is sent to; it must not stay once the site is shared.
   */
  liquidity?: "permanent" | "unsaid";
  /** These pages describe a contract that is not deployed yet: the docs say so on every page. For review only. */
  draft?: boolean;
  startBlock: number;
  admin: Address;
  cronWallet: Address;
  officialCoin: Address;
  /** Coins left out of the site's lists. Optional. */
  hidden?: string[];
  contracts: Record<
    "hook" | "bank" | "factory" | "router" | "furnace" | "floorVault" | "holderVault" | "buybackVault" | "evolve" | "dao"
    | "agentPass" | "poolManager" | "weth" | "lens",
    Address
  >;
  plugins: Record<
    "GatedBuy" | "AgentGate" | "NftStrategy" | "FeeForward" | "BossRaid" | "KingOfHill" | "AthBreaker" | "MemoryHook"
    | "BuilderCode" | "VelocityFee",
    Address
  >;
};

export const ZERO = "0x0000000000000000000000000000000000000000" as Address;

// local.json is written by contracts/scripts/pad-dev.ts and is not committed;
// ink.json is filled by the deploy script.
const files = import.meta.glob("./deployments/*.json", { eager: true, import: "default" }) as Record<string, Deployment>;
const pick = String(
  import.meta.env.VITE_DEPLOYMENT ?? (import.meta.env.DEV && files["./deployments/local.json"] ? "local" : "ink"),
);
export const dep: Deployment = files[`./deployments/${pick}.json`] ?? files["./deployments/ink.json"];
/** How many blocks cover `seconds` on this chain, rounded up. */
export const blocksIn = (seconds: number) => Math.ceil(seconds / (dep.blockTime ?? 1));
export const A = dep.contracts;
export const PLUGINS = dep.plugins;

/** This deployment's factory has no function that takes launch liquidity out (PadFactoryPermanent). */
export const PERMANENT = dep.liquidity === "permanent";

/** False until the contracts are deployed and ink.json is filled. */
export const LIVE = A.factory !== ZERO && A.lens !== ZERO;
/** This deployment's backend is the one floor contract. */
/** This deployment's backend is Reservo's hook: a buy gives the buyer a liquidity position, not tokens. */
export const LP = dep.model === "lp";
/** One contract and one flat fee stand in for the factory, hook, bank, router and lens: the floor backend, or the "lp" one. */
export const FLOOR = dep.model === "floor" || LP;

/**
 * Preview build (VITE_DEMO=1): the site replays chain data recorded from a test
 * chain, so it can be looked at before anything is deployed. Nothing is live and
 * no transaction can be sent.
 */
export const DEMO = String(import.meta.env.VITE_DEMO ?? "") === "1";

export const BRAND = OK
  ? {
    name: String(import.meta.env.VITE_BRAND_NAME ?? "Reservo"),
    tagline: "Launch a token on X Layer in one step. Every buyer becomes a liquidity provider in its pool.",
    x: String(import.meta.env.VITE_BRAND_X ?? ""),
  }
  : LAB
  ? {
    name: String(import.meta.env.VITE_BRAND_NAME ?? "Launchlab"),
    tagline: "Launch a token on Ink in one step. Straight into Uniswap v4.",
    x: String(import.meta.env.VITE_BRAND_X ?? "https://x.com/launchlab_ink"),
  }
  : BLUE
  ? {
    name: String(import.meta.env.VITE_BRAND_NAME ?? "Bluepad"),
    tagline: "Launch a coin on Base. Pick its hooks. Keep 80% of the base fee.",
    x: String(import.meta.env.VITE_BRAND_X ?? "https://x.com/bluepad_fun"),
  }
  : {
    name: String(import.meta.env.VITE_BRAND_NAME ?? "Origink"),
    tagline: "Launch a coin on Ink. Pick its hooks. Keep 80% of the base fee.",
    x: String(import.meta.env.VITE_BRAND_X ?? "https://x.com/origink_fun"),
  };

export const chain: Chain = defineChain({
  id: dep.chainId,
  name: dep.chainName,
  nativeCurrency: { name: dep.native?.name ?? "Ether", symbol: dep.native?.symbol ?? "ETH", decimals: 18 },
  // the second one is offered to a wallet too, so a trade can still be sent when the first is down
  rpcUrls: { default: { http: [String(import.meta.env.VITE_RPC_URL ?? dep.rpcUrl), ...(dep.logsRpcUrl ? [dep.logsRpcUrl] : [])] } },
  blockExplorers: dep.explorerUrl ? { default: { name: "Explorer", url: dep.explorerUrl } } : undefined,
  contracts: dep.multicall ? { multicall3: { address: dep.multicall } } : undefined,
});

/** The chain's own coin, which gas is paid in: ETH, or OKB on X Layer. */
export const NATIVE = chain.nativeCurrency.symbol;

/** Fees every coin pays, fixed in the contracts. */
export const FEES = { baseBps: 100, creatorPct: 80, platformPct: 20, maxTotalBps: 1000 };

export const explorer = {
  address: (a: string) => (dep.explorerUrl ? `${dep.explorerUrl}/address/${a}` : ""),
  tx: (h: string) => (dep.explorerUrl ? `${dep.explorerUrl}/tx/${h}` : ""),
};
