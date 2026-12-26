import { expect } from "chai";
import { ethers } from "hardhat";
import { deployPad, launch, buy, sell, E, Pad } from "./fixture";

// PadFactoryPermanent: launch liquidity stays where a launch puts it. There is no function that takes it out,
// for the admin or anyone else, and everything else a launchpad does still works.
describe("Pad with permanent launch liquidity", function () {
  this.timeout(600_000);
  let p: Pad;

  beforeEach(async () => {
    p = await deployPad({ factory: "PadFactoryPermanent", minLpLock: 0 });
  });

  it("has no function that takes liquidity out or sets a lock", async () => {
    const names = p.factory.interface.fragments.filter((f: any) => f.type === "function").map((f: any) => f.name);
    for (const gone of ["collect", "collectMarket", "setLpLock", "lpLock", "lpUnlockAt", "lp", "lpTokenId", "MIN_LP_LOCK", "MAX_LP_LOCK"]) {
      expect(names, gone).to.not.include(gone);
    }
    // and not just by name: the code answers none of their selectors
    const code = (await ethers.provider.getCode(p.FACTORY)).toLowerCase();
    for (const sig of ["collect(address,uint16,address)", "collectMarket(address,address,uint16,address)", "setLpLock(uint32)", "lpUnlockAt(address)", "lpLock()"]) {
      expect(code, sig).to.not.include(ethers.id(sig).slice(2, 10));
    }
  });

  it("the admin cannot take liquidity out by calling the old functions", async () => {
    const { addr } = await launch(p);
    await buy(p, p.alice, addr, E(1));
    const before = (await p.factory.positions(addr)).liquidity;
    const old = new ethers.Interface([
      "function collect(address token, uint16 liquidityBps, address recipient)",
      "function collectMarket(address token, address quote, uint16 liquidityBps, address recipient)",
    ]);
    for (const data of [old.encodeFunctionData("collect", [addr, 10000, p.admin.address]), old.encodeFunctionData("collectMarket", [addr, p.WETH, 10000, p.admin.address])]) {
      await expect(p.admin.sendTransaction({ to: p.FACTORY, data })).to.be.reverted;
      await expect(p.deployer.sendTransaction({ to: p.FACTORY, data })).to.be.reverted;
    }
    expect((await p.factory.positions(addr)).liquidity).to.equal(before);
  });

  it("nobody but the pool manager can reach the factory's callback, and it has no removing action", async () => {
    const coder = ethers.AbiCoder.defaultAbiCoder();
    for (const action of [0, 1, 2, 3]) {
      await expect(p.factory.connect(p.admin).unlockCallback(coder.encode(["uint8", "bytes"], [action, "0x"]))).to.be.revertedWith("not pool manager");
    }
  });

  it("launches, trades and pays fees as before; the position never changes", async () => {
    const { coin, addr, id } = await launch(p);
    const pos0 = await p.factory.positions(addr);
    expect(pos0.liquidity).to.be.gt(0n);
    await buy(p, p.alice, addr, E(1));
    await buy(p, p.bob, addr, E(0.5));
    await sell(p, p.alice, coin, (await coin.balanceOf(p.alice.address)) / 2n);
    await ethers.provider.send("evm_increaseTime", [400 * 86400]); await ethers.provider.send("evm_mine", []); // more than a year on
    await sell(p, p.bob, coin, await coin.balanceOf(p.bob.address));
    const pos1 = await p.factory.positions(addr);
    expect(pos1.liquidity).to.equal(pos0.liquidity);
    expect(pos1.tickLower).to.equal(pos0.tickLower);
    expect(pos1.tickUpper).to.equal(pos0.tickUpper);
    // the creator's fees built up and are claimed
    const owed = await p.bank.creatorFees(id);
    expect(owed).to.be.gt(0n);
    const w0 = await p.weth.balanceOf(p.creator.address);
    await p.bank.connect(p.creator).claimCreatorFees(addr);
    expect((await p.weth.balanceOf(p.creator.address)) - w0).to.equal(owed);
  });

  it("the admin keeps what does not touch liquidity: pausing launches and the fee recipient", async () => {
    await expect(p.factory.connect(p.alice).pause()).to.be.revertedWithCustomError(p.factory, "NotProtocolAdmin");
    await p.factory.connect(p.admin).pause();
    await expect(launch(p)).to.be.revertedWithCustomError(p.factory, "LaunchesPaused");
    await p.factory.connect(p.admin).resume();
    const { addr } = await launch(p);
    await buy(p, p.alice, addr, E(0.2)); // trading was never paused
    await p.factory.connect(p.admin).setFeeRecipient(p.carol.address);
    expect(await p.factory.feeRecipient()).to.equal(p.carol.address);
  });

  it("cannot be deployed with a locker or a lock", async () => {
    await expect(deployPad({ factory: "PadFactoryPermanent", minLpLock: 600 })).to.be.revertedWith("permanent");
    await expect(deployPad({ factory: "PadFactoryPermanent", minLpLock: 0, lp: p.alice.address })).to.be.revertedWith("permanent");
  });
});
