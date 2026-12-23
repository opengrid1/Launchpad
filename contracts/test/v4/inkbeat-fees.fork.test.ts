import { expect } from "chai";
import { ethers, network } from "hardhat";
import dep from "../../deployments/ink-inkbeat.json";

// InkbeatFees on a fork of Ink at a recent block, against the launchpad's own deployed contracts and its real
// official coin: the exact contracts it will work with.
//   FORK=1 BASE_FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://rpc-gel.inkonchain.com ROBINHOOD_CHAIN_ID=57073 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/inkbeat-fees.fork.test.ts
const E = ethers.parseEther;
const ETH = ethers.ZeroAddress;
const PAY = 0, BURN_COIN = 1, BURN_OFFICIAL = 2;
const OFFICIAL = dep.officialCoin.address;

describe("InkbeatFees (fork of Ink): programmable creator and platform fees", function () {
  this.timeout(1_800_000);
  let alice: any, bob: any, carol: any, dave: any, erin: any, admin: any;
  let factory: any, router: any, hook: any, fees: any, feesAddr: string, official: any;

  const wait = async (seconds: number) => { await network.provider.send("evm_increaseTime", [seconds]); await network.provider.send("evm_mine", []); };
  const bal = (a: string) => ethers.provider.getBalance(a) as Promise<bigint>;
  const coinAt = (a: string) => ethers.getContractAt("InkbeatToken", a);
  const share = (to: string, bps: number, kind: number) => ({ to, bps, kind });
  const params = (taxBps = 300, pair = ETH) => ({ name: "Fees Test", symbol: "FEEST", metadataURI: "{}", pair, taxBps });
  const salt = () => ethers.hexlify(ethers.randomBytes(32));
  /** Launch through the fees contract and return the coin. */
  async function launch(who: any, shares: any[], partner: string, value = 0n) {
    const rc = await (await fees.connect(who).launch(params(), salt(), shares, partner, { value })).wait();
    const made = rc.logs.map((l: any) => { try { return fees.interface.parseLog(l); } catch { return null; } }).find((e: any) => e && e.name === "Launched");
    return coinAt(made.args.coin);
  }
  const events = (rc: any, name: string) => rc.logs.map((l: any) => { try { return fees.interface.parseLog(l); } catch { return null; } }).filter((e: any) => e && e.name === name).map((e: any) => e.args);

  before(async () => {
    [alice, bob, carol, dave, erin] = await ethers.getSigners();
    factory = await ethers.getContractAt("InkbeatFactory", dep.contracts.factory);
    router = await ethers.getContractAt("InkbeatRouter", dep.contracts.router);
    hook = await ethers.getContractAt("InkbeatHook", dep.contracts.hook);
    official = await coinAt(OFFICIAL);
    // The launchpad's real admin wallet, to do what only it can.
    await network.provider.send("hardhat_impersonateAccount", [dep.admin]);
    await network.provider.send("hardhat_setBalance", [dep.admin, "0x56BC75E2D63100000"]);
    admin = await ethers.getSigner(dep.admin);
    fees = await (await ethers.getContractFactory("InkbeatFees")).deploy(dep.contracts.factory, dep.contracts.router, OFFICIAL, dep.contracts.router, dep.admin, 5_000);
    await fees.waitForDeployment();
    feesAddr = await fees.getAddress();
  });

  it("a launch through it: the launcher gets the first buy and owns the fee; the fee is paid out as divided", async () => {
    const coin = await launch(alice, [share(dave.address, 5_000, PAY), share(ETH, 3_000, BURN_COIN), share(ETH, 2_000, BURN_OFFICIAL)], carol.address, E("0.05"));
    const addr = await coin.getAddress();
    expect(await coin.creator()).to.equal(feesAddr);
    expect(await fees.feeOwner(addr)).to.equal(alice.address);
    expect(await fees.partnerOf(addr)).to.equal(carol.address);
    expect(await coin.balanceOf(alice.address), "the first buy's coins are the launcher's").to.be.gt(0n);
    expect(await coin.balanceOf(feesAddr)).to.equal(0n);
    // A coin's fee starts at 99% and falls for 20 seconds: no buyback is made that soon after its launch.
    await expect(fees.connect(erin).buyback(addr)).to.be.revertedWithCustomError(fees, "NothingToDo"); // and there is no pot yet
    // The first buy paid the coin's own 3%, with no launch surcharge.
    expect((await coin.totalReserveFees()) + (await coin.totalCreatorFees()) + (await coin.totalPlatformFees())).to.be.closeTo(E("0.0015"), E("0.0000001"));

    await wait(60);
    await (await router.connect(bob).buy(addr, "0x", 0, { value: E("2") })).wait();
    const due = (await coin.creatorFees()) as bigint;
    expect(due).to.be.closeTo((E("2.05") * 3n * 5n) / 10_000n, E("0.000001")); // 5% of 3% of 2.05 ETH
    const d0 = await bal(dave.address);
    const rc = await (await fees.connect(erin).distribute(addr)).wait(); // anyone may call
    console.log("      distribute gas", rc.gasUsed.toString(), "| creator fees", ethers.formatEther(due));
    expect(events(rc, "Distributed")[0].amount).to.equal(due);
    expect((await bal(dave.address)) - d0).to.equal((due * 5_000n) / 10_000n);
    expect(await fees.burnPot(addr)).to.equal((due * 3_000n) / 10_000n);
    const officialPot = (await fees.burnPot(OFFICIAL)) as bigint;
    expect(officialPot).to.equal(due - (due * 5_000n) / 10_000n - (due * 3_000n) / 10_000n);
    expect(await coin.creatorFees()).to.equal(0n);
    expect(await bal(feesAddr), "it holds the two pots and nothing else").to.equal((await fees.burnPot(addr)) + officialPot);
    await expect(fees.connect(erin).distribute(addr)).to.be.revertedWithCustomError(fees, "NothingToDo");

    // The buybacks: the coin's own pot buys the coin and burns it; the other buys the official coin and burns that.
    const s0 = (await coin.totalSupply()) as bigint, pot = (await fees.burnPot(addr)) as bigint;
    const b1 = await (await fees.connect(erin).buyback(addr)).wait();
    const burned = events(b1, "BoughtAndBurned")[0];
    console.log("      buyback gas", b1.gasUsed.toString(), "| spent", ethers.formatEther(burned.ethSpent), "ETH, burned", ethers.formatEther(burned.coinsBurned), "coins");
    expect(burned.ethSpent).to.equal(pot); // under the limit of one buyback, so all of it
    expect(s0 - ((await coin.totalSupply()) as bigint)).to.equal(burned.coinsBurned);
    expect(burned.coinsBurned).to.be.gt(0n);
    expect(await fees.burnPot(addr)).to.equal(0n);
    expect(await coin.balanceOf(feesAddr)).to.equal(0n);
    const o0 = (await official.totalSupply()) as bigint;
    const b2 = await (await fees.connect(erin).buyback(OFFICIAL)).wait();
    expect(o0 - ((await official.totalSupply()) as bigint)).to.equal(events(b2, "BoughtAndBurned")[0].coinsBurned);
    expect(events(b2, "BoughtAndBurned")[0].coinsBurned).to.be.gt(0n);
    expect(await bal(feesAddr)).to.equal(0n);
  });

  it("nobody can launch someone else's coin first: the same salt from another wallet makes another coin", async () => {
    const p = params(), same = salt(), shares = [share(alice.address, 10_000, PAY)];
    const mine = await fees.connect(alice).launch.staticCall(p, same, shares, ETH);
    const theirs = await fees.connect(bob).launch.staticCall(p, same, shares, ETH);
    expect(mine).to.not.equal(theirs);
    await (await fees.connect(bob).launch(p, same, shares, ETH)).wait(); // someone gets in first with the same salt
    await (await fees.connect(alice).launch(p, same, shares, ETH)).wait(); // and it changes nothing for the first wallet
    expect(await fees.feeOwner(mine)).to.equal(alice.address);
    expect(await fees.feeOwner(theirs)).to.equal(bob.address);
    // And a pot cannot be spent in a coin's first minute.
    const coin = await launch(alice, [share(ETH, 10_000, BURN_COIN)], ETH, E("1"));
    const addr = await coin.getAddress();
    await (await fees.connect(erin).distribute(addr)).wait();
    expect(await fees.burnPot(addr)).to.be.gt(0n);
    await expect(fees.connect(erin).buyback(addr)).to.be.revertedWithCustomError(fees, "TooSoon");
    await wait(60);
    await (await fees.connect(erin).buyback(addr)).wait();
    expect(await fees.burnPot(addr)).to.equal(0n);
  });

  it("the platform's fee, once the admin points it here: the partner's share, the flywheel's, the treasury's", async () => {
    const coin = await launch(alice, [share(alice.address, 10_000, PAY)], carol.address, E("0.02"));
    const addr = await coin.getAddress();
    await wait(30);
    await (await router.connect(bob).buy(addr, "0x", 0, { value: E("1") })).wait();
    await (await factory.connect(admin).setFeeRecipient(feesAddr)).wait();
    await (await fees.connect(admin).setPartner(carol.address, 2_500)).wait();
    const platform = (await coin.platformFees()) as bigint;
    expect(platform).to.be.gt(0n);
    await (await factory.connect(erin).pushPlatformFees([addr])).wait();
    expect(await fees.platformIn(addr), "marked with the coin it came from").to.equal(platform);
    const c0 = await bal(carol.address), t0 = await bal(dep.admin), f0 = (await fees.burnPot(OFFICIAL)) as bigint;
    const rc = await (await fees.connect(erin).settle(addr)).wait();
    const toPartner = (platform * 2_500n) / 10_000n, toFlywheel = ((platform - toPartner) * 5_000n) / 10_000n, toTreasury = platform - toPartner - toFlywheel;
    console.log("      platform fee", ethers.formatEther(platform), "→ partner", ethers.formatEther(toPartner), "flywheel", ethers.formatEther(toFlywheel), "treasury", ethers.formatEther(toTreasury));
    expect((await bal(carol.address)) - c0).to.equal(toPartner);
    expect(((await fees.burnPot(OFFICIAL)) as bigint) - f0).to.equal(toFlywheel);
    expect((await bal(dep.admin)) - t0).to.equal(toTreasury);
    expect(events(rc, "PlatformSettled")[0].toPartner).to.equal(toPartner);
    expect(await fees.platformIn(addr)).to.equal(0n);

    // A coin launched straight on the factory, like the official coin, has no partner: flywheel and treasury only.
    const own = (await official.platformFees()) as bigint;
    if (own > 0n) {
      await (await factory.connect(erin).pushPlatformFees([OFFICIAL])).wait();
      const f1 = (await fees.burnPot(OFFICIAL)) as bigint, t1 = await bal(dep.admin);
      await (await fees.connect(erin).settle(OFFICIAL)).wait();
      expect(((await fees.burnPot(OFFICIAL)) as bigint) - f1).to.equal((own * 5_000n) / 10_000n);
      expect((await bal(dep.admin)) - t1).to.equal(own - (own * 5_000n) / 10_000n);
    }
    // The creator's fee of that coin still goes where its owner said, untouched by any of this.
    const a0 = await bal(alice.address), due = (await coin.creatorFees()) as bigint;
    await (await fees.connect(erin).distribute(addr)).wait();
    expect((await bal(alice.address)) - a0).to.equal(due);
    // An unapproved partner gets nothing; ETH from an address that is no coin goes to the flywheel.
    await (await fees.connect(admin).setPartner(carol.address, 0)).wait();
    await (await erin.sendTransaction({ to: feesAddr, value: E("0.001") })).wait();
    const f2 = (await fees.burnPot(OFFICIAL)) as bigint;
    await (await fees.connect(bob).settle(erin.address)).wait();
    expect(((await fees.burnPot(OFFICIAL)) as bigint) - f2).to.equal(E("0.001"));
  });

  it("the division: only its owner changes it, it can be handed on, and it can be locked for good", async () => {
    const coin = await launch(alice, [share(alice.address, 10_000, PAY)], ETH);
    const addr = await coin.getAddress();
    const next = [share(dave.address, 2_500, PAY), share(ETH, 7_500, BURN_COIN)];
    await expect(fees.connect(bob).setShares(addr, next)).to.be.revertedWithCustomError(fees, "NotFeeOwner");
    for (const bad of [
      [], // none
      [share(dave.address, 9_999, PAY)], // not the whole
      [share(dave.address, 5_000, PAY), share(dave.address, 5_001, PAY)], // more than the whole
      [share(ETH, 10_000, PAY)], // paid to nobody
      [share(dave.address, 10_000, 3)], // no such kind
      [share(dave.address, 10_000, PAY), share(dave.address, 0, PAY)], // an empty share
      Array.from({ length: 11 }, (_, i) => share(dave.address, i === 0 ? 9_000 : 100, PAY)), // eleven
    ]) await expect(fees.connect(alice).setShares(addr, bad)).to.be.revertedWithCustomError(fees, "BadShares");
    await (await fees.connect(alice).setShares(addr, next)).wait();
    expect((await fees.sharesOf(addr)).map((s: any) => [s.to, Number(s.bps), Number(s.kind)])).to.deep.equal([[dave.address, 2_500, PAY], [ETH, 7_500, BURN_COIN]]);
    await (await fees.connect(alice).setFeeOwner(addr, bob.address)).wait();
    await expect(fees.connect(alice).setShares(addr, next)).to.be.revertedWithCustomError(fees, "NotFeeOwner");
    await (await fees.connect(bob).lockShares(addr)).wait();
    await expect(fees.connect(bob).setShares(addr, next)).to.be.revertedWithCustomError(fees, "Locked");
    // The division in force is the one that pays.
    await wait(30);
    await (await router.connect(carol).buy(addr, "0x", 0, { value: E("1") })).wait();
    const due = (await coin.creatorFees()) as bigint, d0 = await bal(dave.address);
    await (await fees.connect(erin).distribute(addr)).wait();
    expect((await bal(dave.address)) - d0).to.equal((due * 2_500n) / 10_000n);
    expect(await fees.burnPot(addr)).to.equal(due - (due * 2_500n) / 10_000n);
  });

  it("a recipient that cannot be paid does not hold up the others; a buyback is small and spaced", async () => {
    // The pool hook takes no plain ETH: as a recipient it stands for any contract that refuses a payment.
    const coin = await launch(alice, [share(dep.contracts.hook, 4_000, PAY), share(dave.address, 2_000, PAY), share(ETH, 4_000, BURN_COIN)], ETH);
    const addr = await coin.getAddress();
    await wait(60);
    for (let i = 0; i < 4; i++) await (await router.connect(bob).buy(addr, "0x", 0, { value: E("5") })).wait(); // 20 ETH: a pot above one buyback
    const due = (await coin.creatorFees()) as bigint, d0 = await bal(dave.address);
    await (await fees.connect(erin).distribute(addr)).wait();
    expect(await fees.owed(dep.contracts.hook)).to.equal((due * 4_000n) / 10_000n);
    expect((await bal(dave.address)) - d0).to.equal((due * 2_000n) / 10_000n);
    const pot = (await fees.burnPot(addr)) as bigint;
    expect(pot).to.be.gt(E("0.003"));
    const b = await (await fees.connect(erin).buyback(addr)).wait();
    expect(events(b, "BoughtAndBurned")[0].ethSpent).to.equal(E("0.003"));
    expect(await fees.burnPot(addr)).to.equal(pot - E("0.003"));
    // What the hook could not be paid can be pushed to it by anyone; it still refuses, and the credit stays.
    await expect(fees.connect(erin).withdrawFor(dep.contracts.hook)).to.be.reverted;
    expect(await fees.owed(dep.contracts.hook)).to.equal((due * 4_000n) / 10_000n);
    await expect(fees.connect(erin).buyback(addr)).to.be.revertedWithCustomError(fees, "TooSoon");
    await wait(60);
    await (await fees.connect(erin).buyback(addr)).wait();

    // Buying ahead of a buyback and selling after it costs more in fees than the buyback gives.
    await wait(60);
    const snap = await network.provider.send("evm_snapshot", []);
    const before = await bal(carol.address);
    const r1 = await (await router.connect(carol).buy(addr, "0x", 0, { value: E("1") })).wait();
    const got = (await coin.balanceOf(carol.address)) as bigint;
    if (((await fees.burnPot(addr)) as bigint) > 0n) await (await fees.connect(erin).buyback(addr)).wait();
    const r2 = await (await coin.connect(carol).approve(dep.contracts.router, got)).wait();
    const r3 = await (await router.connect(carol).sell(addr, got, "0x", 0)).wait();
    const lost = before - (await bal(carol.address)) - [r1, r2, r3].reduce((n: bigint, r: any) => n + r.gasUsed * r.gasPrice, 0n);
    console.log("      buying 1 ETH ahead of a buyback and selling after it lost", ethers.formatEther(lost), "ETH");
    expect(lost).to.be.gt(0n);
    await network.provider.send("evm_revert", [snap]);
  });

  it("a token that arrives (a stock coin's platform fee) is passed on to the treasury whole", async () => {
    // Wrapped ETH stands for any token: the fee of a coin paired with a stock arrives as a plain transfer like this one.
    const weth = new ethers.Contract("0x4200000000000000000000000000000000000006", ["function deposit() payable", "function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"], bob);
    await (await weth.deposit({ value: E("0.5") })).wait();
    await (await weth.transfer(feesAddr, E("0.5"))).wait();
    const treasury = await fees.treasury(), t0 = (await weth.balanceOf(treasury)) as bigint;
    await (await fees.connect(erin).sweep(await weth.getAddress())).wait();
    expect(((await weth.balanceOf(treasury)) as bigint) - t0).to.equal(E("0.5"));
    expect(await weth.balanceOf(feesAddr)).to.equal(0n);
    await expect(fees.connect(erin).sweep(await weth.getAddress())).to.be.revertedWithCustomError(fees, "NothingToDo");
    // The real case, if the launchpad has a stock coin with a fee waiting: its fee, pushed here, reaches the treasury.
    const n = Number(await factory.totalTokens());
    for (let i = 0; i < n; i++) {
      const c = await coinAt(await factory.allTokens(i)), pair = await c.pairAsset();
      if (pair === ETH || ((await c.platformFees()) as bigint) === 0n) continue;
      if ((await factory.feeRecipient()) !== feesAddr) await (await factory.connect(admin).setFeeRecipient(feesAddr)).wait();
      const stock = new ethers.Contract(pair, ["function balanceOf(address) view returns (uint256)"], ethers.provider);
      const due = (await c.platformFees()) as bigint, s0 = (await stock.balanceOf(treasury)) as bigint;
      await (await factory.connect(erin).pushPlatformFees([await c.getAddress()])).wait();
      expect(await stock.balanceOf(feesAddr)).to.equal(due);
      await (await fees.connect(erin).sweep(pair)).wait();
      expect(((await stock.balanceOf(treasury)) as bigint) - s0).to.equal(due);
      console.log("      a live stock coin's platform fee,", ethers.formatEther(due), "of its stock, reached the treasury");
    }
    // A division cannot pay the fees contract itself, and the setters cannot be entered from inside a payment.
    const coin = await launch(alice, [share(alice.address, 10_000, PAY)], ETH);
    await expect(fees.connect(alice).setShares(await coin.getAddress(), [share(feesAddr, 10_000, PAY)])).to.be.revertedWithCustomError(fees, "BadShares");
    await expect(fees.connect(admin).setPlatformSplit(5_000, feesAddr)).to.be.revertedWithCustomError(fees, "BadShares");
    // It will not be deployed with a coin that is not the factory's, or a router that is another factory's.
    const F = await ethers.getContractFactory("InkbeatFees");
    await expect(F.deploy(dep.contracts.factory, dep.contracts.router, alice.address, dep.contracts.router, dep.admin, 5_000)).to.be.revertedWithCustomError(fees, "BadSetup");
  });

  it("what it refuses: stock pairs, coins not launched here, and anyone but the admin setting the platform's division", async () => {
    const stock = "0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5"; // wNVDAx, an approved pair
    await expect(fees.connect(alice).launch(params(300, stock), salt(), [share(alice.address, 10_000, PAY)], ETH)).to.be.revertedWithCustomError(fees, "EthPairsOnly");
    await expect(fees.connect(alice).launch(params(), salt(), [share(alice.address, 9_000, PAY)], ETH)).to.be.revertedWithCustomError(fees, "BadShares");
    await expect(fees.connect(erin).distribute(OFFICIAL)).to.be.revertedWithCustomError(fees, "NotLaunchedHere");
    await expect(fees.connect(alice).setPartner(alice.address, 2_500)).to.be.revertedWithCustomError(fees, "NotAdmin");
    await expect(fees.connect(alice).setPlatformSplit(0, alice.address)).to.be.revertedWithCustomError(fees, "NotAdmin");
    await expect(fees.connect(admin).setPartner(carol.address, 5_001)).to.be.revertedWithCustomError(fees, "BadShares");
    await expect(fees.connect(erin).settle(dave.address)).to.be.revertedWithCustomError(fees, "NothingToDo");
    await expect(fees.connect(erin).withdraw()).to.be.revertedWithCustomError(fees, "NothingToDo");
    await (await fees.connect(admin).setPlatformSplit(10_000, dave.address)).wait();
    expect(await fees.flywheelBps()).to.equal(10_000n);
    expect(await fees.treasury()).to.equal(dave.address);
    void hook;
  });
});
