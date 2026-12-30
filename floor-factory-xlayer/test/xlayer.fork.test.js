// The launchpad on a copy of X Layer mainnet: deployed the way scripts/deploy-xlayer.js deploys it,
// through the deterministic deployment proxy, onto X Layer's own Uniswap v4 PoolManager, with OKB as
// the native coin and the chain's real limit on contract size.
//
//   FORK=1 npx hardhat test test/xlayer.fork.test.js
const { expect } = require("chai");
const hre = require("hardhat");
const { ethers } = hre;
const { XLAYER, FLAGS, startTickFor, capAt, okbUsd, mine } = require("../scripts/lib");

const later = () => BigInt(Math.floor(Date.now() / 1000)) + 10n ** 9n;
const wait = async (seconds) => { await hre.network.provider.send("evm_increaseTime", [seconds]); await hre.network.provider.send("evm_mine"); };
const near = (a, b, tolBps) => { const d = a > b ? a - b : b - a; return d * 10000n <= (a > b ? a : b) * BigInt(tolBps); };
const SEED = 10n ** 12n;

(process.env.FORK ? describe : describe.skip)("FloorFactory on a fork of X Layer", function () {
  let pad, deployer, admin, treasury, creator, alice, bob, carol, stranger, startTick, cap;
  // about one opening market cap of OKB, in wei: what it takes to move a new token a long way
  const caps = (n) => ethers.parseEther((cap * n).toFixed(6));

  async function launch(firstBuy = 0n) {
    const rc = await (await pad.connect(creator).create("Fork Token", "FORK", "ipfs://x", 0, { value: SEED + firstBuy })).wait();
    const ev = rc.logs.map((l) => { try { return pad.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "Created");
    return { token: await ethers.getContractAt("FloorToken", ev.args.token), addr: ev.args.token };
  }

  before(async () => {
    [deployer, admin, treasury, creator, alice, bob, carol, stranger] = await ethers.getSigners();
    expect((await ethers.provider.getNetwork()).chainId).to.equal(XLAYER.chainId);
    expect(await ethers.provider.getCode(XLAYER.manager)).to.not.equal("0x");
    expect(await ethers.provider.getCode(XLAYER.create2)).to.not.equal("0x");
    const { price } = await okbUsd(ethers.provider);
    startTick = startTickFor(5000 / price);
    cap = capAt(startTick);
    const F = await ethers.getContractFactory("FloorFactory");
    const { salt, address, initcode } = mine(F.bytecode, XLAYER.manager, startTick, treasury.address, admin.address);
    await (await deployer.sendTransaction({ to: XLAYER.create2, data: ethers.concat([salt, initcode]) })).wait();
    expect(await ethers.provider.getCode(address)).to.not.equal("0x", "the chain refused the contract");
    pad = F.attach(address);
  });

  it("is deployed under the size limit, at an address carrying its two hook permissions", async () => {
    const size = ((await ethers.provider.getCode(await pad.getAddress())).length - 2) / 2;
    expect(size).to.be.lte(24576);
    expect(BigInt(await pad.getAddress()) & 0x3fffn).to.equal(FLAGS);
    expect(await pad.manager()).to.equal(XLAYER.manager);
    expect(await pad.admin()).to.equal(admin.address);
    expect(await pad.feeRecipient()).to.equal(treasury.address);
    expect(await pad.FEE()).to.equal(300n);
    expect(await pad.lpLock()).to.equal(0n);
  });

  it("launches a token into a pool of X Layer's PoolManager, and the creator's buy is capped at 3%", async () => {
    const { token, addr } = await launch(caps(0.01));
    const got = await token.balanceOf(creator.address);
    expect(got).to.be.gt(0n);
    expect(got).to.be.lte((10n ** 27n * 3n) / 100n);
    const [p] = await pad.state(addr);
    expect(p.creator).to.equal(creator.address);
    expect(p.rung).to.equal(0n);
    await expect(pad.connect(creator).create("Too Much", "MUCH", "ipfs://x", 0, { value: SEED + caps(0.2) })).to.be.reverted;
  });

  it("a small round trip in OKB costs the 3% fee twice", async () => {
    const { token, addr } = await launch();
    const spend = caps(0.0001);
    await pad.connect(alice).buy(addr, 0, later(), { value: spend });
    const bal = await token.balanceOf(alice.address);
    await token.connect(alice).approve(await pad.getAddress(), bal);
    const before = await ethers.provider.getBalance(alice.address);
    const rc = await (await pad.connect(alice).sell(addr, bal, 0, later())).wait();
    const got = (await ethers.provider.getBalance(alice.address)) - before + rc.gasUsed * rc.gasPrice;
    expect(near(got, (spend * 9409n) / 10000n, 50)).to.equal(true, `got ${ethers.formatEther(got)} of ${ethers.formatEther(spend)}`);
  });

  it("pays a third of the fee to the platform and a third to the creator, in OKB", async () => {
    const { addr } = await launch();
    const t0 = await ethers.provider.getBalance(treasury.address);
    const spend = caps(1);
    await pad.connect(alice).buy(addr, 0, later(), { value: spend });
    await pad.sync(addr);
    await pad.claimFees();
    const platform = (await ethers.provider.getBalance(treasury.address)) - t0;
    const [p] = await pad.state(addr);
    expect(near(platform, spend / 100n, 200)).to.equal(true, `platform got ${ethers.formatEther(platform)}`);
    expect(near(p.creatorFunds, spend / 100n, 200)).to.equal(true, `creator has ${ethers.formatEther(p.creatorFunds)}`);
    const c0 = await ethers.provider.getBalance(carol.address);
    await pad.connect(creator).withdrawTreasury(addr, p.creatorFunds, carol.address);
    expect((await ethers.provider.getBalance(carol.address)) - c0).to.equal(p.creatorFunds);
  });

  it("the floor rises once the price has held, and every holder can then sell at or above it", async () => {
    const { token, addr } = await launch();
    for (const who of [alice, bob, carol]) await pad.connect(who).buy(addr, 0, later(), { value: caps(1) });
    await wait(301); await pad.sync(addr);
    await wait(301); await pad.sync(addr);
    const [p] = await pad.state(addr);
    expect(p.rung).to.be.gte(1n);
    for (const who of [alice, bob, carol]) {
      const bal = await token.balanceOf(who.address);
      await token.connect(who).approve(await pad.getAddress(), bal);
      await pad.connect(who).sell(addr, bal, 0, later());
      expect(await token.balanceOf(who.address)).to.equal(0n);
    }
    const [q, sqrtPrice] = await pad.state(addr);
    expect(q.rung).to.be.gte(p.rung);
    // The token is currency1, so a higher sqrt price is a cheaper token. The floor is a wall one tick
    // spacing wide: with everything sold, the price ended inside the wall, never under its bottom.
    const lens = await (await ethers.getContractFactory("TickLens")).deploy();
    expect(sqrtPrice).to.be.lte(await lens.sqrtAt(startTick - Number(q.rung) * 2220 + 60));
  });

  it("only the admin can pause, set the fee recipient, set the lock and collect", async () => {
    const { addr } = await launch();
    for (const call of [pad.connect(stranger).pause(), pad.connect(stranger).resume(), pad.connect(stranger).setFeeRecipient(stranger.address), pad.connect(stranger).setLpLock(60), pad.connect(stranger).collect(addr, 10000, stranger.address)]) {
      await expect(call).to.be.revertedWithCustomError(pad, "NotProtocolAdmin");
    }
    await pad.connect(admin).pause();
    await expect(pad.connect(creator).create("Paused", "P", "ipfs://x", 0, { value: SEED })).to.be.revertedWithCustomError(pad, "LaunchesPaused");
    await pad.connect(alice).buy(addr, 0, later(), { value: caps(0.01) }); // trading goes on
    await pad.connect(admin).resume();
  });

  it("collect takes the OKB behind the floor: after it, holders cannot sell into the pool", async () => {
    const { token, addr } = await launch();
    for (const who of [alice, bob]) await pad.connect(who).buy(addr, 0, later(), { value: caps(0.5) });
    const n0 = await ethers.provider.getBalance(carol.address);
    await expect(pad.connect(admin).collect(addr, 10000, carol.address)).to.emit(pad, "Collected");
    const native = (await ethers.provider.getBalance(carol.address)) - n0;
    // what the two buyers paid, less the fee's platform and creator thirds
    expect(near(native, (caps(1) * 98n) / 100n, 100)).to.equal(true, `took ${ethers.formatEther(native)}`);
    const bal = await token.balanceOf(alice.address);
    await token.connect(alice).approve(await pad.getAddress(), bal);
    await expect(pad.connect(alice).sell(addr, bal, 0, later())).to.be.reverted;
  });

  it("a lock set by the admin keeps collect away from tokens launched after it, until it ends", async () => {
    await pad.connect(admin).setLpLock(3600);
    const { addr } = await launch();
    await pad.connect(alice).buy(addr, 0, later(), { value: caps(0.1) });
    await expect(pad.connect(admin).collect(addr, 10000, admin.address)).to.be.revertedWithCustomError(pad, "LiquidityLocked");
    await wait(3601);
    await pad.connect(admin).collect(addr, 10000, admin.address);
    await pad.connect(admin).setLpLock(0);
  });
});
