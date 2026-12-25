import { expect } from "chai";
import { ethers } from "hardhat";
import { deployPad, launch, type Pad } from "./fixture";

/**
 * The opening price on pair assets with few decimals or a high price. A coin
 * always opens at the same market cap in USD, whatever it is paired with.
 */
describe("pad: opening price on any pair asset", () => {
  let p: Pad;
  const cases: { name: string; decimals: number; usd: number }[] = [
    { name: "a 6-decimal dollar a hair above $1", decimals: 6, usd: 1.0001 },
    { name: "a 6-decimal dollar a hair under $1", decimals: 6, usd: 0.9988 },
    { name: "an 8-decimal bitcoin", decimals: 8, usd: 48_137.37 },
    { name: "an 18-decimal stock", decimals: 18, usd: 743.11 },
    { name: "an 18-decimal token worth a hundredth of a cent", decimals: 18, usd: 0.0001 },
    { name: "a 2-decimal token worth $1", decimals: 2, usd: 1 },
  ];

  before(async () => { p = await deployPad(); });

  for (const [i, k] of cases.entries()) {
    it(`${k.name} opens at $5,000 and trades`, async () => {
      const token: any = await p.d("MockToken", `Pair ${i}`, `PR${i}`, k.decimals);
      const addr = await token.getAddress();
      const usd8 = BigInt(Math.round(k.usd * 1e8));
      await p.factory.connect(p.admin).setQuoteAsset(addr, true, usd8, ethers.ZeroAddress);

      const { addr: coinAddr, id } = await launch(p, { quote: addr, name: `Coin ${i}`, symbol: `C${i}` });
      const coin: any = await ethers.getContractAt("PadCoinPlus", coinAddr);

      // the market cap the pool opens at, from the lens
      const view = await p.lens.coin(coinAddr);
      const fdvUsd = Number(view.markets[0].fdvUsd8) / 1e8;
      // one tick spacing of the pool is the only rounding left: about 2%
      expect(fdvUsd, "opening market cap in USD").to.be.within(4_890, 5_110);

      // $50 of the pair asset buys close to 1% of the supply, less the 1% fee
      const spend = (50n * 10n ** 8n * 10n ** BigInt(k.decimals)) / usd8;
      await token.mint(p.alice.address, spend);
      await token.connect(p.alice).approve(await p.router.getAddress(), spend);
      await p.router.connect(p.alice).buyOn(coinAddr, addr, spend, 0, p.alice.address);
      const share = Number(await coin.balanceOf(p.alice.address)) / 1e27;
      expect(share, "share of the supply bought for $50").to.be.within(0.0093, 0.0102);

      // and it sells back into the same asset
      const half = (await coin.balanceOf(p.alice.address)) / 2n;
      await ethers.provider.send("evm_mine", []);
      await coin.connect(p.alice).approve(await p.router.getAddress(), half);
      await p.router.connect(p.alice).sellOn(coinAddr, addr, half, 0, p.alice.address);
      expect(await token.balanceOf(p.alice.address)).to.be.gt(0n);
      expect(await p.bank.creatorFees(id)).to.be.gt(0n);
    });
  }
});

/** Pair assets a deployment starts with: listed by the deployer while wiring, and never after. */
describe("pad: pair assets listed at deploy", () => {
  it("the deployer lists them before giving up ownership, and cannot after; the admin still can", async () => {
    const [deployer, admin, other] = await ethers.getSigners();
    const d = async (name: string, ...args: any[]) => { const c: any = await (await ethers.getContractFactory(name)).deploy(...args); await c.waitForDeployment(); return c; };
    const pm: any = await d("MockToken", "stand-in", "PM", 18); // any contract will do where an address must hold code
    const weth = await d("MockWETH");
    const a = await d("MockToken", "Dollar", "USD", 6), b = await d("MockToken", "Stock", "STK", 8), c = await d("MockToken", "Late", "LATE", 18);
    const x = await pm.getAddress(), deps = {
      lp: ethers.ZeroAddress, minLpLock: 180,
      poolManager: x, hook: x, bank: x, weth: await weth.getAddress(), wethFeed: ethers.ZeroAddress, wethUsd8: 3000n * 10n ** 8n,
      coinDeployer: x, floorVault: x, holderVault: x, buybackVault: x, evolve: x, dao: x,
    };
    const f: any = await d("PadFactory", deployer.address, admin.address, deps, x, 5_000n * 10n ** 8n, 0n, [], []);
    const A = await a.getAddress(), B = await b.getAddress(), C = await c.getAddress(), feed = await pm.getAddress();

    await expect(f.connect(other).seedQuoteAssets([A], [10n ** 8n], [ethers.ZeroAddress])).to.be.reverted; // not the deployer
    await expect(f.seedQuoteAssets([A, B], [10n ** 8n], [ethers.ZeroAddress, ethers.ZeroAddress])).to.be.reverted; // lists of different lengths
    await expect(f.seedQuoteAssets([A], [0n], [ethers.ZeroAddress])).to.be.reverted; // no price and no feed
    await expect(f.seedQuoteAssets([other.address], [10n ** 8n], [ethers.ZeroAddress])).to.be.reverted; // not a token
    await f.seedQuoteAssets([A, B], [10n ** 8n, 0n], [ethers.ZeroAddress, feed]);
    expect(await f.quoteCount()).to.equal(3n); // ETH, and the two
    expect((await f.quoteAssets(A)).approved).to.equal(true);
    expect(await f.quoteUsd8(A)).to.equal(10n ** 8n);
    expect((await f.quoteAssets(B)).feed).to.equal(feed);

    await f.renounceOwnership();
    await expect(f.seedQuoteAssets([C], [10n ** 8n], [ethers.ZeroAddress])).to.be.reverted; // wiring is over
    await f.connect(admin).setQuoteAsset(C, true, 2n * 10n ** 8n, ethers.ZeroAddress); // the admin's way is unchanged
    await f.connect(admin).setQuoteAsset(A, false, 10n ** 8n, ethers.ZeroAddress);
    expect(await f.quoteCount()).to.equal(4n);
    expect((await f.quoteAssets(A)).approved).to.equal(false);
  });
});
