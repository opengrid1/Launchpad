import { expect } from "chai";
import { ethers } from "hardhat";
import { deployPad, launch, launchParams, buy, sell, warp, expectInnerRevert, M, SINK, E, Pad } from "./fixture";

describe("Pad pool-only coins and multi-pair launches", function () {
  this.timeout(900_000);
  let p: Pad;

  beforeEach(async () => {
    p = await deployPad();
  });

  describe("pool only", () => {
    const poolOnly = (over: Record<string, any> = {}) =>
      launch(p, { modules: M.POOL_ONLY | M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.BURN, bps: 10000 }], devBuy: E(0.1), ...over });

    it("trades on its own pool like any coin, and moves freely between wallets", async () => {
      const { coin, addr, id } = await poolOnly();
      expect(await coin.poolOnlyActive()).to.equal(true);
      expect(await coin.balanceOf(p.creator.address)).to.be.gt(0n); // dev buy
      await buy(p, p.alice, addr, E(1));
      expect(await p.bank.burnedCoins(id)).to.be.gt(0n); // the bank's own buyback still runs
      await p.router.connect(p.bob).buyExactOut(addr, E(1_000_000), p.bob.address, { value: E(1) });
      await sell(p, p.alice, coin, (await coin.balanceOf(p.alice.address)) / 2n);
      await coin.connect(p.bob).approve(p.ROUTER, E(1_000_000));
      await p.router.connect(p.bob).sellExactOut(addr, E(0.001), E(1_000_000), p.bob.address);

      // wallets, and contracts that are not pools, are never restricted
      await coin.connect(p.alice).transfer(p.carol.address, E(1000));
      const wallet = await p.d("Multicaller");
      await coin.connect(p.alice).transfer(await wallet.getAddress(), E(1000));
      expect(await coin.balanceOf(await wallet.getAddress())).to.equal(E(1000));
    });

    it("cannot be sent to a v2 / v3 style pair that lists it", async () => {
      const { coin, addr } = await poolOnly();
      await buy(p, p.alice, addr, E(1));
      const pair = await p.d("MockPair", p.WETH, addr);
      const pair2 = await p.d("MockPair", addr, p.WETH);
      const other = await p.d("MockPair", p.WETH, p.alice.address);
      await expect(coin.connect(p.alice).transfer(await pair.getAddress(), E(1000))).to.be.revertedWithCustomError(coin, "PoolOnly");
      await expect(coin.connect(p.alice).transfer(await pair2.getAddress(), E(1000))).to.be.revertedWithCustomError(coin, "PoolOnly");
      await coin.connect(p.alice).approve(p.bob.address, E(1000));
      await expect(coin.connect(p.bob).transferFrom(p.alice.address, await pair.getAddress(), E(1000))).to.be.revertedWithCustomError(coin, "PoolOnly");
      await coin.connect(p.alice).transfer(await other.getAddress(), E(1000)); // a pair of other tokens is just a contract
    });

    it("cannot seed or feed a copycat Uniswap v4 pool", async () => {
      const { coin, addr } = await poolOnly();
      await buy(p, p.alice, addr, E(1));
      // a hookless pool for the same pair, at any price
      const [c0, c1] = addr.toLowerCase() < p.WETH.toLowerCase() ? [addr, p.WETH] : [p.WETH, addr];
      const copy = { currency0: c0, currency1: c1, fee: 3000, tickSpacing: 60, hooks: ethers.ZeroAddress };
      await p.pm.initialize(copy, 79228162514264337593543950336n);
      const lp = await p.d("MockV4Lp", p.PM);
      const LP = await lp.getAddress();
      await coin.connect(p.alice).approve(LP, ethers.MaxUint256);
      await p.weth.connect(p.alice).deposit({ value: E(1) });
      await p.weth.connect(p.alice).approve(LP, ethers.MaxUint256);
      await expectInnerRevert(lp.connect(p.alice).seed(copy, -600, 600, E(1)), p.hook, "VenueOnly");
      // nor paid into the PoolManager directly
      await expectInnerRevert(coin.connect(p.alice).transfer(p.PM, E(1000)), p.hook, "VenueOnly");
      // a sell on the coin's own pool only lets in what that sell owes
      await sell(p, p.alice, coin, E(1000));
      await expectInnerRevert(coin.connect(p.alice).transfer(p.PM, E(1)), p.hook, "VenueOnly");
    });

    it("the admin can still recover LP, and can switch the rule off once for good", async () => {
      const { coin, addr } = await poolOnly();
      await buy(p, p.alice, addr, E(1));
      await ethers.provider.send("evm_increaseTime", [601]); await ethers.provider.send("evm_mine", []); // past the 10 minute lock on launch liquidity
      await p.factory.connect(p.admin).collect(addr, 5000, p.carol.address);
      expect(await coin.balanceOf(p.carol.address)).to.be.gt(0n);

      const pair = await p.d("MockPair", p.WETH, addr);
      await expect(p.factory.connect(p.alice).disablePoolOnly(addr)).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
      await expect(coin.connect(p.admin).disablePoolOnly()).to.be.revertedWithCustomError(coin, "NotFactory");
      await p.factory.connect(p.admin).disablePoolOnly(addr);
      expect(await coin.poolOnlyActive()).to.equal(false);
      await coin.connect(p.alice).transfer(await pair.getAddress(), E(1000)); // a plain token now
      await coin.connect(p.alice).transfer(p.PM, E(1));
      await buy(p, p.bob, addr, E(0.1)); // its own pool keeps trading
    });

    it("a coin without the option is not restricted", async () => {
      const { coin, addr } = await launch(p);
      await buy(p, p.alice, addr, E(1));
      const pair = await p.d("MockPair", p.WETH, addr);
      await coin.connect(p.alice).transfer(await pair.getAddress(), E(1000));
      expect(await coin.poolOnlyActive()).to.equal(false);
    });
  });

  describe("multi-pair", () => {
    let usdc: any, USDC: string;
    beforeEach(async () => {
      usdc = await p.d("MockToken", "USD Coin", "USDC", 6);
      USDC = await usdc.getAddress();
      await p.factory.connect(p.admin).setQuoteAsset(USDC, true, 10n ** 8n, ethers.ZeroAddress);
      for (const w of [p.alice, p.bob]) {
        await usdc.mint(w.address, 10_000_000_000n);
        await usdc.connect(w).approve(p.ROUTER, ethers.MaxUint256);
      }
    });
    const multi = (over: Record<string, any> = {}) =>
      launch(p, {
        markets: [{ quote: p.WETH, supplyBps: 6000 }, { quote: USDC, supplyBps: 4000 }],
        modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.AIRDROP, bps: 10000 }], devBuy: E(0.05), ...over,
      });

    it("launches one coin on two pairs, each its own pool with the same modules", async () => {
      const { coin, addr, id } = await multi();
      expect(await p.factory.marketsOf(addr)).to.deep.equal([p.WETH, USDC]);
      const pools = await p.bank.poolsOf(addr);
      expect(pools.length).to.equal(2);
      expect(pools[0]).to.equal(id);
      for (const pool of pools) {
        const cfg = await p.hook.poolCfg(pool);
        expect(Number(cfg.modules) & M.MULTI_PAIR).to.not.equal(0);
        expect(cfg.hookTaxBps).to.equal(200n);
        expect(cfg.liquidity).to.be.gt(0n);
      }
      expect((await p.hook.poolCfg(pools[0])).quote).to.equal(p.WETH);
      expect((await p.hook.poolCfg(pools[1])).quote).to.equal(USDC);
      // 60% / 40% of the supply, minus what the dev buy took from the first market
      const bought = await coin.balanceOf(p.creator.address);
      expect(bought).to.be.gt(0n);
      expect(await coin.balanceOf(p.PM)).to.be.closeTo(E(1_000_000_000) - bought, E(1));
      expect((await p.factory.marketPositions(addr, p.WETH)).liquidity).to.be.gt(0n);
      expect((await p.factory.marketPositions(addr, USDC)).liquidity).to.be.gt(0n);
      // both markets open at the same FDV
      const k0 = await p.factory.poolKeyFor(addr, p.WETH);
      const k1 = await p.factory.poolKeyFor(addr, USDC);
      expect(k0.hooks).to.equal(p.hookAddr);
      expect(k1.hooks).to.equal(p.hookAddr);
    });

    it("each market trades and pays its fees in its own pair asset", async () => {
      const { coin, addr } = await multi({ devBuy: 0n });
      const [ethPool, usdPool] = await p.bank.poolsOf(addr);
      await buy(p, p.alice, addr, E(1)); // native ETH goes to the ETH market
      await p.router.connect(p.bob).buyOn(addr, USDC, 1_000_000_000n, 0, p.bob.address); // 1,000 USDC
      expect(await p.bank.creatorFees(ethPool)).to.equal(E(0.008));
      expect(await p.bank.creatorFees(usdPool)).to.equal(8_000_000n);
      expect(await p.bank.platformFees(ethPool)).to.equal(E(0.002));
      expect(await p.bank.platformFees(usdPool)).to.equal(2_000_000n);

      // sell on the other market
      const bal = await coin.balanceOf(p.bob.address);
      await coin.connect(p.bob).approve(p.ROUTER, bal);
      const before = await usdc.balanceOf(p.bob.address);
      await p.router.connect(p.bob).sellOn(addr, USDC, bal / 2n, 0, p.bob.address);
      expect(await usdc.balanceOf(p.bob.address)).to.be.gt(before);

      // the creator claims both assets in one call; the platform share is pushed in both
      const owedUsd = await p.bank.creatorFees(usdPool);
      await p.bank.connect(p.creator).claimCreatorFees(addr);
      expect(await p.weth.balanceOf(p.creator.address)).to.equal(E(0.008));
      expect(await usdc.balanceOf(p.creator.address)).to.equal(owedUsd);
      const F = await p.furnace.getAddress();
      const platUsd = await p.bank.platformFees(usdPool);
      expect(await p.bank.platformFeesOf(await coin.getAddress())).to.be.gt(0n);
      await p.factory.pushPlatformFees([addr]);
      expect(await p.weth.balanceOf(F)).to.equal(E(0.002));
      expect(await usdc.balanceOf(F)).to.equal(platUsd);
      expect(await p.bank.platformFeesOf(await coin.getAddress())).to.equal(0n);
    });

    it("holders are paid in every pair asset the coin trades in", async () => {
      const { addr } = await multi({ devBuy: 0n });
      await buy(p, p.alice, addr, E(1));
      await p.router.connect(p.bob).buyOn(addr, USDC, 1_000_000_000n, 0, p.bob.address);
      await warp(301);
      await p.holders.poke(addr);
      expect(await p.holders.quotesOf(addr)).to.deep.equal([p.WETH, USDC]);
      const ethOwed = await p.holders.pendingRewardsIn(addr, p.WETH, p.alice.address);
      const usdOwed = await p.holders.pendingRewardsIn(addr, USDC, p.alice.address);
      expect(ethOwed).to.be.gt(0n);
      expect(usdOwed).to.be.gt(0n);
      expect(await p.holders.pendingRewards(addr, p.alice.address)).to.equal(ethOwed);
      const usdBefore = await usdc.balanceOf(p.alice.address);
      await p.holders.connect(p.alice).claim(addr);
      expect(await p.weth.balanceOf(p.alice.address)).to.equal(ethOwed);
      expect((await usdc.balanceOf(p.alice.address)) - usdBefore).to.equal(usdOwed);
    });

    it("the admin recovers liquidity market by market", async () => {
      const { coin, addr } = await multi({ devBuy: 0n });
      await buy(p, p.alice, addr, E(1));
      await p.router.connect(p.bob).buyOn(addr, USDC, 1_000_000_000n, 0, p.bob.address);
      await expect(p.factory.connect(p.alice).collectMarket(addr, USDC, 10000, p.alice.address)).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
      await ethers.provider.send("evm_increaseTime", [601]); await ethers.provider.send("evm_mine", []); // past the 10 minute lock on launch liquidity
      await p.factory.connect(p.admin).collectMarket(addr, USDC, 10000, p.carol.address);
      expect(await usdc.balanceOf(p.carol.address)).to.be.closeTo(970_000_000n, 1_000_000n);
      expect((await p.factory.marketPositions(addr, USDC)).liquidity).to.equal(0n);
      expect((await p.factory.positions(addr)).liquidity).to.be.gt(0n); // the first market is untouched
      await p.factory.connect(p.admin).collect(addr, 10000, p.carol.address);
      expect(await p.weth.balanceOf(p.carol.address)).to.be.closeTo(E(0.97), E(0.001));
      expect(await coin.balanceOf(p.carol.address)).to.be.gt(0n);
    });

    it("refuses bad market sets and the modules that need one pair", async () => {
      const bad = (over: Record<string, any>) => p.factory.connect(p.creator).launch(launchParams(p, over));
      const m = (a: number, b: number) => [{ quote: p.WETH, supplyBps: a }, { quote: USDC, supplyBps: b }];
      await expect(bad({ markets: [{ quote: p.WETH, supplyBps: 10000 }] })).to.be.revertedWithCustomError(p.factory, "InvalidParams");
      await expect(bad({ markets: m(6000, 3000) })).to.be.revertedWithCustomError(p.factory, "InvalidParams");
      await expect(bad({ markets: m(6000, 5000) })).to.be.revertedWithCustomError(p.factory, "InvalidParams");
      await expect(bad({ markets: [{ quote: p.WETH, supplyBps: 5000 }, { quote: p.WETH, supplyBps: 5000 }] })).to.be.revertedWithCustomError(p.factory, "InvalidParams");
      await expect(bad({ quote: USDC, markets: m(6000, 4000) })).to.be.revertedWithCustomError(p.factory, "InvalidParams");
      await expect(bad({ markets: [{ quote: p.WETH, supplyBps: 5000 }, { quote: p.alice.address, supplyBps: 5000 }] })).to.be.revertedWithCustomError(p.factory, "PairNotAllowed");
      await expect(bad({ markets: Array.from({ length: 6 }, () => ({ quote: p.WETH, supplyBps: 1000 })) })).to.be.revertedWithCustomError(p.factory, "InvalidParams");
      // no shared floor, no pool-only on several pairs
      await expect(bad({ markets: m(6000, 4000), modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.FLOOR, bps: 10000 }] }))
        .to.be.revertedWithCustomError(p.hook, "BadModules").withArgs(14);
      await expect(bad({ markets: m(6000, 4000), modules: M.POOL_ONLY })).to.be.revertedWithCustomError(p.hook, "BadModules").withArgs(14);
    });
  });
});
