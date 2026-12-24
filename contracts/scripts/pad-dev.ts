import { ethers } from "hardhat";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import { BIT, deployStack } from "./pad-lib";

// Local development chain for the website. Start a node, then run this against it:
//
//   npx hardhat --config hardhat.config.pad.ts node
//   npx hardhat --config hardhat.config.pad.ts run scripts/pad-dev.ts --network localhost
//
// It deploys a mock WETH, a real Uniswap v4 PoolManager and the whole pad stack,
// launches a set of coins that covers the modules, makes some trades, and
// writes the addresses to pad-web/src/deployments/local.json.

const M = {
  ANTI_SNIPE: 1 << 0, ANTI_MEV: 1 << 1, MAX_TX: 1 << 2, LOAN: 1 << 13, EVOLVE: 1 << 10, BUYBACK_VESTING: 1 << 7,
  DYNAMIC_FEES: 1 << 22, FIXED_FEES: 1 << 23, POOL_ONLY: 1 << 25,
};
const SINK = { BURN: 0, DEEPEN: 1, FLOOR: 2, AIRDROP: 3, CREATOR: 4 };
const E = (n: string | number) => ethers.parseEther(String(n));
const enc = (types: string[], values: any[]) => ethers.AbiCoder.defaultAbiCoder().encode(types, values);
const meta = (description: string, hue: number, links: Record<string, string> = {}) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 85% 60%)"/><stop offset="1" stop-color="hsl(${(hue + 70) % 360} 80% 45%)"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#g)"/><circle cx="32" cy="32" r="13" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="5"/></svg>`;
  const json = { description, image: "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"), ...links };
  return "data:application/json;base64," + Buffer.from(JSON.stringify(json)).toString("base64");
};

async function main() {
  const signers = await ethers.getSigners();
  const [deployer, creator, alice, bob, carol, dave] = signers;
  const d = async (name: string, ...args: any[]) => {
    const c = await (await ethers.getContractFactory(name)).deploy(...args);
    await c.waitForDeployment();
    return c as any;
  };
  const weth = await d("MockWETH");
  const WETH = await weth.getAddress();
  const art = JSON.parse(readFileSync(join(__dirname, "../../node_modules/@uniswap/v4-core/out/PoolManager.sol/PoolManager.json"), "utf8"));
  const pm = await new ethers.ContractFactory(art.abi, art.bytecode.object, deployer).deploy(deployer.address);
  await pm.waitForDeployment();
  const usdc = await d("MockToken", "USD Coin", "USDC", 6);
  const USDC = await usdc.getAddress();

  const startBlock = await ethers.provider.getBlockNumber();
  const s = await deployStack({
    poolManager: await pm.getAddress(), weth: WETH, wethFeed: ethers.ZeroAddress, wethUsd8: 3000n * 10n ** 8n,
    admin: deployer.address, attester: deployer.address, startMcapUsd8: 5000n * 10n ** 8n, launchFee: 0n, platformBps: 2000,
    swapRouter: ethers.ZeroAddress,
  });
  const { factory, router, furnace } = s.contracts;
  await (await factory.setQuoteAsset(USDC, true, 10n ** 8n, ethers.ZeroAddress)).wait();
  for (const w of [creator, alice, bob, carol, dave]) {
    await (await usdc.mint(w.address, 1_000_000n * 10n ** 6n)).wait();
    await (await usdc.connect(w).approve(s.addresses.router, ethers.MaxUint256)).wait();
  }

  const base = {
    metadataURI: "", quote: WETH, markets: [] as any[], modules: 0, hookTaxBps: 0, dynMaxBps: 0, dynSigmaBps: 0, snipeBps: 0,
    snipeWindow: 0, maxTxBps: 0, sinks: [] as any[], plugins: [] as any[], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n,
  };
  const launch = async (over: Record<string, any>) => {
    const p = { ...base, ...over };
    const rc = await (await factory.connect(creator).launch(p, { value: p.quote === WETH ? p.devBuy : 0n })).wait();
    const ev = rc.logs.map((l: any) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "Launched");
    console.log("launched", p.symbol.padEnd(6), ev.args.token);
    return ev.args.token as string;
  };
  const split = "tuple(uint16 burn,uint16 deepen,uint16 holders,uint16 creator)";

  const coins: Record<string, string> = {};
  coins.official = await launch({ name: "Pad Official", symbol: "PAD", metadataURI: meta("The platform coin. The flywheel buys it back and burns it.", 265, { x: "https://x.com" }), devBuy: E(0.2) });
  coins.plain = await launch({ name: "Plain Jane", symbol: "PLAIN", metadataURI: meta("No modules: the 1% base fee only.", 20) });
  coins.burner = await launch({
    name: "Slow Burn", symbol: "BURN", metadataURI: meta("2% hook tax: 80% buys back and burns, 20% deepens the pool.", 8),
    modules: M.FIXED_FEES | M.ANTI_SNIPE | M.ANTI_MEV | M.MAX_TX, hookTaxBps: 200, snipeBps: 9000, snipeWindow: 20, maxTxBps: 250,
    sinks: [{ kind: SINK.BURN, bps: 8000 }, { kind: SINK.DEEPEN, bps: 2000 }],
  });
  coins.floor = await launch({
    name: "Bedrock", symbol: "ROCK", metadataURI: meta("5% hook tax: half backs a floor you can redeem or borrow against, half is paid to holders.", 150),
    modules: M.FIXED_FEES | M.LOAN, hookTaxBps: 500, sinks: [{ kind: SINK.FLOOR, bps: 5000 }, { kind: SINK.AIRDROP, bps: 5000 }],
  });
  coins.games = await launch({
    name: "Arcade", symbol: "PLAY", metadataURI: meta("5% hook tax split between the boss raid, the hill and the ATH breaker.", 310),
    modules: M.FIXED_FEES, hookTaxBps: 500,
    plugins: [
      { module: BIT.BOSS_RAID, potBps: 4000, data: enc(["uint256", "uint16", "uint256", "uint16", "uint16", "uint32", "uint256"], [E(0.5), 0, 0, 0, 0, 0, 0]) },
      { module: BIT.KING_OF_HILL, potBps: 3000, data: enc(["uint32", "uint8"], [600, 1]) },
      { module: BIT.ATH_BREAKER, potBps: 3000, data: enc(["uint8"], [1]) },
    ],
  });
  coins.velocity = await launch({
    name: "Steady Hands", symbol: "CALM", metadataURI: meta("Dumps below the 4 h average pay up to +3%. Dip buys earn their hook tax back.", 200),
    modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.CREATOR, bps: 9000 }],
    plugins: [{ module: BIT.VELOCITY_FEE, potBps: 1000, data: enc(["uint8", "uint16"], [1, 300]) }],
  });
  coins.dynamic = await launch({
    name: "Deep End", symbol: "DEEP", metadataURI: meta("Dynamic fees: the bigger the bite of the book, the higher the tax. The creator's cut vests for 30 days.", 45),
    modules: M.DYNAMIC_FEES | M.BUYBACK_VESTING, hookTaxBps: 100, dynMaxBps: 900, dynSigmaBps: 10000,
    sinks: [{ kind: SINK.CREATOR, bps: 10000 }], vesting: enc(["uint8", "uint32", "uint256[]", "uint16[]"], [0, 30 * 86400, [], []]),
  });
  coins.evolve = await launch({
    name: "Shapeshifter", symbol: "MORPH", metadataURI: meta("Evolve: the creator moves the fee and its split after launch, inside caps fixed at launch.", 95),
    modules: M.EVOLVE, hookTaxBps: 100, evolve: enc(["uint16", split], [300, { burn: 2000, deepen: 8000, holders: 0, creator: 0 }]),
  });
  coins.multi = await launch({
    name: "Two Rivers", symbol: "TWO", metadataURI: meta("One coin, two markets: ETH and USDC. Holders are paid in both.", 180),
    markets: [{ quote: WETH, supplyBps: 6000 }, { quote: USDC, supplyBps: 4000 }],
    modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.AIRDROP, bps: 10000 }],
  });
  coins.poolOnly = await launch({
    name: "Home Turf", symbol: "HOME", metadataURI: meta("Pool only: it trades on its own pool and nowhere else.", 330), modules: M.POOL_ONLY,
  });
  coins.gated = await launch({
    name: "Guest List", symbol: "LIST", metadataURI: meta("Gated Buy: for the first hour only listed wallets can buy.", 235),
    plugins: [{ module: BIT.GATED_BUY, potBps: 0, data: enc(["uint32", "uint256", "address[]"], [3600, E(0.5), [alice.address, bob.address]]) }],
  });

  // the flywheel
  await (await furnace.setKeeper(deployer.address)).wait();
  await (await furnace.setTarget(s.addresses.router, coins.official)).wait();

  // some history: trades spread over a few hours
  const wait = async (seconds: number) => { await ethers.provider.send("evm_increaseTime", [seconds]); await ethers.provider.send("evm_mine", []); };
  // a trade a module refuses (max tx, anti-MEV, a gate) is simply skipped
  const buy = async (who: any, coin: string, eth: number) => {
    try { await (await router.connect(who).buy(coin, 0, who.address, { value: E(eth.toFixed(6)) })).wait(); } catch {}
  };
  const sell = async (who: any, coin: string, share: number) => {
    const c: any = await ethers.getContractAt("PadCoin", coin);
    const amt = ((await c.balanceOf(who.address)) * BigInt(Math.round(share * 1000))) / 1000n;
    if (amt === 0n) return;
    await (await c.connect(who).approve(s.addresses.router, amt)).wait();
    try { await (await router.connect(who).sell(coin, amt, 0, who.address)).wait(); } catch {}
  };
  await wait(30);
  const traders = [alice, bob, carol, dave];
  const tradable = [coins.official, coins.plain, coins.burner, coins.floor, coins.games, coins.velocity, coins.dynamic, coins.evolve, coins.multi, coins.poolOnly];
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let round = 0; round < 14; round++) {
    for (const coin of tradable) {
      const who = traders[Math.floor(rnd() * traders.length)];
      if (rnd() < 0.72) await buy(who, coin, 0.005 + rnd() * 0.06);
      else await sell(who, coin, 0.15 + rnd() * 0.5);
    }
    await wait(600 + Math.floor(rnd() * 900));
  }
  await (await router.connect(alice).buyOn(coins.multi, USDC, 400n * 10n ** 6n, 0, alice.address)).wait();
  await (await router.connect(bob).buyOn(coins.multi, USDC, 250n * 10n ** 6n, 0, bob.address)).wait();
  await buy(alice, coins.gated, 0.1);
  await wait(60);

  const out = {
    chainId: 31337, chainName: "Local", rpcUrl: "http://127.0.0.1:8545", explorerUrl: "", startBlock,
    admin: deployer.address, cronWallet: deployer.address, officialCoin: coins.official,
    contracts: s.addresses, plugins: s.plugins, quotes: { WETH, USDC }, coins,
  };
  const dest = join(__dirname, "../../pad-web/src/deployments");
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, "local.json"), JSON.stringify(out, null, 2) + "\n");
  console.log("written pad-web/src/deployments/local.json; block", await ethers.provider.getBlockNumber());
}

main().catch((e) => { console.error(e); process.exit(1); });
