import { ethers } from "hardhat";
import { readFileSync, existsSync, readdirSync } from "fs";
import { join } from "path";

// Hook permission bits the PadHook address must carry: beforeInitialize,
// beforeSwap, afterSwap, and both swap return-delta flags.
export const HOOK_FLAGS = (1n << 13n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;

export const M = {
  ANTI_SNIPE: 1 << 0, ANTI_MEV: 1 << 1, MAX_TX: 1 << 2, BACKED_FLOOR: 1 << 3, DEEPEN_LPS: 1 << 4,
  GATED_BUY: 1 << 5, AGENT_ONLY: 1 << 6, BUYBACK_VESTING: 1 << 7, AUTO_BURN: 1 << 8, NFT_STRATEGY: 1 << 9,
  EVOLVE: 1 << 10, DAO: 1 << 11, FEE_FORWARD: 1 << 12, LOAN: 1 << 13, HOLDER_AIRDROP: 1 << 14,
  HOOK_TO_CREATOR: 1 << 15, CREATOR_TO_HOOK: 1 << 16, BOSS_RAID: 1 << 17, KING_OF_HILL: 1 << 18,
  ATH_BREAKER: 1 << 19, MEMORY: 1 << 20, BUILDER_CODE: 1 << 21, DYNAMIC_FEES: 1 << 22, FIXED_FEES: 1 << 23,
  VELOCITY_FEE: 1 << 24, POOL_ONLY: 1 << 25, MULTI_PAIR: 1 << 26,
};
export const SINK = { BURN: 0, DEEPEN: 1, FLOOR: 2, AIRDROP: 3, CREATOR: 4, PLUGIN: 5 };
export const E = (n: string | number) => ethers.parseEther(String(n));
export const coder = ethers.AbiCoder.defaultAbiCoder();

// plugin contract name -> module bit; a plugin missing from the build is skipped
const PLUGINS: [string, number][] = [
  ["GatedBuy", M.GATED_BUY], ["AgentGate", M.AGENT_ONLY], ["NftStrategy", M.NFT_STRATEGY], ["FeeForward", M.FEE_FORWARD],
  ["BossRaid", M.BOSS_RAID], ["KingOfHill", M.KING_OF_HILL], ["AthBreaker", M.ATH_BREAKER], ["MemoryHook", M.MEMORY],
  ["BuilderCode", M.BUILDER_CODE], ["VelocityFee", M.VELOCITY_FEE],
];

function hasArtifact(name: string) {
  // a contract may live in a file named after another one (AgentGate is in GatedBuy.sol)
  const base = join(__dirname, "../../artifacts-pad/contracts/pad/plugins");
  if (!existsSync(base)) return false;
  return readdirSync(base).some((dir) => existsSync(join(base, dir, `${name}.json`)));
}

export async function deployPad(opts: { launchFee?: bigint; startMcapUsd8?: bigint; ethUsd8?: bigint; minLpLock?: number; lp?: string; factory?: string } = {}) {
  const [deployer, admin, creator, alice, bob, carol, keeper] = await ethers.getSigners();
  const d = async (name: string, ...args: any[]) => {
    const c = await (await ethers.getContractFactory(name)).deploy(...args);
    await c.waitForDeployment();
    return c as any;
  };

  const weth = await d("MockWETH");
  const WETH = await weth.getAddress();
  const art = JSON.parse(
    readFileSync(join(__dirname, "../../../node_modules/@uniswap/v4-core/out/PoolManager.sol/PoolManager.json"), "utf8"),
  );
  const pm: any = await new ethers.ContractFactory(art.abi, art.bytecode.object, deployer).deploy(deployer.address);
  await pm.waitForDeployment();
  const PM = await pm.getAddress();

  // hook at a flag-encoded address
  const c2 = await d("HookDeployer");
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("PadHook");
  const initCode = ethers.concat([Hook.bytecode, coder.encode(["address", "address"], [PM, deployer.address])]);
  const hash = ethers.keccak256(initCode);
  let salt = "", hookAddr = "";
  for (let i = 0n; i < 4_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { salt = s; hookAddr = a; break; }
  }
  if (!hookAddr) throw new Error("no hook salt found");
  await (await c2.deploy(salt, initCode)).wait();
  const hook: any = await ethers.getContractAt("PadHook", hookAddr);

  const bank = await d("PadBank", PM, hookAddr, 2000);
  const BANK = await bank.getAddress();
  const floor = await d("FloorVault", BANK);
  const holders = await d("HolderVault", BANK);
  const vest = await d("BuybackVault", BANK);
  const evolve = await d("Evolve", hookAddr, BANK);
  const dao = await d("PadDAO", await evolve.getAddress(), PM);
  const coinDeployer = await d("PadCoinDeployer");
  const agentPass = await d("AgentPass", admin.address, keeper.address);

  const mockNft = await d("MockNFT");
  const pluginAddrs: string[] = [];
  const pluginBits: number[] = [];
  const plugins: Record<string, any> = {};
  for (const [name, bit] of PLUGINS) {
    if (!hasArtifact(name)) continue;
    let c: any;
    if (name === "AgentGate" || name === "MemoryHook") c = await d(name, hookAddr, BANK, await agentPass.getAddress());
    else if (name === "NftStrategy") c = await d(name, hookAddr, BANK, WETH, admin.address);
    else if (name === "BuilderCode") c = await d(name, hookAddr, BANK, WETH, admin.address);
    else c = await d(name, hookAddr, BANK);
    plugins[name] = c;
    pluginAddrs.push(await c.getAddress());
    pluginBits.push(bit);
  }

  const furnace = await d("Furnace", admin.address, WETH, ethers.ZeroAddress, ethers.ZeroAddress, ethers.ZeroAddress);
  const deps = {
    lp: opts.lp ?? ethers.ZeroAddress, minLpLock: opts.minLpLock ?? 180, // the local chain has no position manager or locker: the factory holds the liquidity
    poolManager: PM, hook: hookAddr, bank: BANK, weth: WETH, coinDeployer: await coinDeployer.getAddress(),
    floorVault: await floor.getAddress(), holderVault: await holders.getAddress(), buybackVault: await vest.getAddress(),
    evolve: await evolve.getAddress(), dao: await dao.getAddress(),
    wethUsd8: opts.ethUsd8 ?? 3_000n * 10n ** 8n, wethFeed: ethers.ZeroAddress,
  };
  const factory = await d(
    opts.factory ?? "PadFactory", deployer.address, admin.address, deps, await furnace.getAddress(),
    opts.startMcapUsd8 ?? 5_000n * 10n ** 8n, opts.launchFee ?? 0n, pluginBits, pluginAddrs,
  );
  const FACTORY = await factory.getAddress();

  await (await hook.init(FACTORY, BANK, deps.evolve)).wait();
  await (await bank.init(FACTORY, deps.floorVault, deps.holderVault, deps.buybackVault)).wait();
  for (const c of [floor, holders, vest, evolve, dao, coinDeployer]) await (await c.init(FACTORY)).wait();

  const router = await d("PadRouter", PM, FACTORY, WETH);
  await (await factory.setConverter(await router.getAddress())).wait();
  const lens = await d("PadLens", FACTORY);

  return {
    deployer, admin, creator, alice, bob, carol, keeper,
    weth, WETH, pm, PM, hook, hookAddr, bank, BANK, floor, holders, vest, evolve, dao, agentPass, mockNft,
    plugins, furnace, factory, FACTORY, router, ROUTER: await router.getAddress(), lens, d,
  };
}

export type Pad = Awaited<ReturnType<typeof deployPad>>;

export function launchParams(p: Pad, over: Record<string, any> = {}) {
  return {
    name: "Test Coin", symbol: "TEST", metadataURI: "ipfs://x", quote: p.WETH, markets: [],
    modules: 0, hookTaxBps: 0, dynMaxBps: 0, dynSigmaBps: 0, snipeBps: 0, snipeWindow: 0, maxTxBps: 0, maxTxLiftTicks: 0,
    sinks: [], plugins: [], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n,
    ...over,
  };
}

/** Launches a coin as `creator` and returns its contract, address and pool id. */
export async function launch(p: Pad, over: Record<string, any> = {}, value?: bigint) {
  const params = launchParams(p, over);
  const fee: bigint = await p.factory.LAUNCH_FEE();
  const v = value ?? fee + (params.quote === p.WETH ? BigInt(params.devBuy) : 0n);
  const tx = await p.factory.connect(p.creator).launch(params, { value: v });
  const rc = await tx.wait();
  const ev = rc.logs.map((l: any) => { try { return p.factory.interface.parseLog(l); } catch { return null; } })
    .find((e: any) => e && e.name === "Launched");
  const addr: string = ev.args.token;
  const coin: any = await ethers.getContractAt("PadCoinPlus", addr);
  return { coin, addr, id: ev.args.poolId as string, rc };
}

export async function buy(p: Pad, who: any, coin: string, eth: bigint) {
  return (await p.router.connect(who).buy(coin, 0, who.address, { value: eth })).wait();
}

export async function sell(p: Pad, who: any, coin: any, amount: bigint) {
  await (await coin.connect(who).approve(p.ROUTER, amount)).wait();
  return (await p.router.connect(who).sell(await coin.getAddress(), amount, 0, who.address)).wait();
}

export async function warp(seconds: number) {
  await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine", []);
}

/**
 * Uniswap v4 wraps a revert raised inside a hook, so the custom error arrives
 * nested in the PoolManager's own error. This checks the inner one.
 */
export async function expectInnerRevert(promise: Promise<any>, contract: any, errorName: string) {
  const sel = contract.interface.getError(errorName).selector.slice(2).toLowerCase();
  try {
    const tx = await promise;
    if (tx?.wait) await tx.wait();
  } catch (e: any) {
    const data = String(e?.data ?? e?.error?.data ?? e?.info?.error?.data ?? e?.message ?? "").toLowerCase();
    if (!data.includes(sel)) throw new Error(`reverted, but not with ${errorName}: ${data.slice(0, 300)}`);
    return;
  }
  throw new Error(`expected a revert with ${errorName}`);
}
