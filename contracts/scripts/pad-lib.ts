import { ethers } from "hardhat";

// The deployment of the pad launchpad, shared by scripts/deploy-pad.ts and the
// Ink fork test, so the test rehearses exactly what the script sends.

export const INK = {
  chainId: 57073,
  poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
  weth: "0x4200000000000000000000000000000000000006",
  ethUsdFeed: "0x963d5d3aD2Dfd3fe759d376fF62A0963176DBdF5",
  admin: "0x5dddea56774f01fc9d207bbd7b7633596a2f4a0b",
  keeper: "0x00a683a7ffae5c3fac1914750cb3d5326f392d26",
};

/**
 * Pair assets on Ink that a coin can launch against, each checked on chain
 * (symbol, decimals). `feed` is its Chainlink USD feed on Ink where one exists;
 * `usd` is the price kept on file, used when there is no feed or it is stale.
 * The admin lists each one with PadFactory.setQuoteAsset(address, true, usd8, feed).
 */
export const INK_PAIRS: { symbol: string; address: string; decimals: number; feed: string; usd: number; kind: "stable" | "crypto" | "stock" }[] = [
  { symbol: "USDT0", address: "0x0200C29006150606B650577BBE7B6248F58470c1", decimals: 6, feed: "0x5aF168556BaA3Bd5c232261F7D7C662a2Ed0Db85", usd: 1, kind: "stable" },
  { symbol: "USDG", address: "0xe343167631d89B6Ffc58B88d6b7fB0228795491D", decimals: 6, feed: "0xdb3B1fa77CF2c9597f9d4871Bed1Df03D096fdf3", usd: 1, kind: "stable" },
  { symbol: "USDC", address: "0x2D270e6886d130D724215A266106e6832161EAEd", decimals: 6, feed: "0x89991637dbaCd0999dE1bc8e86330302EAd2CD89", usd: 1, kind: "stable" },
  { symbol: "kBTC", address: "0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98", decimals: 8, feed: "0x671A7714C8366F7E8732A230bfEFB69B2ab6f016", usd: 48000, kind: "crypto" },
  { symbol: "kHYPE", address: "0xAd09Cd20e513E4d8cB78036F77Ab9AfdE8555929", decimals: 18, feed: "0x2185F386Dfe04BB0EfCCC3FDF55854E835dBD4F8", usd: 69, kind: "crypto" },
  { symbol: "wSPYx", address: "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540", decimals: 18, feed: "0x713e7F6f38779DC38a64B26862f2CfF1C10cADbf", usd: 743, kind: "stock" },
  { symbol: "wNVDAx", address: "0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5", decimals: 18, feed: "0x2328B6602e93d07f69099a8b120846409B9D3047", usd: 139, kind: "stock" },
  // no USD feed on Ink for these: the price on file is all there is, and the admin has to keep it current
  { symbol: "wAAPLx", address: "0x943BF64D566c32A2Bcd41AC92FB63C111cC9De8f", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wMSTRx", address: "0x30987adF0B11dc698438a99BA04ec3a1AB2c7EaB", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wNFLXx", address: "0x7d87fD6A379714194a797c0bBB8B40c30D250856", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wTSLAx", address: "0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171", decimals: 18, feed: "", usd: 0, kind: "stock" },
  { symbol: "wANTx", address: "0xabec6AeAb037b77c09a2a99264F9C81a35B02649", decimals: 18, feed: "", usd: 0, kind: "stock" },
];

// beforeInitialize, beforeSwap, afterSwap, and both swap return-delta flags
export const HOOK_FLAGS = (1n << 13n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;

export const BIT = {
  GATED_BUY: 1 << 5, AGENT_ONLY: 1 << 6, NFT_STRATEGY: 1 << 9, FEE_FORWARD: 1 << 12, BOSS_RAID: 1 << 17,
  KING_OF_HILL: 1 << 18, ATH_BREAKER: 1 << 19, MEMORY: 1 << 20, BUILDER_CODE: 1 << 21, VELOCITY_FEE: 1 << 24,
};

export type StackConfig = {
  poolManager: string;
  weth: string;
  wethFeed: string; // ETH/USD feed, or the zero address
  wethUsd8: bigint; // ETH price kept on file, used when the feed is missing or stale
  admin: string;
  attester: string;
  startMcapUsd8: bigint;
  launchFee: bigint;
  platformBps: number;
  swapRouter: string;
  log?: (line: string) => void;
};

export const addr = (v: string) => ethers.getAddress(v.toLowerCase());

/** Deploys and wires every contract, then renounces the factory's ownership. */
export async function deployStack(cfg: StackConfig) {
  const [signer] = await ethers.getSigners();
  const log = cfg.log ?? (() => {});
  let gasUsed = 0n;
  const count = async (tx: any) => {
    const rc = await tx.wait();
    gasUsed += rc.gasUsed;
    return rc;
  };
  const d = async (name: string, ...args: any[]) => {
    const c = await (await ethers.getContractFactory(name)).deploy(...args);
    await c.waitForDeployment();
    await count(c.deploymentTransaction());
    log(`${name.padEnd(16)} ${await c.getAddress()}`);
    return c as any;
  };
  const PM = addr(cfg.poolManager), WETH = addr(cfg.weth), admin = addr(cfg.admin);

  // 1. the hook, at an address whose low bits carry its permissions
  const c2 = await d("HookDeployer");
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("PadHook");
  const initCode = ethers.concat([
    Hook.bytecode,
    ethers.AbiCoder.defaultAbiCoder().encode(["address", "address"], [PM, signer.address]),
  ]);
  const hash = ethers.keccak256(initCode);
  let salt = "", HOOK = "";
  for (let i = 0n; i < 5_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { salt = s; HOOK = a; break; }
  }
  if (!HOOK) throw new Error("no hook salt found");
  await count(await c2.deploy(salt, initCode));
  log(`${"PadHook".padEnd(16)} ${HOOK}`);
  const hook: any = await ethers.getContractAt("PadHook", HOOK);

  // 2. bank, vaults, governance
  const bank = await d("PadBank", PM, HOOK, cfg.platformBps);
  const BANK = await bank.getAddress();
  const floor = await d("FloorVault", BANK);
  const holders = await d("HolderVault", BANK);
  const vest = await d("BuybackVault", BANK);
  const evolve = await d("Evolve", HOOK, BANK);
  const dao = await d("PadDAO", await evolve.getAddress(), PM);
  const coinDeployer = await d("PadCoinDeployer");
  const agentPass = await d("AgentPass", admin, addr(cfg.attester));
  const PASS = await agentPass.getAddress();

  // 3. plugins
  const pl: Record<string, any> = {
    GatedBuy: await d("GatedBuy", HOOK, BANK),
    AgentGate: await d("AgentGate", HOOK, BANK, PASS),
    NftStrategy: await d("NftStrategy", HOOK, BANK, WETH, admin),
    FeeForward: await d("FeeForward", HOOK, BANK),
    BossRaid: await d("BossRaid", HOOK, BANK),
    KingOfHill: await d("KingOfHill", HOOK, BANK),
    AthBreaker: await d("AthBreaker", HOOK, BANK),
    MemoryHook: await d("MemoryHook", HOOK, BANK, PASS),
    BuilderCode: await d("BuilderCode", HOOK, BANK, WETH, admin),
    VelocityFee: await d("VelocityFee", HOOK, BANK),
  };
  const order: [string, number][] = [
    ["GatedBuy", BIT.GATED_BUY], ["AgentGate", BIT.AGENT_ONLY], ["NftStrategy", BIT.NFT_STRATEGY], ["FeeForward", BIT.FEE_FORWARD],
    ["BossRaid", BIT.BOSS_RAID], ["KingOfHill", BIT.KING_OF_HILL], ["AthBreaker", BIT.ATH_BREAKER], ["MemoryHook", BIT.MEMORY],
    ["BuilderCode", BIT.BUILDER_CODE], ["VelocityFee", BIT.VELOCITY_FEE],
  ];
  const plugins: Record<string, string> = {};
  for (const [name] of order) plugins[name] = await pl[name].getAddress();

  // 4. Furnace (the fee recipient) and the factory
  const furnace = await d("Furnace", admin, WETH, addr(cfg.swapRouter), ethers.ZeroAddress, ethers.ZeroAddress);
  const FURNACE = await furnace.getAddress();
  const deps = {
    poolManager: PM, hook: HOOK, bank: BANK, weth: WETH, coinDeployer: await coinDeployer.getAddress(),
    floorVault: await floor.getAddress(), holderVault: await holders.getAddress(), buybackVault: await vest.getAddress(),
    evolve: await evolve.getAddress(), dao: await dao.getAddress(),
    wethUsd8: cfg.wethUsd8, wethFeed: addr(cfg.wethFeed),
  };
  const factory = await d(
    "PadFactory", signer.address, admin, deps, FURNACE, cfg.startMcapUsd8, cfg.launchFee,
    order.map(([, bit]) => bit), order.map(([name]) => plugins[name]),
  );
  const FACTORY = await factory.getAddress();

  // 5. one-time wiring, then the deployer keeps no power
  await count(await hook.init(FACTORY, BANK, deps.evolve));
  await count(await bank.init(FACTORY, deps.floorVault, deps.holderVault, deps.buybackVault));
  for (const c of [floor, holders, vest, evolve, dao, coinDeployer]) await count(await c.init(FACTORY));
  const router = await d("PadRouter", PM, FACTORY, WETH);
  const ROUTER = await router.getAddress();
  await count(await factory.setConverter(ROUTER));
  await count(await factory.renounceOwnership());
  // read-only views for the website
  const lens = await d("PadLens", FACTORY);

  return {
    gasUsed,
    contracts: { hook, bank, floor, holders, vest, evolve, dao, coinDeployer, agentPass, furnace, factory, router, lens, ...pl },
    addresses: {
      hookDeployer: c2Addr, hook: HOOK, bank: BANK, factory: FACTORY, router: ROUTER, furnace: FURNACE,
      floorVault: deps.floorVault, holderVault: deps.holderVault, buybackVault: deps.buybackVault,
      evolve: deps.evolve, dao: deps.dao, coinDeployer: deps.coinDeployer, agentPass: PASS,
      poolManager: PM, weth: WETH, lens: await lens.getAddress(),
    },
    plugins,
  };
}

/** ETH/USD from a Chainlink-style feed, 8 decimals; 0 when it cannot be read. */
export async function readFeedUsd8(feed: string): Promise<bigint> {
  if (feed === ethers.ZeroAddress) return 0n;
  try {
    const f = new ethers.Contract(
      feed,
      ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)", "function decimals() view returns (uint8)"],
      ethers.provider,
    );
    const [, answer] = await f.latestRoundData();
    const dec = Number(await f.decimals());
    return dec >= 8 ? BigInt(answer) / 10n ** BigInt(dec - 8) : BigInt(answer) * 10n ** BigInt(8 - dec);
  } catch {
    return 0n;
  }
}
