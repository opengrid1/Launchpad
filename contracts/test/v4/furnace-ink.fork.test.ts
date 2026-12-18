import { expect } from "chai";
import { ethers, network } from "hardhat";

// Ink mainnet fork: the flywheel. The Furnace is the factory's fee recipient; the
// platform's share of every coin's fee lands in it (WETH, or a stock); the keeper
// turns stocks into ETH and buys back the platform coin, which is burned.
//   FORK=1 FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://rpc-gel.inkonchain.com ROBINHOOD_CHAIN_ID=57073 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/furnace-ink.fork.test.ts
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
const coder = ethers.AbiCoder.defaultAbiCoder();
/** PadV2Router route: no V3 path, no CL pools, V4 hops on the xStock hook. */
const v4route = (...tokens: string[]) => coder.encode(["bytes", "address[]", `${KEY_T}[]`], ["0x", [], tokens.slice(1).map((t, i) => key(tokens[i], t))]);
const NVDA_ROUTE = v4route(WETH, USDC, USDG, WSPYX, WNVDAX);
const ETH_USD_8 = 1_390n * 10n ** 8n;
const NVDA_USD_8 = 124n * 10n ** 8n;
const LIMITS: [number, number, bigint] = [50, 25, 1_000_000n];
const HOOK_FLAGS = (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"];
const E = ethers.parseEther;
const LIVE = { factory: "0x1a08a4624E291F376447e325D17a46615ED1433b", router: "0x6431243E8d0de43CB1fdc86901223247FFDf1069", admin: "0x5DdDEa56774f01fc9d207BBD7B7633596a2f4A0b", inu: "0xfd92e22ddcE44137B848cDC64DF3323203Cfd839" };
async function impersonate(a: string) {
  await network.provider.send("hardhat_impersonateAccount", [a]);
  await network.provider.send("hardhat_setBalance", [a, "0x56BC75E2D63100000"]);
  return ethers.getSigner(a);
}

async function deployAll(admin: any) {
  const c2 = await (await ethers.getContractFactory("HookDeployer")).deploy();
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("PadV2Hook");
  const init = ethers.concat([Hook.bytecode, coder.encode(["address", "address"], [POOL_MANAGER, admin.address])]);
  const hash = ethers.keccak256(init);
  let hookAddr = "", salt = "";
  for (let i = 0n; i < 2_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { hookAddr = a; salt = s; break; }
  }
  await (await c2.deploy(salt, init)).wait();
  const hook = await ethers.getContractAt("PadV2Hook", hookAddr);
  const tokenDeployer = await (await ethers.getContractFactory("PadV2TokenDeployer")).deploy();
  const factory = await (await ethers.getContractFactory("PadV2Factory")).deploy(
    admin.address, admin.address, POOL_MANAGER, hookAddr, await tokenDeployer.getAddress(), WETH, ETH_USD_8, 2000, ...LIMITS,
  );
  const router = await (await ethers.getContractFactory("PadV2Router")).deploy(POOL_MANAGER, await factory.getAddress(), WETH, ROUTER02);
  await (await factory.connect(admin).setConverter(await router.getAddress())).wait();
  await (await tokenDeployer.setFactory(await factory.getAddress())).wait();
  await (await hook.connect(admin).setFactory(await factory.getAddress())).wait();
  await (await factory.connect(admin).setQuoteAsset(WNVDAX, true, NVDA_USD_8, ethers.ZeroAddress)).wait();
  return { hook, factory, router };
}

/** Inkreum's terms: 80% to the creator, the platform's 20%. */
async function launch(factory: any, creator: any, pair: string, feePct: number, name: string) {
  const n = Number(await factory.totalTokens());
  const p = { name, symbol: name.toUpperCase().slice(0, 6), metadataURI: "{}", pair, taxBps: feePct * 100, creatorBps: 8000, holderBps: 0, burnBps: 0, lpBps: 0, maxTxBps: 0, antiMev: false };
  await (await factory.connect(creator).launch(p, ethers.hexlify(ethers.randomBytes(32)), "0x")).wait();
  return ethers.getContractAt("PadV2Token", await factory.allTokens(n));
}
const later = async (s: number) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine", []); };

describe("PadV2Furnace on Ink (fork): every coin's platform fee buys back and burns the platform coin", function () {
  this.timeout(1_800_000);
  before(function () { if (process.env.FORK !== "1") this.skip(); });

  it("fees from an ETH coin and a stock coin flow in, are turned into ETH and burn the platform coin; caps, pace, floor and roles hold", async () => {
    const [admin, keeper, creator, alice, bob, mallory] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const routerAddr = await router.getAddress();

    const platform = await launch(factory, creator, WETH, 1, "Inkreum");
    const stockCoin = await launch(factory, creator, WNVDAX, 3, "Nvdacoin");
    const ethCoin = await launch(factory, creator, WETH, 3, "Ethcoin");
    const Furnace = await ethers.getContractFactory("PadV2Furnace");
    await expect(Furnace.deploy(WETH, admin.address, keeper.address, E("0.06"), 600, ethers.ZeroAddress, ethers.ZeroAddress, [], [])).to.be.revertedWithCustomError(Furnace, "BadLimits");
    await expect(Furnace.deploy(WETH, admin.address, keeper.address, E("0.005"), 60, ethers.ZeroAddress, ethers.ZeroAddress, [], [])).to.be.revertedWithCustomError(Furnace, "BadLimits");
    const furnace = await Furnace.deploy(WETH, admin.address, keeper.address, E("0.005"), 600, ethers.ZeroAddress, ethers.ZeroAddress, [], []);
    const fAddr = await furnace.getAddress();
    await (await factory.connect(admin).setFeeRecipient(fAddr)).wait();
    // only an ETH-paired coin of the router's own factory can be the target
    await expect(furnace.connect(admin).setTarget(routerAddr, await stockCoin.getAddress())).to.be.revertedWithCustomError(furnace, "NotPlatformCoin");
    await expect(furnace.connect(admin).setTarget(routerAddr, WNVDAX)).to.be.revertedWithCustomError(furnace, "NotPlatformCoin");
    await expect(furnace.connect(mallory).setTarget(routerAddr, await platform.getAddress())).to.be.revertedWithCustomError(furnace, "NotAdmin");
    await (await furnace.connect(admin).setTarget(routerAddr, await platform.getAddress())).wait();
    await later(30);

    for (const w of [alice, bob]) {
      await (await router.connect(w).buy(await platform.getAddress(), "0x", 0, { value: E("0.3") })).wait();
      await (await router.connect(w).buy(await ethCoin.getAddress(), "0x", 0, { value: E("0.5") })).wait();
      await (await router.connect(w).buy(await stockCoin.getAddress(), NVDA_ROUTE, 0, { value: E("0.3") })).wait();
    }
    for (const [w, c, r] of [[alice, ethCoin, "0x"], [bob, stockCoin, NVDA_ROUTE]] as [any, any, string][]) {
      const bal = await c.balanceOf(w.address);
      await (await c.connect(w).approve(routerAddr, bal)).wait();
      await (await router.connect(w).sell(await c.getAddress(), bal / 2n, r, 0)).wait();
    }

    await (await factory.connect(mallory).pushPlatformFees([await platform.getAddress(), await ethCoin.getAddress(), await stockCoin.getAddress()])).wait();
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    const nvda = new ethers.Contract(WNVDAX, ERC20, ethers.provider);
    const wIn = await weth.balanceOf(fAddr), nIn = await nvda.balanceOf(fAddr);
    console.log("      furnace received", ethers.formatEther(wIn), "WETH and", ethers.formatUnits(nIn, 18), "wNVDAx");
    expect(wIn).to.be.gt(0n);
    expect(nIn).to.be.gt(0n);

    // roles
    await expect(furnace.connect(mallory).burn(0, 1)).to.be.revertedWithCustomError(furnace, "NotKeeper");
    await expect(furnace.connect(mallory).convert(WNVDAX, nIn, 0)).to.be.revertedWithCustomError(furnace, "NotKeeper");
    await expect(furnace.connect(keeper).convert(WETH, 1, 0)).to.be.revertedWithCustomError(furnace, "BadPair");
    await expect(furnace.connect(mallory).setRoute(WNVDAX, NVDA_ROUTE)).to.be.revertedWithCustomError(furnace, "NotAdmin");
    await expect(furnace.connect(mallory).setLimits(E("0.01"), 600)).to.be.revertedWithCustomError(furnace, "NotAdmin");
    await expect(furnace.connect(admin).setLimits(E("0.06"), 600)).to.be.revertedWithCustomError(furnace, "BadLimits");
    await expect(furnace.connect(admin).setLimits(E("0.01"), 299)).to.be.revertedWithCustomError(furnace, "BadLimits");
    await expect(furnace.connect(admin).setFloor(4999)).to.be.revertedWithCustomError(furnace, "BadLimits");

    // the keeper cannot choose a route: none set means no conversion
    await expect(furnace.connect(keeper).convert(WNVDAX, nIn, 0)).to.be.revertedWithCustomError(furnace, "NoRoute");
    await (await furnace.connect(admin).setRoute(WNVDAX, NVDA_ROUTE)).wait();
    // the reference floor holds even when the keeper asks for nothing: with a 99% floor
    // against a price set far too high, the swap is refused
    await (await factory.connect(admin).setQuoteAsset(WNVDAX, true, NVDA_USD_8 * 3n, ethers.ZeroAddress)).wait();
    await expect(furnace.connect(keeper).convert(WNVDAX, nIn, 0)).to.be.reverted;
    await (await factory.connect(admin).setQuoteAsset(WNVDAX, true, NVDA_USD_8, ethers.ZeroAddress)).wait();
    const ref = await furnace.referenceEth(WNVDAX, nIn);
    const e0 = await ethers.provider.getBalance(fAddr);
    await (await furnace.connect(keeper).convert(WNVDAX, nIn, 0)).wait();
    expect(await nvda.balanceOf(fAddr)).to.equal(0n);
    const fromStock = (await ethers.provider.getBalance(fAddr)) - e0;
    console.log("      wNVDAx turned into", ethers.formatEther(fromStock), "ETH (reference", ethers.formatEther(ref), ")");
    expect(fromStock).to.be.gte((ref * 9000n) / 10000n);

    // a donation of the coin is burned with the next buyback
    const gift = (await platform.balanceOf(alice.address)) / 10n;
    await (await platform.connect(alice).transfer(fAddr, gift)).wait();

    await expect(furnace.connect(keeper).burn(0, 0)).to.be.revertedWithCustomError(furnace, "BadMin");
    const pend0 = await furnace.pending();
    const s0 = await platform.totalSupply();
    await (await furnace.connect(keeper).burn(0, 1)).wait();
    const burned1 = await furnace.totalBurned();
    const spent1 = await furnace.totalEthSpent();
    console.log("      burn 1: spent", ethers.formatEther(spent1), "ETH, burned", ethers.formatEther(burned1), "coins (incl. gift", ethers.formatEther(gift), ")");
    expect(spent1).to.equal(pend0 < E("0.005") ? pend0 : E("0.005"));
    expect(burned1).to.be.gt(gift);
    expect(await platform.totalSupply()).to.equal(s0 - burned1);
    expect(await platform.balanceOf(fAddr)).to.equal(0n);
    expect(await furnace.pending()).to.equal(pend0 - spent1);

    await expect(furnace.connect(keeper).burn(0, 1)).to.be.revertedWithCustomError(furnace, "TooSoon");
    await later(601);
    await expect(furnace.connect(keeper).burn(0, 2n ** 255n)).to.be.reverted;
    expect(await furnace.totalBurned()).to.equal(burned1);
    await (await furnace.connect(keeper).burn(0, 1)).wait();
    expect(await furnace.burns()).to.equal(2n);

    await (await furnace.connect(admin).setLimits(E("0.05"), 300)).wait();
    while ((await furnace.pending()) > 0n) { await later(301); await (await furnace.connect(keeper).burn(0, 1)).wait(); }
    expect(await platform.totalSupply()).to.equal(s0 - (await furnace.totalBurned()));
    console.log("      all burned:", ethers.formatEther(await furnace.totalBurned()), "coins over", String(await furnace.burns()), "burns");
    const hasWithdraw = Furnace.interface.fragments.some((f: any) => f.type === "function" && /withdraw|sweep|rescue|transfer/i.test(f.name));
    expect(hasWithdraw).to.equal(false);
  });

  it("on the live Inkreum factory with the INU test coin, then moved to a redeployed launchpad", async () => {
    const [deployer, keeper, alice, creator] = await ethers.getSigners();
    const admin = await impersonate(LIVE.admin);
    const liveFactory = await ethers.getContractAt("PadV2Factory", LIVE.factory);
    const liveRouter = await ethers.getContractAt("PadV2Router", LIVE.router);
    const inu = await ethers.getContractAt("PadV2Token", LIVE.inu);

    const furnace = await (await ethers.getContractFactory("PadV2Furnace")).connect(deployer).deploy(WETH, LIVE.admin, keeper.address, E("0.005"), 300, LIVE.router, LIVE.inu, [WNVDAX], [NVDA_ROUTE]);
    const fAddr = await furnace.getAddress();
    expect(await furnace.coin()).to.equal(LIVE.inu);
    expect(await furnace.routeOf(WNVDAX)).to.equal(NVDA_ROUTE);
    await expect((await ethers.getContractFactory("PadV2Furnace")).deploy(WETH, LIVE.admin, keeper.address, E("0.005"), 300, LIVE.router, WNVDAX, [], [])).to.be.reverted;
    await (await liveFactory.connect(admin).setFeeRecipient(fAddr)).wait();
    expect(await liveFactory.feeRecipient()).to.equal(fAddr);

    await (await liveRouter.connect(alice).buy(LIVE.inu, "0x", 0, { value: E("0.2") })).wait();
    await (await liveFactory.connect(alice).pushPlatformFees([LIVE.inu])).wait();
    const pend = await furnace.pending();
    console.log("      live factory: furnace received", ethers.formatEther(pend), "WETH from INU trades");
    expect(pend).to.be.gt(0n);
    const s0 = await inu.totalSupply();
    await (await furnace.connect(keeper).burn(0, 1)).wait();
    expect(await inu.totalSupply()).to.equal(s0 - (await furnace.totalBurned()));
    console.log("      live factory: burned", ethers.formatEther(await furnace.totalBurned()), "INU");

    // the launchpad is redeployed: the same furnace is pointed at the new router and its platform coin
    const { factory: newFactory, router: newRouter } = await deployAll(admin);
    const coin = await launch(newFactory, creator, WETH, 1, "Inkreum");
    await expect(furnace.connect(admin).setTarget(await newRouter.getAddress(), LIVE.inu)).to.be.revertedWithCustomError(furnace, "NotPlatformCoin");
    await (await furnace.connect(admin).setTarget(await newRouter.getAddress(), await coin.getAddress())).wait();
    await (await newFactory.connect(admin).setFeeRecipient(fAddr)).wait();
    await later(30);
    await (await newRouter.connect(alice).buy(await coin.getAddress(), "0x", 0, { value: E("0.2") })).wait();
    await (await newFactory.connect(alice).pushPlatformFees([await coin.getAddress()])).wait();
    // fees still arriving from the old factory go into the same burn
    await (await liveRouter.connect(alice).buy(LIVE.inu, "0x", 0, { value: E("0.05") })).wait();
    await (await liveFactory.connect(alice).pushPlatformFees([LIVE.inu])).wait();
    await later(301);
    const c0 = await coin.totalSupply();
    const before = await furnace.totalBurned();
    await (await furnace.connect(keeper).burn(0, 1)).wait();
    const now = (await furnace.totalBurned()) - before;
    expect(await coin.totalSupply()).to.equal(c0 - now);
    console.log("      after redeploy: burned", ethers.formatEther(now), "of the new platform coin");
  });
});
