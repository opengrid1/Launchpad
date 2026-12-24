import { defineChain } from "viem";

/** Ethereum mainnet stockpad: coins on Uniswap V4 paired with ETH or Ondo stocks. */
// Keyed endpoint (VITE_ALCHEMY_KEY at build time) goes first for every read;
// the public endpoints stay as fallbacks.
const alchemy = import.meta.env.VITE_ALCHEMY_KEY && !import.meta.env.VITE_INK && !import.meta.env.VITE_BASE && !import.meta.env.VITE_PADBASE ? [`https://eth-mainnet.g.alchemy.com/v2/${String(import.meta.env.VITE_ALCHEMY_KEY)}`] : [];

/** The first Stonkreum factory (September 2026: 4% fee, 50/30/20, rewards
 *  claimed). VITE_LEGACY=1 builds the site for it, served under /v1/; the
 *  default build is the second factory (2% fee, 75% sent to holders, 25% platform). */
export const LEGACY = !!import.meta.env.VITE_LEGACY;
/** VITE_INK=1 builds Inkreum: the same launchpad on Ink, paired with ETH or
 *  wrapped xStocks, under its own name and look. */
export const INK = !!import.meta.env.VITE_INK;
/** VITE_BASE=1 builds Stonkyard: the launchpad on Base, coins paired with ETH. */
export const BASE = !!import.meta.env.VITE_BASE;
/** VITE_PADBASE=1 builds the new launchpad on Base: its own name, not Stonkyard,
 *  on the second contract set (each creator picks what the fee does), in the
 *  third design (src/pro). Coins pair with ETH. */
export const PADBASE = !!import.meta.env.VITE_PADBASE;
/** VITE_PAD3=1 builds the modular launchpad on Ink (contracts/v4/pad3): a 1% base fee on every
 *  coin, and modules the creator switches on at launch (hook tax and its pot, anti-snipe, vesting).
 *  It has no name yet: VITE_PAD_NAME sets one, and VITE_FACTORY / VITE_HOOK / VITE_ROUTER /
 *  VITE_START_BLOCK point the build at a deployment. Without them the site says it is not live. */
export const PAD3 = !!import.meta.env.VITE_PAD3;
/** Builds in the third design (src/pro) on the second or the modular contract set. */
export const PRO = INK || PADBASE || PAD3;
/** Builds on Base, whichever launchpad. */
const ON_BASE = BASE || PADBASE;
/** Builds on Ink, whichever launchpad. */
const ON_INK = INK || PAD3;
/** Builds after the first design: Stonkyard, Inkreum, the new Base launchpad and the modular one. */
export const NEXT = INK || BASE || PADBASE || PAD3;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const GEN = PAD3
  ? {
      // The modular launchpad: not deployed yet. `fees` describes the 1% base fee, of which the
      // platform keeps `platformPct` and the creator the rest; each coin adds its own modules.
      factory: ZERO_ADDR, hook: ZERO_ADDR, router: ZERO_ADDR,
      startBlock: "0", fees: { taxPct: 1, creatorPct: 70, holderPct: 0, platformPct: 30 },
      pinned: [] as string[],
      hidden: String(import.meta.env.VITE_HIDDEN ?? "").toLowerCase().split(",").filter(Boolean),
    }
  : BASE
  ? {
      // Stonkyard on Base, deployed 2026-12-15 (contracts/deployments/base-stockpad.json).
      // It replaced a first deployment of the same day (base-stockpad-retired-1.json).
      factory: "0xdd6Cb8BDE4A9CfEA30b2f42B4526b30937835573", hook: "0x21a9a02AEFf3Aea23f040b3B6aE24d3c6A9380cC", router: "0x9c8D76175F7887DDd4440f7E46e20Ce49514E844",
      startBlock: "70815436", fees: { taxPct: 2, creatorPct: 0, holderPct: 75, platformPct: 25 },
      pinned: ["0x49dc5c237f0be70066d295b3a0cda79ba432ec1c"], // the official Stonkyard (STONKYARD), launched 2026-12-16
      // Kept off the feed (their pages still open by address): Inu, the test launch, and
      // Stonkyard.trade, the first official coin, replaced by the one above.
      hidden: ["0x3edaf9439235ff0c05a33788830eabec4b04aa65", "0x6eeb6c965143ae5b4f03a23a22930513484d9f3d"],
    }
  : PADBASE
  ? {
      // Eqty on Base (contracts/deployments/base-pad2.json), deployed 2026-12-16: pairs with ETH,
      // cbBTC and 30 Coinbase stocks; router with Uniswap V3, Aerodrome and V4 legs. Every coin has
      // the same bytecode; source on BaseScan and Sourcify. Replaced three earlier sets of the same day
      // (base-pad2-retired-1.json to -3.json).
      // Every coin has its own fee and division of it; only the platform's 20% is the same for all.
      factory: "0x145C7C0894ab9f911074D00B76bce7AF5D12da52", hook: "0x6BED2BD016356Fbdd9942B545e2F5E9d01aB00cc", router: "0x5D3cE27456855BDE60D6F305d0cdaC43044d0647",
      startBlock: "71122602", fees: { taxPct: 2, creatorPct: 0, holderPct: 0, platformPct: 20 },
      pinned: ["0x23e65ee4e92ad534c70dabed789e8c55aa43bbe0"] as string[], // eqty.fun (EQTY), the official coin, launched 2026-12-16
      // Eqty Inu: the test launch paired with ETH, kept off the feed; its page still opens.
      hidden: ["0x5162b336f96d328bc15979c9d9054b23e560c224", "0xe0bded349713df40013f028ec41bb5e58b643c7e", "0xcaf2c900a9007589ccfa02710ad1e7616256b829", "0x6259b74f706b920ca89849b9bdc22ed04197521b"],
    }
  : PRO
  ? {
      // Inkreum on Ink (contracts/deployments/ink-pad2.json), deployed 2026-12-18: the same contracts as
      // Eqty; every coin 1% or 3%, 80% to its creator, 20% to the platform. Source on Sourcify.
      // ETH pairs only until each xStock route is checked.
      factory: "0x1a08a4624E291F376447e325D17a46615ED1433b", hook: "0xA4Cd2C6a16a7c5Da8cf8A47bcDF902bf76E5c0cC", router: "0x6431243E8d0de43CB1fdc86901223247FFDf1069",
      startBlock: "64069264", fees: { taxPct: 1, creatorPct: 80, holderPct: 0, platformPct: 20 },
      // octink.fun ($OCTINK), the official coin: 1%, 80% to its creator, 20% to the platform (the Furnace).
      pinned: ["0x956da6b833cf2864b5e7bd4e125fbb102e0dd0e2"] as string[],
      // Kept off the feed; their pages still open. Inkreum Inu: the test launch.
      // The first inkreum.fun ($INKREUM, 80% buyback and burn): retired when the official coin was relaunched.
      hidden: ["0xfd92e22ddce44137b848cdc64df3323203cfd839", "0xe53717e4fcefd5d43c4b1a2aa33220e307217c62", "0x6d31c04e73c20db04f7a79a22f34d44f90354946"],
    }
  : LEGACY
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

const ETHEREUM_RPCS = [...alchemy, "https://ethereum-rpc.publicnode.com", "https://eth.llamarpc.com", "https://rpc.ankr.com/eth", "https://1rpc.io/eth"];
const INK_RPCS = ["https://rpc-gel.inkonchain.com", "https://rpc-qnd.inkonchain.com"];
// VITE_ALCHEMY_KEY in a Base build must be a key whose app has Base enabled; it then serves every read and log scan first.
const alchemyBase = import.meta.env.VITE_ALCHEMY_KEY && (import.meta.env.VITE_BASE || import.meta.env.VITE_PADBASE) ? [`https://base-mainnet.g.alchemy.com/v2/${String(import.meta.env.VITE_ALCHEMY_KEY)}`] : [];
const BASE_RPCS = [...alchemyBase, "https://mainnet.base.org", "https://base-rpc.publicnode.com", "https://base.gateway.tenderly.co"];

/** What differs from chain to chain. `logRpcs` serve the wide eth_getLogs
 *  ranges the trade and launch scans need, which many free endpoints refuse. */
const NET = ON_BASE
  ? {
      chainId: 8453, chainName: "Base", stockIssuer: "", rpcs: BASE_RPCS, logRpcs: [...alchemyBase, "https://base-rpc.publicnode.com", "https://base.gateway.tenderly.co"],
      explorerUrl: "https://basescan.org", explorerName: "BaseScan", dexscreenerChain: "base", secondsPerBlock: 2,
      poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b", stateView: "0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71",
      weth: "0x4200000000000000000000000000000000000006", ethUsdFeed: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70",
      /** Holders paid per swap by the coin, and the smallest amount it sends. */
      paidPerSwap: 15, minSendUsd: 0.05,
    }
  : ON_INK
  ? {
      chainId: 57073, chainName: "Ink", stockIssuer: "xStocks", rpcs: INK_RPCS, logRpcs: ["https://rpc-qnd.inkonchain.com", "https://rpc-gel.inkonchain.com"],
      explorerUrl: "https://explorer.inkonchain.com", explorerName: "Ink Explorer", dexscreenerChain: "ink", secondsPerBlock: 1,
      poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32", stateView: "0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990",
      weth: "0x4200000000000000000000000000000000000006", ethUsdFeed: "0x963d5d3aD2Dfd3fe759d376fF62A0963176DBdF5",
      paidPerSwap: 25, minSendUsd: 0.01,
    }
  : {
      chainId: 1, chainName: "Ethereum", stockIssuer: "Ondo", rpcs: ETHEREUM_RPCS, logRpcs: [...alchemy, "https://gateway.tenderly.co/public/mainnet", "https://eth.drpc.org"],
      explorerUrl: "https://etherscan.io", explorerName: "Etherscan", dexscreenerChain: "ethereum", secondsPerBlock: 12,
      poolManager: "0x000000000004444c5dc75cB358380D2e3dE08A90", stateView: "0x7fFE42C4a5DEeA5b0feC41C94C136Cf115597227",
      weth: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", ethUsdFeed: "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419",
      paidPerSwap: 3, minSendUsd: 0.1,
    };

export const env = {
  chainId: NET.chainId,
  chainName: NET.chainName,
  nativeSymbol: "ETH",
  /** Who issues the stock tokens on this chain, for the wording ("" where there are none). */
  stockIssuer: NET.stockIssuer,
  // VITE_RPC_OVERRIDE points every read at one endpoint (local relay in dev/CI).
  rpcUrls: import.meta.env.VITE_RPC_OVERRIDE ? [String(import.meta.env.VITE_RPC_OVERRIDE)] : NET.rpcs,
  logRpcUrls: import.meta.env.VITE_LOG_RPC ? [String(import.meta.env.VITE_LOG_RPC)] : import.meta.env.VITE_RPC_OVERRIDE ? [String(import.meta.env.VITE_RPC_OVERRIDE)] : NET.logRpcs,
  explorerUrl: NET.explorerUrl,
  explorerName: NET.explorerName,
  walletConnectProjectId: "e1bda672d5deb56579fe084dddfb9174",
  /** Factory deploy block, the lower bound for log scans. */
  startBlock: BigInt(import.meta.env.VITE_START_BLOCK ?? GEN.startBlock),
  dexscreenerChain: NET.dexscreenerChain,
  secondsPerBlock: NET.secondsPerBlock,
  paidPerSwap: NET.paidPerSwap,
  minSendUsd: NET.minSendUsd,
};

const addr = (key: string, fallback: string) => String(import.meta.env[key] ?? fallback) as `0x${string}`;

/** Deployed contracts on Ethereum mainnet (VITE_* overrides point a build at a fork). */
export const ADDRESSES = {
  factory: addr("VITE_FACTORY", GEN.factory),
  hook: addr("VITE_HOOK", GEN.hook),
  router: addr("VITE_ROUTER", GEN.router),
  poolManager: addr("VITE_POOL_MANAGER", NET.poolManager),
  stateView: addr("VITE_STATE_VIEW", NET.stateView),
  weth: addr("VITE_WETH", NET.weth),
  ethUsdFeed: addr("VITE_ETH_USD_FEED", NET.ethUsdFeed),
};

/** Preview build with sample coins (VITE_DEMO=1): reads come from src/lib/demo.ts, writes are refused. */
export const DEMO = !!import.meta.env.VITE_DEMO;
export const DEPLOYED = DEMO || ADDRESSES.factory !== "0x0000000000000000000000000000000000000000";

export const chain = defineChain({
  id: env.chainId,
  name: env.chainName,
  nativeCurrency: { name: "Ether", symbol: env.nativeSymbol, decimals: 18 },
  rpcUrls: { default: { http: [env.rpcUrls[0]] } },
  blockExplorers: { default: { name: env.explorerName, url: env.explorerUrl } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

/** The new Base launchpad's name: one place to change it (VITE_PAD_NAME overrides). */
const PAD_NAME = String(import.meta.env.VITE_PAD_NAME ?? (import.meta.env.VITE_PAD3 ? "Launchpad" : "Eqty"));
export const BRAND = PAD3
  ? {
      name: PAD_NAME,
      tagline: "Coins that choose what their fee does.",
      url: String(import.meta.env.VITE_PAD_URL ?? ""),
      x: String(import.meta.env.VITE_PAD_X ?? ""),
      xSuspended: false,
      description: "Launch a coin on Ink in one transaction. Every trade pays a 1% fee; add modules to burn, deepen the pool, pay holders or protect the launch.",
    }
  : PADBASE
  ? {
      name: PAD_NAME,
      tagline: "Meme coins paired with real stocks, on Base.",
      url: "https://www.eqty.fun",
      x: "https://x.com/eqtydotfun",
      xSuspended: false,
      description: "Launch a coin on Base in one transaction and choose what every trade's fee does: pay holders, buy back and burn, or deepen the pool.",
    }
  : BASE
  ? {
      name: "Stonkyard",
      tagline: "Hold the coin. Get paid on every trade.",
      url: "https://www.stonkyard.trade",
      x: "https://x.com/stonkyard_trade",
      xSuspended: false,
      description: "Launch a coin on Base in one transaction. Every trade pays a 2% fee and 75% of it is sent straight to holders' wallets in ETH.",
    }
  : INK
  ? {
      name: "Octink",
      tagline: "Coins paired with real stocks.",
      url: "https://octink.fun",
      x: "https://x.com/octink_fun",
      xSuspended: false,
      description: "Launch a coin on Ink in one transaction. Pick a 1% or 3% trade fee and keep 80% of it, from the first trade.",
    }
  : {
      name: "STONKREUM",
      tagline: "Coins paired with real stocks.",
      url: "https://www.stonkreum.fun",
      x: "https://x.com/stonkreum", // empty while the account is unavailable: no X link
      /** Shows the "our X account is suspended" bar on every page. */
      xSuspended: false,
      description: "Launch a coin on Ethereum paired with ETH or any of 184 tokenized stocks. Trade it in plain ETH. Every swap pays the holders, straight to their wallets.",
    };

/** Fee model as deployed: a share of the pair side on every swap, split creator / holders / platform. */
export const FEES = GEN.fees;
/** The coins send holders their share themselves (second factory); otherwise it is claimed. */
export const AUTO_SEND = NEXT || !LEGACY;
/** "creator / holders / platform" without the parts that are zero. */
export const FEE_SPLIT = [FEES.creatorPct && `${FEES.creatorPct}% creator`, `${FEES.holderPct}% holders`, `${FEES.platformPct}% platform`].filter(Boolean).join(" · ");

/** "30% creator · 30% holders · 20% burn · 20% platform" for one coin, without the parts that are zero. */
export const feeSplitLabel = (f: { creatorPct: number; holderPct: number; burnPct?: number; lpPct?: number; platformPct: number }) =>
  [f.creatorPct && `${f.creatorPct}% creator`, f.holderPct && `${f.holderPct}% holders`, f.burnPct && `${f.burnPct}% burn`, f.lpPct && `${f.lpPct}% liquidity`, `${f.platformPct}% platform`].filter(Boolean).join(" · ");

/** Short labels for what a coin does with its fee and how it is protected, for lists. */
export const mechChips = (f: { taxPct: number; creatorPct: number; holderPct: number; burnPct?: number; lpPct?: number; maxTxPct?: number; antiMev?: boolean }) =>
  [`${f.taxPct}% fee`, f.holderPct > 0 && "Pays holders", f.burnPct && "Burn", f.lpPct && "Deepens LP", f.creatorPct > 0 && "Creator", f.antiMev && "Anti-MEV", f.maxTxPct && `Max ${f.maxTxPct}%`].filter(Boolean) as string[];

/** Official coins, always listed first on the feed. On the first factory the
 *  STONKREUM of 2026-12-14 replaced the one of September (0x89587d36...d210). */
export const PINNED_TOKENS: string[] = GEN.pinned;
export const isPinned = (address: string) => PINNED_TOKENS.includes(address.toLowerCase());

/** Coins kept off the public feed (tests). Pages still open by URL. */
export const HIDDEN_TOKENS = new Set<string>(GEN.hidden);
export const isHidden = (address: string) => HIDDEN_TOKENS.has(address.toLowerCase());

/** Colours the charts draw with (canvas and SVG cannot read the stylesheet's variables). */
export const THEME = PAD3
  ? { acc: "#22D3EE", accRgb: "34,211,238", accInk: "#67E8F9", accInkRgb: "103,232,249", bg: "#0A0C10", line2: "#1E232C", ink3: "#6B7482" }
  : PADBASE
  ? { acc: "#C6F432", accRgb: "198,244,50", accInk: "#D4FF5C", accInkRgb: "212,255,92", bg: "#09090B", line2: "#1F1F25", ink3: "#71717A" }
  : BASE
  ? { acc: "#1F5BFF", accRgb: "31,91,255", accInk: "#8FB0FF", accInkRgb: "143,176,255", bg: "#05070D", line2: "#1F2A42", ink3: "#6B7690" }
  : INK
  ? { acc: "#6D28F0", accRgb: "109,40,240", accInk: "#5A1FE0", accInkRgb: "90,31,224", bg: "#FFFFFF", line2: "#E5DAFA", ink3: "#7C7493", grid: "rgba(70,40,140,0.07)", up: "#16B57A", down: "#EF4444" }
  : { acc: "#7C4DFF", accRgb: "124,77,255", accInk: "#B8A2FF", accInkRgb: "184,162,255", bg: "#07060B", line2: "#27223A", ink3: "#746E86" };

/** The live factory has no admin liquidity removal. Eqty's factory still has `collect`, so it stays false there.
 *  Inkreum shows the locked wording while its factory is being replaced by one without `collect`;
 *  launching from the site is held (LAUNCH_HOLD) until the new factory is live, so no coin is launched under it early. */
export const LIQUIDITY_LOCKED = INK || PAD3;
export const LAUNCH_HOLD = INK;
/** Every Inkreum coin so far is on the factory that still has `collect`, so a coin's own page says so,
 *  whatever the platform-wide wording (LIQUIDITY_LOCKED) describes. */
export const COIN_LIQUIDITY_LOCKED = LIQUIDITY_LOCKED && !INK;
/** Inkreum's official coin, the flywheel's target. */
export const INK_OFFICIAL = "0x956da6b833cf2864b5E7bD4E125FbB102E0DD0e2";
/** Inkreum's flywheel (PadV2Furnace: the platform share buys the platform coin and burns it).
 *  The site reads it on-chain and calls it running only while the factory's fee recipient is the Furnace. */
export const FURNACE = (INK ? String(import.meta.env.VITE_FURNACE ?? "0x549f3CE544cc4fd64B8aA581A830dFc3AA4D7b8c") : "") as `0x${string}` | "";
