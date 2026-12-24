import { ethers, network } from "hardhat";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";

// Deploys the pad launchpad: one Uniswap v4 hook, the fee bank, the vaults,
// Evolve + DAO, the 10 plugin modules, the factory, the router and the Furnace.
//
// Ink mainnet (chain 57073), with a funded deployer key in .env.deployer:
//   npx hardhat --config hardhat.config.pad.ts run scripts/deploy-pad.ts --network ink
//
// Dry run on a local chain (deploys a mock WETH and a real PoolManager first,
// then launches a coin and trades it to prove the wiring):
//   npx hardhat --config hardhat.config.pad.ts run scripts/deploy-pad.ts
//
// Env (all optional on Ink):
//   ADMIN            platform admin wallet (pause, fee recipient, pair assets, recover LP)
//   KEEPER           cron wallet the admin later makes the Furnace keeper
//   ATTESTER         wallet that signs Agent Pass claims (default: ADMIN)
//   START_MCAP_USD   opening market cap in USD (default 5000)
//   LAUNCH_FEE_ETH   flat launch fee in ETH (default 0)
//   PLATFORM_BPS     platform share of the 1% base fee (default 2000 = 20%)
//   SWAP_ROUTER      Uniswap V3 style router the Furnace uses for pair assets (default none)

const INK = {
  poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
  weth: "0x4200000000000000000000000000000000000006",
  ethUsdFeed: "0x963d5d3aD2Dfd3fe759d376fF62A0963176DBdF5",
  admin: "0x5dddea56774f01fc9d207bbd7b7633596a2f4a0b",
  keeper: "0x00a683a7ffae5c3fac1914750cb3d5326f392d26",
};

// beforeInitialize, beforeSwap, afterSwap, and both swap return-delta flags
const HOOK_FLAGS = (1n << 13n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;

const BIT = {
  GATED_BUY: 1 << 5, AGENT_ONLY: 1 << 6, NFT_STRATEGY: 1 << 9, FEE_FORWARD: 1 << 12, BOSS_RAID: 1 << 17,
  KING_OF_HILL: 1 << 18, ATH_BREAKER: 1 << 19, MEMORY: 1 << 20, BUILDER_CODE: 1 << 21, VELOCITY_FEE: 1 << 24,
};

async function main() {
  const [signer] = await ethers.getSigners();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const local = chainId === 31337;
  if (!local && chainId !== 57073) throw new Error(`unexpected chain ${chainId}: this script targets Ink (57073)`);

  const d = async (name: string, ...args: any[]) => {
    const c = await (await ethers.getContractFactory(name)).deploy(...args);
    await c.waitForDeployment();
    const a = await c.getAddress();
    console.log(name.padEnd(16), a);
    return c as any;
  };
  const addr = (v: string) => ethers.getAddress(v.toLowerCase());

  let PM = INK.poolManager, WETH = INK.weth, feed = INK.ethUsdFeed;
  if (local) {
    WETH = await (await d("MockWETH")).getAddress();
    const art = JSON.parse(
      readFileSync(join(__dirname, "../../node_modules/@uniswap/v4-core/out/PoolManager.sol/PoolManager.json"), "utf8"),
    );
    const pm = await new ethers.ContractFactory(art.abi, art.bytecode.object, signer).deploy(signer.address);
    await pm.waitForDeployment();
    PM = await pm.getAddress();
    feed = ethers.ZeroAddress;
  }
  const admin = addr(process.env.ADMIN ?? (local ? signer.address : INK.admin));
  const keeper = addr(process.env.KEEPER ?? (local ? signer.address : INK.keeper));
  const attester = addr(process.env.ATTESTER ?? admin);
  const startMcap = BigInt(process.env.START_MCAP_USD ?? "5000") * 10n ** 8n;
  const launchFee = ethers.parseEther(process.env.LAUNCH_FEE_ETH ?? "0");
  const platformBps = Number(process.env.PLATFORM_BPS ?? "2000");
  const swapRouter = process.env.SWAP_ROUTER ? addr(process.env.SWAP_ROUTER) : ethers.ZeroAddress;
  console.log(`chain ${chainId}  deployer ${signer.address}  admin ${admin}  keeper ${keeper}`);
  PM = addr(PM); WETH = addr(WETH);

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
  await (await c2.deploy(salt, initCode)).wait();
  console.log("PadHook".padEnd(16), HOOK);
  const hook: any = await ethers.getContractAt("PadHook", HOOK);

  // 2. bank, vaults, governance
  const bank = await d("PadBank", PM, HOOK, platformBps);
  const BANK = await bank.getAddress();
  const floor = await d("FloorVault", BANK);
  const holders = await d("HolderVault", BANK);
  const vest = await d("BuybackVault", BANK);
  const evolve = await d("Evolve", HOOK, BANK);
  const dao = await d("PadDAO", await evolve.getAddress(), PM);
  const coinDeployer = await d("PadCoinDeployer");
  const agentPass = await d("AgentPass", admin, attester);
  const PASS = await agentPass.getAddress();

  // 3. plugins
  const plugins: Record<string, string> = {
    GatedBuy: await (await d("GatedBuy", HOOK, BANK)).getAddress(),
    AgentGate: await (await d("AgentGate", HOOK, BANK, PASS)).getAddress(),
    NftStrategy: await (await d("NftStrategy", HOOK, BANK, WETH, admin)).getAddress(),
    FeeForward: await (await d("FeeForward", HOOK, BANK)).getAddress(),
    BossRaid: await (await d("BossRaid", HOOK, BANK)).getAddress(),
    KingOfHill: await (await d("KingOfHill", HOOK, BANK)).getAddress(),
    AthBreaker: await (await d("AthBreaker", HOOK, BANK)).getAddress(),
    MemoryHook: await (await d("MemoryHook", HOOK, BANK, PASS)).getAddress(),
    BuilderCode: await (await d("BuilderCode", HOOK, BANK, WETH, admin)).getAddress(),
    VelocityFee: await (await d("VelocityFee", HOOK, BANK)).getAddress(),
  };
  const bits = [BIT.GATED_BUY, BIT.AGENT_ONLY, BIT.NFT_STRATEGY, BIT.FEE_FORWARD, BIT.BOSS_RAID, BIT.KING_OF_HILL, BIT.ATH_BREAKER, BIT.MEMORY, BIT.BUILDER_CODE, BIT.VELOCITY_FEE];
  const pluginAddrs = [plugins.GatedBuy, plugins.AgentGate, plugins.NftStrategy, plugins.FeeForward, plugins.BossRaid, plugins.KingOfHill, plugins.AthBreaker, plugins.MemoryHook, plugins.BuilderCode, plugins.VelocityFee];

  // 4. Furnace (the fee recipient) and the factory
  const furnace = await d("Furnace", admin, WETH, swapRouter, ethers.ZeroAddress, ethers.ZeroAddress);
  const FURNACE = await furnace.getAddress();
  const deps = {
    poolManager: PM, hook: HOOK, bank: BANK, weth: WETH, coinDeployer: await coinDeployer.getAddress(),
    floorVault: await floor.getAddress(), holderVault: await holders.getAddress(), buybackVault: await vest.getAddress(),
    evolve: await evolve.getAddress(), dao: await dao.getAddress(),
    wethUsd8: BigInt(process.env.ETH_USD ?? "3000") * 10n ** 8n, wethFeed: feed,
  };
  const factory = await d("PadFactory", signer.address, admin, deps, FURNACE, startMcap, launchFee, bits, pluginAddrs);
  const FACTORY = await factory.getAddress();

  // 5. one-time wiring, then the deployer keeps no power
  await (await hook.init(FACTORY, BANK, deps.evolve)).wait();
  await (await bank.init(FACTORY, deps.floorVault, deps.holderVault, deps.buybackVault)).wait();
  for (const c of [floor, holders, vest, evolve, dao, coinDeployer]) await (await c.init(FACTORY)).wait();
  const router = await d("PadRouter", PM, FACTORY, WETH);
  const ROUTER = await router.getAddress();
  await (await factory.setConverter(ROUTER)).wait();
  await (await factory.renounceOwnership()).wait();
  console.log("wired; factory ownership renounced. ETH/USD on file:", (await factory.ethUsd8()).toString());

  const startBlock = await ethers.provider.getBlockNumber();
  const out = {
    chainId, model: "pad: one v4 hook, 25 modules, 1% base split creator/platform, admin-managed liquidity",
    admin, keeper, startBlock, platformBps, startMcapUsd8: startMcap.toString(), launchFee: launchFee.toString(),
    contracts: {
      hookDeployer: c2Addr, hook: HOOK, bank: BANK, factory: FACTORY, router: ROUTER, furnace: FURNACE,
      floorVault: deps.floorVault, holderVault: deps.holderVault, buybackVault: deps.buybackVault,
      evolve: deps.evolve, dao: deps.dao, coinDeployer: deps.coinDeployer, agentPass: PASS,
      poolManager: PM, weth: WETH,
    },
    plugins,
  };

  if (local) {
    // smoke test: launch a coin with a fixed tax and Velocity, buy, sell
    const enc = ethers.AbiCoder.defaultAbiCoder();
    const params = {
      name: "Smoke", symbol: "SMOKE", metadataURI: "", quote: WETH, markets: [], modules: 1 << 23, hookTaxBps: 200, dynMaxBps: 0,
      dynSigmaBps: 0, snipeBps: 0, snipeWindow: 0, maxTxBps: 0, sinks: [{ kind: 0, bps: 9000 }],
      plugins: [{ module: BIT.VELOCITY_FEE, potBps: 1000, data: enc.encode(["uint8", "uint16"], [1, 300]) }],
      vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: ethers.parseEther("0.1"),
    };
    await (await factory.launch(params, { value: launchFee + params.devBuy })).wait();
    const coinAddr = await factory.allTokens(0);
    const coin: any = await ethers.getContractAt("PadCoin", coinAddr);
    await (await router.buy(coinAddr, 0, signer.address, { value: ethers.parseEther("1") })).wait();
    const bal: bigint = await coin.balanceOf(signer.address);
    await (await coin.approve(ROUTER, bal)).wait();
    await (await router.sell(coinAddr, bal / 2n, 0, signer.address)).wait();
    await (await factory.pushPlatformFees([coinAddr])).wait();
    console.log("smoke ok: coin", coinAddr, "burned", ethers.formatEther(await bank.burnedCoins(await bank.poolOf(coinAddr))),
      "furnace WETH", ethers.formatEther(await (await ethers.getContractAt("MockWETH", WETH)).balanceOf(FURNACE)));
    return;
  }

  mkdirSync(join(__dirname, "../deployments"), { recursive: true });
  const file = join(__dirname, `../deployments/${network.name}-pad.json`);
  writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log("written", file);
  console.log(`
Next, from the admin wallet (${admin}):
  1. Launch the official coin, then Furnace.setTarget(${ROUTER}, <official coin>)
  2. Furnace.setKeeper(${keeper})          turns the automatic burns on
  3. NftStrategy.setKeeper / listCollection / setMarket, if NFT Strategy is used
  4. BuilderCode.setVenue(<venue>), if Builder Code is used
  5. PadFactory.setQuoteAsset(<asset>, true, <usd8>, <feed>) for each extra pair asset`);
}

main().catch((e) => { console.error(e); process.exit(1); });
