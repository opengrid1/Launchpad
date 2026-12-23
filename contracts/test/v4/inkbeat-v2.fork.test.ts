import { expect } from "chai";
import { ethers, network } from "hardhat";
import dep from "../../deployments/ink-inkbeat.json";

// The second Inkbeat set on a fork of Ink: the same hook, coin and router, a factory that cannot take liquidity out
// (InkbeatFactoryV2), and the fees contract in front of it, buying the launchpad's real official coin on the first set.
//   FORK=1 BASE_FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://rpc-gel.inkonchain.com ROBINHOOD_CHAIN_ID=57073 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/inkbeat-v2.fork.test.ts
const POOL_MANAGER = "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const WETH = "0x4200000000000000000000000000000000000006";
const ROUTER02 = "0x177778F19E89dD1012BdBe603F144088A95C4B53";
const ETH = ethers.ZeroAddress;
const E = ethers.parseEther;
const PAY = 0, BURN_COIN = 1, BURN_OFFICIAL = 2;
const OFFICIAL = dep.officialCoin.address;
// beforeInitialize | beforeAddLiquidity | beforeSwap | afterSwap | beforeSwapReturnDelta | afterSwapReturnDelta
const HOOK_FLAGS = (1n << 13n) | (1n << 11n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;

describe("Inkbeat, second set (fork of Ink): liquidity that cannot be taken out, and programmable fees", function () {
  this.timeout(1_800_000);
  let deployer: any, alice: any, bob: any, carol: any, dave: any, erin: any, admin: any;
  let factory: any, router: any, hook: any, fees: any, feesAddr: string, factoryAddr: string, official: any;

  const wait = async (seconds: number) => { await network.provider.send("evm_increaseTime", [seconds]); await network.provider.send("evm_mine", []); };
  const bal = (a: string) => ethers.provider.getBalance(a) as Promise<bigint>;
  const coinAt = (a: string) => ethers.getContractAt("InkbeatToken", a);
  const share = (to: string, bps: number, kind: number) => ({ to, bps, kind });
  const params = (taxBps = 300) => ({ name: "Second Set", symbol: "SET2", metadataURI: "{}", pair: ETH, taxBps });
  const salt = () => ethers.hexlify(ethers.randomBytes(32));
  const parsed = (rc: any, c: any, name: string) => rc.logs.map((l: any) => { try { return c.interface.parseLog(l); } catch { return null; } }).filter((e: any) => e && e.name === name).map((e: any) => e.args);

  before(async () => {
    [deployer, alice, bob, carol, dave, erin] = await ethers.getSigners();
    await network.provider.send("hardhat_impersonateAccount", [dep.admin]);
    await network.provider.send("hardhat_setBalance", [dep.admin, "0x56BC75E2D63100000"]);
    admin = await ethers.getSigner(dep.admin);
    official = await coinAt(OFFICIAL);
    // The set, deployed as the deploy script deploys it: the deployer owns the factory until it renounces.
    const c2 = await (await ethers.getContractFactory("HookDeployer")).deploy();
    const c2Addr = await c2.getAddress();
    const Hook = await ethers.getContractFactory("InkbeatHook");
    const init = ethers.concat([Hook.bytecode, ethers.AbiCoder.defaultAbiCoder().encode(["address", "address"], [POOL_MANAGER, dep.admin])]);
    const hash = ethers.keccak256(init);
    let hookAddr = "", s = "";
    for (let i = 0n; i < 5_000_000n; i++) {
      s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
      hookAddr = ethers.getCreate2Address(c2Addr, s, hash);
      if ((BigInt(hookAddr) & FLAG_MASK) === HOOK_FLAGS) break;
    }
    await (await c2.deploy(s, init)).wait();
    hook = await ethers.getContractAt("InkbeatHook", hookAddr);
    const tokenDeployer = await (await ethers.getContractFactory("InkbeatTokenDeployer")).deploy();
    const price = await (await ethers.getContractAt("InkbeatFactory", dep.contracts.factory)).pairUsdPrice(ETH);
    factory = await (await ethers.getContractFactory("InkbeatFactoryV2")).deploy(deployer.address, dep.admin, POOL_MANAGER, hookAddr, await tokenDeployer.getAddress(), price);
    factoryAddr = await factory.getAddress();
    router = await (await ethers.getContractFactory("InkbeatRouter")).deploy(POOL_MANAGER, factoryAddr, WETH, ROUTER02);
    await (await factory.setConverter(await router.getAddress())).wait();
    await (await tokenDeployer.setFactory(factoryAddr)).wait();
    await (await hook.setFactory(factoryAddr)).wait();
    // The fees contract: this set's factory and router, and the official coin with the router of its own set.
    fees = await (await ethers.getContractFactory("InkbeatFees")).deploy(factoryAddr, await router.getAddress(), OFFICIAL, dep.contracts.router, dep.admin, 5_000);
    feesAddr = await fees.getAddress();
    // The deployer points the platform's fee at it, then gives up its rights.
    await (await factory.setFeeRecipient(feesAddr)).wait();
    await (await factory.renounceOwnership()).wait();
  });

  it("is wired as deployed: the platform's fee goes to the fees contract, and the deployer has no rights left", async () => {
    expect(await factory.feeRecipient()).to.equal(feesAddr);
    expect(await factory.owner()).to.equal(ethers.ZeroAddress);
    expect(await factory.admin()).to.equal(dep.admin);
    await expect(factory.connect(deployer).setFeeRecipient(deployer.address)).to.be.revertedWithCustomError(factory, "NotAdmin");
    expect(await fees.officialFactory()).to.equal(dep.contracts.factory);
    expect(await fees.officialRouter()).to.equal(dep.contracts.router);
  });

  it("a coin's launch liquidity cannot be taken out: the factory has no function for it, for the admin or anyone", async () => {
    const made = parsed(await (await factory.connect(alice).launch(params(200), salt(), "0x", { value: E("0.05") })).wait(), factory, "Launched")[0];
    const coin = await coinAt(made.token), addr = made.token as string;
    expect(await coin.creator()).to.equal(alice.address);
    expect(factory.interface.fragments.some((f: any) => f.name === "collect"), "no collect in the factory").to.equal(false);
    // Calling the first factory's collect on this one finds nothing to run, from the admin too.
    const v1 = await ethers.getContractAt("InkbeatFactory", factoryAddr);
    await expect(v1.connect(admin).collect(addr, 10_000, admin.address)).to.be.reverted;
    await expect(v1.connect(alice).collect(addr, 10_000, alice.address)).to.be.reverted;
    // Nobody else holds the position, and the hook lets only the factory add liquidity.
    const probe = await (await ethers.getContractFactory("LiquidityProbe")).deploy(POOL_MANAGER);
    const key = await factory.poolKeyOf(addr);
    const k = { currency0: key.currency0, currency1: key.currency1, fee: key.fee, tickSpacing: key.tickSpacing, hooks: key.hooks };
    const pos = await factory.positions(addr);
    await expect(probe.connect(bob).add(k, pos.tickLower, pos.tickUpper, -(pos.liquidity as bigint))).to.be.reverted;
    await expect(probe.connect(bob).add(k, pos.tickLower, pos.tickUpper, 10n ** 12n)).to.be.reverted;
    expect((await factory.positions(addr)).liquidity).to.equal(pos.liquidity);
    // The coin trades, and its reserve ticks, as on the first set.
    await wait(30);
    await (await router.connect(bob).buy(addr, "0x", 0, { value: E("1") })).wait();
    const got = (await coin.balanceOf(bob.address)) as bigint;
    await (await coin.connect(bob).approve(await router.getAddress(), got)).wait();
    await (await router.connect(bob).sell(addr, got / 2n, "0x", 0)).wait();
    await wait(6);
    await (await hook.connect(erin).tick(addr)).wait();
    const [r] = await hook.reserveOf(addr);
    expect(r.cash).to.be.gt(0n);
    expect(r.ticks).to.equal(1n);
  });

  it("a programmed fee on this set: paid as divided; the coin's pot burns the coin, the flywheel burns the real $INKBEAT on the first set", async () => {
    const rc = await (await fees.connect(alice).launch(params(), salt(), [share(dave.address, 5_000, PAY), share(ETH, 3_000, BURN_COIN), share(ETH, 2_000, BURN_OFFICIAL)], carol.address, { value: E("0.05") })).wait();
    const addr = parsed(rc, fees, "Launched")[0].coin as string, coin = await coinAt(addr);
    expect(await coin.creator()).to.equal(feesAddr);
    expect(await coin.balanceOf(alice.address)).to.be.gt(0n);
    await wait(60);
    await (await router.connect(bob).buy(addr, "0x", 0, { value: E("2") })).wait();
    const due = (await coin.creatorFees()) as bigint, d0 = await bal(dave.address);
    await (await fees.connect(erin).distribute(addr)).wait();
    expect((await bal(dave.address)) - d0).to.equal((due * 5_000n) / 10_000n);
    expect(await fees.burnPot(addr)).to.equal((due * 3_000n) / 10_000n);
    const s0 = (await coin.totalSupply()) as bigint;
    const b1 = parsed(await (await fees.connect(erin).buyback(addr)).wait(), fees, "BoughtAndBurned")[0];
    expect(s0 - ((await coin.totalSupply()) as bigint)).to.equal(b1.coinsBurned);
    expect(b1.coinsBurned).to.be.gt(0n);

    // The platform's fee is already pointed here: it arrives marked with its coin and is divided.
    await (await fees.connect(admin).setPartner(carol.address, 2_500)).wait();
    const platform = (await coin.platformFees()) as bigint;
    await (await factory.connect(erin).pushPlatformFees([addr])).wait();
    expect(await fees.platformIn(addr)).to.equal(platform);
    const c0 = await bal(carol.address), t0 = await bal(dep.admin), f0 = (await fees.burnPot(OFFICIAL)) as bigint;
    await (await fees.connect(erin).settle(addr)).wait();
    const toPartner = (platform * 2_500n) / 10_000n, toFlywheel = ((platform - toPartner) * 5_000n) / 10_000n;
    expect((await bal(carol.address)) - c0).to.equal(toPartner);
    expect(((await fees.burnPot(OFFICIAL)) as bigint) - f0).to.equal(toFlywheel);
    expect((await bal(dep.admin)) - t0).to.equal(platform - toPartner - toFlywheel);

    // The flywheel: the pot buys the official coin through the first set's router and destroys it.
    const o0 = (await official.totalSupply()) as bigint, pot = (await fees.burnPot(OFFICIAL)) as bigint;
    const b2 = parsed(await (await fees.connect(erin).buyback(OFFICIAL)).wait(), fees, "BoughtAndBurned")[0];
    console.log("      the flywheel spent", ethers.formatEther(b2.ethSpent), "ETH and burned", ethers.formatEther(b2.coinsBurned), "of the real $INKBEAT");
    expect(b2.ethSpent).to.equal(pot < E("0.003") ? pot : E("0.003"));
    expect(o0 - ((await official.totalSupply()) as bigint)).to.equal(b2.coinsBurned);
    expect(b2.coinsBurned).to.be.gt(0n);
    expect(await official.balanceOf(feesAddr)).to.equal(0n);
    // What it holds is exactly its pots.
    expect(await bal(feesAddr)).to.equal(((await fees.burnPot(addr)) as bigint) + ((await fees.burnPot(OFFICIAL)) as bigint));
  });
});
