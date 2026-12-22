import { expect } from "chai";
import { ethers, network } from "hardhat";

// Inkbeat on an Ink mainnet fork: the real Uniswap V4 PoolManager, native ETH and wrapped xStock pools.
//   FORK=1 BASE_FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://rpc-gel.inkonchain.com ROBINHOOD_CHAIN_ID=57073 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/inkbeat-ink.fork.test.ts
const POOL_MANAGER = "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const WETH = "0x4200000000000000000000000000000000000006";
/** A coin traded against native ETH has the zero address as its pair. */
const ETH = ethers.ZeroAddress;
const ROUTER02 = "0x177778F19E89dD1012BdBe603F144088A95C4B53";
const USDC = "0x2D270e6886d130D724215A266106e6832161EAEd";
const USDG = "0xe343167631d89B6Ffc58B88d6b7fB0228795491D";
const WSPYX = "0xE7E553Cd128F0011777323A0b44a7b96EA1CB540";
const WNVDAX = "0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5";
const XSTOCK_HOOK = "0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc";
const KEY_T = "tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)";
const key = (a: string, b: string) => { const [c0, c1] = BigInt(a) < BigInt(b) ? [a, b] : [b, a]; return { currency0: c0, currency1: c1, fee: 0x800000, tickSpacing: 1, hooks: XSTOCK_HOOK }; };
// The router's route (PadV2Router): a Uniswap V3 path, Aerodrome-style pools, and V4 pool keys. On Ink only the V4 leg is used.
const route = (...tokens: string[]) => ethers.AbiCoder.defaultAbiCoder().encode(["bytes", "address[]", `${KEY_T}[]`], ["0x", [], tokens.slice(1).map((t, i) => key(tokens[i], t))]);
const NVDA_ROUTE = route(WETH, USDC, USDG, WSPYX, WNVDAX);
const NO_ROUTE = "0x";
const ETH_USD_8 = 1_490n * 10n ** 8n;
const NVDA_USD_8 = 136n * 10n ** 8n;

// beforeInitialize | beforeAddLiquidity | beforeSwap | afterSwap | beforeSwapReturnDelta | afterSwapReturnDelta
const HOOK_FLAGS = (1n << 13n) | (1n << 11n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function totalSupply() view returns (uint256)"];
const CLAIMS = ["function balanceOf(address owner, uint256 id) view returns (uint256)"];
const E = ethers.parseEther;
const BPS = 10_000n;

async function deployAll(admin: any) {
  const c2 = await (await ethers.getContractFactory("HookDeployer")).deploy();
  await c2.waitForDeployment();
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("InkbeatHook");
  const hookInit = ethers.concat([Hook.bytecode, ethers.AbiCoder.defaultAbiCoder().encode(["address", "address"], [POOL_MANAGER, admin.address])]);
  const hookHash = ethers.keccak256(hookInit);
  let hookAddr = "", salt = "";
  for (let i = 0n; i < 2_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hookHash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { hookAddr = a; salt = s; break; }
  }
  await (await c2.deploy(salt, hookInit)).wait();
  const hook = await ethers.getContractAt("InkbeatHook", hookAddr);
  const tokenDeployer = await (await ethers.getContractFactory("InkbeatTokenDeployer")).deploy();
  await tokenDeployer.waitForDeployment();
  const factory = await (await ethers.getContractFactory("InkbeatFactory")).deploy(admin.address, admin.address, POOL_MANAGER, hookAddr, await tokenDeployer.getAddress(), ETH_USD_8);
  await factory.waitForDeployment();
  const router = await (await ethers.getContractFactory("InkbeatRouter")).deploy(POOL_MANAGER, await factory.getAddress(), WETH, ROUTER02);
  await router.waitForDeployment();
  await (await factory.connect(admin).setConverter(await router.getAddress())).wait();
  await (await tokenDeployer.setFactory(await factory.getAddress())).wait();
  await (await hook.connect(admin).setFactory(await factory.getAddress())).wait();
  await (await factory.connect(admin).setQuoteAsset(WNVDAX, true, NVDA_USD_8, ethers.ZeroAddress)).wait();
  return { hook, factory, router };
}

describe("Inkbeat on Ink (fork): every coin trades with its own fees", function () {
  this.timeout(1_800_000);
  let admin: any, creator: any, alice: any, bob: any, keeper: any, carol: any;
  let hook: any, factory: any, router: any, routerAddr: string, hookAddr: string;
  const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
  const claims = new ethers.Contract(POOL_MANAGER, CLAIMS, ethers.provider);
  const launched: string[] = [];

  async function launch(fee: number, pair = ETH, ethIn = 0n, r = NO_ROUTE) {
    const n = Number(await factory.totalTokens());
    const rc = await (await factory.connect(creator).launch({ name: "Beat Test", symbol: "BEATT", metadataURI: "{}", pair, taxBps: fee * 100 }, ethers.hexlify(ethers.randomBytes(32)), r, { value: ethIn })).wait();
    const coin = await ethers.getContractAt("InkbeatToken", await factory.allTokens(n));
    launched.push(await coin.getAddress());
    return { coin, addr: await coin.getAddress(), gas: rc!.gasUsed };
  }
  const wait = async (seconds: number) => { await network.provider.send("evm_increaseTime", [seconds]); await network.provider.send("evm_mine", []); };
  const now = async () => (await ethers.provider.getBlock("latest"))!.timestamp;
  const buy = async (who: any, coin: string, eth: string, r = NO_ROUTE) => (await router.connect(who).buy(coin, r, 0, { value: E(eth) })).wait();
  const sell = async (who: any, coin: any, amount: bigint, r = NO_ROUTE) => {
    await (await coin.connect(who).approve(routerAddr, amount)).wait();
    return (await router.connect(who).sell(await coin.getAddress(), amount, r, 0)).wait();
  };
  /**
   * Let a coin's reference prices come to rest at its price: four hours pass, with two trades too small to matter.
   * (The reserve buys only at or under its low reference and sells only at or over its high one; both follow the
   * price slowly, so a price has to stand for a while before the reserve treats it as the coin's price.)
   */
  const settle = async (coin: string) => { for (let i = 0; i < 2; i++) { await wait(7_200); await buy(carol, coin, "0.000001"); } };
  /** The hook's events in a receipt, by name. */
  const events = (rc: any, name: string) => rc.logs.filter((l: any) => l.address.toLowerCase() === hookAddr.toLowerCase()).map((l: any) => hook.interface.parseLog(l)).filter((e: any) => e && e.name === name).map((e: any) => e.args);
  /** The coin's price in the pair, scaled by 1e18. */
  const price = async (coin: string) => { const [sq, pairIs0] = await hook.sqrtPriceOf(coin); const q = 1n << 96n; return pairIs0 ? (q * q * 10n ** 18n) / (sq * sq) : (sq * sq * 10n ** 18n) / (q * q); };
  const reserve = async (coin: string) => { const [r, coinValue] = await hook.reserveOf(coin); return { caughtAt: r.caughtAt as bigint, refLo: r.refLo as bigint, refHi: r.refHi as bigint, cash: r.cash as bigint, coins: r.coins as bigint, budget: r.burnBudget as bigint, unburned: r.unburned as bigint, buyWindowUntil: r.buyWindowUntil as bigint, coinValue: coinValue as bigint }; };
  /** Everything this hook owes in ETH and in each coin is backed, claim for claim, at the PoolManager. */
  async function backed() {
    let ethOwed = 0n;
    for (const c of launched) {
      if ((await hook.pairOf(c)) !== ETH) continue;
      const r = await reserve(c);
      ethOwed += r.cash + r.budget + ((await hook.owed(c)) as bigint);
      expect(await claims.balanceOf(hookAddr, BigInt(c)), "coin claims").to.equal(r.coins + r.unburned);
    }
    // The claim id of native ETH is zero. The hook itself never holds ETH or wrapped ETH.
    expect(await claims.balanceOf(hookAddr, 0n), "pair claims").to.equal(ethOwed);
    expect(await ethers.provider.getBalance(hookAddr)).to.equal(0n);
    expect(await weth.balanceOf(hookAddr)).to.equal(0n);
  }

  before(async () => {
    [admin, creator, alice, bob, keeper, carol] = await ethers.getSigners();
    ({ hook, factory, router } = await deployAll(admin));
    routerAddr = await router.getAddress();
    hookAddr = await hook.getAddress();
  });

  it("the fee: 75% stays with the coin's reserve (a fifth of that to burn), 20% is the platform's, 5% the creator's", async () => {
    const { coin, addr, gas } = await launch(2);
    console.log("      launch gas", gas.toString());
    await wait(30); // past the anti-snipe fee
    const rc = await buy(alice, addr, "0.2");
    console.log("      buy gas", rc!.gasUsed.toString());
    const fee = E("0.004"), tol = E("0.0000001");
    expect(await coin.totalReserveFees()).to.be.closeTo((fee * 75n) / 100n, tol);
    expect(await coin.creatorFees()).to.be.closeTo((fee * 5n) / 100n, tol);
    expect(await coin.platformFees()).to.be.closeTo((fee * 20n) / 100n, tol);
    const r = await reserve(addr);
    expect(r.cash).to.be.closeTo((fee * 60n) / 100n, tol);
    expect(r.budget).to.be.closeTo((fee * 15n) / 100n, tol);
    expect(r.coins).to.equal(0n);
    // The creator's and the platform's parts are in the coin, in ETH, and are paid out in ETH.
    expect(await ethers.provider.getBalance(addr)).to.equal((await coin.creatorFees()) + (await coin.platformFees()));
    const c0 = await ethers.provider.getBalance(creator.address), due = await coin.creatorFees();
    const claim = await (await coin.connect(creator).claimCreatorFees(false, 0, NO_ROUTE)).wait();
    expect((await ethers.provider.getBalance(creator.address)) - c0 + claim!.gasUsed * claim!.gasPrice).to.equal(due);
    const a0 = await ethers.provider.getBalance(admin.address), platform = await coin.platformFees();
    await (await factory.connect(alice).pushPlatformFees([addr])).wait();
    expect((await ethers.provider.getBalance(admin.address)) - a0).to.equal(platform);
    expect(await ethers.provider.getBalance(addr)).to.equal(0n);
    // The pool is the coin against native ETH, which is always the first currency.
    const key = await factory.poolKeyOf(addr);
    expect(key.currency0).to.equal(ETH);
    expect(key.currency1).to.equal(addr);
    await expect(coin.connect(alice).claimCreatorFees(false, 0, NO_ROUTE)).to.be.revertedWithCustomError(coin, "OnlyCreator");
    await backed();
  });

  it("a creator's first buy, in the launch itself, is paid in ETH at the coin's own fee, with no launch surcharge", async () => {
    const { coin, addr } = await launch(3, ETH, E("0.1"));
    expect(await coin.balanceOf(creator.address)).to.be.gt(0n);
    // 3% of 0.1 ETH, nothing more, though the launch surcharge is at its highest in this very second.
    expect((await coin.totalReserveFees()) + (await coin.totalCreatorFees()) + (await coin.totalPlatformFees())).to.be.closeTo(E("0.003"), E("0.0000001"));
    // The first buy is part of the launch: the reserve does not answer it.
    expect((await reserve(addr)).coins).to.equal(0n);
    expect(await ethers.provider.getBalance(await factory.getAddress())).to.equal(0n);
    await backed();
  });

  it("only 1%, 2% or 3% fees are accepted, and only the factory registers a pool", async () => {
    const p = { name: "x", symbol: "X", metadataURI: "{}", pair: ETH, taxBps: 250 };
    await expect(factory.connect(creator).launch(p, ethers.ZeroHash, NO_ROUTE)).to.be.revertedWithCustomError(factory, "InvalidParams");
    await expect(factory.connect(creator).launch({ ...p, taxBps: 400 }, ethers.ZeroHash, NO_ROUTE)).to.be.revertedWithCustomError(factory, "InvalidParams");
    const k = { currency0: ETH, currency1: alice.address, fee: 0, tickSpacing: 60, hooks: hookAddr };
    await expect(hook.connect(alice).registerPool(k, alice.address, ETH, 200)).to.be.revertedWithCustomError(hook, "NotFactory");
    await expect(hook.connect(admin).setFactory(alice.address)).to.be.revertedWithCustomError(hook, "AlreadySet");
  });

  it("catch: a sale that drops the price 1.5% is bought back in part, with the burn riding on it, and never by more than was sold", async () => {
    const { coin, addr } = await launch(2);
    await wait(30);
    await buy(bob, addr, "3");
    await buy(alice, addr, "1");
    // Sold straight away, a price that was only just bought up is not a fall: the reserve stays out.
    const snap = await network.provider.send("evm_snapshot", []);
    const hasty = await sell(alice, coin, await coin.balanceOf(alice.address));
    expect(events(hasty, "Caught").length, "a dump of a fresh pump").to.equal(0);
    await network.provider.send("evm_revert", [snap]);
    // Once the price has stood, it is the coin's price, and a fall from it is caught.
    await settle(addr);
    const before = await reserve(addr), supply0 = (await coin.totalSupply()) as bigint, p0 = await price(addr);
    expect(before.coins).to.equal(0n);
    const rc = await sell(alice, coin, await coin.balanceOf(alice.address));
    console.log("      sell gas with a catch and a burn", rc!.gasUsed.toString());
    const caught = events(rc, "Caught"), burned = events(rc, "Burned");
    expect(caught.length).to.equal(1);
    expect(burned.length).to.equal(1);
    // What the pool paid out for the sale, before the 2% fee came off it.
    const out = rc!.logs.map((l: any) => { try { return router.interface.parseLog(l); } catch { return null; } }).find((e: any) => e && e.name === "Sold")!.args.pairOut as bigint;
    const sold = (out * BPS) / (BPS - 200n);
    const spent = caught[0].pairSpent as bigint, burnSpent = burned[0].pairSpent as bigint;
    console.log("      sold for", ethers.formatEther(sold), "ETH; price fell", Number(caught[0].fellBps) / 100, "%; reserve bought back", ethers.formatEther(spent), "and burned with", ethers.formatEther(burnSpent));
    expect(caught[0].fellBps).to.be.gte(150n);
    // Up to half of what was sold, at most 60% of the reserve's pair, and the burn no more than the catch.
    expect(spent).to.be.lte(sold / 2n + 1n);
    expect(spent).to.be.lte((before.cash * 6_000n) / BPS + (sold * 200n * 60n) / (BPS * 100n) + 1n);
    expect(burnSpent).to.be.lte(spent);
    expect(spent + burnSpent).to.be.lte(sold);
    const after = await reserve(addr);
    expect(after.coins).to.equal(caught[0].coinsBought);
    // The coins the budget bought are gone from the supply (or wait as a claim until they can be taken out).
    expect(supply0 - ((await coin.totalSupply()) as bigint)).to.equal(burned[0].burned);
    expect((burned[0].burned as bigint) + after.unburned).to.equal(burned[0].coinsBought);
    // The reserve softens the drop; it does not undo it.
    expect(await price(addr)).to.be.lt(p0);
    // After a catch it mostly buys for a while, and makes no release.
    expect(after.buyWindowUntil).to.be.gt(BigInt(await now()));
    // One catch in 15 seconds at most: a second large sale straight after is not caught, a later one is.
    const half = ((await coin.balanceOf(bob.address)) as bigint) / 4n;
    await sell(bob, coin, half);
    expect((await reserve(addr)).caughtAt, "no second catch within 15 seconds").to.equal(after.caughtAt);
    await wait(15);
    await sell(bob, coin, half);
    expect((await reserve(addr)).caughtAt, "a catch once 15 seconds have passed").to.be.gt(after.caughtAt);
    await backed();
  });

  it("catch: small sales add up within 15 seconds, and a small sale alone is left alone", async () => {
    const { coin, addr } = await launch(2);
    await wait(30);
    await buy(bob, addr, "3");
    await buy(alice, addr, "1");
    await settle(addr);
    const all = (await coin.balanceOf(alice.address)) as bigint;
    // Find the sale that drops the price by about 1%.
    const snap = await network.provider.send("evm_snapshot", []);
    const p0 = await price(addr);
    await sell(alice, coin, all / 50n);
    const drop = Number(((p0 - (await price(addr))) * 1_000_000n) / p0) / 10_000; // percent
    await network.provider.send("evm_revert", [snap]);
    const piece = (all / 50n) * BigInt(Math.round((1.0 / drop) * 1000)) / 1000n;
    const first = await sell(alice, coin, piece);
    expect(events(first, "Caught").length, "a 1% sale alone").to.equal(0);
    const second = await sell(alice, coin, piece);
    const caught = events(second, "Caught");
    expect(caught.length, "two 1% sales in a row").to.equal(1);
    expect(caught[0].fellBps).to.be.gte(150n);
    // Once the window has passed, the next 1% sale is alone again.
    await wait(20);
    const third = await sell(alice, coin, piece);
    expect(events(third, "Caught").length).to.equal(0);
    await backed();
  });

  it("release: once most of the reserve is coin, it sells half of a buy into it, but not in the buy window after a catch", async () => {
    const { coin, addr } = await launch(2);
    await wait(30);
    await buy(bob, addr, "3");
    await buy(alice, addr, "2");
    await settle(addr);
    const bal = (await coin.balanceOf(alice.address)) as bigint;
    await sell(alice, coin, bal / 2n);
    await wait(16);
    await sell(alice, coin, bal - bal / 2n);
    let r = await reserve(addr);
    console.log("      reserve after two catches:", ethers.formatEther(r.cash), "ETH and coins worth", ethers.formatEther(r.coinValue));
    expect(r.coinValue * 2n, "most of the reserve is coin").to.be.gt(r.cash + r.coinValue);
    // Straight after the catch: a buy is not sold into.
    const early = await buy(bob, addr, "0.5");
    expect(events(early, "Released").length).to.equal(0);
    await wait(130);
    // The buy window is over, but the price is still far under where it stood before the sales, and the reserve
    // does not sell under its high reference: a buy now is not sold into either.
    const low = await buy(bob, addr, "0.05");
    expect(events(low, "Released").length, "no release under the high reference").to.equal(0);
    await settle(addr);
    r = await reserve(addr);
    expect(r.coinValue * 2n, "most of the reserve is still coin").to.be.gt(r.cash + r.coinValue);
    const pBefore = await price(addr);
    const rc = await buy(bob, addr, "0.5");
    const released = events(rc, "Released");
    expect(released.length).to.equal(1);
    const after = await reserve(addr);
    expect(after.coins).to.equal(r.coins - (released[0].coinsSold as bigint));
    expect(after.cash).to.be.gte(r.cash + (released[0].pairReceived as bigint));
    // Up to half of the buy, valued before the reserve's own sale moved the price.
    expect(released[0].pairReceived).to.be.lte(E("0.25"));
    console.log("      a 0.5 ETH buy was sold into for", ethers.formatEther(released[0].pairReceived), "ETH");
    // The release does not take the price under where it stood before the buy.
    expect(await price(addr)).to.be.gte(pBefore);
    await backed();
  });

  it("tick: anyone may send it, only when it is due; the pace follows people's trading; the caller is repaid a capped part of the gas", async () => {
    const { coin, addr } = await launch(2);
    await wait(30);
    await buy(bob, addr, "3");
    await buy(alice, addr, "1");
    await settle(addr);
    await buy(bob, addr, "0.001");
    await sell(alice, coin, await coin.balanceOf(alice.address)); // a catch, so the reserve holds both sides
    expect((await reserve(addr)).coins).to.be.gt(0n);
    const lim = await hook.limitsOf(addr);
    expect(lim.perEth).to.equal(E("1"));
    expect(lim.idleKeep).to.equal(E("0.08"));

    // People traded in three different seconds of the last minute: every second.
    expect((await hook.nextTick(addr)).secondsApart).to.equal(1n);
    const k0 = await ethers.provider.getBalance(keeper.address), r0 = await reserve(addr), p0 = await price(addr);
    const rc = await (await hook.connect(keeper).tick(addr)).wait();
    console.log("      tick gas", rc!.gasUsed.toString());
    const ticked = events(rc, "Ticked");
    expect(ticked.length).to.equal(1);
    const r1 = await reserve(addr), p1 = await price(addr);
    // The refund is ETH, straight to whoever sent the tick.
    const refund = ((await ethers.provider.getBalance(keeper.address)) as bigint) - (k0 as bigint) + rc!.gasUsed * rc!.gasPrice;
    expect(refund).to.be.gt(0n);
    expect(refund).to.be.lte(lim.refundMax);
    expect(events(rc, "TickRefunded")[0].amount).to.equal(refund);
    // The reserve's books moved by exactly the trade and the refund, and the price by no more than a tick may move it.
    if (ticked[0].buy) { expect(r1.cash).to.equal(r0.cash - (ticked[0].pairAmount as bigint) - refund); expect(r1.coins).to.equal(r0.coins + (ticked[0].coinAmount as bigint)); }
    else { expect(r1.cash).to.equal(r0.cash + (ticked[0].pairAmount as bigint) - refund); expect(r1.coins).to.equal(r0.coins - (ticked[0].coinAmount as bigint)); }
    const moved = p1 > p0 ? ((p1 - p0) * BPS * 100n) / p0 : ((p0 - p1) * BPS * 100n) / p0;
    expect(moved).to.be.lte(41n * 100n);
    // A tick is between 0.4% and 1.6% of the reserve.
    const money = r0.cash + r0.coinValue;
    expect(ticked[0].pairAmount).to.be.lte((money * 161n) / BPS);
    console.log("      a tick", ticked[0].buy ? "bought" : "sold", "for", ethers.formatEther(ticked[0].pairAmount), "ETH of a", ethers.formatEther(money), "ETH reserve; refund", ethers.formatEther(refund));

    // Ticks may not outrun people. Ten minutes on, the earlier volume no longer counts; three small trades in three
    // seconds make the pace every second again, and the ticks reach 35% of that small volume within a few seconds.
    await settle(addr);
    for (let i = 0; i < 3; i++) await buy(bob, addr, "0.001");
    expect((await hook.nextTick(addr)).secondsApart).to.equal(1n);
    // (The pace is read one block before the tick lands, so the tick that meets the slower pace is the one refused.)
    let sent = 0, refused = false;
    while (!refused && sent < 60) {
      try { await (await hook.connect(keeper).tick(addr)).wait(); sent++; } catch (e: any) { refused = /NotDue/.test(String(e.message)); if (!refused) throw e; }
    }
    console.log("      every-second ticks before the volume rule slowed them:", sent);
    expect(refused).to.equal(true);
    expect(sent).to.be.lt(30);
    expect((await hook.nextTick(addr)).secondsApart).to.equal(5n);
    await wait(5);
    await (await hook.connect(bob).tick(addr)).wait();

    // Nobody for a minute: every 30 seconds. Nobody for an hour: every 30 minutes.
    await wait(61);
    expect((await hook.nextTick(addr)).secondsApart).to.equal(30n);
    await (await hook.connect(keeper).tick(addr)).wait();
    await expect(hook.connect(keeper).tick(addr)).to.be.revertedWithCustomError(hook, "NotDue");
    await wait(3_601);
    expect((await hook.nextTick(addr)).secondsApart).to.equal(1_800n);
    await (await hook.connect(keeper).tick(addr)).wait();
    await expect(hook.connect(keeper).tick(addr)).to.be.revertedWithCustomError(hook, "NotDue");
    // One trade by a person and it is every 5 seconds again.
    await buy(bob, addr, "0.01");
    expect((await hook.nextTick(addr)).secondsApart).to.equal(5n);
    await expect(hook.connect(keeper).tick(alice.address)).to.be.revertedWithCustomError(hook, "NotRegistered");
    await backed();
  });

  it("burn: a budget no catch has carried for ten minutes is burned in small trades of its own, when nobody is trading", async () => {
    const { coin, addr } = await launch(3);
    await wait(30);
    // Enough trading that the budget is more than one burn trade may spend.
    for (let i = 0; i < 3; i++) await buy(bob, addr, "4");
    const r0 = await reserve(addr), supply0 = (await coin.totalSupply()) as bigint;
    expect(r0.budget).to.be.gt(E("0.04"));
    // Ten minutes after a price was bought up, the budget still waits: it does not buy that far over the low reference.
    const snap = await network.provider.send("evm_snapshot", []);
    await wait(601);
    expect(events(await (await hook.connect(keeper).tick(addr)).wait(), "Burned").length, "no burn of a fresh pump").to.equal(0);
    await network.provider.send("evm_revert", [snap]);
    await settle(addr);
    await wait(601);
    const rc = await (await hook.connect(keeper).tick(addr)).wait();
    const burned = events(rc, "Burned");
    expect(burned.length).to.be.gte(1);
    const own = burned[burned.length - 1];
    expect(own.pairSpent).to.be.lte(E("0.02"));
    expect(supply0 - ((await coin.totalSupply()) as bigint)).to.equal(burned.reduce((n: bigint, b: any) => n + (b.burned as bigint), 0n));
    expect((await coin.totalSupply()) as bigint).to.be.lt(supply0);
    console.log("      a burn trade spent", ethers.formatEther(own.pairSpent), "ETH and destroyed", ethers.formatEther(own.burned), "coins");
    // The next one is at least 30 seconds away, and at most 5 minutes.
    const r1 = await reserve(addr);
    expect(r1.budget).to.be.gt(0n);
    await wait(1_800);
    const again = await (await hook.connect(keeper).tick(addr)).wait();
    const more = events(again, "Burned");
    expect(more.length).to.be.gte(1);
    // (Half an hour on, the reserve's idle ETH joined the budget, so the budget itself may have grown.)
    expect(more[more.length - 1].pairSpent).to.be.lte(E("0.02"));
    expect(more[more.length - 1].burned).to.be.gt(0n);
    await backed();
  });

  it("idle money: what the reserve held all through 30 minutes, above the 0.08 ETH it keeps, moves to the burn budget", async () => {
    const { addr } = await launch(3);
    await wait(30);
    for (let i = 0; i < 4; i++) await buy(bob, addr, "3");
    let r = await reserve(addr);
    expect(r.cash).to.be.gt(E("0.08"));
    await wait(1_801);
    const first = await (await hook.connect(keeper).tick(addr)).wait();
    expect(events(first, "IdleMoved").length, "the first look only starts the count").to.equal(0);
    r = await reserve(addr);
    await wait(1_801);
    const second = await (await hook.connect(keeper).tick(addr)).wait();
    const moved = events(second, "IdleMoved");
    expect(moved.length).to.equal(1);
    const after = await reserve(addr);
    console.log("      idle moved to the burn budget:", ethers.formatEther(moved[0].amount), "ETH; the reserve keeps", ethers.formatEther(after.cash));
    expect(after.cash).to.be.lte(r.cash - (moved[0].amount as bigint) + E("0.01"));
    expect(after.cash).to.be.gte(E("0.07"));
    await backed();
  });

  it("stock pair (wNVDAx): the fee and the reserve are in the stock, and the ETH amounts are scaled to it", async () => {
    const { coin, addr } = await launch(3, WNVDAX);
    await wait(30);
    const nvda = new ethers.Contract(WNVDAX, ERC20, ethers.provider);
    const rc = await buy(alice, addr, "0.3", NVDA_ROUTE);
    console.log("      routed buy gas", rc!.gasUsed.toString());
    const r = await reserve(addr);
    expect(r.cash).to.be.gt(0n);
    expect(await coin.totalReserveFees()).to.equal(r.cash + r.budget);
    const lim = await hook.limitsOf(addr);
    expect(lim.perEth).to.equal((ETH_USD_8 * 10n ** 18n) / NVDA_USD_8);
    expect(lim.idleKeep).to.equal((E("0.08") * (lim.perEth as bigint)) / 10n ** 18n);
    expect(await claims.balanceOf(hookAddr, BigInt(WNVDAX))).to.equal(r.cash + r.budget + ((await hook.owed(addr)) as bigint));
    // Let the price stand, so that a fall from it is caught.
    for (let i = 0; i < 2; i++) { await wait(7_200); await buy(carol, addr, "0.0005", NVDA_ROUTE); }
    const sold = await sell(alice, coin, await coin.balanceOf(alice.address), NVDA_ROUTE);
    console.log("      routed sell gas", sold!.gasUsed.toString(), "caught:", events(sold, "Caught").length);
    expect(events(sold, "Caught").length).to.equal(1);
    const after = await reserve(addr);
    expect(await claims.balanceOf(hookAddr, BigInt(WNVDAX))).to.equal(after.cash + after.budget + ((await hook.owed(addr)) as bigint));
    expect(await claims.balanceOf(hookAddr, BigInt(addr))).to.equal(after.coins + after.unburned);
    expect(await nvda.balanceOf(hookAddr)).to.equal(0n);
    await (await hook.connect(keeper).tick(addr)).wait();
  });

  it("trading against a reserve to set off its catches loses money: the fees cost more than the catches give back", async () => {
    const { coin, addr } = await launch(2);
    await wait(30);
    for (let i = 0; i < 3; i++) await buy(bob, addr, "3"); // a funded reserve and a deep pool
    const spend = E("2");
    const run = async (label: string, exit: (coins: bigint) => Promise<void>) => {
      const snap = await network.provider.send("evm_snapshot", []);
      const eth0 = await ethers.provider.getBalance(alice.address), r0 = await reserve(addr);
      await buy(alice, addr, "2");
      await exit((await coin.balanceOf(alice.address)) as bigint);
      const lost = (eth0 as bigint) - ((await ethers.provider.getBalance(alice.address)) as bigint);
      const r1 = await reserve(addr);
      console.log("      " + label + ": the trader lost", ethers.formatEther(lost), "ETH of 2; the reserve went from", ethers.formatEther(r0.cash + r0.coinValue), "to", ethers.formatEther(r1.cash + r1.coinValue));
      await network.provider.send("evm_revert", [snap]);
      return { lost, gained: r1.cash + r1.coinValue + r1.budget - (r0.cash + r0.coinValue + r0.budget) };
    };
    // Sell everything at once; sell half to set off a catch and the rest into the reserve's buying; and the same in small pieces.
    const once = await run("all at once", async (c) => { await sell(alice, coin, c); });
    const halves = await run("half, then half into the catch", async (c) => { await sell(alice, coin, c / 2n); await sell(alice, coin, c - c / 2n); });
    const pieces = await run("ten pieces", async (c) => { for (let i = 0; i < 9; i++) await sell(alice, coin, c / 10n); await sell(alice, coin, (await coin.balanceOf(alice.address)) as bigint); });
    for (const r of [once, halves, pieces]) {
      // A round trip pays the 2% fee twice; no way of selling got that back from the reserve.
      expect(r.lost).to.be.gt((spend * 2n) / 100n);
    }
  });

  it("attack: a pump and a dump in pieces, in one transaction or over two blocks, takes nothing from a well-funded reserve", async () => {
    // A 1% coin, where an attack costs the least, with a reserve large for its pool.
    const { coin, addr } = await launch(1);
    await wait(30);
    // People trade it up and all the way back down, five times: the pool is as shallow as at launch again
    // (about 2 ETH deep), and the reserve has the fees of all that trading.
    for (let i = 0; i < 5; i++) {
      await buy(bob, addr, "3"); await wait(20);
      await sell(bob, coin, (await coin.balanceOf(bob.address)) as bigint); await wait(20);
    }
    // One more buy, after the buy window: the reserve sells what its catches bought, and is all ETH again.
    await settle(addr);
    await buy(bob, addr, "0.3");
    await settle(addr);
    const attacker = await (await ethers.getContractFactory("InkbeatAttacker")).deploy();
    const at = await attacker.getAddress();
    const r0 = await reserve(addr);
    console.log("      reserve:", ethers.formatEther(r0.cash), "ETH,", ethers.formatEther(r0.coinValue), "in coins, burn budget", ethers.formatEther(r0.budget));
    let worst = -(10n ** 30n);
    const attempt = async (label: string, go: () => Promise<bigint>) => {
      const snap = await network.provider.send("evm_snapshot", []);
      const gained = await go();
      if (gained > worst) worst = gained;
      console.log("      " + label + ": the attacker", gained >= 0n ? "GAINED" : "lost", ethers.formatEther(gained < 0n ? -gained : gained), "ETH");
      await network.provider.send("evm_revert", [snap]);
    };
    const net = async (rcs: any[], before: bigint) => ((await ethers.provider.getBalance(alice.address)) as bigint) - before + rcs.reduce((n, rc) => n + rc.gasUsed * rc.gasPrice, 0n);
    for (const eth of ["0.3", "1", "3"]) {
      for (const [pieces, bps] of [[40, 100], [25, 250], [12, 600]] as const) {
        // Everything in one transaction.
        await attempt(`one transaction, ${eth} ETH, ${pieces} pieces of ${bps / 100}%`, async () => {
          const b = (await ethers.provider.getBalance(alice.address)) as bigint;
          const rc = await (await attacker.connect(alice).run(routerAddr, addr, pieces, bps, { value: E(eth), gasLimit: 29_000_000n })).wait();
          return net([rc], b);
        });
      }
      // The buy in one block, the sales in the next: a price that already stood when the block began.
      await attempt(`two blocks, ${eth} ETH, 25 pieces of 2.5%`, async () => {
        const b = (await ethers.provider.getBalance(alice.address)) as bigint;
        const rc1 = await (await attacker.connect(alice).buy(routerAddr, addr, { value: E(eth) })).wait();
        const rc2 = await (await attacker.connect(alice).dump(routerAddr, addr, 25, 250, { gasLimit: 29_000_000n })).wait();
        return net([rc1, rc2], b);
      });
      // The same with the pump held for two minutes first.
      await attempt(`pump held two minutes, ${eth} ETH, 25 pieces of 2.5%`, async () => {
        const b = (await ethers.provider.getBalance(alice.address)) as bigint;
        const rc1 = await (await attacker.connect(alice).buy(routerAddr, addr, { value: E(eth) })).wait();
        await wait(120);
        const rc2 = await (await attacker.connect(alice).dump(routerAddr, addr, 25, 250, { gasLimit: 29_000_000n })).wait();
        return net([rc1, rc2], b);
      });
    }
    expect(worst, "the best attempt still lost money").to.be.lt(0n);
    expect((await reserve(addr)).cash, "the reserve was mostly ETH, the easiest to take").to.be.gt(E("0.15"));
    // Not an attack but the limit of the design: someone who buys, holds for hours while the price stands, and then
    // sells in pieces 15 seconds apart is a holder selling, and catches are for sellers. Reported, not asserted.
    const b = (await ethers.provider.getBalance(alice.address)) as bigint;
    const rcs = [await (await attacker.connect(alice).buy(routerAddr, addr, { value: E("1") })).wait()];
    await settle(addr);
    for (let i = 0; i < 4; i++) { rcs.push(await (await attacker.connect(alice).sellPart(routerAddr, addr, [2_500, 3_333, 5_000, 10_000][i])).wait()); await wait(15); }
    const patient = await net(rcs, b);
    console.log("      held four hours, then sold in four pieces 15 s apart:", patient >= 0n ? "gained" : "lost", ethers.formatEther(patient < 0n ? -patient : patient), "ETH of 1; reserve now", ethers.formatEther((await reserve(addr)).cash), "ETH");
    void at; void coin;
  });

  it("only the factory starts a pool with this hook or adds liquidity to one", async () => {
    const { addr } = await launch(2);
    const pm = new ethers.Contract(POOL_MANAGER, ["function initialize((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key, uint160 sqrtPriceX96) returns (int24)"], alice);
    const stray = { currency0: ETH, currency1: alice.address, fee: 0, tickSpacing: 60, hooks: hookAddr };
    // Both are refused by the hook itself: the PoolManager's error carries the hook's NotFactory inside it.
    const notFactory = hook.interface.getError("NotFactory")!.selector.slice(2);
    const refused = async (go: () => Promise<any>) => {
      try { await go(); } catch (e: any) { return String(e.data ?? "") + String(e.message ?? ""); }
      throw new Error("it went through");
    };
    expect(await refused(() => pm.initialize(stray, 1n << 96n))).to.contain(notFactory);
    const probe = await (await ethers.getContractFactory("LiquidityProbe")).deploy(POOL_MANAGER);
    const key = await factory.poolKeyOf(addr);
    const k = { currency0: key.currency0, currency1: key.currency1, fee: key.fee, tickSpacing: key.tickSpacing, hooks: key.hooks };
    const spacing = Number(key.tickSpacing), full = Math.floor(887272 / spacing) * spacing;
    expect(await refused(() => probe.connect(alice).add(k, -full, full, 10n ** 12n))).to.contain(notFactory);
  });

  it("nobody can take a reserve: the hook has no function that pays it out, and the admin's collect leaves it alone", async () => {
    const names = hook.interface.fragments.filter((f: any) => f.type === "function" && f.stateMutability !== "view" && f.stateMutability !== "pure").map((f: any) => f.name).sort();
    // The PoolManager's hook callbacks (which revert for anyone else), the factory's two, and the two anyone may call.
    expect(names.filter((n: string) => !/^(before|after)/.test(n))).to.deep.equal(["flush", "registerPool", "setFactory", "tick", "unlockCallback"]);
    await expect(hook.connect(admin).unlockCallback("0x")).to.be.reverted;

    const { coin, addr } = await launch(2);
    await wait(30);
    await buy(bob, addr, "3");
    await buy(alice, addr, "1");
    await sell(alice, coin, ((await coin.balanceOf(alice.address)) as bigint) / 2n);
    const r0 = await reserve(addr);
    await expect(factory.connect(alice).collect(addr, 10_000, alice.address)).to.be.revertedWithCustomError(factory, "NotAdmin");
    await (await factory.connect(admin).collect(addr, 10_000, admin.address)).wait();
    const r1 = await reserve(addr);
    expect(r1.cash).to.equal(r0.cash);
    expect(r1.coins).to.equal(r0.coins);
    // With the launch liquidity gone there is nothing to trade against; the reserve's claims are still whole.
    await backed();
    await (await factory.connect(admin).pause()).wait();
    await expect(factory.connect(creator).launch({ name: "x", symbol: "X", metadataURI: "{}", pair: ETH, taxBps: 200 }, ethers.ZeroHash, NO_ROUTE)).to.be.revertedWithCustomError(factory, "LaunchesPaused");
    await (await factory.connect(admin).resume()).wait();
  });
});
