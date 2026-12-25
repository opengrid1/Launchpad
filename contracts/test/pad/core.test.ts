import { expect } from "chai";
import { ethers } from "hardhat";
import { deployPad, launch, launchParams, buy, sell, warp, expectInnerRevert, M, SINK, E, coder, Pad } from "./fixture";

const BPS = 10_000n;

describe("Pad core: fee engine, sinks and platform admin", function () {
  this.timeout(600_000);
  let p: Pad;

  beforeEach(async () => {
    p = await deployPad();
  });

  const wethOf = (who: string) => p.weth.balanceOf(who);

  it("launches with a dev buy and charges the 1% base in quote, split 80 / 20", async () => {
    const { coin, addr, id } = await launch(p, { devBuy: E(0.1) });
    expect(await coin.totalSupply()).to.equal(E(1_000_000_000));
    expect(await coin.balanceOf(p.creator.address)).to.be.gt(0n);
    // dev buy: 0.1 ETH in, 1% fee
    expect(await p.bank.creatorFees(id)).to.equal(E(0.0008));
    expect(await p.bank.platformFeesOf(addr)).to.equal(E(0.0002));
    expect(await p.bank.platformFeesOf(await coin.getAddress())).to.equal(E(0.0002));

    // exact-input buy: the fee is 1% of what the buyer pays
    await buy(p, p.alice, addr, E(1));
    expect(await p.bank.creatorFees(id)).to.equal(E(0.0088));
    expect(await p.bank.platformFeesOf(addr)).to.equal(E(0.0022));

    // exact-input sell: the fee comes out of the quote the pool pays
    const bal = await coin.balanceOf(p.alice.address);
    const before = await ethers.provider.getBalance(p.alice.address);
    const feesBefore = (await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr));
    await sell(p, p.alice, coin, bal);
    const got = (await ethers.provider.getBalance(p.alice.address)) - before;
    const fee = (await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr)) - feesBefore;
    expect(got).to.be.gt(E(0.95));
    // fee = 1% of the gross: net received (plus gas) is 99% of it
    expect(fee * 99n).to.be.closeTo(got, E(0.01));

    // creator claims real WETH
    const owed = await p.bank.creatorFees(id);
    await p.bank.connect(p.creator).claimCreatorFees(addr);
    expect(await wethOf(p.creator.address)).to.equal(owed);
    await expect(p.bank.connect(p.alice).claimCreatorFees(addr)).to.be.revertedWithCustomError(p.bank, "NotCreator");

    // anyone pushes the platform share to the fee recipient (the Furnace)
    const plat = await p.bank.platformFeesOf(addr);
    await p.factory.connect(p.bob).pushPlatformFees([addr]);
    expect(await wethOf(await p.furnace.getAddress())).to.equal(plat);
    expect(await p.bank.platformFeesOf(addr)).to.equal(0n);
  });

  it("charges exact-output buys and sells on the quote too", async () => {
    const { coin, addr, id } = await launch(p);
    await buy(p, p.alice, addr, E(1));
    const f0 = (await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr));

    // buy exactly 1M coins: pays pool input + 1% of the total
    const before = await ethers.provider.getBalance(p.bob.address);
    const rc = await (await p.router.connect(p.bob).buyExactOut(addr, E(1_000_000), p.bob.address, { value: E(1) })).wait();
    const paid = before - (await ethers.provider.getBalance(p.bob.address)) - rc.gasUsed * rc.gasPrice;
    expect(await coin.balanceOf(p.bob.address)).to.equal(E(1_000_000));
    const f1 = (await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr));
    expect((f1 - f0) * 100n).to.be.closeTo(paid, paid / 1000n);

    // sell for exactly 0.002 ETH: the pool pays 0.002 / 0.99, the hook keeps the difference
    await coin.connect(p.bob).approve(p.ROUTER, E(1_000_000));
    const b2 = await ethers.provider.getBalance(p.carol.address);
    await p.router.connect(p.bob).sellExactOut(addr, E(0.002), E(1_000_000), p.carol.address);
    expect((await ethers.provider.getBalance(p.carol.address)) - b2).to.equal(E(0.002));
    expect(await coin.balanceOf(p.bob.address)).to.be.gt(0n); // unused coins came back
    const f2 = (await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr));
    expect(f2 - f1).to.be.closeTo(E(0.002) / 99n, 10n);
  });

  it("fixed hook tax fills the pot: auto-burn and Deepen LPs run inside the swap", async () => {
    const { coin, addr, id } = await launch(p, {
      modules: M.FIXED_FEES, hookTaxBps: 200,
      sinks: [{ kind: SINK.BURN, bps: 8000 }, { kind: SINK.DEEPEN, bps: 2000 }],
    });
    const cfg = await p.hook.poolCfg(id);
    expect(Number(cfg.modules) & M.AUTO_BURN).to.not.equal(0);
    expect(Number(cfg.modules) & M.DEEPEN_LPS).to.not.equal(0);

    await buy(p, p.alice, addr, E(1));
    // 3% total: 1% base split 80/20, 2% to the pot
    expect(await p.bank.creatorFees(id)).to.equal(E(0.008));
    expect(await p.bank.platformFeesOf(addr)).to.equal(E(0.002));
    expect(await p.bank.burnSpent(id)).to.equal(E(0.016));
    const burned = await p.bank.burnedCoins(id);
    expect(burned).to.be.gt(0n);
    expect(await coin.totalSupply()).to.equal(E(1_000_000_000) - burned);
    expect(await p.bank.pendingBurn(id)).to.equal(0n);
    // deepen needs the price to have left the launch edge; the first buy did that
    await buy(p, p.bob, addr, E(1));
    expect(await p.bank.deepened(id)).to.be.gt(0n);
    expect((await p.bank.deepened(id)) + (await p.bank.pendingDeepen(id))).to.equal(E(0.008));
  });

  it("refuses a funded pot with no destination, and bad module mixes", async () => {
    await expect(p.factory.connect(p.creator).launch(launchParams(p, { modules: M.FIXED_FEES, hookTaxBps: 200 })))
      .to.be.revertedWithCustomError(p.factory, "InvalidParams");
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      modules: M.FIXED_FEES | M.DYNAMIC_FEES, hookTaxBps: 200, dynMaxBps: 500, dynSigmaBps: 10000, sinks: [{ kind: SINK.BURN, bps: 10000 }],
    }))).to.be.revertedWithCustomError(p.hook, "BadModules").withArgs(1);
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      modules: M.FIXED_FEES, hookTaxBps: 950, sinks: [{ kind: SINK.BURN, bps: 10000 }],
    }))).to.be.revertedWithCustomError(p.hook, "BadModules").withArgs(3);
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.BURN, bps: 5000 }],
    }))).to.be.revertedWithCustomError(p.bank, "BadSinks");
    await expect(p.factory.connect(p.creator).launch(launchParams(p, {
      modules: M.BUYBACK_VESTING | M.CREATOR_TO_HOOK, sinks: [{ kind: SINK.BURN, bps: 10000 }],
      vesting: coder.encode(["uint8", "uint32", "uint256[]", "uint16[]"], [0, 30 * 86400, [], []]),
    }))).to.be.revertedWithCustomError(p.hook, "BadModules").withArgs(4);
  });

  it("anti-snipe: a decaying buy-only tax split like the base; the dev buy is exempt", async () => {
    const { addr, id } = await launch(p, { modules: M.ANTI_SNIPE, snipeBps: 9800, snipeWindow: 100, devBuy: E(0.1) });
    // dev buy paid only the base
    expect((await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr))).to.equal(E(0.001));
    expect(await p.hook.snipeBpsNow(id)).to.be.gt(9000);
    await expectInnerRevert(p.router.connect(p.alice).buyExactOut(addr, E(1000), p.alice.address, { value: E(1) }), p.hook, "ExactOutputBuy");

    const f0 = (await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr));
    await buy(p, p.alice, addr, E(1));
    const taken = (await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr)) - f0;
    expect(taken).to.be.gt(E(0.9)); // sniper paid ~98%
    expect(taken).to.be.lte(E(0.99));

    await warp(101);
    expect(await p.hook.snipeBpsNow(id)).to.equal(0);
    const f1 = (await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr));
    await buy(p, p.bob, addr, E(1));
    expect((await p.bank.creatorFees(id)) + (await p.bank.platformFeesOf(addr)) - f1).to.equal(E(0.01));
  });

  it("anti-MEV: one origin cannot buy then sell in the same block", async () => {
    const { coin, addr } = await launch(p, { modules: M.ANTI_MEV });
    await buy(p, p.alice, addr, E(1));
    const bal = await coin.balanceOf(p.alice.address);
    await coin.connect(p.alice).approve(p.ROUTER, bal);

    await ethers.provider.send("evm_setAutomine", [false]);
    const t1 = await p.router.connect(p.alice).buy(addr, 0, p.alice.address, { value: E(0.1), gasLimit: 2_000_000 });
    const t2 = await p.router.connect(p.alice).buy(addr, 0, p.alice.address, { value: E(0.1), gasLimit: 2_000_000 });
    const t3 = await p.router.connect(p.alice).sell(addr, bal / 2n, 0, p.alice.address, { gasLimit: 2_000_000 });
    await ethers.provider.send("evm_mine", []);
    await ethers.provider.send("evm_setAutomine", [true]);
    const r = async (t: any) => (await ethers.provider.getTransactionReceipt(t.hash))!.status;
    expect(await r(t1)).to.equal(1);
    expect(await r(t2)).to.equal(1); // repeat buys pass
    expect(await r(t3)).to.equal(0); // the opposite side is blocked

    // next block: the sell goes through
    await sell(p, p.alice, coin, bal / 2n);
  });

  it("max tx caps a single swap at a share of supply", async () => {
    const { coin, addr } = await launch(p, { modules: M.MAX_TX, maxTxBps: 100 }); // 1% = 10M coins
    await expectInnerRevert(p.router.connect(p.alice).buyExactOut(addr, E(12_000_000), p.alice.address, { value: E(5) }), p.hook, "MaxTxExceeded");
    await p.router.connect(p.alice).buyExactOut(addr, E(8_000_000), p.alice.address, { value: E(5) });
    expect(await coin.balanceOf(p.alice.address)).to.equal(E(8_000_000));
  });

  it("max tx lifts for good once the price reaches the level set at launch", async () => {
    // a 2.5% cap that lifts at 1.2 times the launch price (1,824 ticks: 1.0001^1824 = 1.2)
    const { coin, addr, id } = await launch(p, { modules: M.MAX_TX, maxTxBps: 250, maxTxLiftTicks: 1824 });
    const big = E(40_000_000); // 4% of the supply, over the cap
    await expectInnerRevert(p.router.connect(p.alice).buyExactOut(addr, big, p.alice.address, { value: E(5) }), p.hook, "MaxTxExceeded");
    expect(await p.hook.maxTxLifted(id)).to.equal(false);

    // capped buys walk the price up: 1 - 1/sqrt(1.2) = 8.7% of the supply takes it past the lift
    for (const who of [p.alice, p.bob, p.carol, p.alice]) {
      await p.router.connect(who).buyExactOut(addr, E(24_000_000), who.address, { value: E(5) });
    }
    // the price is past the lift now, and the next trade, of any size, records it
    expect(await p.hook.maxTxLifted(id)).to.equal(false);
    await p.router.connect(p.bob).buyExactOut(addr, big, p.bob.address, { value: E(5) });
    expect(await p.hook.maxTxLifted(id)).to.equal(true);

    // it does not come back when the price falls under the level again
    for (const who of [p.alice, p.bob, p.carol]) await sell(p, who, coin, await coin.balanceOf(who.address));
    await p.router.connect(p.alice).buyExactOut(addr, big, p.alice.address, { value: E(5) });
    expect(await coin.balanceOf(p.alice.address)).to.equal(big);
  });

  it("refuses a max tx lift outside its range, or without max tx", async () => {
    await expectInnerRevert(launch(p, { modules: M.MAX_TX, maxTxBps: 100, maxTxLiftTicks: 1_000 }), p.hook, "BadModules");
    await expectInnerRevert(launch(p, { modules: M.MAX_TX, maxTxBps: 100, maxTxLiftTicks: 100_001 }), p.hook, "BadModules");
    await expectInnerRevert(launch(p, { modules: 0, maxTxLiftTicks: 2_000 }), p.hook, "BadModules");
    // a cap with no lift stays as it was: for the life of the coin
    const { addr, id } = await launch(p, { modules: M.MAX_TX, maxTxBps: 100 });
    await p.router.connect(p.alice).buyExactOut(addr, E(9_000_000), p.alice.address, { value: E(5) });
    expect(await p.hook.maxTxLifted(id)).to.equal(false);
  });

  it("dynamic fees ramp with the share of in-range quote depth a swap uses", async () => {
    const { addr, id } = await launch(p, {
      modules: M.DYNAMIC_FEES, hookTaxBps: 100, dynMaxBps: 900, dynSigmaBps: 10000,
      sinks: [{ kind: SINK.CREATOR, bps: 10000 }],
    });
    // empty book: the first buy pays the minimum
    expect(await p.hook.hookTaxFor(id, E(1))).to.equal(100);
    await buy(p, p.alice, addr, E(1));
    // ~0.98 ETH of depth now: a small clip stays near the floor, a whale pays the cap
    const small = await p.hook.hookTaxFor(id, E(0.02));
    const half = await p.hook.hookTaxFor(id, E(0.49));
    const all = await p.hook.hookTaxFor(id, E(5));
    expect(small).to.be.gt(100n).and.lt(150n);
    expect(half).to.be.gt(450n).and.lt(550n);
    expect(all).to.equal(900n);
  });

  it("Hook -> Creator credits the tax; Creator -> Hook sends the creator cut to the pot", async () => {
    const a = await launch(p, { modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.CREATOR, bps: 10000 }] });
    await buy(p, p.alice, a.addr, E(1));
    expect(await p.bank.creatorFees(a.id)).to.equal(E(0.028)); // 0.008 base cut + 0.02 tax

    const b = await launch(p, { modules: M.CREATOR_TO_HOOK, sinks: [{ kind: SINK.BURN, bps: 10000 }] });
    await buy(p, p.alice, b.addr, E(1));
    expect(await p.bank.creatorFees(b.id)).to.equal(0n);
    expect(await p.bank.burnSpent(b.id)).to.equal(E(0.008));
    expect(await p.bank.platformFeesOf(b.addr)).to.equal(E(0.002));
  });

  it("buyback vesting: the creator cut and the Hook -> Creator slice unlock on a clock", async () => {
    const { addr, id } = await launch(p, {
      modules: M.BUYBACK_VESTING | M.FIXED_FEES, hookTaxBps: 500, sinks: [{ kind: SINK.CREATOR, bps: 10000 }],
      vesting: coder.encode(["uint8", "uint32", "uint256[]", "uint16[]"], [0, 30 * 86400, [], []]),
    });
    await buy(p, p.alice, addr, E(1));
    expect(await p.bank.creatorFees(id)).to.equal(0n);
    const v = await p.vest.vestOf(id);
    expect(v.deposited).to.equal(E(0.058)); // 0.008 + 0.05
    await warp(15 * 86400);
    const claimable = await p.vest.claimable(id);
    expect(claimable).to.be.closeTo(E(0.029), E(0.0001));
    await expect(p.vest.connect(p.alice).claim(id)).to.be.revertedWithCustomError(p.vest, "NotCreator");
    await p.vest.connect(p.creator).claim(id);
    expect(await wethOf(p.creator.address)).to.be.closeTo(E(0.029), E(0.0001));
    await warp(16 * 86400);
    await p.vest.connect(p.creator).claim(id);
    expect(await wethOf(p.creator.address)).to.equal(E(0.058));
  });

  it("buyback vesting until FDV: nothing unlocks before the target is reached", async () => {
    const big = await deployPad({ startMcapUsd8: 9_000_000n * 10n ** 8n });
    const { addr, id } = await launch(big, {
      modules: M.BUYBACK_VESTING,
      vesting: coder.encode(["uint8", "uint32", "uint256[]", "uint16[]"], [1, 0, [10_000_000n * 10n ** 8n], [10000]]),
    });
    await buy(big, big.alice, addr, E(1));
    expect(await big.vest.claimable(id)).to.equal(0n);
    await buy(big, big.alice, addr, E(400)); // pushes FDV past $10M
    expect((await big.vest.vestOf(id)).fdvHigh).to.be.gte(10_000_000n * 10n ** 8n);
    expect(await big.vest.claimable(id)).to.equal((await big.vest.vestOf(id)).deposited);
  });

  it("backed floor: the floor only rises; redeem burns coins for their share", async () => {
    const { coin, addr } = await launch(p, { modules: M.FIXED_FEES, hookTaxBps: 500, sinks: [{ kind: SINK.FLOOR, bps: 10000 }] });
    await buy(p, p.alice, addr, E(2));
    const f1 = await p.floor.floorPriceX18(addr);
    expect((await p.floor.floors(addr)).cash).to.equal(E(0.1));
    await buy(p, p.bob, addr, E(2));
    const f2 = await p.floor.floorPriceX18(addr);
    expect(f2).to.be.gt(f1);

    const bal = await coin.balanceOf(p.alice.address);
    const value = await p.floor.floorValue(addr, bal);
    await coin.connect(p.alice).approve(await p.floor.getAddress(), bal);
    await p.floor.connect(p.alice).redeem(addr, bal);
    expect(await wethOf(p.alice.address)).to.equal(value);
    expect(await coin.totalSupply()).to.equal(E(1_000_000_000) - bal);
    expect(await p.floor.floorPriceX18(addr)).to.be.gte(f2);
  });

  it("loan: borrow the floor value, repay to get the coins back, or lose them at expiry", async () => {
    const { coin, addr } = await launch(p, {
      modules: M.FIXED_FEES | M.LOAN, hookTaxBps: 900, sinks: [{ kind: SINK.FLOOR, bps: 10000 }],
    });
    await buy(p, p.alice, addr, E(20));
    await buy(p, p.bob, addr, E(20));
    const FLOOR = await p.floor.getAddress();
    const bal = await coin.balanceOf(p.alice.address);
    const half = bal / 2n;
    const principal = await p.floor.floorValue(addr, half);
    expect(await p.floor.loanFeeBps(7)).to.equal(100n);
    expect(await p.floor.loanFeeBps(90)).to.equal(700n);
    await expect(p.floor.connect(p.alice).borrow(addr, half, 5)).to.be.revertedWithCustomError(p.floor, "BadTerm");

    const fBefore = await p.floor.floorPriceX18(addr);
    await coin.connect(p.alice).approve(FLOOR, bal);
    await p.floor.connect(p.alice).borrow(addr, half, 7);
    expect(await wethOf(p.alice.address)).to.equal(principal - principal / 100n);
    expect(await p.floor.floorPriceX18(addr)).to.be.gt(fBefore); // the fee stayed in

    // repay: coins come back
    await p.weth.connect(p.alice).deposit({ value: E(1) });
    await p.weth.connect(p.alice).approve(FLOOR, principal);
    await p.floor.connect(p.alice).repay(1);
    expect(await coin.balanceOf(p.alice.address)).to.equal(bal);

    // a second loan left to expire is settled by burning its coins
    await p.floor.connect(p.alice).borrow(addr, half, 7);
    await expect(p.floor.seize(2)).to.be.revertedWithCustomError(p.floor, "NotDue");
    await warp(8 * 86400);
    const supply = await coin.totalSupply();
    const f3 = await p.floor.floorPriceX18(addr);
    await p.floor.seize(2);
    expect(await coin.totalSupply()).to.equal(supply - half);
    expect(await p.floor.floorPriceX18(addr)).to.be.gte(f3);
  });

  it("holder airdrop pays the coin's holders pro rata, in quote", async () => {
    const { coin, addr } = await launch(p, { modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.AIRDROP, bps: 10000 }] });
    await buy(p, p.alice, addr, E(1));
    await buy(p, p.bob, addr, E(1));
    await warp(301);
    await buy(p, p.carol, addr, E(1)); // releases the first window to alice and bob
    const a = await p.holders.pendingRewards(addr, p.alice.address);
    const b = await p.holders.pendingRewards(addr, p.bob.address);
    const balA = await coin.balanceOf(p.alice.address);
    const balB = await coin.balanceOf(p.bob.address);
    expect(a).to.be.gt(0n);
    // shares follow balances
    expect((a * balB) / balA).to.be.closeTo(b, b / 1000n + 10n);
    await p.holders.connect(p.alice).claim(addr);
    expect(await wethOf(p.alice.address)).to.be.gte(a);
    // anyone can push the others their share
    await p.holders.connect(p.carol).push(addr, [p.bob.address]);
    expect(await wethOf(p.bob.address)).to.be.gte(b);
    // the router only passes coins along: a sell through it never leaves rewards stranded there
    await warp(301);
    await sell(p, p.carol, coin, (await coin.balanceOf(p.carol.address)) / 2n);
    await warp(301);
    await buy(p, p.carol, addr, E(0.2));
    expect(await p.holders.shares(addr, p.ROUTER)).to.equal(0n);
    expect(await p.holders.pendingRewards(addr, p.ROUTER)).to.equal(0n);
    // transfers move the share
    await coin.connect(p.alice).transfer(p.deployer.address, balA);
    expect(await p.holders.shares(addr, p.alice.address)).to.equal(0n);
    expect(await p.holders.shares(addr, p.deployer.address)).to.equal(balA);
  });

  describe("platform admin (Octink parity)", () => {
    it("only the admin pauses launches, sets the fee recipient and manages pair assets", async () => {
      for (const who of [p.deployer, p.alice]) {
        await expect(p.factory.connect(who).pause()).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
        await expect(p.factory.connect(who).setFeeRecipient(who.address)).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
        await expect(p.factory.connect(who).setQuoteAsset(p.WETH, true, 1, ethers.ZeroAddress)).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
        await expect(p.factory.connect(who).collect(p.WETH, 10000, who.address)).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
      }
      const { addr } = await launch(p);
      await p.factory.connect(p.admin).pause();
      expect(await p.factory.launchesPaused()).to.equal(true);
      await expect(p.factory.connect(p.creator).launch(launchParams(p))).to.be.revertedWithCustomError(p.factory, "LaunchesPaused");
      await buy(p, p.alice, addr, E(0.5)); // trading keeps running
      await p.factory.connect(p.admin).resume();
      await launch(p);

      await p.factory.connect(p.admin).setFeeRecipient(p.bob.address);
      await p.factory.pushPlatformFees([addr]);
      expect(await wethOf(p.bob.address)).to.equal(E(0.001));

      // the admin survives an ownership renounce
      await p.factory.connect(p.deployer).renounceOwnership();
      expect(await p.factory.owner()).to.equal(ethers.ZeroAddress);
      await p.factory.connect(p.admin).pause();
      await p.factory.connect(p.admin).resume();
      expect(await p.factory.admin()).to.equal(p.admin.address);
      expect(await p.factory.PLATFORM_BPS()).to.equal(2000);
      expect(await p.factory.converter()).to.equal(p.ROUTER);
      expect(await p.factory.totalTokens()).to.equal(2n);
    });

    it("pair assets: approve with a USD price or a feed, launch on it, retire it; ETH cannot be retired", async () => {
      const usdc = await p.d("MockToken", "USD Coin", "USDC", 6);
      const USDC = await usdc.getAddress();
      await expect(p.factory.connect(p.creator).launch(launchParams(p, { quote: USDC }))).to.be.revertedWithCustomError(p.factory, "PairNotAllowed");
      await p.factory.connect(p.admin).setQuoteAsset(USDC, true, 10n ** 8n, ethers.ZeroAddress);
      expect(await p.factory.quoteCount()).to.equal(2n);
      expect(await p.factory.quoteList(1)).to.equal(USDC);

      await usdc.mint(p.creator.address, 1_000_000_000n);
      await usdc.connect(p.creator).approve(p.FACTORY, 1_000_000_000n);
      const { coin, addr, id } = await launch(p, { quote: USDC, devBuy: 100_000_000n });
      expect(await coin.balanceOf(p.creator.address)).to.be.gt(0n);
      expect(await p.bank.creatorFees(id)).to.equal(800_000n); // 1% of 100 USDC, 80%

      await usdc.mint(p.alice.address, 50_000_000n);
      await usdc.connect(p.alice).approve(p.ROUTER, 50_000_000n);
      await p.router.connect(p.alice).buyWithQuote(addr, 50_000_000n, 0, p.alice.address);
      const bal = await coin.balanceOf(p.alice.address);
      await coin.connect(p.alice).approve(p.ROUTER, bal);
      await p.router.connect(p.alice).sellForQuote(addr, bal, 0, p.alice.address);
      expect(await usdc.balanceOf(p.alice.address)).to.be.gt(48_000_000n);
      await p.bank.connect(p.creator).claimCreatorFees(addr);
      expect(await usdc.balanceOf(p.creator.address)).to.be.gt(900_000_000n);

      // a fresh feed overrides the price on file; a stale one falls back
      const feed = await p.d("MockFeed", 2n * 10n ** 18n, 18);
      await p.factory.connect(p.admin).setQuoteAsset(USDC, true, 10n ** 8n, await feed.getAddress());
      expect(await p.factory.quoteUsd8(USDC)).to.equal(2n * 10n ** 8n);
      await warp(2 * 86400);
      expect(await p.factory.quoteUsd8(USDC)).to.equal(10n ** 8n);

      await p.factory.connect(p.admin).setQuoteAsset(USDC, false, 0, ethers.ZeroAddress);
      await expect(p.factory.connect(p.creator).launch(launchParams(p, { quote: USDC }))).to.be.revertedWithCustomError(p.factory, "PairNotAllowed");
      await expect(p.factory.connect(p.admin).setQuoteAsset(p.WETH, false, 0, ethers.ZeroAddress)).to.be.revertedWithCustomError(p.factory, "InvalidParams");
    });

    it("launch liquidity is locked for the first minutes; the lock a coin launched with cannot be shortened", async () => {
      expect(await p.factory.lpLock()).to.equal(600n);
      const { addr } = await launch(p);
      await buy(p, p.alice, addr, E(1));
      const unlockAt = await p.factory.lpUnlockAt(addr);
      const now = (await ethers.provider.getBlock("latest"))!.timestamp;
      expect(Number(unlockAt) - now).to.be.within(590, 600);
      await expect(p.factory.connect(p.admin).collect(addr, 5000, p.carol.address)).to.be.revertedWithCustomError(p.factory, "LiquidityLocked");

      // the admin sets the lock for later launches, inside the contract's bounds, and nobody else can
      await expect(p.factory.connect(p.alice).setLpLock(3600)).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
      await expect(p.factory.connect(p.admin).setLpLock(179)).to.be.revertedWithCustomError(p.factory, "InvalidParams");
      await expect(p.factory.connect(p.admin).setLpLock(366 * 86400)).to.be.revertedWithCustomError(p.factory, "InvalidParams");
      await p.factory.connect(p.admin).setLpLock(180);
      expect(await p.factory.lpUnlockAt(addr), "a coin already launched keeps its lock").to.equal(unlockAt);
      const later = await launch(p, { name: "Later", symbol: "LATER" });
      const t = (await ethers.provider.getBlock("latest"))!.timestamp;
      expect(Number(await p.factory.lpUnlockAt(later.addr)) - t).to.be.within(170, 180);

      await ethers.provider.send("evm_increaseTime", [300]); await ethers.provider.send("evm_mine", []);
      await expect(p.factory.connect(p.admin).collect(addr, 5000, p.carol.address), "the first coin is still locked").to.be.revertedWithCustomError(p.factory, "LiquidityLocked");
      await p.factory.connect(p.admin).collect(later.addr, 5000, p.carol.address); // the later coin's 3 minutes are over
      await ethers.provider.send("evm_increaseTime", [300]); await ethers.provider.send("evm_mine", []);
      await p.factory.connect(p.admin).collect(addr, 5000, p.carol.address);
      await p.factory.connect(p.admin).setLpLock(600);
    });

    it("recover LP: the admin pulls a share of a coin's launch liquidity to a wallet it chooses", async () => {
      const { coin, addr } = await launch(p);
      await buy(p, p.alice, addr, E(2));
      const pos0 = await p.factory.positions(addr);
      await ethers.provider.send("evm_increaseTime", [601]); await ethers.provider.send("evm_mine", []); // past the 10 minute lock on launch liquidity
      await p.factory.connect(p.admin).collect(addr, 5000, p.carol.address);
      const pos1 = await p.factory.positions(addr);
      expect(pos1.liquidity).to.equal(pos0.liquidity - pos0.liquidity / 2n);
      expect(await wethOf(p.carol.address)).to.be.closeTo(E(0.99), E(0.001)); // half of the 1.98 ETH in the pool
      expect(await coin.balanceOf(p.carol.address)).to.be.gt(E(200_000_000));
      await p.factory.connect(p.admin).collect(addr, 10000, p.carol.address);
      expect((await p.factory.positions(addr)).liquidity).to.equal(0n);
      expect(await wethOf(p.carol.address)).to.be.closeTo(E(1.98), E(0.001));
    });
  });

  it("a launch fee in ETH goes to the fee recipient (the Furnace wraps it)", async () => {
    const q = await deployPad({ launchFee: E(0.0005) });
    await expect(q.factory.connect(q.creator).launch(launchParams(q), { value: 0 })).to.be.revertedWithCustomError(q.factory, "BadValue");
    const { coin } = await launch(q, { devBuy: E(0.1) });
    expect(await q.weth.balanceOf(await q.furnace.getAddress())).to.equal(E(0.0005));
    expect(await coin.balanceOf(q.creator.address)).to.be.gt(0n);
  });

  it("the lens returns coins, prices and what a wallet can claim, in one call each", async () => {
    const a = await launch(p, { name: "Alpha", symbol: "AAA", modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.FLOOR, bps: 5000 }, { kind: SINK.AIRDROP, bps: 5000 }] });
    const b = await launch(p, { name: "Beta", symbol: "BBB" });
    await buy(p, p.alice, a.addr, E(1));
    const [page, total] = await p.lens.coins(0, 10);
    expect(total).to.equal(2n);
    expect(page.map((c: any) => c.symbol)).to.deep.equal(["BBB", "AAA"]); // newest first
    const alpha = page[1];
    expect(alpha.coin).to.equal(a.addr);
    expect(alpha.markets.length).to.equal(1);
    expect(alpha.markets[0].quoteSymbol).to.equal("WETH");
    expect(alpha.markets[0].hookTaxBps).to.equal(200n);
    expect(alpha.markets[0].creatorFees).to.equal(E(0.008));
    // opened at $5,000 and a 1 ETH buy moved it well up
    expect(page[0].markets[0].fdvUsd8).to.be.closeTo(5_000n * 10n ** 8n, 100n * 10n ** 8n);
    expect(alpha.markets[0].fdvUsd8).to.be.gt(8_000n * 10n ** 8n);

    const d = await p.lens.detail(a.addr);
    expect(d.sinks.length).to.equal(2);
    expect(d.floorCash).to.equal(E(0.01));
    expect(d.cfg.coin).to.equal(a.addr);
    await warp(301);
    await buy(p, p.bob, a.addr, E(1));
    const acct = await p.lens.account(a.addr, p.alice.address);
    expect(acct.coinBalance).to.equal(await a.coin.balanceOf(p.alice.address));
    expect(acct.holderRewards[0]).to.equal(await p.holders.pendingRewards(a.addr, p.alice.address));
    expect(acct.holderRewards[0]).to.be.gt(0n);
    expect(acct.isCreator).to.equal(false);
    expect((await p.lens.account(a.addr, p.creator.address)).isCreator).to.equal(true);
    const [tokens, amounts] = await p.lens.balances(p.alice.address, 0, 10);
    expect(tokens).to.deep.equal([a.addr, b.addr]);
    expect(amounts[0]).to.equal(acct.coinBalance);
    expect(amounts[1]).to.equal(0n);
    expect(await p.lens.createdBy(p.creator.address)).to.deep.equal([a.addr, b.addr]);

    // quotes match what the trade then does, fees included, and change nothing
    const bal = await a.coin.balanceOf(p.alice.address);
    const [qBuy, cBuy] = await p.lens.connect(p.carol).quote.staticCall(a.addr, p.WETH, true, -E(0.5));
    expect(qBuy).to.equal(E(0.5));
    await buy(p, p.carol, a.addr, E(0.5));
    expect(await a.coin.balanceOf(p.carol.address)).to.equal(cBuy);
    const [qSell, cSell] = await p.lens.connect(p.alice).quote.staticCall(a.addr, p.WETH, false, -bal); // no approval needed
    expect(cSell).to.equal(bal);
    const ethBefore = await ethers.provider.getBalance(p.bob.address);
    await a.coin.connect(p.alice).approve(p.ROUTER, bal);
    await p.router.connect(p.alice).sell(a.addr, bal, 0, p.bob.address);
    expect((await ethers.provider.getBalance(p.bob.address)) - ethBefore).to.equal(qSell);
    // a refusal comes back as the refusal itself
    const capped = await launch(p, { modules: M.MAX_TX, maxTxBps: 10 });
    await expectInnerRevert(p.lens.connect(p.alice).quote.staticCall(capped.addr, p.WETH, true, -E(1)), p.hook, "MaxTxExceeded");
  });

  describe("Furnace (flywheel)", () => {
    it("the keeper buys the platform coin with the platform share and burns it, at the admin's pace", async () => {
      const official = await launch(p, { name: "Official", symbol: "OFF" });
      const other = await launch(p);
      const F = await p.furnace.getAddress();
      await expect(p.furnace.connect(p.alice).setKeeper(p.alice.address)).to.be.revertedWithCustomError(p.furnace, "NotAdmin");
      await p.furnace.connect(p.admin).setKeeper(p.keeper.address);
      await p.furnace.connect(p.admin).setTarget(p.ROUTER, official.addr);
      await expect(p.furnace.connect(p.admin).setLimits(E(0.06), 600)).to.be.revertedWithCustomError(p.furnace, "BadLimits");
      await expect(p.furnace.connect(p.admin).setLimits(E(0.01), 60)).to.be.revertedWithCustomError(p.furnace, "BadLimits");
      await p.furnace.connect(p.admin).setLimits(E(0.01), 600);
      await p.furnace.connect(p.admin).setFloor(9500);
      expect(await p.furnace.floorBps()).to.equal(9500);

      await buy(p, p.alice, other.addr, E(10)); // 0.02 ETH platform share
      await p.factory.pushPlatformFees([other.addr]);
      expect(await p.furnace.pending()).to.equal(E(0.02));

      await expect(p.furnace.connect(p.alice).burn(0, 1)).to.be.revertedWithCustomError(p.furnace, "NotKeeper");
      const supply = await official.coin.totalSupply();
      const out = await p.furnace.connect(p.keeper).burn.staticCall(0, 1);
      await p.furnace.connect(p.keeper).burn(0, (out * 97n) / 100n);
      expect(await p.furnace.pending()).to.equal(E(0.01)); // capped at maxPerBurn
      expect(await official.coin.totalSupply()).to.equal(supply - out);
      expect(await p.furnace.burned()).to.equal(out);
      expect(await p.furnace.spent()).to.equal(E(0.01));
      expect(await p.furnace.burns()).to.equal(1n);
      await expect(p.furnace.connect(p.keeper).burn(0, 1)).to.be.revertedWithCustomError(p.furnace, "TooSoon");
      await warp(601);
      await p.furnace.connect(p.keeper).burn(0, 1);
      expect(await p.weth.balanceOf(F)).to.be.lt(E(0.001)); // the official coin's own platform share trickles back
    });
  });
});
