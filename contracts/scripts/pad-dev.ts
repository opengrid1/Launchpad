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
const W = 'fill="#fff" fill-opacity=".94"';
const L = 'fill="none" stroke="#fff" stroke-opacity=".94" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"';
const MOTIF: Record<number, string> = {
  265: `<rect x="112" y="112" width="78" height="78" rx="20" ${W}/><rect x="210" y="112" width="78" height="78" rx="20" fill="#fff" fill-opacity=".45"/><rect x="112" y="210" width="78" height="78" rx="20" fill="#fff" fill-opacity=".45"/><rect x="210" y="210" width="78" height="78" rx="20" ${W}/>`,
  20: `<circle cx="200" cy="200" r="84" ${L}/>`,
  8: `<path d="M200 96c18 50 74 74 74 138a74 74 0 0 1-148 0c0-30 16-48 30-62 4 22 16 34 30 38-8-40 0-78 14-114Z" ${W}/>`,
  150: `<path d="M92 292 172 150l52 84 30-44 62 102Z" ${W}/>`,
  310: `<path d="M110 286V170l52 44 38-78 38 78 52-44v116Z" ${W}/>`,
  200: `<path d="M96 176c35-40 69-40 104 0s69 40 104 0M96 244c35-40 69-40 104 0s69 40 104 0" ${L}/>`,
  45: `<rect x="104" y="212" width="48" height="84" rx="12" ${W}/><rect x="176" y="160" width="48" height="136" rx="12" ${W}/><rect x="248" y="104" width="48" height="192" rx="12" ${W}/>`,
  95: `<rect x="96" y="124" width="132" height="132" rx="26" fill="#fff" fill-opacity=".5"/><circle cx="238" cy="232" r="72" ${W}/>`,
  180: `<path d="M148 96v208M252 96v208" ${L}/><circle cx="148" cy="200" r="30" ${W}/><circle cx="252" cy="200" r="30" ${W}/>`,
  330: `<path d="M200 100 308 192v108H232v-68h-64v68H92V192Z" ${W}/>`,
  235: `<path d="M150 140h154M150 200h154M150 260h154" ${L}/><circle cx="100" cy="140" r="16" ${W}/><circle cx="100" cy="200" r="16" ${W}/><circle cx="100" cy="260" r="16" ${W}/>`,
};
const meta = (description: string, hue: number, links: Record<string, string> = {}) => {
  const h2 = (hue + 45) % 360, h3 = (hue + 310) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><defs>`
    + `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 86% 58%)"/><stop offset="1" stop-color="hsl(${h2} 82% 40%)"/></linearGradient>`
    + `<radialGradient id="a" cx=".2" cy=".15" r=".8"><stop offset="0" stop-color="hsl(${h3} 95% 70%)" stop-opacity=".9"/><stop offset="1" stop-color="hsl(${h3} 95% 70%)" stop-opacity="0"/></radialGradient>`
    + `<radialGradient id="b" cx=".85" cy=".95" r=".7"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>`
    + `</defs><rect width="400" height="400" fill="url(#g)"/><rect width="400" height="400" fill="url(#a)"/><rect width="400" height="400" fill="url(#b)"/>${MOTIF[hue] ?? MOTIF[20]}</svg>`;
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
  const usdg = await d("MockToken", "Global Dollar", "USDG", 6);
  const USDG = await usdg.getAddress();

  const startBlock = await ethers.provider.getBlockNumber();
  const s = await deployStack({
    poolManager: await pm.getAddress(), weth: WETH, wethFeed: ethers.ZeroAddress, wethUsd8: 3000n * 10n ** 8n,
    admin: deployer.address, attester: deployer.address, startMcapUsd8: 5000n * 10n ** 8n, launchFee: 0n, platformBps: 2000,
    swapRouter: ethers.ZeroAddress,
  });
  const { factory, router, furnace } = s.contracts;
  await (await factory.setQuoteAsset(USDG, true, 10n ** 8n, ethers.ZeroAddress)).wait();
  for (const w of [creator, alice, bob, carol, dave]) {
    await (await usdg.mint(w.address, 1_000_000n * 10n ** 6n)).wait();
    await (await usdg.connect(w).approve(s.addresses.router, ethers.MaxUint256)).wait();
  }

  const base = {
    metadataURI: "", quote: WETH, markets: [] as any[], modules: 0, hookTaxBps: 0, dynMaxBps: 0, dynSigmaBps: 0, snipeBps: 0,
    snipeWindow: 0, maxTxBps: 0, maxTxLiftTicks: 0, sinks: [] as any[], plugins: [] as any[], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n,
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
    modules: M.FIXED_FEES | M.ANTI_SNIPE | M.ANTI_MEV | M.MAX_TX, hookTaxBps: 200, snipeBps: 9000, snipeWindow: 20, maxTxBps: 250, maxTxLiftTicks: 17918,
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
    name: "Two Rivers", symbol: "TWO", metadataURI: meta("One coin, two markets: ETH and USDG. Holders are paid in both.", 180),
    markets: [{ quote: WETH, supplyBps: 6000 }, { quote: USDG, supplyBps: 4000 }],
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
  // the platform's share of every fee goes to the Furnace from the first trade
  if ((await factory.feeRecipient()).toLowerCase() !== s.addresses.furnace.toLowerCase()) await (await factory.setFeeRecipient(s.addresses.furnace)).wait();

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
  await (await router.connect(alice).buyOn(coins.multi, USDG, 400n * 10n ** 6n, 0, alice.address)).wait();
  await (await router.connect(bob).buyOn(coins.multi, USDG, 250n * 10n ** 6n, 0, bob.address)).wait();
  await buy(alice, coins.gated, 0.1);
  await wait(60);

  // the flywheel at work: the platform's share goes to the Furnace, which buys and burns the official coin
  try {
    await (await factory.pushPlatformFees(tradable)).wait();
    console.log("furnace holds", ethers.formatEther(await furnace.pending()), "ETH to spend");
    for (let i = 0; i < 3; i++) {
      await (await furnace.burn(0, 0)).wait();
      await wait(660);
    }
  } catch (e: any) {
    console.log("flywheel seed skipped:", e.shortMessage ?? e.message);
  }

  // a plain WETH/USDG pool at $3,000, standing in for a venue: the ETH route to the USDG pair
  const [c0, c1] = BigInt(WETH) < BigInt(USDG) ? [WETH, USDG] : [USDG, WETH];
  const hop = { currency0: c0, currency1: c1, fee: 3000, tickSpacing: 60, hooks: ethers.ZeroAddress };
  {
    const sqrt = (v: bigint) => { let x = v, y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + v / x) / 2n; } return x; };
    // currency1 per currency0 in raw units: 3,000e6 USDG per 1e18 WETH
    const [num, den] = c0 === WETH ? [3000n * 10n ** 6n, 10n ** 18n] : [10n ** 18n, 3000n * 10n ** 6n];
    await (await (pm as any).initialize(hop, sqrt((num << 192n) / den))).wait();
    const lp = await d("MockV4Lp", await pm.getAddress());
    await (await usdg.mint(deployer.address, 3_000_000n * 10n ** 6n)).wait();
    await (await weth.deposit({ value: E(1000) })).wait();
    for (const t of [usdg, weth]) await (await t.approve(await lp.getAddress(), ethers.MaxUint256)).wait();
    await (await lp.seed(hop, -887220, 887220, 10n ** 16n)).wait();
  }

  const out = {
    chainId: 31337, chainName: "Local", rpcUrl: "http://127.0.0.1:8545", explorerUrl: "", startBlock,
    admin: deployer.address, cronWallet: deployer.address, officialCoin: coins.official,
    contracts: s.addresses, plugins: s.plugins, quotes: { WETH, USDG }, coins,
    routes: { [USDG.toLowerCase()]: [hop] },
  };
  const dest = join(__dirname, "../../pad-web/src/deployments");
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, "local.json"), JSON.stringify(out, null, 2) + "\n");
  console.log("written pad-web/src/deployments/local.json; block", await ethers.provider.getBlockNumber());
}

main().catch((e) => { console.error(e); process.exit(1); });
