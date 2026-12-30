const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployAll, launch, later, wait, floorTick, permitSig, SPACING, SUPPLY, SEED, HOOK_BITMAP, LP_FEE, PROTOCOL_FEE } = require("./helpers");

const E = ethers.parseEther;
const near = (a, b, tolBps) => { const d = a > b ? a - b : b - a; return d * 10000n <= (a > b ? a : b) * BigInt(tolBps); };

describe("FloorFactory", function () {
  let x;
  beforeEach(async () => { x = await deployAll(); });

  describe("deployment", () => {
    it("registers the two hook permissions it uses and nothing else", async () => {
      expect(await x.pad.getHooksRegistrationBitmap()).to.equal(HOOK_BITMAP);
      expect(await x.pad.vault()).to.equal(await x.vault.getAddress());
      expect(await x.pad.manager()).to.equal(await x.manager.getAddress());
      expect(await x.pad.admin()).to.equal(x.admin.address);
      expect(await x.pad.feeRecipient()).to.equal(x.treasury.address);
      expect(await x.pad.LP_FEE()).to.equal(LP_FEE);
      expect(await x.pad.launchesPaused()).to.equal(false);
    });
  });

  describe("launch", () => {
    it("makes a token whose whole supply starts in the pool, with no standing allowance", async () => {
      const { token } = await launch(x.pad, x.creator);
      expect(await token.totalSupply()).to.equal(SUPPLY);
      expect(await token.balanceOf(x.creator.address)).to.equal(0n);
      expect(await token.allowance(x.alice.address, await x.pad.getAddress())).to.equal(0n);
      const [p, sqrtPrice] = await x.pad.state(await token.getAddress());
      expect(p.creator).to.equal(x.creator.address);
      expect(p.rung).to.equal(0n);
      expect(sqrtPrice).to.equal(await x.lens.sqrtAt(floorTick(0)));
    });

    it("creates the token through the CAS20 factory, fully set up and with nobody able to change it", async () => {
      const { token, address: addr } = await launch(x.pad, x.creator, 0n, "Cas Token", "CAS");
      expect(await x.pad.factory()).to.equal(await x.cas20.getAddress());
      expect(await token.name()).to.equal("Cas Token");
      expect(await token.symbol()).to.equal("CAS");
      expect(await token.decimals()).to.equal(18n);
      expect(await token.supplyCap()).to.equal(SUPPLY);
      expect(await token.contractURI()).to.equal("ipfs://x");
      // After creation neither the launchpad's admin, the creator nor anyone else can mint or reconfigure.
      for (const who of [x.admin, x.creator, x.stranger]) {
        await expect(token.connect(who).mint(who.address, 1n)).to.be.reverted;
        await expect(token.connect(who).updateSupplyCap(SUPPLY * 2n)).to.be.reverted;
        await expect(token.connect(who).updateContractURI("x")).to.be.reverted;
      }
      expect(await token.totalSupply()).to.equal(SUPPLY);
      expect(await x.pad.count()).to.equal(1n);
      expect(await x.pad.tokens(0)).to.equal(addr);
    });

    it("gives every launch its own token address", async () => {
      const a = await launch(x.pad, x.creator, 0n, "Same", "SAME");
      const b = await launch(x.pad, x.creator, 0n, "Same", "SAME");
      expect(a.address).to.not.equal(b.address);
      expect(await x.pad.count()).to.equal(2n);
    });

    it("lets the creator buy in the launch transaction, up to 3% of the supply", async () => {
      const { token } = await launch(x.pad, x.creator, E("0.1"));
      const got = await token.balanceOf(x.creator.address);
      expect(got).to.be.gt(0n);
      expect(got).to.be.lte((SUPPLY * 3n) / 100n);
    });

    it("refuses a launch buy above 3% of the supply", async () => {
      await expect(x.pad.connect(x.creator).create("Big", "BIG", "", 0, { value: SEED + E("1") })).to.be.revertedWithCustomError(x.pad, "TooMuch");
    });

    it("nobody else can open a pool on the hook or add liquidity to one", async () => {
      // The hook reverts beforeInitialize and beforeAddLiquidity for every caller but itself.
      const key = { currency0: ethers.ZeroAddress, currency1: x.alice.address, hooks: await x.pad.getAddress(), poolManager: await x.manager.getAddress(), fee: 26104, parameters: ethers.zeroPadValue(ethers.toBeHex((60n << 16n) | 5n), 32) };
      await expect(x.pad.beforeInitialize(x.alice.address, key, 1n)).to.be.revertedWithCustomError(x.pad, "NotAllowed");
      // And through PancakeSwap itself: a stranger cannot start a pool that uses this hook.
      await expect(x.manager.connect(x.stranger).initialize(key, await x.lens.sqrtAt(0))).to.be.reverted;
    });
  });

  describe("trading", () => {
    let token, addr;
    beforeEach(async () => { ({ token, address: addr } = await launch(x.pad, x.creator)); });

    it("buys, then sells with an approval", async () => {
      // A small trade, so the price barely moves and the cost is the fee alone.
      const spend = E("0.0005");
      await x.pad.connect(x.alice).buy(addr, 0, later(), { value: spend });
      const bal = await token.balanceOf(x.alice.address);
      expect(bal).to.be.gt(0n);
      await expect(x.pad.connect(x.alice).sell(addr, bal, 0, later())).to.be.reverted; // no approval yet
      await token.connect(x.alice).approve(await x.pad.getAddress(), bal);
      const before = await ethers.provider.getBalance(x.alice.address);
      const rc = await (await x.pad.connect(x.alice).sell(addr, bal, 0, later())).wait();
      const after = await ethers.provider.getBalance(x.alice.address);
      const got = after - before + rc.gasUsed * rc.gasPrice;
      expect(await token.balanceOf(x.alice.address)).to.equal(0n);
      // A round trip at one price costs 3% twice (pool fee plus PancakeSwap's 0.4%): 0.97 * 0.97 = 0.9409.
      expect(near(got, (spend * 9409n) / 10000n, 50)).to.equal(true, `got ${ethers.formatEther(got)}`);
    });

    it("sells with a signature and no separate approve", async () => {
      await x.pad.connect(x.alice).buy(addr, 0, later(), { value: E("0.5") });
      const bal = await token.balanceOf(x.alice.address);
      const deadline = later();
      const sig = await permitSig(token, x.alice, await x.pad.getAddress(), bal, deadline);
      await x.pad.connect(x.alice).sellWithPermit(addr, bal, 0, deadline, sig.v, sig.r, sig.s);
      expect(await token.balanceOf(x.alice.address)).to.equal(0n);
    });

    it("cannot move a holder's tokens: another wallet cannot sell them", async () => {
      await x.pad.connect(x.alice).buy(addr, 0, later(), { value: E("0.5") });
      const bal = await token.balanceOf(x.alice.address);
      await token.connect(x.alice).approve(await x.pad.getAddress(), bal);
      // Bob has nothing to sell; Alice's approval to the launchpad does not let Bob spend her tokens.
      await expect(x.pad.connect(x.bob).sell(addr, bal, 0, later())).to.be.reverted;
      expect(await token.balanceOf(x.alice.address)).to.equal(bal);
    });

    it("splits the fee in thirds: platform, creator, floor", async () => {
      const vol = E("3");
      await x.pad.connect(x.alice).buy(addr, 0, later(), { value: vol });
      await wait(301);
      await x.pad.sync(addr);
      const platform = await x.pad.fees();
      const [p] = await x.pad.state(addr);
      // PancakeSwap takes its 0.4% first; the pool fee applies to the rest and is split in thirds.
      const third = (vol * (1000000n - PROTOCOL_FEE) * LP_FEE) / 1000000n / 1000000n / 3n;
      expect(near(third, (vol * 867n) / 100000n, 20)).to.equal(true); // about 0.87% of the volume each
      expect(near(platform, third, 20)).to.equal(true, `platform ${ethers.formatEther(platform)}`);
      expect(near(p.creatorFunds, third, 20)).to.equal(true, `creator ${ethers.formatEther(p.creatorFunds)}`);
    });

    it("pays the platform share to the fee recipient and the creator share to the creator", async () => {
      await x.pad.connect(x.alice).buy(addr, 0, later(), { value: E("3") });
      await wait(301);
      await x.pad.sync(addr);
      const fees = await x.pad.fees();
      const t0 = await ethers.provider.getBalance(x.treasury.address);
      await x.pad.connect(x.stranger).claimFees();
      expect((await ethers.provider.getBalance(x.treasury.address)) - t0).to.equal(fees);

      const [p] = await x.pad.state(addr);
      await expect(x.pad.connect(x.stranger).withdrawTreasury(addr, p.creatorFunds, x.stranger.address)).to.be.revertedWithCustomError(x.pad, "NotCreator");
      const c0 = await ethers.provider.getBalance(x.carol.address);
      await x.pad.connect(x.creator).withdrawTreasury(addr, p.creatorFunds, x.carol.address);
      expect((await ethers.provider.getBalance(x.carol.address)) - c0).to.equal(p.creatorFunds);
    });
  });

  describe("creator buyback", () => {
    it("the creator can spend earned fees to buy the token into the reserve", async () => {
      const { token, address: addr } = await launch(x.pad, x.creator);
      await x.pad.connect(x.alice).buy(addr, 0, later(), { value: E("3") });
      await wait(301); await x.pad.sync(addr);
      const [before] = await x.pad.state(addr);
      expect(before.creatorFunds).to.be.gt(0n);
      await expect(x.pad.connect(x.stranger).supportFromTreasury(addr, before.creatorFunds, 0)).to.be.revertedWithCustomError(x.pad, "NotCreator");
      await expect(x.pad.connect(x.creator).supportFromTreasury(addr, before.creatorFunds + 1n, 0)).to.be.revertedWithCustomError(x.pad, "TooMuch");
      await expect(x.pad.connect(x.creator).supportFromTreasury(addr, before.creatorFunds, 0)).to.emit(x.pad, "Supported");
      const [after] = await x.pad.state(addr);
      expect(after.creatorFunds).to.be.lt(before.creatorFunds / 100n); // spent, bar the fee the buy itself earned
      expect(await token.balanceOf(x.creator.address)).to.equal(0n); // bought tokens go to the reserve, not the creator
    });
  });

  describe("the floor", () => {
    let token, addr;
    beforeEach(async () => { ({ token, address: addr } = await launch(x.pad, x.creator)); });

    async function pump() {
      for (const who of [x.alice, x.bob, x.carol]) await x.pad.connect(who).buy(addr, 0, later(), { value: E("4") });
    }
    async function raise() {
      await wait(301); await x.pad.sync(addr);
      await wait(301); await x.pad.sync(addr);
      return (await x.pad.state(addr))[0].rung;
    }

    it("rises once the price has held above the next level and the pool can back it", async () => {
      await pump();
      const rung = await raise();
      expect(rung).to.be.gte(1n);
    });

    it("does not rise on a price that only spiked", async () => {
      await pump();
      // Everyone sells straight back before the checks five minutes apart can both pass.
      for (const who of [x.alice, x.bob, x.carol]) {
        const bal = await token.balanceOf(who.address);
        await token.connect(who).approve(await x.pad.getAddress(), bal);
        await x.pad.connect(who).sell(addr, bal, 0, later());
      }
      expect(await raise()).to.equal(0n);
    });

    it("lets every holder sell at or above the floor after it has risen", async () => {
      await pump();
      let rung = await raise();
      // keep stepping while the pool can
      for (let i = 0; i < 6; i++) { const r = await raise(); if (r === rung) break; rung = r; }
      expect(rung).to.be.gte(1n);
      const wallBottom = await x.lens.sqrtAt(floorTick(rung) + SPACING);

      for (const who of [x.alice, x.bob, x.carol, x.creator]) {
        const bal = await token.balanceOf(who.address);
        if (bal === 0n) continue;
        await token.connect(who).approve(await x.pad.getAddress(), bal);
        await x.pad.connect(who).sell(addr, bal, 0, later());
        const [, sqrtPrice] = await x.pad.state(addr);
        // currency0 is the native coin, so a higher sqrt price means a cheaper token.
        expect(sqrtPrice).to.be.lte(wallBottom);
      }
      for (const who of [x.alice, x.bob, x.carol]) expect(await token.balanceOf(who.address)).to.equal(0n);
    });

    it("holds through a long random run of buys, sells and checks: everyone can still exit at the floor", async () => {
      // Fixed seed so a failure can be replayed.
      let seed = 0x5eed1234;
      const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
      const users = [x.alice, x.bob, x.carol, x.stranger, x.creator];
      let lastRung = 0n;
      for (let i = 0; i < 120; i++) {
        const who = users[Math.floor(rnd() * users.length)];
        const bal = await token.balanceOf(who.address);
        if (rnd() < 0.58 || bal === 0n) {
          const amt = E((0.02 + rnd() * rnd() * 3).toFixed(4));
          await x.pad.connect(who).buy(addr, 0, later(), { value: amt });
        } else {
          const part = (bal * BigInt(1 + Math.floor(rnd() * 100))) / 100n;
          await token.connect(who).approve(await x.pad.getAddress(), part);
          await x.pad.connect(who).sell(addr, part, 0, later());
        }
        if (rnd() < 0.5) await wait(60 + Math.floor(rnd() * 400));
        if (rnd() < 0.2) await x.pad.sync(addr);
        const [p, sqrtPrice] = await x.pad.state(addr);
        expect(p.rung).to.be.gte(lastRung); // never down
        lastRung = p.rung;
        expect(sqrtPrice).to.be.lte(await x.lens.sqrtAt(floorTick(p.rung) + SPACING)); // never under the floor band
      }
      const rung = (await x.pad.state(addr))[0].rung;
      const wallBottom = await x.lens.sqrtAt(floorTick(rung) + SPACING);
      for (const who of users) {
        const bal = await token.balanceOf(who.address);
        if (bal === 0n) continue;
        await token.connect(who).approve(await x.pad.getAddress(), bal);
        await x.pad.connect(who).sell(addr, bal, 0, later());
        expect((await x.pad.state(addr))[1]).to.be.lte(wallBottom);
      }
      for (const who of users) expect(await token.balanceOf(who.address)).to.equal(0n);
      console.log(`        (random run ended on floor step ${rung})`);
    });

    it("the floor never moves down", async () => {
      await pump();
      const rung = await raise();
      for (const who of [x.alice, x.bob, x.carol]) {
        const bal = await token.balanceOf(who.address);
        await token.connect(who).approve(await x.pad.getAddress(), bal);
        await x.pad.connect(who).sell(addr, bal, 0, later());
      }
      expect(await raise()).to.be.gte(rung);
    });
  });

  describe("protocol admin", () => {
    it("only the admin can use the admin functions", async () => {
      const { address: addr } = await launch(x.pad, x.creator);
      const s = x.pad.connect(x.stranger);
      await expect(s.pause()).to.be.revertedWithCustomError(x.pad, "NotProtocolAdmin");
      await expect(s.resume()).to.be.revertedWithCustomError(x.pad, "NotProtocolAdmin");
      await expect(s.setFeeRecipient(x.stranger.address)).to.be.revertedWithCustomError(x.pad, "NotProtocolAdmin");
      await expect(s.setLpLock(0)).to.be.revertedWithCustomError(x.pad, "NotProtocolAdmin");
      await expect(s.collect(addr, 10000, x.stranger.address)).to.be.revertedWithCustomError(x.pad, "NotProtocolAdmin");
      // The creator is not the admin either.
      await expect(x.pad.connect(x.creator).collect(addr, 10000, x.creator.address)).to.be.revertedWithCustomError(x.pad, "NotProtocolAdmin");
    });

    it("pause stops new launches but not trading; resume turns launches back on", async () => {
      const { address: addr } = await launch(x.pad, x.creator);
      await expect(x.pad.connect(x.admin).pause()).to.emit(x.pad, "LaunchesPausedSet").withArgs(true);
      await expect(x.pad.connect(x.creator).create("B", "B", "", 0, { value: SEED })).to.be.revertedWithCustomError(x.pad, "LaunchesPaused");
      await x.pad.connect(x.alice).buy(addr, 0, later(), { value: E("0.2") });
      await expect(x.pad.connect(x.admin).resume()).to.emit(x.pad, "LaunchesPausedSet").withArgs(false);
      await launch(x.pad, x.creator, 0n, "B", "B");
    });

    it("setFeeRecipient moves the platform share and nothing else", async () => {
      const { address: addr } = await launch(x.pad, x.creator);
      await expect(x.pad.connect(x.admin).setFeeRecipient(ethers.ZeroAddress)).to.be.revertedWithCustomError(x.pad, "InvalidParams");
      await expect(x.pad.connect(x.admin).setFeeRecipient(x.carol.address)).to.emit(x.pad, "FeeRecipientSet").withArgs(x.carol.address);
      await x.pad.connect(x.alice).buy(addr, 0, later(), { value: E("3") });
      await wait(301); await x.pad.sync(addr);
      const fees = await x.pad.fees();
      const c0 = await ethers.provider.getBalance(x.carol.address);
      await x.pad.connect(x.stranger).claimFees();
      expect((await ethers.provider.getBalance(x.carol.address)) - c0).to.equal(fees);
    });

    it("setLpLock keeps collect away from tokens launched after it, until the lock ends", async () => {
      await expect(x.pad.connect(x.admin).setLpLock(366 * 24 * 3600)).to.be.revertedWithCustomError(x.pad, "InvalidParams");
      await expect(x.pad.connect(x.admin).setLpLock(7 * 24 * 3600)).to.emit(x.pad, "LpLockSet").withArgs(7 * 24 * 3600);
      const { address: addr } = await launch(x.pad, x.creator);
      await x.pad.connect(x.alice).buy(addr, 0, later(), { value: E("1") });
      await expect(x.pad.connect(x.admin).collect(addr, 5000, x.admin.address)).to.be.revertedWithCustomError(x.pad, "LiquidityLocked");
      await wait(7 * 24 * 3600 + 1);
      await x.pad.connect(x.admin).collect(addr, 5000, x.admin.address);
    });

    it("collect rejects bad parameters", async () => {
      const { address: addr } = await launch(x.pad, x.creator);
      const a = x.pad.connect(x.admin);
      await expect(a.collect(addr, 0, x.admin.address)).to.be.revertedWithCustomError(x.pad, "InvalidParams");
      await expect(a.collect(addr, 10001, x.admin.address)).to.be.revertedWithCustomError(x.pad, "InvalidParams");
      await expect(a.collect(addr, 5000, ethers.ZeroAddress)).to.be.revertedWithCustomError(x.pad, "InvalidParams");
      await expect(a.collect(x.alice.address, 5000, x.admin.address)).to.be.revertedWithCustomError(x.pad, "Unknown");
    });

    it("collect of half sends half the liquidity out and leaves the pool trading", async () => {
      const { token, address: addr } = await launch(x.pad, x.creator);
      for (const who of [x.alice, x.bob]) await x.pad.connect(who).buy(addr, 0, later(), { value: E("2") });
      const inPool0 = await ethers.provider.getBalance(await x.vault.getAddress());
      const n0 = await ethers.provider.getBalance(x.carol.address);
      const t0 = await token.balanceOf(x.carol.address);
      await expect(x.pad.connect(x.admin).collect(addr, 5000, x.carol.address)).to.emit(x.pad, "Collected");
      const native = (await ethers.provider.getBalance(x.carol.address)) - n0;
      const tokens = (await token.balanceOf(x.carol.address)) - t0;
      expect(native).to.be.gt(0n);
      expect(tokens).to.be.gt(0n);
      // About half of the native coin that was in the pool left it.
      expect(near(native, inPool0 / 2n, 300)).to.equal(true, `took ${ethers.formatEther(native)} of ${ethers.formatEther(inPool0)}`);

      // Trading and the periodic sync still work on what is left.
      await x.pad.connect(x.carol).buy(addr, 0, later(), { value: E("0.3") });
      await wait(301); await x.pad.sync(addr);
      const bal = await token.balanceOf(x.alice.address);
      await token.connect(x.alice).approve(await x.pad.getAddress(), bal / 4n);
      await x.pad.connect(x.alice).sell(addr, bal / 4n, 0, later());
    });

    it("collect of everything empties the pool: holders can no longer sell into it", async () => {
      const { token, address: addr } = await launch(x.pad, x.creator);
      for (const who of [x.alice, x.bob]) await x.pad.connect(who).buy(addr, 0, later(), { value: E("2") });
      await x.pad.connect(x.admin).collect(addr, 10000, x.carol.address);
      const bal = await token.balanceOf(x.alice.address);
      await token.connect(x.alice).approve(await x.pad.getAddress(), bal);
      await expect(x.pad.connect(x.alice).sell(addr, bal, 0, later())).to.be.reverted;
      // The periodic sync must not brick on an emptied pool.
      await wait(301); await x.pad.sync(addr);
    });
  });
});
