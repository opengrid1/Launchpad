import { expect } from "chai";
import { ethers, network } from "hardhat";

// Ink mainnet fork: real Uniswap V4 PoolManager, WETH, and the wrapped xStock
// pools, which all sit behind one hook and are priced in USDG and in wSPYx.
//   FORK=1 FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://rpc-gel.inkonchain.com ROBINHOOD_CHAIN_ID=57073 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/stockpad-ink.fork.test.ts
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

const HOOK_FLAGS = (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"];

async function deployAll(admin: any) {
  const c2 = await (await ethers.getContractFactory("HookDeployer")).deploy();
  await c2.waitForDeployment();
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("StockPadHook");
  const hookInit = ethers.concat([Hook.bytecode, ethers.AbiCoder.defaultAbiCoder().encode(["address", "address"], [POOL_MANAGER, admin.address])]);
  const hookHash = ethers.keccak256(hookInit);
  let hookAddr = "", salt = "";
  for (let i = 0n; i < 2_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hookHash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { hookAddr = a; salt = s; break; }
  }
  await (await c2.deploy(salt, hookInit)).wait();
  const hook = await ethers.getContractAt("StockPadHook", hookAddr);
  const tokenDeployer = await (await ethers.getContractFactory("StockPadTokenDeployer")).deploy();
  await tokenDeployer.waitForDeployment();
  const factory = await (await ethers.getContractFactory("StockPadFactory")).deploy(
    admin.address, admin.address, POOL_MANAGER, hookAddr, await tokenDeployer.getAddress(), WETH, ETH_USD_8, TAX_BPS, 0, 7500, ...LIMITS,
  );
  await factory.waitForDeployment();
  await (await tokenDeployer.setFactory(await factory.getAddress())).wait();
  await (await hook.connect(admin).setFactory(await factory.getAddress())).wait();
  const router = await (await ethers.getContractFactory("StockPadRouter")).deploy(POOL_MANAGER, await factory.getAddress(), WETH, ROUTER02);
  await router.waitForDeployment();
  await (await factory.connect(admin).setConverter(await router.getAddress())).wait();
  await (await factory.connect(admin).setQuoteAsset(WNVDAX, true, NVDA_USD_8, ethers.ZeroAddress)).wait();
  await (await factory.connect(admin).setQuoteAsset(WSPYX, true, SPY_USD_8, ethers.ZeroAddress)).wait();
  return { hook, factory, router };
}

async function launch(factory: any, creator: any, pair: string, ethIn = 0n, r = NO_ROUTE) {
  const salt = ethers.hexlify(ethers.randomBytes(32));
  const n = Number(await factory.totalTokens());
  const rc = await (await factory.connect(creator).launch({ name: "Ink Test", symbol: "INKT", metadataURI: '{"description":"fork test"}', pair }, salt, r, { value: ethIn })).wait();
  return { coin: await ethers.getContractAt("StockPadToken", await factory.allTokens(n)), gas: rc!.gasUsed };
}
async function pastSnipe() {
  await network.provider.send("evm_increaseTime", [30]);
  for (let i = 0; i < 3; i++) await network.provider.send("evm_mine", []);
}
async function sentIn(coin: any, rc: any) {
  const logs = await coin.queryFilter(coin.filters.RewardsSent(), rc.blockNumber, rc.blockNumber);
  return logs.filter((l: any) => l.transactionHash === rc.hash).map((l: any) => ({ holder: l.args.holder, amount: l.args.amount, asEth: l.args.asEth }));
}

describe("stockpad on Ink (fork)", function () {
  this.timeout(1_800_000);

  it("ETH pair: launch with a first buy, trade through the router, holders are paid native ETH", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const { coin, gas } = await launch(factory, creator, WETH, ethers.parseEther("0.05"));
    const coinAddr = await coin.getAddress();
    console.log("      launch gas", gas.toString());
    expect(await coin.paysEth()).to.equal(true);
    expect(await coin.autoSends()).to.equal(25n);
    expect(await coin.balanceOf(creator.address)).to.be.gt(0n);
    await pastSnipe();
    const c0 = await ethers.provider.getBalance(creator.address);
    const rc = await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.2") })).wait();
    const s = await sentIn(coin, rc);
    console.log("      buy gas", rc!.gasUsed.toString());
    expect(s.length).to.equal(1);
    expect(s[0].asEth).to.equal(true);
    expect((await ethers.provider.getBalance(creator.address)) - c0).to.equal(s[0].amount);
    expect(s[0].amount).to.be.closeTo(ethers.parseEther("0.003"), ethers.parseEther("0.00001"));
    const bal = await coin.balanceOf(alice.address);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    const e0 = await ethers.provider.getBalance(alice.address);
    const rs = await (await router.connect(alice).sell(coinAddr, bal, NO_ROUTE, 0)).wait();
    const back = (await ethers.provider.getBalance(alice.address)) + rs!.gasUsed * rs!.gasPrice - e0;
    expect(back).to.be.gt(ethers.parseEther("0.18"));
    expect(await coin.pendingRewards(alice.address)).to.equal(0n);
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    let pending = 0n;
    for (const w of [creator, alice, bob]) pending += await coin.pendingRewards(w.address);
    expect((await weth.balanceOf(coinAddr)) - (await coin.platformFees()) - pending).to.be.lt(10_000n);
  });

  it("stock pair (wNVDAx): the ETH first buy and ETH trades run ETH -> USDC -> USDG -> wSPYx -> wNVDAx through the xStock hook; holders are sent wNVDAx", async () => {
    const [admin, creator, trader] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const nvda = new ethers.Contract(WNVDAX, ERC20, ethers.provider);
    const { coin, gas } = await launch(factory, creator, WNVDAX, ethers.parseEther("0.2"), NVDA_ROUTE);
    const coinAddr = await coin.getAddress();
    console.log("      launch with a routed first buy, gas", gas.toString());
    expect(await coin.paysEth()).to.equal(false);
    expect(await coin.balanceOf(creator.address)).to.be.gt(0n);
    const devFee = await nvda.balanceOf(coinAddr);
    expect(devFee).to.be.gt(0n);
    await pastSnipe();

    const n0 = await nvda.balanceOf(creator.address);
    const rcBuy = await (await router.connect(trader).buy(coinAddr, NVDA_ROUTE, 0, { value: ethers.parseEther("0.1") })).wait();
    console.log("      routed buy gas", rcBuy!.gasUsed.toString());
    const got = await coin.balanceOf(trader.address);
    expect(got).to.be.gt(0n);
    const sent = await sentIn(coin, rcBuy);
    expect(sent.length).to.equal(1);
    expect(sent[0].holder).to.equal(creator.address);
    expect(sent[0].asEth).to.equal(false);
    expect((await nvda.balanceOf(creator.address)) - n0).to.equal(sent[0].amount);
    // Nothing is left in the router.
    for (const t of [WETH, USDC, USDG, WSPYX, WNVDAX]) expect(await new ethers.Contract(t, ERC20, ethers.provider).balanceOf(await router.getAddress()), t).to.equal(0n);
    expect(await ethers.provider.getBalance(await router.getAddress())).to.equal(0n);

    await (await coin.connect(trader).approve(await router.getAddress(), got)).wait();
    const e0 = await ethers.provider.getBalance(trader.address);
    const rs = await (await router.connect(trader).sell(coinAddr, got, NVDA_ROUTE, 0)).wait();
    console.log("      routed sell gas", rs!.gasUsed.toString());
    const back = (await ethers.provider.getBalance(trader.address)) + rs!.gasUsed * rs!.gasPrice - e0;
    console.log("      0.1 ETH in, back out:", ethers.formatEther(back), "ETH");
    expect(back).to.be.gt(ethers.parseEther("0.085")); // two 2% fees and two trips through four pools
    expect(back).to.be.lt(ethers.parseEther("0.1"));
    expect(await coin.pendingRewards(trader.address)).to.equal(0n);
    // A route that does not end at the pair is refused.
    await expect(router.connect(trader).buy(coinAddr, SPY_ROUTE, 0, { value: ethers.parseEther("0.01") })).to.be.revertedWithCustomError(router, "BadRoute");
  });
});
