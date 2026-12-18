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

  it("fees from an ETH coin and a stock coin flow in, are turned into ETH and burn the platform coin; caps, pace and roles hold", async () => {
    const [admin, keeper, creator, alice, bob, mallory] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const routerAddr = await router.getAddress();

    const platform = await launch(factory, creator, WETH, 1, "Inkreum");
    const stockCoin = await launch(factory, creator, WNVDAX, 3, "Nvdacoin");
    const ethCoin = await launch(factory, creator, WETH, 3, "Ethcoin");
    const Furnace = await ethers.getContractFactory("PadV2Furnace");
    const furnace = await Furnace.deploy(routerAddr, WETH, admin.address, keeper.address, E("0.005"), 600);
    const fAddr = await furnace.getAddress();
    await (await factory.connect(admin).setFeeRecipient(fAddr)).wait();
    await (await furnace.connect(admin).setCoin(await platform.getAddress())).wait();
    await expect(furnace.connect(admin).setCoin(await ethCoin.getAddress())).to.be.revertedWithCustomError(furnace, "AlreadySet");
    await later(30);

    // trading on all three coins makes platform fees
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

    // anyone pushes the platform share of every coin into the furnace
    await (await factory.connect(mallory).pushPlatformFees([await platform.getAddress(), await ethCoin.getAddress(), await stockCoin.getAddress()])).wait();
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    const nvda = new ethers.Contract(WNVDAX, ERC20, ethers.provider);
    const wIn = await weth.balanceOf(fAddr), nIn = await nvda.balanceOf(fAddr);
    console.log("      furnace received", ethers.formatEther(wIn), "WETH and", ethers.formatEther(nIn), "wNVDAx");
    expect(wIn).to.be.gt(0n);
    expect(nIn).to.be.gt(0n);

    // roles: only the keeper (or the admin) runs it
    await expect(furnace.connect(mallory).burn(0, 0)).to.be.revertedWithCustomError(furnace, "NotKeeper");
    await expect(furnace.connect(mallory).convert(WNVDAX, nIn, 0, NVDA_ROUTE)).to.be.revertedWithCustomError(furnace, "NotKeeper");
    await expect(furnace.connect(keeper).convert(WETH, 1, 0, "0x")).to.be.revertedWithCustomError(furnace, "BadPair");
    await expect(furnace.connect(admin).setKeeper(mallory.address)).to.not.be.reverted;
    await (await furnace.connect(admin).setKeeper(keeper.address)).wait();
    await expect(furnace.connect(mallory).setLimits(E("10"), 0)).to.be.revertedWithCustomError(furnace, "NotAdmin");

    // the stock becomes ETH held by the furnace
    const e0 = await ethers.provider.getBalance(fAddr);
    await (await furnace.connect(keeper).convert(WNVDAX, nIn, 0, NVDA_ROUTE)).wait();
    expect(await nvda.balanceOf(fAddr)).to.equal(0n);
    const fromStock = (await ethers.provider.getBalance(fAddr)) - e0;
    console.log("      wNVDAx turned into", ethers.formatEther(fromStock), "ETH");
    expect(fromStock).to.be.gt(0n);

    // burn: capped at maxPerBurn, coins really destroyed (total supply falls by what was bought)
    const pend0 = await furnace.pending();
    const s0 = await platform.totalSupply();
    await (await furnace.connect(keeper).burn(0, 0)).wait();
    const burned1 = await furnace.totalBurned();
    const spent1 = await furnace.totalEthSpent();
    console.log("      burn 1: spent", ethers.formatEther(spent1), "ETH, burned", ethers.formatEther(burned1), "coins");
    expect(spent1).to.equal(pend0 < E("0.005") ? pend0 : E("0.005"));
    expect(await platform.totalSupply()).to.equal(s0 - burned1);
    expect(await platform.balanceOf(fAddr)).to.equal(0n);
    expect(await furnace.pending()).to.equal(pend0 - spent1);

    // pace: one burn per 10 minutes
    await expect(furnace.connect(keeper).burn(0, 0)).to.be.revertedWithCustomError(furnace, "TooSoon");
    await later(601);
    // a minimum the pool cannot meet is refused and changes nothing
    await expect(furnace.connect(keeper).burn(0, 2n ** 255n)).to.be.reverted;
    expect(await furnace.totalBurned()).to.equal(burned1);
    await (await furnace.connect(keeper).burn(0, 0)).wait();
    expect(await furnace.burns()).to.equal(2n);
    console.log("      burn 2: total burned", ethers.formatEther(await furnace.totalBurned()), "; ETH waiting", ethers.formatEther(await furnace.pending()));

    // the admin can raise the cap; nothing can take the ETH out except a burn
    await (await furnace.connect(admin).setLimits(E("10"), 0)).wait();
    await (await furnace.connect(admin).burn(0, 0)).wait();
    expect(await furnace.pending()).to.equal(0n);
    expect(await platform.totalSupply()).to.equal(s0 - (await furnace.totalBurned()));
    const hasWithdraw = Furnace.interface.fragments.some((f: any) => f.type === "function" && /withdraw|sweep|rescue|transfer/i.test(f.name));
    expect(hasWithdraw).to.equal(false);
  });
});
