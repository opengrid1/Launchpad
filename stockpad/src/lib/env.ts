import { defineChain } from "viem";

/** Ethereum mainnet stockpad: coins on Uniswap V4 paired with ETH or Ondo stocks. */
// Keyed endpoint (VITE_ALCHEMY_KEY at build time) goes first for every read;
// the public endpoints stay as fallbacks.
const alchemy = import.meta.env.VITE_ALCHEMY_KEY ? [`https://eth-mainnet.g.alchemy.com/v2/${String(import.meta.env.VITE_ALCHEMY_KEY)}`] : [];

/** The first Stonkreum factory (September 2026: 4% fee, 50/30/20, rewards
 *  claimed). VITE_LEGACY=1 builds the site for it, served under /v1/; the
 *  default build is the second factory (2% fee, 75% sent to holders, 25% platform). */
export const LEGACY = !!import.meta.env.VITE_LEGACY;
const GEN = LEGACY
  ? {
      factory: "0x88e21f36829f692FA1fF29fcC8Cc5E61afE77922", hook: "0xAAC2F4D64bD4157c34a19801006D4551342E00cc", router: "0x0258Edc01480A836600B0d878B9b52f9431dC5F3",
      startBlock: "25915149", fees: { taxPct: 4, creatorPct: 50, holderPct: 30, platformPct: 20 },
      pinned: ["0x338e86edd9bb813dd79959008a07395d4be31bbb"],
      hidden: [] as string[],
    }
  : {
      factory: "0x8837403438E0b741d23ae042A46d6dFeaA807eA7", hook: "0x78aeC30a4cC8985A3f27256667295910941040CC", router: "0xcC97514d3cA7F88E7a3d3BA24775b0BCAD4BCB82",
      startBlock: "26635262", fees: { taxPct: 2, creatorPct: 0, holderPct: 75, platformPct: 25 },
      pinned: ["0x0d268119411ddb668f70003d6db2b05c5e4f4bbc"], // the official Stonkreum.fun (STONKREUM), launched 2026-12-15
      // Launched an hour earlier as "Stonkreum", the wrong name, and replaced by the one above: kept off the feed.
      hidden: ["0xf6d1d6ea14e005c4c2af92eeb96a0df567c5c70b"],
    };

export const env = {
  chainId: 1,
  chainName: "Ethereum",
  nativeSymbol: "ETH",
  // VITE_RPC_OVERRIDE points every read at one endpoint (local relay in dev/CI).
  rpcUrls: import.meta.env.VITE_RPC_OVERRIDE ? [String(import.meta.env.VITE_RPC_OVERRIDE)] : [
    ...alchemy,
    "https://ethereum-rpc.publicnode.com",
    "https://eth.llamarpc.com",
    "https://rpc.ankr.com/eth",
    "https://1rpc.io/eth",
  ],
  // Log scans (trades, launches) need wide eth_getLogs ranges, which the free
  // public RPCs above refuse; these endpoints serve them.
  logRpcUrls: import.meta.env.VITE_LOG_RPC ? [String(import.meta.env.VITE_LOG_RPC)] : import.meta.env.VITE_RPC_OVERRIDE ? [String(import.meta.env.VITE_RPC_OVERRIDE)] : [
    ...alchemy,
    "https://gateway.tenderly.co/public/mainnet",
    "https://eth.drpc.org",
  ],
  explorerUrl: "https://etherscan.io",
  walletConnectProjectId: "e1bda672d5deb56579fe084dddfb9174",
  /** Factory deploy block, the lower bound for log scans. */
  startBlock: BigInt(import.meta.env.VITE_START_BLOCK ?? GEN.startBlock),
  dexscreenerChain: "ethereum",
  secondsPerBlock: 12,
};

const addr = (key: string, fallback: string) => String(import.meta.env[key] ?? fallback) as `0x${string}`;

/** Deployed contracts on Ethereum mainnet (VITE_* overrides point a build at a fork). */
export const ADDRESSES = {
  factory: addr("VITE_FACTORY", GEN.factory),
  hook: addr("VITE_HOOK", GEN.hook),
  router: addr("VITE_ROUTER", GEN.router),
  poolManager: addr("VITE_POOL_MANAGER", "0x000000000004444c5dc75cB358380D2e3dE08A90"),
  stateView: addr("VITE_STATE_VIEW", "0x7fFE42C4a5DEeA5b0feC41C94C136Cf115597227"),
  weth: addr("VITE_WETH", "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"),
  ethUsdFeed: addr("VITE_ETH_USD_FEED", "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419"),
};

/** Preview build with sample coins (VITE_DEMO=1): reads come from src/lib/demo.ts, writes are refused. */
export const DEMO = !!import.meta.env.VITE_DEMO;
export const DEPLOYED = DEMO || ADDRESSES.factory !== "0x0000000000000000000000000000000000000000";

export const chain = defineChain({
  id: env.chainId,
  name: env.chainName,
  nativeCurrency: { name: "Ether", symbol: env.nativeSymbol, decimals: 18 },
  rpcUrls: { default: { http: [env.rpcUrls[0]] } },
  blockExplorers: { default: { name: "Etherscan", url: env.explorerUrl } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

export const BRAND = {
  name: "STONKREUM",
  tagline: "Coins paired with real stocks.",
  url: "https://www.stonkreum.fun",
  x: "https://x.com/stonkreum", // empty while the account is unavailable: no X link, and a notice on every page instead
  description: "Launch a coin on Ethereum paired with ETH or any of 184 tokenized stocks. Trade it in plain ETH. Every swap pays the holders, straight to their wallets.",
};

/** Fee model as deployed: a share of the pair side on every swap, split creator / holders / platform. */
export const FEES = GEN.fees;
/** The coins send holders their share themselves (second factory); otherwise it is claimed. */
export const AUTO_SEND = !LEGACY;
/** "creator / holders / platform" without the parts that are zero. */
export const FEE_SPLIT = [FEES.creatorPct && `${FEES.creatorPct}% creator`, `${FEES.holderPct}% holders`, `${FEES.platformPct}% platform`].filter(Boolean).join(" · ");

/** Official coins, always listed first on the feed. On the first factory the
 *  STONKREUM of 2026-12-14 replaced the one of September (0x89587d36...d210). */
export const PINNED_TOKENS: string[] = GEN.pinned;
export const isPinned = (address: string) => PINNED_TOKENS.includes(address.toLowerCase());

/** Coins kept off the public feed (tests). Pages still open by URL. */
export const HIDDEN_TOKENS = new Set<string>(GEN.hidden);
export const isHidden = (address: string) => HIDDEN_TOKENS.has(address.toLowerCase());
