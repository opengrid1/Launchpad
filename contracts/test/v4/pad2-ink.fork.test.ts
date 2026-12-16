import { expect } from "chai";
import { ethers, network } from "hardhat";

// Ink mainnet fork: real Uniswap V4 PoolManager, WETH, and the wrapped xStock
// pools, which all sit behind one hook and are priced in USDG and in wSPYx.
//   FORK=1 FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://rpc-gel.inkonchain.com ROBINHOOD_CHAIN_ID=57073 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/pad2-ink.fork.test.ts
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
// ETH -> USDC -> USDG -> wSPYx (-> wNVDAx): every hop is a V4 pool on the xStock hook.
const SPY_ROUTE = route(WETH, USDC, USDG, WSPYX);
const NVDA_ROUTE = route(WETH, USDC, USDG, WSPYX, WNVDAX);
const NO_ROUTE = "0x";
const ETH_USD_8 = 1_390n * 10n ** 8n;
const NVDA_USD_8 = 124n * 10n ** 8n;
const SPY_USD_8 = 707n * 10n ** 8n;
const TAX_BPS = 200;
const LIMITS: [number, number, bigint] = [50, 25, 1_000_000n]; // Ink: 50 looked at, 25 paid, from $0.01
const PLATFORM_BPS = 2000; // the platform keeps 20% of every fee

const HOOK_FLAGS = (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"];

async function deployAll(admin: any) {
  const c2 = await (await ethers.getContractFactory("HookDeployer")).deploy();
  await c2.waitForDeployment();
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("PadV2Hook");
  const hookInit = ethers.concat([Hook.bytecode, ethers.AbiCoder.defaultAbiCoder().encode(["address", "address"], [POOL_MANAGER, admin.address])]);
  const hookHash = ethers.keccak256(hookInit);
  let hookAddr = "", salt = "";
  for (let i = 0n; i < 2_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hookHash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { hookAddr = a; salt = s; break; }
  }
  await (await c2.deploy(salt, hookInit)).wait();
  const hook = await ethers.getContractAt("PadV2Hook", hookAddr);
  const tokenDeployer = await (await ethers.getContractFactory("PadV2TokenDeployer")).deploy();
  await tokenDeployer.waitForDeployment();
  const factory = await (await ethers.getContractFactory("PadV2Factory")).deploy(
    admin.address, admin.address, POOL_MANAGER, hookAddr, await tokenDeployer.getAddress(), WETH, ETH_USD_8, PLATFORM_BPS, ...LIMITS,
  );
  await factory.waitForDeployment();
  const router = await (await ethers.getContractFactory("StockPadRouter")).deploy(POOL_MANAGER, await factory.getAddress(), WETH, ROUTER02);
  await router.waitForDeployment();
  await (await factory.connect(admin).setConverter(await router.getAddress())).wait();
  await (await tokenDeployer.setFactory(await factory.getAddress())).wait();
  await (await hook.connect(admin).setFactory(await factory.getAddress())).wait();
  await (await factory.connect(admin).setQuoteAsset(WNVDAX, true, NVDA_USD_8, ethers.ZeroAddress)).wait();
  return { hook, factory, router };
}

/** `fee` in percent; `split` = [creator, holders, burn] in percent of the fee; `more.lp` is the Deepen LP share.
 *  With the platform's 20 they add up to 100. `more.maxTx` is in percent of supply. */
async function launch(factory: any, creator: any, pair: string, fee: number, split: [number, number, number], ethIn = 0n, r = NO_ROUTE, more: { lp?: number; maxTx?: number; antiMev?: boolean } = {}) {
  const n = Number(await factory.totalTokens());
  const p = { name: "Pad Test", symbol: "PADT", metadataURI: "{}", pair, taxBps: fee * 100, creatorBps: split[0] * 100, holderBps: split[1] * 100, burnBps: split[2] * 100, lpBps: (more.lp ?? 0) * 100, maxTxBps: Math.round((more.maxTx ?? 0) * 100), antiMev: !!more.antiMev };
  const rc = await (await factory.connect(creator).launch(p, ethers.hexlify(ethers.randomBytes(32)), r, { value: ethIn })).wait();
  return { coin: await ethers.getContractAt("PadV2Token", await factory.allTokens(n)), gas: rc!.gasUsed };
}
async function pastSnipe() {
  await network.provider.send("evm_increaseTime", [30]);
  for (let i = 0; i < 3; i++) await network.provider.send("evm_mine", []);
}
const E = ethers.parseEther;

describe("pad v2 on Ink (fork): the creator chooses the fee and how it is divided", function () {
  this.timeout(1_800_000);

  it("ETH pair, 2% fee split 30% creator / 30% holders / 20% burn / 20% platform: each part lands where it should", async () => {
    const [admin, creator, alice] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const { coin, gas } = await launch(factory, creator, WETH, 2, [30, 30, 20], E("0.05"));
    const coinAddr = await coin.getAddress();
    console.log("      launch gas", gas.toString());
    expect([await coin.creatorBps(), await coin.holderBps(), await coin.burnBps()].map(Number)).to.deep.equal([3000, 3000, 2000]);
    expect((await factory.listings(coinAddr)).taxBps).to.equal(200n);
    await pastSnipe();
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    const before = { creatorEth: await ethers.provider.getBalance(creator.address), creatorFees: await coin.creatorFees(), platform: await coin.platformFees(), holders: await coin.totalHolderRewards(), spent: await coin.totalBurnSpent(), burned: await coin.totalBurned(), supply: await coin.totalSupply() };
    const rc = await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.2") })).wait();
    console.log("      buy gas with a buyback", rc!.gasUsed.toString());
    const fee = E("0.004"); // 2% of 0.2 ETH
    const tol = E("0.000001");
    expect((await coin.creatorFees()) - before.creatorFees).to.be.closeTo((fee * 30n) / 100n, tol);
    expect((await coin.totalHolderRewards()) - before.holders).to.be.closeTo((fee * 30n) / 100n, tol);
    expect((await coin.totalBurnSpent()) - before.spent).to.be.closeTo((fee * 20n) / 100n, tol);
    expect((await coin.platformFees()) - before.platform).to.be.closeTo((fee * 20n) / 100n, tol);
    // The holders' share is held until the next block, then shared by the balances of that moment
    // (the creator's first buy and Alice's), and paid in ETH.
    expect(await coin.heldForHolders()).to.be.closeTo((fee * 30n) / 100n, tol);
    expect(await ethers.provider.getBalance(creator.address)).to.equal(before.creatorEth);
    await network.provider.send("evm_mine", []);
    const dueCreator = await coin.pendingRewards(creator.address), dueAlice = await coin.pendingRewards(alice.address);
    expect(dueCreator + dueAlice).to.be.closeTo((fee * 30n) / 100n, tol);
    expect(dueCreator).to.be.gt(0n);
    // A claim made for someone else pays the pair asset itself: wrapped ETH.
    const wethCreator0 = await weth.balanceOf(creator.address);
    await (await coin.connect(alice).claimFor(creator.address)).wait();
    expect((await weth.balanceOf(creator.address)) - wethCreator0).to.equal(dueCreator);
    expect(await ethers.provider.getBalance(creator.address)).to.equal(before.creatorEth);
    expect(await coin.heldForHolders()).to.equal(0n);
    // The buyback really destroyed coins: supply is down by exactly what was burned.
    const burned = (await coin.totalBurned()) - before.burned;
    expect(burned).to.be.gt(0n);
    expect(before.supply - (await coin.totalSupply())).to.equal(burned);
    console.log("      burned by one 0.2 ETH buy:", ethers.formatEther(burned), "coins for", ethers.formatEther((await coin.totalBurnSpent()) - before.spent), "ETH");

    // A sell pays the fee the same way and nothing is left in the router or the hook.
    const bal = await coin.balanceOf(alice.address);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    const s0 = await coin.totalBurned();
    await (await router.connect(alice).sell(coinAddr, bal, NO_ROUTE, 0)).wait();
    expect(await coin.totalBurned()).to.be.gt(s0);
    for (const who of [await router.getAddress(), await factory.hook()]) { expect(await weth.balanceOf(who)).to.equal(0n); expect(await coin.balanceOf(who)).to.equal(0n); }
    // The coin holds exactly what it still owes: creator fees, platform fees and unsent rewards.
    let pending = 0n; for (const w of [creator, alice]) pending += await coin.pendingRewards(w.address);
    // (The sell's holder share is still held for the next block, so it counts as owed too.)
    expect((await weth.balanceOf(coinAddr)) - (await coin.creatorFees()) - (await coin.platformFees()) - pending - (await coin.heldForHolders())).to.be.lt(10_000n);
    // The creator collects their share.
    const c0 = await weth.balanceOf(creator.address), owed = await coin.creatorFees();
    await (await coin.connect(creator).claimCreatorFees(false, 0, NO_ROUTE)).wait();
    expect((await weth.balanceOf(creator.address)) - c0).to.equal(owed);
  });

  it("stock pair (wNVDAx), 3% fee, all of it to burn after the platform's share: the buyback runs in the stock pool", async () => {
    const [admin, creator, trader] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const nvda = new ethers.Contract(WNVDAX, ERC20, ethers.provider);
    const { coin } = await launch(factory, creator, WNVDAX, 3, [0, 0, 80], E("0.1"), NVDA_ROUTE);
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    const b0 = await coin.totalBurned(), sp0 = await coin.totalBurnSpent(), p0 = await coin.totalPlatformFees(), h0 = await coin.totalHolderRewards(), supply0 = await coin.totalSupply();
    const rc = await (await router.connect(trader).buy(coinAddr, NVDA_ROUTE, 0, { value: E("0.1") })).wait();
    console.log("      routed buy gas with a buyback", rc!.gasUsed.toString());
    const spent = (await coin.totalBurnSpent()) - sp0, platform = (await coin.totalPlatformFees()) - p0;
    expect(spent).to.be.gt(0n);
    expect(spent).to.be.closeTo(platform * 4n, platform / 100n); // 80% burn against 20% platform
    expect((await coin.totalHolderRewards()) - h0).to.equal(0n);
    expect(supply0 - (await coin.totalSupply())).to.equal((await coin.totalBurned()) - b0);
    expect(await coin.creatorFees()).to.equal(0n);
    for (const t of [WETH, USDC, USDG, WSPYX, WNVDAX]) expect(await new ethers.Contract(t, ERC20, ethers.provider).balanceOf(await router.getAddress()), t).to.equal(0n);
    expect(await nvda.balanceOf(await factory.hook())).to.equal(0n);
    const got = await coin.balanceOf(trader.address);
    await (await coin.connect(trader).approve(await router.getAddress(), got)).wait();
    const e0 = await ethers.provider.getBalance(trader.address);
    const rs = await (await router.connect(trader).sell(coinAddr, got, NVDA_ROUTE, 0)).wait();
    expect((await ethers.provider.getBalance(trader.address)) + rs!.gasUsed * rs!.gasPrice - e0).to.be.gt(E("0.08"));
  });

  it("only 1%, 2% or 3% fees and splits that add up are accepted; a 1% coin with no burn works without a buyback", async () => {
    const [admin, creator, alice] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const bad = async (fee: number, split: [number, number, number]) => expect(launch(factory, creator, WETH, fee, split)).to.be.revertedWithCustomError(factory, "InvalidParams");
    await bad(0, [40, 40, 0]); await bad(4, [40, 40, 0]); await bad(1.5, [40, 40, 0]);
    await bad(2, [40, 40, 20]); // 100% plus the platform's 20%
    await bad(2, [40, 30, 0]);  // 10% unassigned
    const { coin } = await launch(factory, creator, WETH, 1, [80, 0, 0], E("0.05"));
    await pastSnipe();
    const c0 = await coin.creatorFees();
    await (await router.connect(alice).buy(await coin.getAddress(), NO_ROUTE, 0, { value: E("0.1") })).wait();
    expect((await coin.creatorFees()) - c0).to.be.closeTo(E("0.0008"), E("0.000001")); // 80% of 1% of 0.1 ETH
    expect(await coin.totalBurned()).to.equal(0n);
    expect(await coin.totalSupply()).to.equal(10n ** 27n);
  });

  it("Deepen LP: that share of the fee becomes liquidity next to the price that nobody can remove, and trading carries on through it", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const { coin } = await launch(factory, creator, WETH, 2, [0, 20, 20], E("0.05"), NO_ROUTE, { lp: 40 });
    const coinAddr = await coin.getAddress();
    expect(await coin.lpBps()).to.equal(4000n);
    await pastSnipe();
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    const l0 = await coin.totalLpAdded(), p0 = await coin.platformFees();
    const rc = await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.2") })).wait();
    console.log("      buy gas with a buyback and a liquidity add", rc!.gasUsed.toString());
    const fee = E("0.004");
    expect((await coin.totalLpAdded()) - l0).to.be.closeTo((fee * 40n) / 100n, E("0.00001"));
    expect((await coin.platformFees()) - p0).to.be.closeTo((fee * 20n) / 100n, E("0.00001"));
    // A run of buys and sells in both directions, across the bands the liquidity was put in.
    for (const [w, eth] of [[bob, "0.5"], [alice, "0.3"], [bob, "1"]] as const) await (await router.connect(w).buy(coinAddr, NO_ROUTE, 0, { value: E(eth) })).wait();
    for (const w of [alice, bob]) {
      const bal = await coin.balanceOf(w.address);
      await (await coin.connect(w).approve(await router.getAddress(), bal)).wait();
      await (await router.connect(w).sell(coinAddr, bal / 2n, NO_ROUTE, 0)).wait();
      await (await router.connect(w).sell(coinAddr, bal - bal / 2n, NO_ROUTE, 0)).wait();
    }
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.1") })).wait();
    // Nothing is left in the router or the hook, and the coin holds exactly what it owes.
    for (const who of [await router.getAddress(), await hook.getAddress()]) { expect(await weth.balanceOf(who)).to.equal(0n); expect(await coin.balanceOf(who)).to.equal(0n); }
    let pending = 0n; for (const w of [creator, alice, bob]) pending += await coin.pendingRewards(w.address);
    const slack = (await weth.balanceOf(coinAddr)) - (await coin.creatorFees()) - (await coin.platformFees()) - pending - (await coin.heldForHolders());
    expect(slack).to.be.gte(0n); expect(slack).to.be.lt(100_000n);
    // The admin's recovery takes the launch position only: the liquidity the hook added stays.
    await (await factory.connect(admin).collect(coinAddr, 10000, admin.address)).wait();
    const bal = await coin.balanceOf(alice.address);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    const e0 = await ethers.provider.getBalance(alice.address);
    const rs = await (await router.connect(alice).sell(coinAddr, bal / 1000n, NO_ROUTE, 0)).wait();
    expect((await ethers.provider.getBalance(alice.address)) + rs!.gasUsed * rs!.gasPrice - e0).to.be.gt(0n);
  });

  it("Deepen LP: a stranger donating to the pool cannot make the coin's swaps fail", async () => {
    const [admin, creator, alice, griefer] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const { coin } = await launch(factory, creator, WETH, 3, [0, 40, 0], E("0.05"), NO_ROUTE, { lp: 40 });
    const coinAddr = await coin.getAddress(), routerAddr = await router.getAddress();
    await pastSnipe();
    const weth = new ethers.Contract(WETH, [...ERC20, "function deposit() payable"], ethers.provider);
    const donor = await (await ethers.getContractFactory("PoolDonor")).deploy(POOL_MANAGER);
    const donorAddr = await donor.getAddress();
    const pk = await factory.poolKeyOf(coinAddr);
    const key = { currency0: pk.currency0, currency1: pk.currency1, fee: pk.fee, tickSpacing: pk.tickSpacing, hooks: pk.hooks };
    const coinIs0 = pk.currency0.toLowerCase() === coinAddr.toLowerCase();
    const view = new ethers.Contract("0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990", ["function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)"], ethers.provider);
    const poolId = (await factory.listings(coinAddr)).poolId;
    /** The 60-tick slot the price is in, counted in the direction the price rises with buys. */
    const slot = async () => { const t = Number((await view.getSlot0(poolId))[1]); return (coinIs0 ? 1 : -1) * Math.floor(t / 60); };

    // 1. A buy leaves a band of hook liquidity right under the price it ends at.
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.3") })).wait();
    const home = await slot();
    await (await router.connect(griefer).buy(coinAddr, NO_ROUTE, 0, { value: E("0.0002") })).wait();
    // 2. Small sells walk the price down, into that band.
    await (await coin.connect(alice).approve(routerAddr, ethers.MaxUint256)).wait();
    const piece = (await coin.balanceOf(alice.address)) / 400n;
    let guard = 0;
    while ((await slot()) > home - 3 && guard++ < 200) await (await router.connect(alice).sell(coinAddr, piece, NO_ROUTE, 0)).wait();
    expect(await slot()).to.be.lte(home - 3);
    expect(await slot()).to.be.gt(home - 9); // still inside the ten-slot band
    // 3. The griefer donates a speck of the coin, and some of the pair, to the liquidity in range.
    await (await coin.connect(griefer).approve(donorAddr, ethers.MaxUint256)).wait();
    await (await (weth.connect(griefer) as any).deposit({ value: E("0.01") })).wait();
    await (await (weth.connect(griefer) as any).approve(donorAddr, ethers.MaxUint256)).wait();
    await (await donor.connect(griefer).donate(key, coinIs0 ? E("0.001") : 0n, coinIs0 ? 0n : E("0.001"))).wait();
    await (await donor.connect(griefer).donate(key, coinIs0 ? 0n : E("0.002"), coinIs0 ? E("0.002") : 0n)).wait();
    // 4. Small buys bring the price back up through every slot, including the one the first band was made in.
    //    Each of them adds liquidity where it lands. All of them must go through.
    const seen = new Set<number>();
    guard = 0;
    while ((await slot()) <= home + 1 && guard++ < 400) {
      await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.0004") })).wait();
      seen.add(await slot());
    }
    expect(seen.has(home), "a buy landed in the slot of the first band").to.equal(true);
    await (await router.connect(alice).sell(coinAddr, await coin.balanceOf(alice.address), NO_ROUTE, 0)).wait();
  });

  it("buyback: once the admin has removed the launch position, sells still go through and the coins are burned later", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const { coin } = await launch(factory, creator, WETH, 3, [0, 20, 20], E("0.05"), NO_ROUTE, { lp: 40 });
    const coinAddr = await coin.getAddress(), routerAddr = await router.getAddress();
    await pastSnipe();
    // Buys leave bands of hook liquidity under the price; then the admin takes the whole launch position.
    for (const w of [alice, bob, alice, bob]) await (await router.connect(w).buy(coinAddr, NO_ROUTE, 0, { value: E("0.4") })).wait();
    for (const w of [alice, bob]) await (await coin.connect(w).approve(routerAddr, ethers.MaxUint256)).wait();
    await (await factory.connect(admin).collect(coinAddr, 10000, admin.address)).wait();
    const inManager = await coin.balanceOf(POOL_MANAGER);
    console.log("      coins left in the PoolManager after the collect:", ethers.formatEther(inManager));
    // Sells run into the hook's bands. The buyback of each cannot always be taken out at once.
    const supply0 = await coin.totalSupply(), burned0 = await coin.totalBurned();
    let held = 0n;
    for (let i = 0; i < 6; i++) {
      for (const w of [alice, bob]) {
        const bal = await coin.balanceOf(w.address);
        await (await router.connect(w).sell(coinAddr, bal / 4000n, NO_ROUTE, 0)).wait(); // small: only the thin bands are left to sell into
        const u = await hook.unburned(coinAddr);
        if (u > held) held = u;
      }
    }
    // A buy bigger than what is left in the pool is refused by the router for not filling, not by the hook.
    await expect(router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.5") })).to.be.revertedWithCustomError(router, "PartialFill");
    // Whatever had to wait is burned by a later buyback: nothing stays unburned for good.
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.00002") })).wait();
    expect(await hook.unburned(coinAddr)).to.equal(0n);
    expect(await coin.totalSupply()).to.be.lt(supply0);
    expect(supply0 - (await coin.totalSupply())).to.equal((await coin.totalBurned()) - burned0);
    console.log("      most coins waiting to be burned at one time:", ethers.formatEther(held));
  });

  it("holder rewards: coins a trader holds only during its own swap earn nothing of its fee", async () => {
    const [admin, creator, alice, bob, trader] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const { coin } = await launch(factory, creator, WETH, 3, [0, 80, 0]);
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    for (const w of [alice, bob]) await (await router.connect(w).buy(coinAddr, NO_ROUTE, 0, { value: E("0.05") })).wait();
    const k = await factory.poolKeyOf(coinAddr);
    const poolKey = { currency0: k[0], currency1: k[1], fee: k[2], tickSpacing: k[3], hooks: k[4] };
    const pairIs0 = BigInt(poolKey.currency0) === BigInt(WETH);
    const flash = await (await ethers.getContractFactory("FlashHolder")).deploy(POOL_MANAGER);
    await flash.waitForDeployment();
    const flashAddr = await flash.getAddress();
    const weth = new ethers.Contract(WETH, [...ERC20, "function deposit() payable"], trader);
    await (await weth.deposit({ value: E("1") })).wait();
    await (await weth.approve(flashAddr, ethers.MaxUint256)).wait();
    // Let earlier fees go out, so only the next trade's share is measured.
    await network.provider.send("evm_mine", []);
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.0001") })).wait();
    await network.provider.send("evm_mine", []);
    await (await coin.connect(alice).transfer(bob.address, 1n)).wait();
    const borrow = (await coin.balanceOf(POOL_MANAGER)) * 7n / 10n;
    const owed = async () => (await coin.pendingRewards(alice.address)) + (await coin.pendingRewards(bob.address)) + (await coin.pendingRewards(trader.address)) + (await coin.pendingRewards(flashAddr));
    const paid = async (a: string) => (await weth.balanceOf(a)) + (await ethers.provider.getBalance(a));
    const h0 = await coin.totalHolderRewards();
    const before = { owed: await owed(), alice: await paid(alice.address), bob: await paid(bob.address), flash: (await weth.balanceOf(flashAddr)) + (await coin.pendingRewards(flashAddr)) };
    await (await flash.connect(trader).buy(poolKey, pairIs0, E("0.2"), borrow)).wait();
    const share = (await coin.totalHolderRewards()) - h0;
    expect(share).to.be.gt(0n);
    expect(await coin.balanceOf(flashAddr)).to.equal(0n);
    await network.provider.send("evm_mine", []);
    const flashGot = (await weth.balanceOf(flashAddr)) + (await coin.pendingRewards(flashAddr)) - before.flash;
    expect(flashGot).to.equal(0n);
    const realGot = (await owed()) - before.owed + (await paid(alice.address)) - before.alice + (await paid(bob.address)) - before.bob;
    // The coins the trader bought arrived in that block too, so they earn nothing of its fee either:
    // all of it goes to the wallets that held before the trade.
    expect(await coin.pendingRewards(trader.address)).to.equal(0n);
    console.log("      holders' share of the trade:", ethers.formatEther(share), "to wallets holding the coin:", ethers.formatEther(realGot), "of which the trader, for the coins it bought:", ethers.formatEther(await coin.pendingRewards(trader.address)), "to the borrowing contract:", ethers.formatEther(flashGot));
    expect(realGot).to.be.closeTo(share, share / 1000n + 10n);
    // Until something moves in this block the share is still held, and already shows as owed.
    expect(await coin.heldForHolders()).to.equal(share);
    // Once it moves, what was shown is what is paid.
    const shown = [await coin.pendingRewards(alice.address), await coin.pendingRewards(bob.address)];
    await (await coin.connect(trader).transfer(bob.address, 1n)).wait();
    expect(await coin.heldForHolders()).to.equal(0n);
    expect(await coin.pendingRewards(trader.address)).to.equal(0n);
    expect((await coin.pendingRewards(alice.address)) + (await coin.pendingRewards(bob.address)) + (await paid(bob.address)) - before.bob - (await paid(alice.address)) + before.alice).to.be.gte(shown[0] + shown[1] - 2n);
    void hook;
  });

  it("holder rewards: when nobody held through the block, the share goes to the creator, not to whoever moves coins first", async () => {
    const [admin, creator, , bob, trader] = await ethers.getSigners();
    const { factory } = await deployAll(admin);
    const { coin } = await launch(factory, creator, WETH, 3, [10, 70, 0]); // no first buy: nobody holds
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    const k = await factory.poolKeyOf(coinAddr);
    const poolKey = { currency0: k[0], currency1: k[1], fee: k[2], tickSpacing: k[3], hooks: k[4] };
    const pairIs0 = BigInt(poolKey.currency0) === BigInt(WETH);
    const flash = await (await ethers.getContractFactory("FlashHolder")).deploy(POOL_MANAGER);
    await flash.waitForDeployment();
    const flashAddr = await flash.getAddress();
    const weth = new ethers.Contract(WETH, [...ERC20, "function deposit() payable"], trader);
    await (await weth.deposit({ value: E("1") })).wait();
    await (await weth.approve(flashAddr, ethers.MaxUint256)).wait();
    // The first buyer holds borrowed coins during its buy, so the coin sees holders when the fee comes in.
    const c0 = await coin.creatorFees(), h0 = await coin.totalHolderRewards();
    await (await flash.connect(trader).buy(poolKey, pairIs0, E("0.2"), (await coin.balanceOf(POOL_MANAGER)) / 2n)).wait();
    const share = await coin.heldForHolders();
    expect(share).to.be.gt(0n);
    await network.provider.send("evm_mine", []);
    expect(await coin.pendingRewards(trader.address)).to.equal(0n);
    expect(await coin.pendingRewards(flashAddr)).to.equal(0n);
    // Whoever moves coins first in a later block releases it, and gets none of it.
    await (await coin.connect(trader).transfer(bob.address, 1n)).wait();
    expect(await coin.heldForHolders()).to.equal(0n);
    expect((await coin.creatorFees()) - c0).to.be.gte(share);
    expect(await coin.totalHolderRewards()).to.equal(h0);
    for (const w of [trader.address, bob.address, flashAddr]) expect(await coin.pendingRewards(w)).to.equal(0n);
    expect(await weth.balanceOf(flashAddr)).to.equal(0n);
  });

  it("Max Tx: a swap above the coin's cap is refused in either direction, smaller ones go through", async () => {
    const [admin, creator, alice] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    await expect(launch(factory, creator, WETH, 2, [40, 40, 0], 0n, NO_ROUTE, { maxTx: 3 })).to.be.revertedWithCustomError(factory, "InvalidParams");
    await expect(launch(factory, creator, WETH, 2, [40, 40, 0], 0n, NO_ROUTE, { maxTx: 0.05 })).to.be.revertedWithCustomError(factory, "InvalidParams");
    const { coin } = await launch(factory, creator, WETH, 2, [40, 40, 0], 0n, NO_ROUTE, { maxTx: 1 });
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    const cap = 10n ** 25n; // 1% of 1B
    await expect(router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("1") })).to.be.reverted; // far more than 1% of supply
    // Three buys under the cap leave Alice with more than the cap in total.
    for (let i = 0; i < 3; i++) await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.008") })).wait();
    const bal = await coin.balanceOf(alice.address);
    expect(bal).to.be.gt(cap);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    await expect(router.connect(alice).sell(coinAddr, bal, NO_ROUTE, 0)).to.be.reverted;
    await (await router.connect(alice).sell(coinAddr, cap, NO_ROUTE, 0)).wait();
    await (await router.connect(alice).sell(coinAddr, bal - cap, NO_ROUTE, 0)).wait();
    expect(await coin.balanceOf(alice.address)).to.equal(0n);
  });

  it("Anti-MEV: one wallet cannot buy and sell in the same block; the next block, and other wallets, are unaffected", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const { coin } = await launch(factory, creator, WETH, 2, [40, 40, 0], 0n, NO_ROUTE, { antiMev: true });
    const coinAddr = await coin.getAddress(), routerAddr = await router.getAddress();
    await pastSnipe();
    for (const w of [alice, bob]) {
      await (await router.connect(w).buy(coinAddr, NO_ROUTE, 0, { value: E("0.05") })).wait();
      await (await coin.connect(w).approve(routerAddr, ethers.MaxUint256)).wait();
    }
    const part = (await coin.balanceOf(alice.address)) / 4n;
    await network.provider.send("evm_setAutomine", [false]);
    const gas = { gasLimit: 3_000_000 };
    const buy = await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.05"), ...gas });
    const sell = await router.connect(alice).sell(coinAddr, part, NO_ROUTE, 0, gas);  // the sandwich's second leg
    const other = await router.connect(bob).sell(coinAddr, part, NO_ROUTE, 0, gas);   // someone else selling in that block
    await network.provider.send("evm_mine", []);
    await network.provider.send("evm_setAutomine", [true]);
    const st = async (tx: any) => (await ethers.provider.getTransactionReceipt(tx.hash))!.status;
    expect(await st(buy)).to.equal(1);
    expect(await st(sell)).to.equal(0);
    expect(await st(other)).to.equal(1);
    // The next block Alice sells normally.
    await (await router.connect(alice).sell(coinAddr, part, NO_ROUTE, 0)).wait();
  });

  it("admin functions are unchanged: pause, fee recipient, collecting the platform share and recovering liquidity", async () => {
    const [admin, creator, alice, other] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const { coin } = await launch(factory, creator, WETH, 2, [30, 30, 20], E("0.05"));
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: E("0.2") })).wait();
    await (await factory.connect(admin).pause()).wait();
    await expect(launch(factory, creator, WETH, 2, [30, 30, 20])).to.be.revertedWithCustomError(factory, "LaunchesPaused");
    await (await factory.connect(admin).resume()).wait();
    await (await factory.connect(admin).setFeeRecipient(other.address)).wait();
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    const owed = await coin.platformFees(), w0 = await weth.balanceOf(other.address);
    await (await factory.connect(admin).pushPlatformFees([coinAddr])).wait();
    expect((await weth.balanceOf(other.address)) - w0).to.equal(owed);
    await expect(factory.connect(alice).collect(coinAddr, 10000, alice.address)).to.be.revertedWithCustomError(factory, "NotAdmin");
    await (await factory.connect(admin).collect(coinAddr, 10000, admin.address)).wait();
    expect((await factory.positions(coinAddr)).liquidity).to.equal(0n);
  });
});
