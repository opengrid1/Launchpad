import { expect } from "chai";
import { ethers } from "hardhat";
import { deployPad, launch, buy, sell, E, Pad } from "./fixture";

// A deployment made with a lock of zero: launch liquidity is never locked. The admin can recover it at any
// moment, nobody else can, and such a deployment cannot be given a locker that would make it read as locked.
describe("Pad with no liquidity lock", function () {
  this.timeout(600_000);
  let p: Pad;

  beforeEach(async () => {
    p = await deployPad({ minLpLock: 0 });
  });

  it("has no lock: a coin unlocks at the moment it launches", async () => {
    expect(await p.factory.MIN_LP_LOCK()).to.equal(0n);
    expect(await p.factory.lpLock()).to.equal(0n);
    expect(await p.factory.lp()).to.equal(ethers.ZeroAddress);
    const { addr } = await launch(p);
    const at = (await ethers.provider.getBlock("latest"))!.timestamp;
    expect(await p.factory.lpUnlockAt(addr)).to.equal(BigInt(at));
  });

  it("the admin recovers launch liquidity straight after launch, and nobody else can", async () => {
    const { coin, addr } = await launch(p);
    await buy(p, p.alice, addr, E(2));
    const before = (await p.factory.positions(addr)).liquidity;
    await expect(p.factory.connect(p.alice).collect(addr, 5000, p.alice.address)).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
    await expect(p.factory.connect(p.creator).collect(addr, 5000, p.creator.address)).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
    await p.factory.connect(p.admin).collect(addr, 5000, p.carol.address); // no waiting
    expect((await p.factory.positions(addr)).liquidity).to.equal(before - before / 2n);
    expect(await p.weth.balanceOf(p.carol.address)).to.be.closeTo(E(0.99), E(0.001)); // half of the 1.98 ETH in the pool
    expect(await coin.balanceOf(p.carol.address)).to.be.gt(E(200_000_000));
    // the coin still trades on what is left
    await buy(p, p.bob, addr, E(0.2));
    await sell(p, p.bob, coin, await coin.balanceOf(p.bob.address));
    await p.factory.connect(p.admin).collect(addr, 10000, p.carol.address);
    expect((await p.factory.positions(addr)).liquidity).to.equal(0n);
  });

  it("the admin can still give later launches a lock, inside the contract's bounds", async () => {
    await expect(p.factory.connect(p.admin).setLpLock(366 * 86400)).to.be.revertedWithCustomError(p.factory, "InvalidParams");
    await p.factory.connect(p.admin).setLpLock(3600);
    const { addr } = await launch(p, { name: "Later", symbol: "LATER" });
    await expect(p.factory.connect(p.admin).collect(addr, 5000, p.carol.address)).to.be.revertedWithCustomError(p.factory, "LiquidityLocked");
    await p.factory.connect(p.admin).setLpLock(0);
    const free = await launch(p, { name: "Free", symbol: "FREE" });
    await p.factory.connect(p.admin).collect(free.addr, 5000, p.carol.address);
  });

  it("cannot be deployed with a locker: nothing may read as locked when it is not", async () => {
    await expect(deployPad({ minLpLock: 0, lp: p.alice.address })).to.be.revertedWith("lock");
    await expect(deployPad({ minLpLock: 60 })).to.be.revertedWith("lock"); // a lock, when there is one, is at least three minutes
  });
});
