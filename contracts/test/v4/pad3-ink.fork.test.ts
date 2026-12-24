import { expect } from "chai";
import { ethers, network } from "hardhat";

// Modular launchpad (pad3) on an Ink mainnet fork: real Uniswap V4 PoolManager,
// WETH and the wrapped xStock pools.
//   FORK=1 FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://rpc-gel.inkonchain.com ROBINHOOD_CHAIN_ID=57073 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/pad3-ink.fork.test.ts
const POOL_MANAGER = "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const WETH = "0x4200000000000000000000000000000000000006";
const ROUTER02 = "0x177778F19E89dD1012BdBe603F144088A95C4B53";
const USDC = "0x2D270e6886d130D724215A266106e6832161EAEd";
const USDG = "0xe343167631d89B6Ffc58B88d6b7fB0228795491D";
const WSPYX = "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540";
const WNVDAX = "0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5";
const XSTOCK_HOOK = "0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc";
const KEY_T = "tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)";
const key = (a: string, b: string) => { const [c0, c1] = BigInt(a) < BigInt(b) ? [a, b] : [b, a]; return { currency0: c0, currency1: c1, fee: 0x800000, tickSpacing: 1, hooks: XSTOCK_HOOK }; };
const route = (...tokens: string[]) => ethers.AbiCoder.defaultAbiCoder().encode(["bytes", `${KEY_T}[]`], ["0x", tokens.slice(1).map((t, i) => key(tokens[i], t))]);
const NVDA_ROUTE = route(WETH, USDC, USDG, WSPYX, WNVDAX);
const NO_ROUTE = "0x";
const ETH_USD_8 = 1_390n * 10n ** 8n;
const NVDA_USD_8 = 124n * 10n ** 8n;
const LIMITS: [number, number, bigint] = [50, 25, 1_000_000n];
const PLATFORM_BPS = 3000; // the platform keeps 30% of the 1% base fee; the creator 70%

const HOOK_FLAGS = (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"];
const PM_ABI = ["function balanceOf(address owner, uint256 id) view returns (uint256)"];
const E = ethers.parseEther;
const DAY = 86_400;

async function deployAll(admin: any) {
  const c2 = await (await ethers.getContractFactory("HookDeployer")).deploy();
  await c2.waitForDeployment();
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("Pad3Hook");
  const hookInit = ethers.concat([Hook.bytecode, ethers.AbiCoder.defaultAbiCoder().encode(["address", "address"], [POOL_MANAGER, admin.address])]);
  const hookHash = ethers.keccak256(hookInit);
  let hookAddr = "", salt = "";
  for (let i = 0n; i < 2_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hookHash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { hookAddr = a; salt = s; break; }
  }
  await (await c2.deploy(salt, hookInit)).wait();
  const hook = await ethers.getContractAt("Pad3Hook", hookAddr);
  const tokenDeployer = await (await ethers.getContractFactory("Pad3TokenDeployer")).deploy();
  await tokenDeployer.waitForDeployment();
  const factory = await (await ethers.getContractFactory("Pad3Factory")).deploy(
    admin.address, admin.address, POOL_MANAGER, hookAddr, await tokenDeployer.getAddress(), WETH, ETH_USD_8, PLATFORM_BPS, ...LIMITS,
  );
  await factory.waitForDeployment();
  // The pad2 router reads only `listings` and `poolKeyOf`, which pad3 keeps.
  const router = await (await ethers.getContractFactory("StockPadRouter")).deploy(POOL_MANAGER, await factory.getAddress(), WETH, ROUTER02);
  await router.waitForDeployment();
  await (await factory.connect(admin).setConverter(await router.getAddress())).wait();
  await (await tokenDeployer.setFactory(await factory.getAddress())).wait();
  await (await hook.connect(admin).setFactory(await factory.getAddress())).wait();
  await (await factory.connect(admin).setQuoteAsset(WNVDAX, true, NVDA_USD_8, ethers.ZeroAddress)).wait();
  return { hook, factory, router };
}

type Mods = { pair?: string; tax?: number; burn?: number; lp?: number; holders?: number; creator?: number; creatorToPot?: boolean; maxTx?: number; antiMev?: boolean; snipe?: number; snipeSeconds?: number; vestDays?: number };
/** `tax` in percent on top of the 1% base; burn / lp / holders / creator are percent of the pot; `maxTx` percent of supply; `snipe` percent. */
function params(m: Mods) {
  return {
    name: "Pad Test", symbol: "PADT", metadataURI: "{}", pair: m.pair ?? WETH,
    taxBps: Math.round((m.tax ?? 0) * 100), burnBps: (m.burn ?? 0) * 100, lpBps: (m.lp ?? 0) * 100, holderBps: (m.holders ?? 0) * 100, creatorBps: (m.creator ?? 0) * 100,
    creatorToPot: !!m.creatorToPot, maxTxBps: Math.round((m.maxTx ?? 0) * 100), antiMev: !!m.antiMev,
    snipeBps: Math.round((m.snipe ?? 0) * 100), snipeSeconds: m.snipeSeconds ?? 0, vestSeconds: Math.round((m.vestDays ?? 0) * DAY),
  };
}
async function launch(factory: any, creator: any, m: Mods = {}, ethIn = 0n, r = NO_ROUTE) {
  const n = Number(await factory.totalTokens());
  await (await factory.connect(creator).launch(params(m), ethers.hexlify(ethers.randomBytes(32)), r, { value: ethIn })).wait();
  return await ethers.getContractAt("Pad3Token", await factory.allTokens(n));
}
const mine = async (n = 1) => { for (let i = 0; i < n; i++) await network.provider.send("evm_mine", []); };
const tol = E("0.000001");

/** Nothing is left anywhere it should not be: the hook's V4 claims match its own books, and it holds no tokens. */
async function checkHookBooks(hook: any, coin: any, pair: string) {
  const pm = new ethers.Contract(POOL_MANAGER, PM_ABI, ethers.provider);
  const hookAddr = await hook.getAddress(), coinAddr = await coin.getAddress();
  const q = await hook.queued(coinAddr);
  expect(await pm.balanceOf(hookAddr, BigInt(pair)), "pair claims").to.equal((await hook.owed(coinAddr)) + q.burn + q.lp);
  expect(await pm.balanceOf(hookAddr, BigInt(coinAddr)), "coin claims").to.equal(await hook.unburned(coinAddr));
  expect(await new ethers.Contract(pair, ERC20, ethers.provider).balanceOf(hookAddr)).to.equal(0n);
  expect(await coin.balanceOf(hookAddr)).to.equal(0n);
}

describe("modular launchpad (pad3) on Ink (fork)", function () {
  this.timeout(1_800_000);

  it("no modules: every swap pays the 1% base fee, 70% to the creator and 30% to the platform", async () => {
    const [admin, creator, alice] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const coin = await launch(factory, creator, {}, E("0.05"));
    const coinAddr = await coin.getAddress();
    expect((await factory.listings(coinAddr)).taxBps).to.equal(100n);
    expect(await coin.creatorEarns()).to.equal(true);
    expect(await coin.holdersEarn()).to.equal(false);
    const c0 = await coin.creatorFees(), p0 = await coin.platformFees();
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.2") })).wait();
    const fee = E("0.002");
    expect((await coin.creatorFees()) - c0).to.be.closeTo((fee * 70n) / 100n, tol);
    expect((await coin.platformFees()) - p0).to.be.closeTo((fee * 30n) / 100n, tol);
    expect(await coin.totalBurned()).to.equal(0n);
    expect(await coin.totalLpAdded()).to.equal(0n);
    expect(await coin.totalHolderRewards()).to.equal(0n);
    // A sell pays the same fee, on what the pool pays out.
    const bal = await coin.balanceOf(alice.address);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    const c1 = await coin.totalCreatorFees(), p1 = await coin.totalPlatformFees();
    await (await router.connect(alice).sell(coinAddr, bal, NO_ROUTE, 0)).wait();
    const dc = (await coin.totalCreatorFees()) - c1, dp = (await coin.totalPlatformFees()) - p1;
    expect(dc).to.be.gt(0n);
    expect(dc * 30n).to.be.closeTo(dp * 70n, 1000n);
    // The coin holds exactly what it owes, and the creator and the platform can take it.
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    expect(await weth.balanceOf(coinAddr)).to.equal((await coin.creatorFees()) + (await coin.platformFees()));
    const owedC = await coin.creatorFees(), w0 = await weth.balanceOf(creator.address);
    expect(await coin.creatorClaimable()).to.equal(owedC);
    await (await coin.connect(creator).claimCreatorFees(false, 0, NO_ROUTE)).wait();
    expect((await weth.balanceOf(creator.address)) - w0).to.equal(owedC);
    await (await factory.pushPlatformFees([coinAddr])).wait();
    expect(await weth.balanceOf(coinAddr)).to.equal(0n);
    await checkHookBooks(hook, coin, WETH);
  });

  it("3% hook tax with the pot split 50% burn / 20% Deepen LP / 20% holders / 10% creator: each part lands where it should", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const coin = await launch(factory, creator, { tax: 3, burn: 50, lp: 20, holders: 20, creator: 10 }, E("0.05"));
    const coinAddr = await coin.getAddress();
    expect((await factory.listings(coinAddr)).taxBps).to.equal(400n);
    const b = { c: await coin.totalCreatorFees(), p: await coin.totalPlatformFees(), h: await coin.totalHolderRewards(), s: await coin.totalBurnSpent(), l: await coin.totalLpAdded(), burned: await coin.totalBurned(), supply: await coin.totalSupply() };
    const rc = await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.2") })).wait();
    console.log("      buy gas with burn, Deepen LP and holders", rc!.gasUsed.toString());
    const base = E("0.002"), pot = E("0.006");
    const q = await hook.queued(coinAddr);
    expect((await coin.totalPlatformFees()) - b.p).to.be.closeTo((base * 30n) / 100n, tol);
    expect((await coin.totalCreatorFees()) - b.c).to.be.closeTo((base * 70n) / 100n + (pot * 10n) / 100n, tol);
    expect((await coin.totalHolderRewards()) - b.h).to.be.closeTo((pot * 20n) / 100n, tol);
    // Burn and Deepen LP: spent now, or queued for the next swap. Nothing goes anywhere else.
    expect((await coin.totalBurnSpent()) - b.s + q.burn).to.be.closeTo((pot * 50n) / 100n, tol);
    expect((await coin.totalLpAdded()) - b.l + q.lp).to.be.closeTo((pot * 20n) / 100n, tol);
    expect((await coin.totalBurnSpent()) - b.s).to.be.gt((pot * 49n) / 100n);
    expect((await coin.totalLpAdded()) - b.l).to.be.gt((pot * 19n) / 100n);
    const burned = (await coin.totalBurned()) - b.burned;
    expect(burned).to.be.gt(0n);
    expect(b.supply - (await coin.totalSupply())).to.equal(burned);
    // Holders are paid from the next block on, in ETH.
    await mine();
    expect((await coin.pendingRewards(creator.address)) + (await coin.pendingRewards(alice.address))).to.be.closeTo((pot * 20n) / 100n, tol);
    // A run of trades both ways; the books still add up at the end.
    for (const [w, eth] of [[bob, "0.5"], [alice, "0.3"], [bob, "1"]] as const) await (await router.connect(w).buy(coinAddr, NO_ROUTE, 0, { value: E(eth) })).wait();
    for (const w of [alice, bob]) {
      const bal = await coin.balanceOf(w.address);
      await (await coin.connect(w).approve(await router.getAddress(), bal)).wait();
      await (await router.connect(w).sell(coinAddr, bal / 2n, NO_ROUTE, 0)).wait();
      await (await router.connect(w).sell(coinAddr, bal - bal / 2n, NO_ROUTE, 0)).wait();
    }
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.1") })).wait();
    await checkHookBooks(hook, coin, WETH);
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    for (const who of [await router.getAddress()]) { expect(await weth.balanceOf(who)).to.equal(0n); expect(await coin.balanceOf(who)).to.equal(0n); }
    // The coin (with what the hook still holds for it) covers everything it owes.
    // (The last buy's holder share is still held for the next block, so it is counted on its own.)
    let pending = 0n; for (const w of [creator, alice, bob]) pending += await coin.pendingRewards(w.address);
    const has = (await weth.balanceOf(coinAddr)) + (await hook.owed(coinAddr)) + (await ethers.provider.getBalance(coinAddr));
    expect(has).to.be.gte((await coin.creatorFees()) + (await coin.platformFees()) + pending + (await coin.heldForHolders()));
    expect(has - ((await coin.creatorFees()) + (await coin.platformFees()) + pending + (await coin.heldForHolders()))).to.be.lt(E("0.0000001"));
  });

  it("creator to pot, no hook tax: the creator's part of the base fee buys the coin back and burns it, the creator earns nothing", async () => {
    const [admin, creator, alice] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const coin = await launch(factory, creator, { creatorToPot: true, burn: 100 });
    const coinAddr = await coin.getAddress();
    expect(await coin.creatorEarns()).to.equal(false);
    const supply0 = await coin.totalSupply();
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.2") })).wait();
    const fee = E("0.002");
    const q = await hook.queued(coinAddr);
    expect(await coin.totalCreatorFees()).to.equal(0n);
    expect(await coin.totalPlatformFees()).to.be.closeTo((fee * 30n) / 100n, tol);
    expect((await coin.totalBurnSpent()) + q.burn).to.be.closeTo((fee * 70n) / 100n, tol);
    expect(supply0 - (await coin.totalSupply())).to.equal(await coin.totalBurned());
    expect(await coin.totalBurned()).to.be.gt(0n);
    await checkHookBooks(hook, coin, WETH);
  });

  it("anti-snipe: buys pay a surcharge that falls in a straight line to zero; sells and the creator's first buy never pay it", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const coin = await launch(factory, creator, { snipe: 90, snipeSeconds: 60 }, E("0.05"));
    const coinAddr = await coin.getAddress();
    const id = (await factory.listings(coinAddr)).poolId;
    const t0 = Number((await hook.config(id)).launchTime);
    // The creator's first buy in the launch paid the base fee only: 1% of 0.05 ETH.
    expect((await coin.totalCreatorFees()) + (await coin.totalPlatformFees())).to.be.closeTo(E("0.0005"), tol);
    const routerAddr = await router.getAddress();
    // Half way through the window a buy pays 1% + 45%, a sell pays 1%.
    await network.provider.send("evm_setNextBlockTimestamp", [t0 + 30]);
    const c0 = await coin.totalCreatorFees(), p0 = await coin.totalPlatformFees();
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.1") })).wait();
    const [totalBuy] = await hook.feeBpsNow(id, routerAddr, true);
    const [totalSell] = await hook.feeBpsNow(id, routerAddr, false);
    expect(totalBuy).to.equal(4600n);
    expect(totalSell).to.equal(100n);
    const fee = E("0.046");
    // The surcharge is divided like the base fee.
    expect((await coin.totalPlatformFees()) - p0).to.be.closeTo((fee * 30n) / 100n, tol);
    expect((await coin.totalCreatorFees()) - c0).to.be.closeTo((fee * 70n) / 100n, tol);
    const got = await coin.balanceOf(alice.address);
    // A sell inside the window pays the base fee only.
    await (await coin.connect(alice).approve(routerAddr, got)).wait();
    const f0 = (await coin.totalCreatorFees()) + (await coin.totalPlatformFees());
    const e0 = await ethers.provider.getBalance(alice.address);
    const rs = await (await router.connect(alice).sell(coinAddr, got / 2n, NO_ROUTE, 0)).wait();
    const out = (await ethers.provider.getBalance(alice.address)) + rs!.gasUsed * rs!.gasPrice - e0;
    const sellFee = (await coin.totalCreatorFees()) + (await coin.totalPlatformFees()) - f0;
    expect(sellFee * 99n).to.be.closeTo(out, out / 1000n); // fee is 1% of what the pool paid out
    // After the window a buy pays 1%, and gets far more coins for the same ETH.
    await network.provider.send("evm_setNextBlockTimestamp", [t0 + 61]);
    const f1 = (await coin.totalCreatorFees()) + (await coin.totalPlatformFees());
    await (await router.connect(bob).buy(coinAddr, NO_ROUTE, 0, { value: E("0.1") })).wait();
    expect((await coin.totalCreatorFees()) + (await coin.totalPlatformFees()) - f1).to.be.closeTo(E("0.001"), tol);
    expect(await coin.balanceOf(bob.address)).to.be.gt((got * 15n) / 10n);
    expect((await hook.feeBpsNow(id, routerAddr, true))[0]).to.equal(100n);
    await checkHookBooks(hook, coin, WETH);
  });

  it("anti-snipe: no swap ever pays more than 99%, and an exact first-second buy still goes through", async () => {
    const [admin, creator, alice] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const coin = await launch(factory, creator, { tax: 9, burn: 100, snipe: 98, snipeSeconds: 600 });
    const coinAddr = await coin.getAddress();
    const id = (await factory.listings(coinAddr)).poolId;
    const [total, tax] = await hook.feeBpsNow(id, await router.getAddress(), true);
    expect(total).to.equal(9900n); // 1% + 9% + 98% would be 108%: capped
    expect(tax).to.equal(900n);
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.1") })).wait();
    expect(await coin.balanceOf(alice.address)).to.be.gt(0n);
    await checkHookBooks(hook, coin, WETH);
  });

  it("creator vesting: earnings unlock in a straight line from launch, and only the creator can claim them", async () => {
    const [admin, creator, alice] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const coin = await launch(factory, creator, { tax: 2, creator: 100, vestDays: 30 });
    const coinAddr = await coin.getAddress();
    const t0 = Number(await coin.launchTime());
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("1") })).wait();
    const earned = await coin.totalCreatorFees();
    expect(earned).to.be.closeTo(E("0.027"), tol); // 70% of the 1% base + the 2% tax
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    await expect(coin.connect(alice).claimCreatorFees(false, 0, NO_ROUTE)).to.be.revertedWithCustomError(coin, "OnlyCreator");
    // Day 3: a tenth is unlocked.
    await network.provider.send("evm_setNextBlockTimestamp", [t0 + 3 * DAY]);
    const w0 = await weth.balanceOf(creator.address);
    await (await coin.connect(creator).claimCreatorFees(false, 0, NO_ROUTE)).wait();
    const first = (await weth.balanceOf(creator.address)) - w0;
    expect(first).to.equal(earned / 10n);
    expect(await coin.creatorFees()).to.equal(earned - first);
    // Claiming again right away gives nothing more worth naming.
    await (await coin.connect(creator).claimCreatorFees(false, 0, NO_ROUTE)).wait();
    expect((await weth.balanceOf(creator.address)) - w0 - first).to.be.lt(earned / 100_000n);
    // Day 15: half of everything earned, less what was taken. New earnings join the same line.
    await network.provider.send("evm_setNextBlockTimestamp", [t0 + 15 * DAY - 1]);
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("1") })).wait();
    const earned2 = await coin.totalCreatorFees();
    await network.provider.send("evm_setNextBlockTimestamp", [t0 + 15 * DAY]);
    await (await coin.connect(creator).claimCreatorFees(false, 0, NO_ROUTE)).wait();
    expect((await weth.balanceOf(creator.address)) - w0).to.equal(earned2 / 2n);
    // After day 30 everything is the creator's.
    await network.provider.send("evm_setNextBlockTimestamp", [t0 + 30 * DAY]);
    await mine();
    expect(await coin.creatorClaimable()).to.equal(await coin.creatorFees());
    await (await coin.connect(creator).claimCreatorFees(false, 0, NO_ROUTE)).wait();
    expect((await weth.balanceOf(creator.address)) - w0).to.equal(earned2);
    expect(await coin.creatorFees()).to.equal(0n);
  });

  it("stock pair (wNVDAx), 5% hook tax to burn and holders: the buyback runs in the stock pool and holders are paid in the stock", async () => {
    const [admin, creator, trader] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const nvda = new ethers.Contract(WNVDAX, ERC20, ethers.provider);
    const coin = await launch(factory, creator, { pair: WNVDAX, tax: 5, burn: 60, holders: 40 }, E("0.1"), NVDA_ROUTE);
    const coinAddr = await coin.getAddress();
    const s0 = await coin.totalBurnSpent(), p0 = await coin.totalPlatformFees(), h0 = await coin.totalHolderRewards(), supply0 = await coin.totalSupply(), b0 = await coin.totalBurned();
    await (await router.connect(trader).buy(coinAddr, NVDA_ROUTE, 0, { value: E("0.1") })).wait();
    const q = await hook.queued(coinAddr);
    const spent = (await coin.totalBurnSpent()) - s0 + q.burn, platform = (await coin.totalPlatformFees()) - p0, holders = (await coin.totalHolderRewards()) - h0;
    expect(spent).to.be.gt(0n);
    // base 1%: platform 0.3%. pot 5%: burn 3%, holders 2%.
    expect(spent).to.be.closeTo(platform * 10n, platform / 10n);
    expect(holders * 3n).to.be.closeTo(spent * 2n, spent / 50n);
    expect(supply0 - (await coin.totalSupply())).to.equal((await coin.totalBurned()) - b0);
    for (const t of [WETH, USDC, USDG, WSPYX, WNVDAX]) expect(await new ethers.Contract(t, ERC20, ethers.provider).balanceOf(await router.getAddress()), t).to.equal(0n);
    await mine();
    const due = await coin.pendingRewards(creator.address);
    expect(due).to.be.gt(0n);
    const n0 = await nvda.balanceOf(creator.address);
    await (await coin.connect(trader).claimFor(creator.address)).wait();
    expect((await nvda.balanceOf(creator.address)) - n0).to.equal(due);
    const got = await coin.balanceOf(trader.address);
    await (await coin.connect(trader).approve(await router.getAddress(), got)).wait();
    await (await router.connect(trader).sell(coinAddr, got, NVDA_ROUTE, 0)).wait();
    await checkHookBooks(hook, coin, WNVDAX);
  });

  it("module sets that cannot work are refused at launch", async () => {
    const [admin, creator] = await ethers.getSigners();
    const { factory, hook } = await deployAll(admin);
    const bad = async (m: Mods) => expect(launch(factory, creator, m)).to.be.revertedWithCustomError(hook, "BadMods");
    await bad({ tax: 9.01, burn: 100 });                       // hook tax above 9%
    await bad({ tax: 3, burn: 50, lp: 20 });                   // 30% of the pot unassigned
    await bad({ tax: 3, burn: 60, lp: 30, holders: 20 });      // 110%
    await bad({ burn: 100 });                                  // shares with nothing feeding the pot
    await bad({ creatorToPot: true });                         // a pot with nowhere to go
    await bad({ creatorToPot: true, creator: 100 });           // into the pot and straight back out
    await bad({ maxTx: 0.05 }); await bad({ maxTx: 3 });
    await bad({ snipe: 50 }); await bad({ snipe: 50, snipeSeconds: 601 }); await bad({ snipe: 99, snipeSeconds: 10 }); await bad({ snipeSeconds: 10 });
    await expect(launch(factory, creator, { vestDays: 1 })).to.be.revertedWithCustomError(factory, "InvalidParams");
    await expect(launch(factory, creator, { vestDays: 1826 })).to.be.revertedWithCustomError(factory, "InvalidParams");
    // The widest set that is allowed does launch.
    const coin = await launch(factory, creator, { tax: 9, burn: 25, lp: 25, holders: 25, creator: 25, maxTx: 0.1, antiMev: true, snipe: 98, snipeSeconds: 600, vestDays: 1825 });
    expect(await coin.totalSupply()).to.equal(10n ** 27n);
  });

  it("Max Tx and Anti-MEV still hold with the pot running", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const coin = await launch(factory, creator, { tax: 2, burn: 50, lp: 50, maxTx: 1, antiMev: true });
    const coinAddr = await coin.getAddress(), routerAddr = await router.getAddress();
    await expect(router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("1") })).to.be.reverted; // far more than 1% of supply
    for (const w of [alice, bob]) {
      await (await router.connect(w).buy(coinAddr, NO_ROUTE, 0, { value: E("0.008") })).wait();
      await (await coin.connect(w).approve(routerAddr, ethers.MaxUint256)).wait();
    }
    const part = (await coin.balanceOf(alice.address)) / 4n;
    await network.provider.send("evm_setAutomine", [false]);
    const gas = { gasLimit: 3_000_000 };
    const buy = await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.005"), ...gas });
    const sell = await router.connect(alice).sell(coinAddr, part, NO_ROUTE, 0, gas);
    const other = await router.connect(bob).sell(coinAddr, part, NO_ROUTE, 0, gas);
    await mine();
    await network.provider.send("evm_setAutomine", [true]);
    const st = async (tx: any) => (await ethers.provider.getTransactionReceipt(tx.hash))!.status;
    expect(await st(buy)).to.equal(1);
    expect(await st(sell)).to.equal(0);
    expect(await st(other)).to.equal(1);
    await (await router.connect(alice).sell(coinAddr, part, NO_ROUTE, 0)).wait();
  });

  it("liquidity stays for good: the factory has no way to remove it, and the admin's powers do not reach a live coin", async () => {
    const [admin, creator, alice, other] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const coin = await launch(factory, creator, { tax: 1, burn: 100 }, E("0.05"));
    const coinAddr = await coin.getAddress();
    // Everything the factory and the hook let anyone do that changes state.
    const writes = (c: any) => c.interface.fragments.filter((f: any) => f.type === "function" && f.stateMutability !== "view" && f.stateMutability !== "pure").map((f: any) => f.name).sort();
    expect(writes(factory)).to.deep.equal(["launch", "pause", "pushPlatformFees", "renounceOwnership", "resume", "setConverter", "setFeeRecipient", "setQuoteAsset", "unlockCallback"]);
    expect(writes(hook)).to.deep.equal(["afterAddLiquidity", "afterDonate", "afterInitialize", "afterRemoveLiquidity", "afterSwap", "beforeAddLiquidity", "beforeDonate", "beforeInitialize", "beforeRemoveLiquidity", "beforeSwap", "flush", "registerPool", "setFactory", "unlockCallback"]);
    // The callbacks answer only to the PoolManager, and pools are registered only by the factory.
    await expect(factory.connect(admin).unlockCallback("0x")).to.be.revertedWithCustomError(factory, "NotAdmin");
    await expect(hook.connect(admin).unlockCallback("0x")).to.be.reverted;
    await expect(hook.connect(admin).setFactory(admin.address)).to.be.revertedWithCustomError(hook, "AlreadySet");
    const liq = (await factory.positions(coinAddr)).liquidity;
    expect(liq).to.be.gt(0n);
    // Pausing stops new launches only; the live coin trades on.
    await (await factory.connect(admin).pause()).wait();
    await expect(launch(factory, creator)).to.be.revertedWithCustomError(factory, "LaunchesPaused");
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.2") })).wait();
    const bal = await coin.balanceOf(alice.address);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    await (await router.connect(alice).sell(coinAddr, bal, NO_ROUTE, 0)).wait();
    await (await factory.connect(admin).resume()).wait();
    await expect(factory.connect(alice).pause()).to.be.revertedWithCustomError(factory, "NotAdmin");
    // The platform's share goes where the admin points it.
    await (await factory.connect(admin).setFeeRecipient(other.address)).wait();
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    const owed = await coin.platformFees(), w0 = await weth.balanceOf(other.address);
    await (await factory.connect(alice).pushPlatformFees([coinAddr])).wait();
    expect((await weth.balanceOf(other.address)) - w0).to.equal(owed);
    expect((await factory.positions(coinAddr)).liquidity).to.equal(liq);
  });
});
