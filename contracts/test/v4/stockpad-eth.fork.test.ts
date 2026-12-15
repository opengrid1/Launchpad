import { expect } from "chai";
import { ethers, network } from "hardhat";

// Ethereum mainnet fork: real Uniswap V4 PoolManager, V3 SwapRouter02, WETH and
// the Ondo NVDAon stock with its WETH/NVDAon V3 pool (0.01% tier).
//   FORK=1 ROBINHOOD_RPC_URL=https://ethereum-rpc.publicnode.com ROBINHOOD_CHAIN_ID=1 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/stockpad-eth.fork.test.ts
const POOL_MANAGER = "0x000000000004444c5dc75cB358380D2e3dE08A90";
const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const ROUTER02 = "0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45";
const NVDA = "0x2D1F7226Bd1F780AF6B9A49DCC0aE00E8Df4bDEE";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
// NVDAon's real pool: Uniswap V4 NVDAon/USDC, fee 0.9%, tick spacing 90, no hook.
const NVDA_KEY = { currency0: NVDA, currency1: USDC, fee: 9000, tickSpacing: 90, hooks: ethers.ZeroAddress };
const EMPTY_KEY = { currency0: ethers.ZeroAddress, currency1: ethers.ZeroAddress, fee: 0, tickSpacing: 0, hooks: ethers.ZeroAddress };
const KEY_T = "tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)";
// Route for NVDAon: WETH -(V3 0.05%)-> USDC -(V4)-> NVDAon.
const NVDA_ROUTE = ethers.AbiCoder.defaultAbiCoder().encode(["bytes", `${KEY_T}[]`], [ethers.solidityPacked(["address", "uint24", "address"], [WETH, 500, USDC]), [NVDA_KEY]]);
const NO_ROUTE = "0x";
const ETH_USD_8 = 4_000n * 10n ** 8n;
const NVDA_USD_8 = 228n * 10n ** 8n;
const SUPPLY = 10n ** 27n;
const TAX_BPS = 200; // 2% of the pair side on every swap
const CREATOR_BPS = 0; // no creator share
const HOLDER_BPS = 7500; // 75% to holders, sent to their wallets; the rest is platform

// beforeSwap | afterSwap | beforeSwapReturnDelta | afterSwapReturnDelta
const HOOK_FLAGS = (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)"];

/** `limits`: holders looked at and paid per swap and the smallest reward in USD (8 decimals); the default is Ethereum's. */
async function deployAll(admin: any, limits: [number, number, bigint] = [8, 3, 10_000_000n], weth: string = WETH) {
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
  if (!hookAddr) throw new Error("no hook salt");
  await (await c2.deploy(salt, hookInit)).wait();
  const hook = await ethers.getContractAt("StockPadHook", hookAddr);

  const tokenDeployer = await (await ethers.getContractFactory("StockPadTokenDeployer")).deploy();
  await tokenDeployer.waitForDeployment();
  const factory = await (await ethers.getContractFactory("StockPadFactory")).deploy(
    admin.address, admin.address, POOL_MANAGER, hookAddr, await tokenDeployer.getAddress(), weth, ETH_USD_8, TAX_BPS, CREATOR_BPS, HOLDER_BPS, ...limits,
  );
  await factory.waitForDeployment();
  await (await tokenDeployer.setFactory(await factory.getAddress())).wait();
  await (await hook.connect(admin).setFactory(await factory.getAddress())).wait();
  const router = await (await ethers.getContractFactory("StockPadRouter")).deploy(POOL_MANAGER, await factory.getAddress(), weth, ROUTER02);
  await router.waitForDeployment();
  await (await factory.connect(admin).setConverter(await router.getAddress())).wait();
  await (await factory.connect(admin).setQuoteAsset(NVDA, true, NVDA_USD_8, ethers.ZeroAddress)).wait();
  return { hook, factory, router };
}

async function launch(factory: any, creator: any, pair: string, ethIn = 0n, route = NO_ROUTE) {
  const salt = ethers.zeroPadValue(ethers.toBeHex(BigInt(Date.now()) % 2n ** 64n), 32);
  const n = Number(await factory.totalTokens());
  await (await factory.connect(creator).launch({ name: "Test Coin", symbol: "TC", metadataURI: '{"description":"fork test"}', pair }, salt, route, { value: ethIn })).wait();
  const token = await factory.allTokens(n);
  return ethers.getContractAt("StockPadToken", token);
}

/** Skip past the anti-snipe window: 20s of decaying fee, 3 blocks of caps. */
async function pastSnipe() {
  await network.provider.send("evm_increaseTime", [30]);
  for (let i = 0; i < 3; i++) await network.provider.send("evm_mine", []);
}

/** RewardsSent events of one transaction. */
async function sentIn(coin: any, rc: any): Promise<{ holder: string; amount: bigint; asEth: boolean }[]> {
  const logs = await coin.queryFilter(coin.filters.RewardsSent(), rc.blockNumber, rc.blockNumber);
  return logs.filter((l: any) => l.transactionHash === rc.hash).map((l: any) => ({ holder: l.args.holder, amount: l.args.amount, asEth: l.args.asEth }));
}

describe("stockpad on Ethereum mainnet (fork)", function () {
  this.timeout(600_000);

  it("WETH pair: 2% fee split 75% holders / 25% platform, holders are paid native ETH on every swap without claiming", async () => {
    const [admin, creator, trader] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const coin = await launch(factory, creator, WETH, ethers.parseEther("0.1"));
    const coinAddr = await coin.getAddress();
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    expect(await coin.paysEth()).to.equal(true);
    expect(await coin.creatorBps()).to.equal(0n);
    expect(await coin.holderBps()).to.equal(7500n);
    // $0.10 at $4,000 per ETH.
    expect(await coin.minAutoSend()).to.equal(ethers.parseEther("0.000025"));

    const devCoins = await coin.balanceOf(creator.address);
    expect(devCoins).to.be.gt(SUPPLY / 100n);
    // The dev buy pays the base 2%. Nobody held when it was charged, so all of it is the platform's.
    const feeAfterDev = await weth.balanceOf(coinAddr);
    expect(feeAfterDev).to.be.closeTo(ethers.parseEther("0.002"), ethers.parseEther("0.00001"));
    expect(await coin.platformFees()).to.equal(feeAfterDev);
    expect(await coin.creatorFees()).to.equal(0n);
    expect(await coin.totalHolderRewards()).to.equal(0n);
    expect(await coin.holderCount()).to.equal(1n);

    // A buy by someone else: the creator, the only holder, is sent 75% of the fee in ETH in that same transaction.
    await pastSnipe();
    const cBefore = await ethers.provider.getBalance(creator.address);
    const rcBuy = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.05") })).wait();
    const got = await coin.balanceOf(trader.address);
    expect(got).to.be.gt(0n);
    const sent1 = await sentIn(coin, rcBuy);
    expect(sent1.length).to.equal(1);
    expect(sent1[0].holder).to.equal(creator.address);
    expect(sent1[0].asEth).to.equal(true);
    expect(sent1[0].amount).to.be.closeTo(ethers.parseEther("0.00075"), ethers.parseEther("0.000002"));
    expect((await ethers.provider.getBalance(creator.address)) - cBefore).to.equal(sent1[0].amount);
    expect(await coin.pendingRewards(creator.address)).to.equal(0n);
    expect(await coin.totalHolderRewards()).to.be.closeTo(ethers.parseEther("0.00075"), ethers.parseEther("0.000002"));
    expect(await coin.creatorFees()).to.equal(0n);
    expect(await coin.holderCount()).to.equal(2n);
    // What is left in the coin is the platform's share (and rounding dust).
    expect((await weth.balanceOf(coinAddr)) - (await coin.platformFees())).to.be.lt(1000n);
    expect(await ethers.provider.getBalance(coinAddr)).to.equal(0n);

    // A sell: both holders are paid in the seller's transaction, pro rata to what they hold.
    await (await coin.connect(trader).approve(await router.getAddress(), got)).wait();
    const c2 = await ethers.provider.getBalance(creator.address);
    const rcSell = await (await router.connect(trader).sell(coinAddr, got / 2n, NO_ROUTE, 0)).wait();
    const sent2 = await sentIn(coin, rcSell);
    expect(sent2.map((x) => x.holder).sort()).to.deep.equal([creator.address, trader.address].sort());
    const toCreator = sent2.find((x) => x.holder === creator.address)!.amount;
    const toTrader = sent2.find((x) => x.holder === trader.address)!.amount;
    expect((await ethers.provider.getBalance(creator.address)) - c2).to.equal(toCreator);
    // Shares follow balances at the time of the swap: the creator's bag and the trader's remaining half.
    const traderLeft = await coin.balanceOf(trader.address);
    expect(toCreator * traderLeft).to.be.closeTo(toTrader * devCoins, (toCreator * traderLeft) / 1_000_000n);
    expect(await coin.pendingRewards(trader.address)).to.equal(0n);
    expect(await coin.pendingRewards(creator.address)).to.equal(0n);
    expect((await weth.balanceOf(coinAddr)) - (await coin.platformFees())).to.be.lt(1000n);

    // Nothing is left to claim; a claim is a harmless no-op.
    await (await coin.connect(trader).claimRewards()).wait();
    await (await coin.connect(admin).claimFor(creator.address)).wait();
    expect(await weth.balanceOf(trader.address)).to.equal(0n);
    await expect(coin.connect(trader).claimCreatorFees(false, 0, NO_ROUTE)).to.be.revertedWithCustomError(coin, "OnlyCreator");

    // Fee totals: 75% holders, 25% platform after the first (holderless) fee, nothing to the creator.
    const th = await coin.totalHolderRewards(), tp = await coin.totalPlatformFees();
    expect(await coin.totalCreatorFees()).to.equal(0n);
    expect(th * 25n).to.be.closeTo((tp - feeAfterDev) * 75n, 1000n);

    // Platform: anyone pushes it to the fee recipient, per coin or in bulk through the factory.
    const pf = await coin.platformFees();
    expect(pf).to.be.gt(0n);
    await expect(factory.connect(trader).pushPlatformFees([trader.address])).to.be.revertedWithCustomError(factory, "InvalidParams");
    await (await factory.connect(trader).pushPlatformFees([coinAddr])).wait();
    expect(await weth.balanceOf(admin.address)).to.equal(pf);
    expect(await coin.platformFees()).to.equal(0n);
  });

  it("rotation: at most three holders are paid per swap, small amounts wait, everyone is reached; a holder's own move pays them; leaving pays the rest", async () => {
    const signers = await ethers.getSigners();
    const [admin, creator, whale] = signers;
    const small = signers.slice(3, 13); // ten small holders
    const { factory, router } = await deployAll(admin);
    const coin = await launch(factory, creator, WETH);
    const coinAddr = await coin.getAddress();
    const routerAddr = await router.getAddress();
    await pastSnipe();
    for (const s of small) await (await router.connect(s).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.01") })).wait();
    expect(await coin.holderCount()).to.equal(10n);
    const min = await coin.minAutoSend();

    // Swaps by the whale: never more than three payments per swap, each at or above the minimum.
    const paid = new Map<string, bigint>();
    let worstGas = 0n;
    for (let i = 0; i < 12; i++) {
      const rc = await (await router.connect(whale).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.02") })).wait();
      if (rc!.gasUsed > worstGas) worstGas = rc!.gasUsed;
      const all = await sentIn(coin, rc);
      // The buyer's own reward goes out with their coins; the rotation adds at most three more.
      const sent = all.filter((x) => x.holder !== whale.address);
      expect(sent.length).to.be.lte(3);
      expect(all.length - sent.length).to.be.lte(1);
      for (const x of sent) {
        expect(x.amount).to.be.gte(min);
        expect(x.asEth).to.equal(true);
        paid.set(x.holder, (paid.get(x.holder) ?? 0n) + x.amount);
      }
    }
    console.log("      worst gas of a buy with the rotation paying:", worstGas.toString());
    // The rotation went round: every small holder has been paid at least once.
    for (const s of small) expect(paid.get(s.address) ?? 0n, s.address).to.be.gt(0n);
    // Whatever is still pending for anyone is below the minimum or simply not yet reached.
    const coinWeth = new ethers.Contract(WETH, ERC20, ethers.provider);
    let pendingAll = 0n;
    for (const s of [...small, whale]) pendingAll += await coin.pendingRewards(s.address);
    expect((await coinWeth.balanceOf(coinAddr)) - (await coin.platformFees()) - pendingAll).to.be.lt(10_000n);

    // A holder's own move pays them: a plain transfer sends the sender's pending reward first.
    const a = small[0], b = small[1];
    await (await router.connect(whale).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.3") })).wait();
    await (await router.connect(whale).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.3") })).wait();
    let pa = 0n, who = a;
    for (const s of small) { const p = await coin.pendingRewards(s.address); if (p >= min) { pa = p; who = s; break; } }
    expect(pa).to.be.gte(min);
    const e0 = await ethers.provider.getBalance(who.address);
    const rcT = await (await coin.connect(who).transfer(b.address === who.address ? a.address : b.address, 1n)).wait();
    expect((await ethers.provider.getBalance(who.address)) + rcT!.gasUsed * rcT!.gasPrice - e0).to.equal(pa);
    expect(await coin.pendingRewards(who.address)).to.equal(0n);

    // Dust wallets stay out of the rotation (they are still paid on their own moves).
    const dust = signers[14];
    const minBal = await coin.minRotationBalance();
    expect(minBal).to.equal(SUPPLY / 100_000n);
    const n0 = await coin.holderCount();
    await (await coin.connect(whale).transfer(dust.address, minBal - 1n)).wait();
    expect(await coin.holderCount()).to.equal(n0);
    await (await coin.connect(whale).transfer(dust.address, 1n)).wait();
    expect(await coin.holderCount()).to.equal(n0 + 1n);
    await (await coin.connect(dust).transfer(whale.address, 1n)).wait();
    expect(await coin.holderCount()).to.equal(n0);

    // Leaving: selling the whole bag pays whatever is pending, even below the minimum, and drops the wallet from the rotation.
    const leaver = small[9];
    const count0 = await coin.holderCount();
    const bal = await coin.balanceOf(leaver.address);
    await (await coin.connect(leaver).approve(routerAddr, bal)).wait();
    await (await router.connect(leaver).sell(coinAddr, bal, NO_ROUTE, 0)).wait();
    expect(await coin.balanceOf(leaver.address)).to.equal(0n);
    expect(await coin.pendingRewards(leaver.address)).to.equal(0n);
    expect(await coin.holderCount()).to.equal(count0 - 1n);
  });

  it("cheap-gas settings: a factory can have 25 holders paid per swap from $0.01; small coins pay everyone on every trade", async () => {
    const signers = await ethers.getSigners();
    const [admin, creator, whale, trader] = signers;
    const { factory, router } = await deployAll(admin, [50, 25, 1_000_000n]);
    expect(await factory.payoutLimits()).to.deep.equal([50n, 25n, 1_000_000n]);
    const coin = await launch(factory, creator, WETH);
    const coinAddr = await coin.getAddress();
    expect(await coin.autoVisits()).to.equal(50n);
    expect(await coin.autoSends()).to.equal(25n);
    // $0.01 at $4,000 per ETH: a tenth of the default.
    expect(await coin.minAutoSend()).to.equal(ethers.parseEther("0.0000025"));
    await pastSnipe();
    // Forty holders, each with 0.5% of what the whale bought.
    await (await router.connect(whale).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("1") })).wait();
    const bag = (await coin.balanceOf(whale.address)) / 200n;
    const holders = Array.from({ length: 40 }, () => ethers.Wallet.createRandom().address);
    for (const h of holders) await (await coin.connect(whale).transfer(h, bag)).wait();
    expect(await coin.holderCount()).to.equal(41n);

    // One trade: 25 of them are paid ETH in it, each at least the minimum; the rest on the next.
    const rc1 = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.5") })).wait();
    const s1 = (await sentIn(coin, rc1)).filter((x) => x.holder !== trader.address);
    expect(s1.length).to.equal(25);
    for (const x of s1) { expect(x.asEth).to.equal(true); expect(x.amount).to.be.gte(await coin.minAutoSend()); }
    console.log("      gas of a buy that pays 25 holders:", rc1!.gasUsed.toString());
    const rc2 = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.5") })).wait();
    const s2 = (await sentIn(coin, rc2)).filter((x) => x.holder !== trader.address);
    const paid = new Set([...s1, ...s2].map((x) => x.holder));
    for (const h of holders) expect(paid.has(h), h).to.equal(true);
    expect(await ethers.provider.getBalance(holders[0])).to.be.gt(0n);
    // The books still balance after fifty payments.
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    let pending = 0n;
    for (const h of [...holders, whale.address, trader.address]) pending += await coin.pendingRewards(h);
    expect((await weth.balanceOf(coinAddr)) - (await coin.platformFees()) - pending).to.be.lt(100_000n);

    // A factory that names no limits leaves the coin on its defaults.
    const { factory: f0 } = await deployAll(admin, [0, 0, 0n]);
    const c0 = await launch(f0, creator, WETH);
    expect(await c0.autoVisits()).to.equal(8n);
    expect(await c0.autoSends()).to.equal(3n);
    expect(await c0.minAutoSend()).to.equal(ethers.parseEther("0.000025"));
  });

  it("contract holders are paid in wrapped ETH, plain wallets in ETH, and neither blocks a swap", async () => {
    const [admin, creator, trader] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const coin = await launch(factory, creator, WETH, ethers.parseEther("0.05"));
    const coinAddr = await coin.getAddress();
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    await pastSnipe();
    const refuser = await (await ethers.getContractFactory("RefusesEth")).deploy();
    const burner = await (await ethers.getContractFactory("BurnsGas")).deploy();
    const devCoins = await coin.balanceOf(creator.address);
    await (await coin.connect(creator).transfer(await refuser.getAddress(), devCoins / 3n)).wait();
    await (await coin.connect(creator).transfer(await burner.getAddress(), devCoins / 3n)).wait();
    expect(await coin.holderCount()).to.equal(3n);

    const rc = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.05") })).wait();
    const sent = await sentIn(coin, rc);
    expect(sent.length).to.equal(3);
    const by = new Map(sent.map((x) => [x.holder, x]));
    expect(by.get(creator.address)!.asEth).to.equal(true);
    expect(by.get(await refuser.getAddress())!.asEth).to.equal(false);
    expect(by.get(await burner.getAddress())!.asEth).to.equal(false);
    expect(await weth.balanceOf(await refuser.getAddress())).to.equal(by.get(await refuser.getAddress())!.amount);
    expect(await weth.balanceOf(await burner.getAddress())).to.equal(by.get(await burner.getAddress())!.amount);
    expect(await ethers.provider.getBalance(await burner.getAddress())).to.equal(0n);
    // No ETH is stranded in the coin, and the books still balance.
    expect(await ethers.provider.getBalance(coinAddr)).to.equal(0n);
    expect((await weth.balanceOf(coinAddr)) - (await coin.platformFees())).to.be.lt(1000n);
    // Only wrapped ETH may send ETH to the coin.
    await expect(trader.sendTransaction({ to: coinAddr, value: 1n })).to.be.reverted;
  });

  it("a misbehaving wrapped-ETH token cannot block a transfer or a swap: the payout falls back or waits", async () => {
    const [admin, creator, trader, friend] = await ethers.getSigners();
    const flaky = await (await ethers.getContractFactory("FlakyWeth")).deploy();
    await flaky.waitForDeployment();
    const flakyAddr = await flaky.getAddress();
    const { factory, router } = await deployAll(admin, [8, 3, 10_000_000n], flakyAddr);
    const coin = await launch(factory, creator, flakyAddr, ethers.parseEther("0.05"));
    const coinAddr = await coin.getAddress();
    expect(await coin.paysEth()).to.equal(true);
    await pastSnipe();

    // Working normally: the holder is paid in ETH.
    let rc = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.05") })).wait();
    let sent = await sentIn(coin, rc);
    expect(sent.find((x) => x.holder === creator.address)!.asEth).to.equal(true);

    // Unwrapping breaks: swaps still go through and the holder gets the wrapped token instead.
    await (await flaky.setWithdrawBroken(true)).wait();
    const w0 = await flaky.balanceOf(creator.address);
    rc = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.05") })).wait();
    sent = await sentIn(coin, rc);
    const toCreator = sent.find((x) => x.holder === creator.address)!;
    expect(toCreator.asEth).to.equal(false);
    expect((await flaky.balanceOf(creator.address)) - w0).to.equal(toCreator.amount);

    // The wallet that empties itself while unwrapping is broken: the transfer is not blocked.
    rc = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.0001") })).wait(); // leaves the creator a small amount owed
    const bag = await coin.balanceOf(creator.address);
    await (await coin.connect(creator).transfer(friend.address, bag)).wait();
    expect(await coin.balanceOf(creator.address)).to.equal(0n);
    expect(await coin.balanceOf(friend.address)).to.equal(bag);

    // The coin cannot even read its balance: payouts are skipped, transfers and swaps are not.
    await (await flaky.setBalanceBrokenFor(coinAddr)).wait();
    rc = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.05") })).wait();
    expect((await sentIn(coin, rc)).length).to.equal(0);
    expect(await coin.pendingRewards(friend.address)).to.be.gt(0n);
    await (await coin.connect(friend).transfer(creator.address, bag)).wait();
    expect(await coin.balanceOf(friend.address)).to.equal(0n);
    const all = await coin.balanceOf(trader.address);
    await (await coin.connect(trader).approve(await router.getAddress(), all)).wait();
    // Sold for the wrapped token itself: the router cannot unwrap either while that is broken.
    await (await router.connect(trader).sellForPair(coinAddr, all / 2n, 0)).wait();
    expect(await coin.balanceOf(trader.address)).to.equal(all - all / 2n);

    // Back to normal: what waited is paid, in ETH again.
    await (await flaky.setBalanceBrokenFor(ethers.ZeroAddress)).wait();
    await (await flaky.setWithdrawBroken(false)).wait();
    const owed = await coin.pendingRewards(friend.address);
    expect(owed).to.be.gt(0n);
    const f0 = await ethers.provider.getBalance(friend.address);
    rc = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.05") })).wait();
    sent = await sentIn(coin, rc);
    const toFriend = sent.find((x) => x.holder === friend.address)!;
    expect(toFriend.asEth).to.equal(true);
    expect((await ethers.provider.getBalance(friend.address)) - f0).to.equal(toFriend.amount);
  });

  it("a holder contract cannot break trading: its code never runs when rewards are paid inside a swap", async () => {
    const [admin, creator, trader] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const coin = await launch(factory, creator, WETH, ethers.parseEther("0.05"));
    const coinAddr = await coin.getAddress();
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    await pastSnipe();
    // A holder that would leave a 1 wei debt in the PoolManager if it were ever handed ETH mid-swap.
    const griefer = await (await ethers.getContractFactory("SettlesOnReceive")).deploy(POOL_MANAGER, { value: ethers.parseEther("0.01") });
    const grieferAddr = await griefer.getAddress();
    await (await coin.connect(creator).transfer(grieferAddr, (await coin.balanceOf(creator.address)) / 2n)).wait();
    expect(await coin.holderCount()).to.equal(2n);

    // Buys and sells keep working, and the contract holder is paid in wrapped ETH (no call into it).
    for (let i = 0; i < 3; i++) {
      const rc = await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.05") })).wait();
      const mine = (await sentIn(coin, rc)).find((x) => x.holder === grieferAddr);
      expect(mine, "griefer paid on buy " + i).to.not.equal(undefined);
      expect(mine!.asEth).to.equal(false);
    }
    expect(await weth.balanceOf(grieferAddr)).to.be.gt(0n);
    expect(await ethers.provider.getBalance(grieferAddr)).to.equal(ethers.parseEther("0.01"));
    const got = await coin.balanceOf(trader.address);
    await (await coin.connect(trader).approve(await router.getAddress(), got)).wait();
    await (await router.connect(trader).sell(coinAddr, got, NO_ROUTE, 0)).wait();
    // The griefer's own moves pay it wrapped ETH too.
    const w0 = await weth.balanceOf(grieferAddr);
    await (await router.connect(trader).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.2") })).wait();
    expect(await weth.balanceOf(grieferAddr)).to.be.gt(w0);
    expect(await ethers.provider.getBalance(coinAddr)).to.equal(0n);
  });

  it("NVDAon pair: ETH first buy routes through V3 into the stock, router trades in ETH, holders are sent NVDAon on every swap", async () => {
    const [admin, creator, trader] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const coin = await launch(factory, creator, NVDA, ethers.parseEther("0.2"), NVDA_ROUTE);
    const coinAddr = await coin.getAddress();
    const nvda = new ethers.Contract(NVDA, ERC20, ethers.provider);

    const l = await factory.listings(coinAddr);
    expect(l.pair).to.equal(NVDA);
    expect(await coin.paysEth()).to.equal(false);
    expect(await coin.balanceOf(creator.address)).to.be.gt(SUPPLY / 100n);
    const devFee = await nvda.balanceOf(coinAddr);
    expect(devFee).to.be.gt(0n);
    expect(await coin.platformFees()).to.equal(devFee);

    await pastSnipe();
    const n0 = await nvda.balanceOf(creator.address);
    const rcBuy = await (await router.connect(trader).buy(coinAddr, NVDA_ROUTE, 0, { value: ethers.parseEther("0.05") })).wait();
    const got = await coin.balanceOf(trader.address);
    expect(got).to.be.gt(0n);
    // The creator, the only holder during that swap, received the holder share in NVDAon.
    const sent = await sentIn(coin, rcBuy);
    expect(sent.length).to.equal(1);
    expect(sent[0].holder).to.equal(creator.address);
    expect(sent[0].asEth).to.equal(false);
    expect((await nvda.balanceOf(creator.address)) - n0).to.equal(sent[0].amount);
    // Nothing sticks to the router.
    expect(await nvda.balanceOf(await router.getAddress())).to.equal(0n);
    expect(await ethers.provider.getBalance(await router.getAddress())).to.equal(0n);

    await (await coin.connect(trader).approve(await router.getAddress(), got)).wait();
    const ethBefore = await ethers.provider.getBalance(trader.address);
    const t0 = await nvda.balanceOf(trader.address);
    const rc = await (await router.connect(trader).sell(coinAddr, got * 9n / 10n, NVDA_ROUTE, 0)).wait();
    const ethAfter = await ethers.provider.getBalance(trader.address);
    const back = ethAfter + rc!.gasUsed * rc!.gasPrice - ethBefore;
    expect(back).to.be.gt(ethers.parseEther("0.018"));
    expect(back).to.be.lt(ethers.parseEther("0.047"));
    // The seller still holds a tenth of the bag: their slice of this one fee is under the
    // $0.10 minimum, so it waits (the creator's larger slice went out with the swap).
    const sent2 = await sentIn(coin, rc);
    expect(sent2.map((x) => x.holder)).to.deep.equal([creator.address]);
    const pending = await coin.pendingRewards(trader.address);
    expect(pending).to.be.gt(0n);
    expect(pending).to.be.lt(await coin.minAutoSend());
    expect(await nvda.balanceOf(trader.address)).to.equal(t0);
    expect(await coin.creatorFees()).to.equal(0n);
    expect((await nvda.balanceOf(coinAddr)) - (await coin.platformFees()) - pending).to.be.lt(1000n);
    // A small amount can still be claimed by hand, as ETH through the router.
    const tBefore = await ethers.provider.getBalance(trader.address);
    const rc2 = await (await coin.connect(trader).claimRewardsAsEth(0, NVDA_ROUTE)).wait();
    expect((await ethers.provider.getBalance(trader.address)) + rc2!.gasUsed * rc2!.gasPrice - tBefore).to.be.gt(0n);
    expect(await coin.pendingRewards(trader.address)).to.equal(0n);
  });

  it("stock with no V4 pool yet (ULon): the fee is held as a V4 claim, delivered on the next swap or when someone claims", async () => {
    const [admin, creator, trader, second] = await ethers.getSigners();
    const { hook, factory, router } = await deployAll(admin);
    const UL = "0x1598f7d25d0b0e1261eAB9BD2AD7924291EB26bB";
    await (await factory.connect(admin).setQuoteAsset(UL, true, 64n * 10n ** 8n, ethers.ZeroAddress)).wait();
    const coin = await launch(factory, creator, UL);
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    // Hand the traders ULon by writing the balance slot (mapping at slot 0x33).
    for (const who of [trader, second]) {
      const key = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "bytes32"], [who.address, ethers.zeroPadValue("0x33", 32)]));
      await network.provider.send("hardhat_setStorageAt", [UL, key, ethers.zeroPadValue(ethers.toBeHex(ethers.parseEther("100")), 32)]);
    }
    const ul = new ethers.Contract(UL, ERC20, trader);
    expect(await ul.balanceOf(trader.address)).to.equal(ethers.parseEther("100"));
    expect(await ul.balanceOf(POOL_MANAGER)).to.equal(0n);

    // First buy: the PoolManager holds no ULon during afterSwap, so the fee is kept as a claim.
    // Nobody held when it was charged: it is all the platform's.
    await (await ul.approve(await router.getAddress(), ethers.MaxUint256)).wait();
    await (await router.connect(trader).buyWithPair(coinAddr, ethers.parseEther("2"), 0)).wait();
    const held = await hook.owed(coinAddr);
    expect(held).to.equal(ethers.parseEther("2") * BigInt(TAX_BPS) / 10_000n);
    expect(await ul.balanceOf(coinAddr)).to.equal(0n);
    expect(await coin.platformFees()).to.equal(held);
    expect(await coin.creatorFees()).to.equal(0n);

    // Pushing the platform share pulls the held fee in through the hook first.
    const r0 = await ul.balanceOf(await factory.feeRecipient());
    await (await coin.connect(second).claimPlatformFees()).wait();
    expect((await ul.balanceOf(await factory.feeRecipient())) - r0).to.equal(held);
    expect(await hook.owed(coinAddr)).to.equal(0n);

    // Second trade, by another wallet: the PoolManager now holds ULon, the fee lands in the coin at once
    // and the first trader is sent the holder share in ULon in that transaction.
    const t0 = await ul.balanceOf(trader.address);
    await (await (ul.connect(second) as any).approve(await router.getAddress(), ethers.MaxUint256)).wait();
    const rc = await (await router.connect(second).buyWithPair(coinAddr, ethers.parseEther("2"), 0)).wait();
    expect(await hook.owed(coinAddr)).to.equal(0n);
    const sent = await sentIn(coin, rc);
    expect(sent.length).to.equal(1);
    expect(sent[0].holder).to.equal(trader.address);
    expect(sent[0].amount).to.be.closeTo(ethers.parseEther("2") * BigInt(TAX_BPS) / 10_000n * 7500n / 10_000n, 1000n);
    expect((await ul.balanceOf(trader.address)) - t0).to.equal(sent[0].amount);
    expect(await coin.pendingRewards(trader.address)).to.equal(0n);
  });

  it("a pair asset that blocks a wallet: the swap still goes through, the amount stays claimable, the wallet rejoins once it can claim", async () => {
    const [admin, creator, trader, blockedOne] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const stock = await (await ethers.getContractFactory("BlockableStock")).deploy();
    const stockAddr = await stock.getAddress();
    await (await factory.connect(admin).setQuoteAsset(stockAddr, true, 100n * 10n ** 8n, ethers.ZeroAddress)).wait();
    const coin = await launch(factory, creator, stockAddr);
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    for (const who of [trader, blockedOne]) {
      await (await stock.transfer(who.address, ethers.parseEther("1000"))).wait();
      await (await (stock.connect(who) as any).approve(await router.getAddress(), ethers.MaxUint256)).wait();
    }
    await (await router.connect(blockedOne).buyWithPair(coinAddr, ethers.parseEther("5"), 0)).wait();
    await (await router.connect(trader).buyWithPair(coinAddr, ethers.parseEther("5"), 0)).wait();
    expect(await coin.holderCount()).to.equal(2n);

    // The issuer blocks one holder. Swaps keep working; that holder's reward stays in the coin.
    await (await stock.setBlocked(blockedOne.address, true)).wait();
    const rc = await (await router.connect(trader).buyWithPair(coinAddr, ethers.parseEther("5"), 0)).wait();
    const sent = await sentIn(coin, rc);
    expect(sent.find((x) => x.holder === blockedOne.address)).to.equal(undefined);
    const owed = await coin.claimable(blockedOne.address);
    expect(owed).to.be.gt(0n);
    // Left out of the rotation after the failed payment: later swaps do not try again.
    expect(await coin.holderCount()).to.equal(1n);
    await (await router.connect(trader).buyWithPair(coinAddr, ethers.parseEther("5"), 0)).wait();
    expect(await coin.holderCount()).to.equal(1n);
    const owed2 = await coin.pendingRewards(blockedOne.address);
    expect(owed2).to.be.gt(owed); // still earning

    // Unblocked: one claim by hand pays everything and puts the wallet back in the rotation.
    await (await stock.setBlocked(blockedOne.address, false)).wait();
    const b0 = await stock.balanceOf(blockedOne.address);
    await (await coin.connect(blockedOne).claimRewards()).wait();
    expect((await stock.balanceOf(blockedOne.address)) - b0).to.equal(owed2);
    expect(await coin.holderCount()).to.equal(2n);
    const rc2 = await (await router.connect(trader).buyWithPair(coinAddr, ethers.parseEther("5"), 0)).wait();
    expect((await sentIn(coin, rc2)).find((x) => x.holder === blockedOne.address)).to.not.equal(undefined);
  });

  it("anti-snipe: 99% fee decaying over 20s goes to the platform; the coin itself never refuses a buy, however early or large", async () => {
    const [admin, creator, sniper, other] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    await network.provider.send("evm_setAutomine", [false]);
    const tx1 = await factory.connect(creator).launch({ name: "Snipe", symbol: "SN", metadataURI: "", pair: WETH }, ethers.zeroPadValue("0x01", 32), NO_ROUTE);
    await network.provider.send("evm_mine", []);
    await tx1.wait();
    const coinAddr = await factory.allTokens(0);
    const coin = await ethers.getContractAt("StockPadToken", coinAddr);
    await network.provider.send("evm_setAutomine", [true]);

    // Next block, a second later: fee is ~99% and all of it is the platform's (nobody holds yet).
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    await (await router.connect(sniper).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.01") })).wait();
    const fee = await weth.balanceOf(coinAddr);
    expect(fee).to.be.gt(ethers.parseEther("0.008")); // ~89% of the 0.01 ETH two seconds in
    expect(await coin.platformFees()).to.equal(fee);
    expect(await coin.creatorFees()).to.equal(0n);

    // Still seconds after launch: a large buy is not refused (no per-wallet cap), it just pays the high fee.
    await (await router.connect(sniper).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("5") })).wait();
    expect(await coin.balanceOf(sniper.address)).to.be.gt((SUPPLY * 3n) / 100n);

    // After the window the fee is back to the base 2%: 75% of it is sent to the one holder, 25% stays for the platform.
    await pastSnipe();
    const id = (await factory.listings(coinAddr)).poolId;
    const [total, base] = await hook.feeBpsNow(id, sniper.address);
    expect(total).to.equal(TAX_BPS);
    expect(base).to.equal(TAX_BPS);
    const p0 = await coin.totalPlatformFees(), h0 = await coin.totalHolderRewards();
    const s0 = await ethers.provider.getBalance(sniper.address);
    await (await router.connect(other).buy(coinAddr, NO_ROUTE, 0, { value: ethers.parseEther("0.01") })).wait();
    const dp = (await coin.totalPlatformFees()) - p0, dh = (await coin.totalHolderRewards()) - h0;
    expect(dp + dh).to.be.closeTo(ethers.parseEther("0.0002"), ethers.parseEther("0.000001"));
    expect(dh).to.be.closeTo(ethers.parseEther("0.00015"), ethers.parseEther("0.000001"));
    expect((await ethers.provider.getBalance(sniper.address)) - s0).to.be.closeTo(dh, 1000n);
  });

  it("the fee is the same share of a trade however the swap is worded: an exact-output buy cannot halve the launch fee", async () => {
    const [admin, creator, sniper, later] = await ethers.getSigners();
    const { factory } = await deployAll(admin);
    const tr = await (await ethers.getContractFactory("TestRouter")).deploy(POOL_MANAGER);
    const trAddr = await tr.getAddress();
    const weth = new ethers.Contract(WETH, [...ERC20, "function deposit() payable"], ethers.provider);
    for (const w of [sniper, later]) {
      await (await (weth.connect(w) as any).deposit({ value: ethers.parseEther("20") })).wait();
      await (await (weth.connect(w) as any).approve(trAddr, ethers.MaxUint256)).wait();
    }
    const coin = await launch(factory, creator, WETH);
    const coinAddr = await coin.getAddress();
    const pk = await factory.poolKeyOf(coinAddr);
    const key = { currency0: pk.currency0, currency1: pk.currency1, fee: pk.fee, tickSpacing: pk.tickSpacing, hooks: pk.hooks };
    const buyDir = pk.currency0.toLowerCase() === WETH.toLowerCase(); // WETH in
    const fees = async () => (await coin.totalPlatformFees()) + (await coin.totalHolderRewards()) + (await coin.totalCreatorFees());

    // Two seconds after launch the fee is 99% less 2/20 of the way down to 2%: 89.3%.
    await network.provider.send("evm_setNextBlockTimestamp", [Number(await coin.launchTime()) + 2]);
    let w0 = await weth.balanceOf(sniper.address), f0 = await fees();
    await (await tr.connect(sniper).swapExactOut(key, buyDir, SUPPLY / 100n, sniper.address)).wait();
    let paid = w0 - (await weth.balanceOf(sniper.address)), fee = (await fees()) - f0;
    expect(await coin.balanceOf(sniper.address)).to.equal(SUPPLY / 100n);
    expect((fee * 10_000n) / paid).to.be.closeTo(8930n, 1n);

    // The same wording at the base rate: 2% of what the buyer pays.
    await pastSnipe();
    w0 = await weth.balanceOf(later.address); f0 = await fees();
    await (await tr.connect(later).swapExactOut(key, buyDir, SUPPLY / 1000n, later.address)).wait();
    paid = w0 - (await weth.balanceOf(later.address)); fee = (await fees()) - f0;
    expect((fee * 10_000n) / paid).to.be.closeTo(200n, 1n);

    // An exact-output sell: the seller receives exactly what they asked for, and the fee is 2% of what the pool paid out.
    await (await coin.connect(later).approve(trAddr, ethers.MaxUint256)).wait();
    const want = ethers.parseEther("0.0001");
    w0 = await weth.balanceOf(later.address); f0 = await fees();
    await (await tr.connect(later).swapExactOut(key, !buyDir, want, later.address)).wait();
    fee = (await fees()) - f0;
    // `later` is also a holder and is paid their share of this fee in ETH, not WETH, so the WETH received is exactly the ask.
    expect((await weth.balanceOf(later.address)) - w0).to.equal(want);
    expect((fee * 10_000n) / (want + fee)).to.be.closeTo(200n, 1n);

    // Exact-input wording at the base rate, for comparison: also 2% of what is paid.
    w0 = await weth.balanceOf(later.address); f0 = await fees();
    await (await tr.connect(later).swapExactIn(key, buyDir, ethers.parseEther("0.01"), later.address)).wait();
    fee = (await fees()) - f0;
    expect(fee).to.be.closeTo(ethers.parseEther("0.0002"), 10n);
  });

  it("a trade the pool cannot fill completely is refused, so nothing is left behind in the router", async () => {
    const [admin, creator] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const coin = await launch(factory, creator, WETH, ethers.parseEther("0.1"));
    const coinAddr = await coin.getAddress();
    const routerAddr = await router.getAddress();
    await pastSnipe();

    // Half the launch liquidity is pulled: the pool can now take back only part of the creator's bag.
    await (await factory.connect(admin).collect(coinAddr, 5000, admin.address)).wait();
    const bag = await coin.balanceOf(creator.address);
    await (await coin.connect(creator).approve(routerAddr, bag)).wait();
    await expect(router.connect(creator).sell(coinAddr, bag, NO_ROUTE, 0)).to.be.revertedWithCustomError(router, "PartialFill");
    expect(await coin.balanceOf(creator.address)).to.equal(bag);

    // A size the pool can take goes through in full and the router keeps nothing.
    await (await router.connect(creator).sell(coinAddr, bag / 4n, NO_ROUTE, 0)).wait();
    expect(await coin.balanceOf(creator.address)).to.equal(bag - bag / 4n);
    expect(await coin.balanceOf(routerAddr)).to.equal(0n);
    const weth = new ethers.Contract(WETH, ERC20, ethers.provider);
    expect(await weth.balanceOf(routerAddr)).to.equal(0n);
  });

  it("admin: pause, pair curation with a Chainlink feed, admin-only liquidity recovery, ownership renounce keeps the admin", async () => {
    const [admin, creator, stranger] = await ethers.getSigners();
    const { factory, hook } = await deployAll(admin);

    await expect(factory.connect(stranger).pause()).to.be.revertedWithCustomError(factory, "NotAdmin");
    await (await factory.connect(admin).pause()).wait();
    await expect(factory.connect(creator).launch({ name: "P", symbol: "P", metadataURI: "", pair: WETH }, ethers.ZeroHash, NO_ROUTE)).to.be.revertedWithCustomError(factory, "LaunchesPaused");
    await (await factory.connect(admin).resume()).wait();

    // Unapproved pair is refused; a feed overrides the static price; stale feed falls back.
    await expect(factory.connect(creator).launch({ name: "X", symbol: "X", metadataURI: "", pair: creator.address }, ethers.ZeroHash, NO_ROUTE)).to.be.revertedWithCustomError(factory, "QuoteNotApproved");
    const feed = await (await ethers.getContractFactory("MockAggregator")).deploy(250n * 10n ** 8n, 8);
    await (await factory.connect(admin).setQuoteAsset(NVDA, true, NVDA_USD_8, await feed.getAddress())).wait();
    expect(await factory.pairUsdPrice(NVDA)).to.equal(250n * 10n ** 8n);
    const now = (await ethers.provider.getBlock("latest"))!.timestamp;
    await (await feed.setUpdatedAt(now - 8 * 24 * 3600)).wait(); // stale: back to the admin price
    expect(await factory.pairUsdPrice(NVDA)).to.equal(NVDA_USD_8);
    await expect(factory.connect(stranger).setQuoteAsset(NVDA, false, 0, ethers.ZeroAddress)).to.be.revertedWithCustomError(factory, "NotAdmin");
    await (await factory.connect(admin).setQuoteAsset(NVDA, false, 0, ethers.ZeroAddress)).wait();
    await expect(factory.connect(creator).launch({ name: "X", symbol: "X", metadataURI: "", pair: NVDA }, ethers.ZeroHash, NO_ROUTE)).to.be.revertedWithCustomError(factory, "QuoteNotApproved");
    expect(await factory.quoteCount()).to.equal(2n);

    // No collect / withdraw on the factory ABI; renounce keeps admin powers.
    // Liquidity recovery is admin-only: pull half of a launch position to any wallet.
    const lc = await launch(factory, creator, WETH);
    const lcAddr = await lc.getAddress();
    const before = await factory.positions(lcAddr);
    await expect(factory.connect(stranger).collect(lcAddr, 5000, stranger.address)).to.be.revertedWithCustomError(factory, "NotAdmin");
    await expect(factory.connect(admin).collect(lcAddr, 0, stranger.address)).to.be.revertedWithCustomError(factory, "InvalidParams");
    await (await factory.connect(admin).collect(lcAddr, 5000, stranger.address)).wait();
    const after = await factory.positions(lcAddr);
    expect(after.liquidity).to.equal(before.liquidity - before.liquidity / 2n);
    expect(await lc.balanceOf(stranger.address)).to.be.gt(0n);
    await (await factory.connect(admin).renounceOwnership()).wait();
    expect(await factory.owner()).to.equal(ethers.ZeroAddress);
    await (await factory.connect(admin).setFeeRecipient(stranger.address)).wait();
    expect(await factory.feeRecipient()).to.equal(stranger.address);
    await expect(hook.connect(admin).setFactory(stranger.address)).to.be.revertedWithCustomError(hook, "AlreadySet");
  });
});
