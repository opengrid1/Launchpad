import { expect } from "chai";
import { ethers, network } from "hardhat";

// Base mainnet fork: real Uniswap V4 PoolManager, WETH and SwapRouter02.
// Coins pair with ETH there (no tokenized stock has a real pool on Base yet).
//   FORK=1 FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://mainnet.base.org ROBINHOOD_CHAIN_ID=8453 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/stockpad-base.fork.test.ts
const POOL_MANAGER = "0x498581fF718922c3f8e6A244956aF099B2652b2b";
const WETH = "0x4200000000000000000000000000000000000006";
const ROUTER02 = "0x2626664c2603336E57B271c5C0b26F421741e481";
const NO_ROUTE = "0x";
const ETH_USD_8 = 1_390n * 10n ** 8n;
const TAX_BPS = 200;
const LIMITS: [number, number, bigint] = [40, 15, 2_000_000n]; // Base: 40 looked at, 15 paid, from $0.02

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
  const router = await (await ethers.getContractFactory("StockPadRouter")).deploy(POOL_MANAGER, await factory.getAddress(), WETH, ROUTER02);
  await router.waitForDeployment();
  await (await factory.connect(admin).setConverter(await router.getAddress())).wait();
  await (await tokenDeployer.setFactory(await factory.getAddress())).wait();
  await (await hook.connect(admin).setFactory(await factory.getAddress())).wait();
  return { hook, factory, router };
}

async function launch(factory: any, creator: any, ethIn = 0n) {
  const salt = ethers.hexlify(ethers.randomBytes(32));
  const n = Number(await factory.totalTokens());
  const rc = await (await factory.connect(creator).launch({ name: "Base Test", symbol: "BT", metadataURI: '{"description":"fork test"}', pair: WETH }, salt, NO_ROUTE, { value: ethIn })).wait();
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

describe("stockpad on Base (fork)", function () {
  this.timeout(1_800_000);

  it("ETH pair: launch with a first buy, trade through the router, holders are paid native ETH", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const { coin, gas } = await launch(factory, creator, ethers.parseEther("0.05"));
    const coinAddr = await coin.getAddress();
    console.log("      launch gas", gas.toString());
    expect(await coin.paysEth()).to.equal(true);
    expect(await coin.autoVisits()).to.equal(40n);
    expect(await coin.autoSends()).to.equal(15n);
    expect(await coin.balanceOf(creator.address)).to.be.gt(0n);
    await pastSnipe();
    const c0 = await ethers.provider.getBalance(creator.address);
    const rc = await (await router.connect(alice).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.2") })).wait();
    const s = await sentIn(coin, rc);
    console.log("      buy gas", rc!.gasUsed.toString());
    expect(s.length).to.equal(1);
    expect(s[0].asEth).to.equal(true);
    expect((await ethers.provider.getBalance(creator.address)) - c0).to.equal(s[0].amount);
    expect(s[0].amount).to.be.closeTo(ethers.parseEther("0.003"), ethers.parseEther("0.00001")); // 75% of 2% of 0.2 ETH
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
    expect(await weth.balanceOf(await router.getAddress())).to.equal(0n);
    expect(await coin.balanceOf(await router.getAddress())).to.equal(0n);
  });

  it("a busy coin: 30 holders, at most 15 are paid in one swap, and all of them are reached within a few trades", async () => {
    const [admin, creator, trader] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const { coin } = await launch(factory, creator, ethers.parseEther("0.5"));
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    const bag = await coin.balanceOf(creator.address);
    const holders: string[] = [];
    for (let i = 0; i < 30; i++) {
      const w = ethers.Wallet.createRandom().address;
      holders.push(w);
      await (await coin.connect(creator).transfer(w, bag / 40n)).wait();
    }
    const paid = new Set<string>();
    let worst = 0n;
    for (let i = 0; i < 4; i++) {
      const rc = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.3") })).wait();
      // The buyer is paid their own share when the coins reach them; that one is on top of the rotation's 15.
      const s = (await sentIn(coin, rc)).filter((x: any) => x.holder !== trader.address);
      expect(s.length).to.be.lte(15);
      for (const x of s) { paid.add(x.holder); expect(x.asEth).to.equal(true); }
      if (rc!.gasUsed > worst) worst = rc!.gasUsed;
    }
    console.log("      worst buy gas with 15 payouts:", worst.toString());
    for (const h of holders) { expect(paid.has(h), h).to.equal(true); expect(await ethers.provider.getBalance(h)).to.be.gt(0n); }
  });
});
