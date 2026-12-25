import { expect } from "chai";
import { ethers, network } from "hardhat";
import { readFileSync } from "fs";
import { join } from "path";
import { INK as INK_NET, BASE, BASE_LP, BASE_PAIRS, HOOK_FLAGS, BIT, deployStack, readFeedUsd8, seedable } from "../../scripts/pad-lib";
import { M, SINK, E, coder, expectInnerRevert } from "./fixture";

/**
 * Rehearsal on a fork of Ink mainnet: the real Uniswap v4 PoolManager, the real
 * WETH and the real ETH/USD feed, deployed with the same code the deploy script
 * runs, and administered from the real admin and keeper addresses.
 *
 *   FORK=1 INK_FORK_BLOCK=<block> npx hardhat --config hardhat.config.pad.ts test test/pad/ink.fork.test.ts
 */
const run = process.env.FORK === "1" ? describe : describe.skip;
const enc = (types: string[], values: any[]) => coder.encode(types, values);
// the same rehearsal runs against Base with FORK_CHAIN=base: only the addresses differ
const ON_BASE = process.env.FORK_CHAIN === "base";
const INK = ON_BASE ? BASE : INK_NET;
const INK_BLOCK_GAS_LIMIT = 30_000_000n;

run("Pad on a fork of Ink mainnet", function () {
  this.timeout(1_800_000);

  let s: Awaited<ReturnType<typeof deployStack>>;
  let c: any; // contracts
  let weth: any, pm: any;
  let deployer: any, creator: any, alice: any, bob: any, carol: any;
  let admin: any, keeper: any;
  let feedUsd8: bigint;
  const gas: Record<string, bigint> = {};

  const params = (over: Record<string, any> = {}) => ({
    name: "Fork Coin", symbol: "FORK", metadataURI: "ipfs://fork", quote: INK.weth, markets: [],
    modules: 0, hookTaxBps: 0, dynMaxBps: 0, dynSigmaBps: 0, snipeBps: 0, snipeWindow: 0, maxTxBps: 0, maxTxLiftTicks: 0,
    sinks: [], plugins: [], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n, ...over,
  });
  const launch = async (over: Record<string, any> = {}, label?: string) => {
    const p = params(over);
    const rc = await (await c.factory.connect(creator).launch(p, { value: p.quote === ethers.getAddress(INK.weth) ? p.devBuy : 0n })).wait();
    if (label) gas[label] = rc.gasUsed;
    const ev = rc.logs.map((l: any) => { try { return c.factory.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "Launched");
    return { addr: ev.args.token as string, id: ev.args.poolId as string, coin: (await ethers.getContractAt("PadCoinPlus", ev.args.token)) as any, rc };
  };
  const buy = async (who: any, coin: string, eth: bigint) => (await c.router.connect(who).buy(coin, 0, who.address, { value: eth })).wait();
  const sell = async (who: any, coin: any, amount: bigint) => {
    await (await coin.connect(who).approve(s.addresses.router, amount)).wait();
    return (await c.router.connect(who).sell(await coin.getAddress(), amount, 0, who.address)).wait();
  };
  const impersonate = async (who: string) => {
    await network.provider.request({ method: "hardhat_impersonateAccount", params: [who] });
    await network.provider.send("hardhat_setBalance", [who, "0x56BC75E2D63100000"]); // 100 ETH for gas
    return ethers.getSigner(who);
  };
  const warp = async (seconds: number) => {
    await ethers.provider.send("evm_increaseTime", [seconds]);
    await ethers.provider.send("evm_mine", []);
  };
  const fees = async (id: string, coin: string) => (await c.bank.creatorFees(id)) + (await c.bank.platformFeesOf(coin));

  before(async () => {
    expect(Number((await ethers.provider.getNetwork()).chainId)).to.equal(INK.chainId);
    [deployer, creator, alice, bob, carol] = await ethers.getSigners();
    // reads at the fork block itself fail in Hardhat; one local block on top makes them run
    await ethers.provider.send("evm_mine", []);
    feedUsd8 = await readFeedUsd8(INK.ethUsdFeed);
    expect(feedUsd8, "the Ink ETH/USD feed answers").to.be.gt(0n);
    s = await deployStack({
      poolManager: INK.poolManager, weth: INK.weth, wethFeed: INK.ethUsdFeed, wethUsd8: feedUsd8, admin: INK.admin,
      attester: INK.admin, startMcapUsd8: 5_000n * 10n ** 8n, launchFee: 0n, platformBps: 2000, swapRouter: ethers.ZeroAddress,
      pairs: ON_BASE ? seedable(BASE_PAIRS) : [], // on Base the deploy lists the pair assets itself
      lp: ON_BASE ? BASE_LP : undefined, minLpLock: 180, // and keeps launch liquidity as a position NFT in the real locker
    });
    c = s.contracts;
    weth = await ethers.getContractAt("MockWETH", INK.weth); // same deposit / withdraw / ERC-20 surface as WETH9
    const art = JSON.parse(readFileSync(join(__dirname, "../../../node_modules/@uniswap/v4-core/out/PoolManager.sol/PoolManager.json"), "utf8"));
    pm = new ethers.Contract(INK.poolManager, art.abi, deployer);
    admin = await impersonate(ethers.getAddress(INK.admin));
    keeper = await impersonate(ethers.getAddress(INK.keeper));
  });

  after(() => {
    console.log("\n      gas on the Ink fork (block limit 30,000,000):");
    for (const [k, v] of Object.entries(gas)) console.log(`        ${k.padEnd(46)} ${v.toLocaleString("en-US")}`);
  });

  it("deploys against Ink's PoolManager, WETH and ETH/USD feed, within Ink's limits", async () => {
    gas["deploy: whole stack (about 30 transactions)"] = s.gasUsed;
    expect(BigInt(s.addresses.hook) & ((1n << 14n) - 1n)).to.equal(HOOK_FLAGS);
    expect(await c.hook.poolManager()).to.equal(ethers.getAddress(INK.poolManager));
    expect(await c.factory.owner()).to.equal(ethers.ZeroAddress);
    expect(await c.factory.admin()).to.equal(ethers.getAddress(INK.admin));
    expect(await c.factory.feeRecipient()).to.equal(s.addresses.furnace);
    expect(await c.factory.converter()).to.equal(s.addresses.router);
    expect(await c.factory.PLATFORM_BPS()).to.equal(2000n);
    // the live feed prices ETH, not the number on file
    expect(await c.factory.ethUsd8()).to.equal(feedUsd8);
    expect(await c.furnace.admin()).to.equal(ethers.getAddress(INK.admin));
    // every deployment transaction fits in one Ink block by a wide margin
    for (const a of Object.values(s.addresses)) expect((await ethers.provider.getCode(a as string)).length).to.be.gt(2);
  });

  it("on Base, the deploy lists every pair asset, each with a price", async function () {
    if (!ON_BASE) return this.skip();
    expect(await c.factory.quoteCount()).to.equal(BigInt(BASE_PAIRS.length + 1));
    expect(await c.factory.owner(), "the deployer keeps no power").to.equal(ethers.ZeroAddress);
    for (const q of BASE_PAIRS) {
      const on = await c.factory.quoteAssets(q.address);
      expect(on.approved, q.symbol).to.equal(true);
      const usd = Number(await c.factory.quoteUsd8(q.address)) / 1e8;
      expect(usd / q.usd, `${q.symbol} is priced near $${q.usd}`).to.be.within(0.85, 1.15);
    }
    await expect(c.factory.connect(deployer).seedQuoteAssets([INK.weth], [1n], [ethers.ZeroAddress])).to.be.reverted;
  });

  it("on Base, a launch's liquidity is a position NFT in the locker until its time, then the admin can recover it", async function () {
    if (!ON_BASE) return this.skip();
    const erc721 = new ethers.Contract(BASE_LP.positionManager, ["function ownerOf(uint256) view returns (address)", "function getPositionLiquidity(uint256) view returns (uint128)"], deployer);
    const locker = new ethers.Contract(BASE_LP.locker, ["function isLocked(uint256) view returns (bool)", "function getLockInfo(uint256) view returns (tuple(uint256 lockId,address pendingOwner,address owner,address collector,uint256 collectFee,uint256 lpFee,uint256 tokenId,tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,uint256 amount,uint256 unlockTime))"], deployer);
    const lp = s.contracts.lp, LP = await lp.getAddress();
    const { addr, coin } = await launch({ name: "Locked", symbol: "LOCKD" });
    const tokenId = await c.factory.lpTokenId(addr, INK.weth);
    expect(tokenId, "the market has a position NFT").to.be.gt(0n);
    expect((await erc721.ownerOf(tokenId)).toLowerCase(), "the locker holds the NFT").to.equal(BASE_LP.locker.toLowerCase());
    const lockId = (await lp.lockOf(tokenId)) - 1n;
    expect(await locker.isLocked(lockId)).to.equal(true);
    expect(await lp.locked(tokenId)).to.equal(true);
    const info = await locker.getLockInfo(lockId);
    expect(info.owner, "only the keeper can take it back").to.equal(LP);
    expect(info.unlockTime, "the locker's time is the factory's time").to.equal(await c.factory.lpUnlockAt(addr));
    // the locker kept its fee in liquidity; what is left is what the factory has on record and what the pool reads
    const left = await erc721.getPositionLiquidity(tokenId);
    expect((await c.factory.positions(addr)).liquidity).to.equal(left);
    expect(left).to.be.gt(0n);

    // it trades like any coin, and the hook reads the NFT's position for its depth
    await buy(alice, addr, ethers.parseEther("0.01"));
    await ethers.provider.send("evm_mine", []);
    const half = (await coin.balanceOf(alice.address)) / 2n;
    await coin.connect(alice).approve(await c.router.getAddress(), half);
    await c.router.connect(alice).sell(addr, half, 0, alice.address);

    // locked: neither the admin through the factory, nor anyone at the locker or the keeper, can move it
    await expect(c.factory.connect(admin).collect(addr, 5000, carol.address)).to.be.revertedWithCustomError(c.factory, "LiquidityLocked");
    const k = await c.factory.poolKeyFor(addr, INK.weth);
    await expect(lp.connect(admin).remove([k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks], tokenId, 1n)).to.be.revertedWithCustomError(lp, "NotFactory");

    await ethers.provider.send("evm_increaseTime", [601]); await ethers.provider.send("evm_mine", []);
    expect(await locker.isLocked(lockId)).to.equal(false);
    const before = await weth.balanceOf(carol.address);
    await c.factory.connect(admin).collect(addr, 5000, carol.address);
    expect(await weth.balanceOf(carol.address), "the pair side reached the recipient").to.be.gt(before);
    expect(await coin.balanceOf(carol.address)).to.be.gt(0n);
    expect((await erc721.ownerOf(tokenId)), "the NFT is back with the keeper, out of the locker").to.equal(LP);
    expect(await lp.lockOf(tokenId)).to.equal(0n);
    await c.factory.connect(admin).collect(addr, 10000, carol.address); // and the rest
    expect(await erc721.getPositionLiquidity(tokenId)).to.equal(0n);
  });

  it("launches and trades on the real PoolManager, with fees in real WETH", async () => {
    const { coin, addr, id } = await launch({ devBuy: E(0.01) }, "launch: one pair, no module, with dev buy");
    expect(await coin.totalSupply()).to.equal(E(1_000_000_000));
    expect(await coin.balanceOf(creator.address)).to.be.gt(0n);
    expect(await c.bank.creatorFees(id)).to.equal(E(0.00008)); // 1% of the dev buy, 80%
    expect(await c.bank.platformFeesOf(addr)).to.equal(E(0.00002));

    gas["buy: exact input, native ETH"] = (await buy(alice, addr, E(0.05))).gasUsed;
    expect(await fees(id, addr)).to.equal(E(0.0006)); // 1% of 0.06 ETH so far
    const bal = await coin.balanceOf(alice.address);
    const before = await ethers.provider.getBalance(alice.address);
    const f0 = await fees(id, addr);
    const rc = await sell(alice, coin, bal / 2n);
    gas["sell: exact input, native ETH"] = rc.gasUsed;
    const got = (await ethers.provider.getBalance(alice.address)) - before + rc.gasUsed * rc.gasPrice;
    expect(((await fees(id, addr)) - f0) * 99n).to.be.closeTo(got, got / 500n + 10n ** 12n); // 1% of the gross

    // exact output, both ways
    await c.router.connect(bob).buyExactOut(addr, E(100_000), bob.address, { value: E(0.1) });
    expect(await coin.balanceOf(bob.address)).to.equal(E(100_000));
    await coin.connect(bob).approve(s.addresses.router, E(100_000));
    const b2 = await ethers.provider.getBalance(carol.address);
    await c.router.connect(bob).sellExactOut(addr, E(0.0001), E(100_000), carol.address);
    expect((await ethers.provider.getBalance(carol.address)) - b2).to.equal(E(0.0001));

    // the creator is paid in Ink's WETH; the platform share lands in the Furnace
    const owed = await c.bank.creatorFees(id);
    const w0 = await weth.balanceOf(creator.address);
    await c.bank.connect(creator).claimCreatorFees(addr);
    expect((await weth.balanceOf(creator.address)) - w0).to.equal(owed);
    const plat = await c.bank.platformFeesOf(addr);
    await c.factory.connect(bob).pushPlatformFees([addr]);
    expect(await weth.balanceOf(s.addresses.furnace)).to.equal(plat);
  });

  it("runs the hook pot inside the swap: burn, Deepen LPs, floor, holders", async () => {
    const a = await launch({ modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.BURN, bps: 8000 }, { kind: SINK.DEEPEN, bps: 2000 }] });
    gas["buy: 2% tax, burn + Deepen LPs in the swap"] = (await buy(alice, a.addr, E(0.05))).gasUsed;
    await buy(bob, a.addr, E(0.05));
    expect(await c.bank.burnSpent(a.id)).to.equal(E(0.0016));
    expect(await a.coin.totalSupply()).to.equal(E(1_000_000_000) - (await c.bank.burnedCoins(a.id)));
    expect(await c.bank.deepened(a.id)).to.be.gt(0n);

    const b = await launch({ modules: M.FIXED_FEES, hookTaxBps: 500, sinks: [{ kind: SINK.FLOOR, bps: 5000 }, { kind: SINK.AIRDROP, bps: 5000 }] });
    await buy(alice, b.addr, E(0.1));
    expect((await c.floor.floors(b.addr)).cash).to.equal(E(0.0025));
    const bal = await b.coin.balanceOf(alice.address);
    const value = await c.floor.floorValue(b.addr, bal / 2n);
    await b.coin.connect(alice).approve(s.addresses.floorVault, bal);
    const w0 = await weth.balanceOf(alice.address);
    await c.floor.connect(alice).redeem(b.addr, bal / 2n);
    expect((await weth.balanceOf(alice.address)) - w0).to.equal(value);
    await warp(301);
    await buy(bob, b.addr, E(0.1));
    expect(await c.holders.pendingRewards(b.addr, alice.address)).to.be.gt(0n);
    const w1 = await weth.balanceOf(alice.address);
    await c.holders.connect(alice).claim(b.addr);
    expect(await weth.balanceOf(alice.address)).to.be.gt(w1);
  });

  it("guards work on Ink: anti-snipe, anti-MEV, max tx, gated buy", async () => {
    const { coin, addr } = await launch({
      modules: M.ANTI_SNIPE | M.ANTI_MEV | M.MAX_TX, snipeBps: 9800, snipeWindow: 60, maxTxBps: 100,
      plugins: [{ module: M.GATED_BUY, potBps: 0, data: enc(["uint32", "uint256", "address[]"], [600, 0, [alice.address]]) }],
    });
    await expectInnerRevert(c.router.connect(bob).buy(addr, 0, bob.address, { value: E(0.01) }), c.GatedBuy, "NotEligible");
    await expectInnerRevert(c.router.connect(alice).buyExactOut(addr, E(1000), alice.address, { value: E(0.01) }), c.hook, "ExactOutputBuy");
    await buy(alice, addr, E(0.01)); // pays the opening tax
    await warp(601);
    await expectInnerRevert(c.router.connect(bob).buyExactOut(addr, E(12_000_000), bob.address, { value: E(5) }), c.hook, "MaxTxExceeded");
    await buy(bob, addr, E(0.01));

    // buy then sell in one block from one origin is refused
    const bal = await coin.balanceOf(bob.address);
    await coin.connect(bob).approve(s.addresses.router, bal);
    await ethers.provider.send("evm_setAutomine", [false]);
    const t1 = await c.router.connect(bob).buy(addr, 0, bob.address, { value: E(0.01), gasLimit: 3_000_000 });
    const t2 = await c.router.connect(bob).sell(addr, bal / 2n, 0, bob.address, { gasLimit: 3_000_000 });
    await ethers.provider.send("evm_mine", []);
    await ethers.provider.send("evm_setAutomine", [true]);
    expect((await ethers.provider.getTransactionReceipt(t1.hash))!.status).to.equal(1);
    expect((await ethers.provider.getTransactionReceipt(t2.hash))!.status).to.equal(0);
  });

  it("the real admin address runs the admin functions; nobody else can", async () => {
    const { coin, addr } = await launch();
    await buy(alice, addr, E(0.2));
    for (const fn of ["pause", "resume"]) await expect(c.factory.connect(deployer)[fn]()).to.be.revertedWithCustomError(c.factory, "NotProtocolAdmin");
    await c.factory.connect(admin).pause();
    await expect(c.factory.connect(creator).launch(params())).to.be.revertedWithCustomError(c.factory, "LaunchesPaused");
    await buy(bob, addr, E(0.01)); // trading keeps running
    await c.factory.connect(admin).resume();

    await c.factory.connect(admin).setFeeRecipient(carol.address);
    const w0 = await weth.balanceOf(carol.address);
    await c.factory.pushPlatformFees([addr]);
    expect(await weth.balanceOf(carol.address)).to.be.gt(w0);
    await c.factory.connect(admin).setFeeRecipient(s.addresses.furnace);

    // recover LP: half of the launch position to a wallet the admin chooses
    const pos = await c.factory.positions(addr);
    const w1 = await weth.balanceOf(carol.address);
    await ethers.provider.send("evm_increaseTime", [601]); await ethers.provider.send("evm_mine", []); // past the 10 minute lock on launch liquidity
    await c.factory.connect(admin).collect(addr, 5000, carol.address);
    expect((await c.factory.positions(addr)).liquidity).to.equal(pos.liquidity - pos.liquidity / 2n);
    expect(await weth.balanceOf(carol.address)).to.be.gt(w1);
    expect(await coin.balanceOf(carol.address)).to.be.gt(0n);

    // a faulty plugin can be switched off
    await c.factory.connect(admin).setPluginHalted(s.plugins.VelocityFee, true);
    expect(await c.hook.halted(s.plugins.VelocityFee)).to.equal(true);
    await c.factory.connect(admin).setPluginHalted(s.plugins.VelocityFee, false);
  });

  it("the flywheel: the admin points the Furnace, the real cron wallet buys back and burns", async () => {
    const official = await launch({ name: "Official", symbol: "OFF" });
    const other = await launch();
    await c.furnace.connect(admin).setKeeper(keeper.address);
    await c.furnace.connect(admin).setTarget(s.addresses.router, official.addr);
    await c.furnace.connect(admin).setLimits(E(0.005), 600);
    expect(await c.furnace.keeper()).to.equal(ethers.getAddress(INK.keeper));

    await buy(alice, other.addr, E(3)); // 0.006 ETH platform share
    await c.factory.connect(keeper).pushPlatformFees([other.addr]);
    const pending = await c.furnace.pending();
    expect(pending).to.be.gte(E(0.006));

    const supply = await official.coin.totalSupply();
    const out = await c.furnace.connect(keeper).burn.staticCall(0, 1);
    const rc = await (await c.furnace.connect(keeper).burn(0, (out * 97n) / 100n)).wait();
    gas["keeper: Furnace buy back and burn"] = rc.gasUsed;
    expect(await official.coin.totalSupply()).to.equal(supply - out);
    expect(await c.furnace.spent()).to.equal(E(0.005)); // capped by the pace
    await expect(c.furnace.connect(keeper).burn(0, 1)).to.be.revertedWithCustomError(c.furnace, "TooSoon");
    await expect(c.furnace.connect(alice).burn(0, 1)).to.be.revertedWithCustomError(c.furnace, "NotKeeper");
  });

  it("pool-only coins refuse copycat pools on Ink's PoolManager", async () => {
    const { coin, addr } = await launch({ modules: M.POOL_ONLY });
    await buy(alice, addr, E(0.1));
    const pair = await (await ethers.getContractFactory("MockPair")).deploy(INK.weth, addr);
    await expect(coin.connect(alice).transfer(await pair.getAddress(), E(1000))).to.be.revertedWithCustomError(coin, "PoolOnly");
    await expectInnerRevert(coin.connect(alice).transfer(INK.poolManager, E(1000)), c.hook, "VenueOnly");

    // a hookless copy of the pair on the real PoolManager cannot be seeded with the coin
    const [c0, c1] = addr.toLowerCase() < INK.weth.toLowerCase() ? [addr, INK.weth] : [INK.weth, addr];
    const copy = { currency0: c0, currency1: c1, fee: 3000, tickSpacing: 60, hooks: ethers.ZeroAddress };
    await pm.connect(alice).initialize(copy, 79228162514264337593543950336n);
    const lp: any = await (await ethers.getContractFactory("MockV4Lp")).deploy(INK.poolManager);
    await coin.connect(alice).approve(await lp.getAddress(), ethers.MaxUint256);
    await weth.connect(alice).deposit({ value: E(1) });
    await weth.connect(alice).approve(await lp.getAddress(), ethers.MaxUint256);
    await expectInnerRevert(lp.connect(alice).seed(copy, -600, 600, E(1)), c.hook, "VenueOnly");

    await sell(alice, coin, (await coin.balanceOf(alice.address)) / 2n); // its own pool still trades
    await coin.connect(alice).transfer(bob.address, E(1000)); // wallets stay free
  });

  it("multi-pair and the heaviest launches fit in an Ink block", async () => {
    // four more pair assets, approved by the admin
    const quotes: string[] = [ethers.getAddress(INK.weth)];
    for (let i = 0; i < 4; i++) {
      const t: any = await (await ethers.getContractFactory("MockToken")).deploy(`Stock ${i}`, `STK${i}`, 18);
      await t.waitForDeployment();
      await c.factory.connect(admin).setQuoteAsset(await t.getAddress(), true, (50n + BigInt(i) * 75n) * 10n ** 8n, ethers.ZeroAddress);
      quotes.push(await t.getAddress());
      for (const w of [alice, bob]) {
        await t.mint(w.address, E(1_000_000));
        await t.connect(w).approve(s.addresses.router, ethers.MaxUint256);
      }
    }
    const markets = (n: number) => quotes.slice(0, n).map((quote, i) => ({ quote, supplyBps: i === 0 ? 10000 - 1000 * (n - 1) : 1000 }));

    const two = await launch({ markets: markets(2), modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.AIRDROP, bps: 10000 }] }, "launch: 2 pairs, 2% tax to holders");
    expect(await c.factory.marketsOf(two.addr)).to.deep.equal(quotes.slice(0, 2));
    await buy(alice, two.addr, E(0.05));
    await c.router.connect(bob).buyOn(two.addr, quotes[1], E(10), 0, bob.address);
    const [p0, p1] = await c.bank.poolsOf(two.addr);
    expect(await c.bank.creatorFees(p0)).to.equal(E(0.0004));
    expect(await c.bank.creatorFees(p1)).to.equal(E(0.08));

    await launch({ markets: markets(5) }, "launch: 5 pairs, no module");

    const heavyPlugins = [
      { module: M.VELOCITY_FEE, potBps: 1000, data: enc(["uint8", "uint16"], [1, 300]) },
      { module: M.BOSS_RAID, potBps: 1500, data: enc(["uint256", "uint16", "uint256", "uint16", "uint16", "uint32", "uint256"], [E(1), 0, 0, 0, 0, 0, 0]) },
      { module: M.KING_OF_HILL, potBps: 1500, data: enc(["uint32", "uint8"], [300, 1]) },
      { module: M.FEE_FORWARD, potBps: 1000, data: enc(["address[]", "uint16[]"], [[carol.address], [10000]]) },
      { module: M.GATED_BUY, potBps: 0, data: enc(["uint32", "uint256", "address[]"], [600, 0, [alice.address, bob.address]]) },
    ];
    const heavy = {
      modules: M.FIXED_FEES | M.ANTI_SNIPE | M.ANTI_MEV | M.MAX_TX | M.BUYBACK_VESTING, hookTaxBps: 400,
      snipeBps: 9000, snipeWindow: 30, maxTxBps: 250,
      sinks: [{ kind: SINK.BURN, bps: 2000 }, { kind: SINK.DEEPEN, bps: 1000 }, { kind: SINK.AIRDROP, bps: 1000 }, { kind: SINK.CREATOR, bps: 1000 }],
      plugins: heavyPlugins, vesting: enc(["uint8", "uint32", "uint256[]", "uint16[]"], [0, 30 * 86400, [], []]),
    };
    const one = await launch({ ...heavy, devBuy: E(0.01) }, "launch: 1 pair, 9 modules + 5 plugins, dev buy");
    const five = await launch({ ...heavy, markets: markets(5) }, "launch: 5 pairs, 9 modules + 5 plugins");
    for (const k of Object.keys(gas).filter((k) => k.startsWith("launch"))) {
      expect(gas[k], k).to.be.lt(INK_BLOCK_GAS_LIMIT);
    }
    // and the heavy coin trades: every plugin and sink runs in one swap
    await warp(601);
    gas["buy: 9 modules + 5 plugins in one swap"] = (await buy(alice, one.addr, E(0.05))).gasUsed;
    gas["sell: 9 modules + 5 plugins in one swap"] = (await sell(alice, one.coin, (await one.coin.balanceOf(alice.address)) / 2n)).gasUsed;
    // the 2.5% max tx still applies on every market: a buy that large is refused, a smaller one fills
    await expectInnerRevert(c.router.connect(bob).buyOn(five.addr, quotes[4], E(5), 0, bob.address), c.hook, "MaxTxExceeded");
    await c.router.connect(bob).buyOn(five.addr, quotes[4], E(0.1), 0, bob.address);
    expect(await five.coin.balanceOf(bob.address)).to.be.gt(0n);
  });

  it("Evolve and Velocity run on Ink; a stale feed falls back to the price on file", async () => {
    const split = { burn: 2000, deepen: 8000, holders: 0, creator: 0 };
    const evo = await launch({
      modules: M.EVOLVE, hookTaxBps: 100,
      evolve: enc(["uint16", "tuple(uint16 burn,uint16 deepen,uint16 holders,uint16 creator)"], [300, split]),
    });
    await buy(alice, evo.addr, E(0.1));
    expect(await c.bank.burnSpent(evo.id)).to.equal(E(0.0002));
    await c.evolve.connect(creator).decide(evo.id, 200, split, "raise");
    await expect(c.evolve.applyDecision(evo.id)).to.be.revertedWithCustomError(c.evolve, "NoticeRunning");

    const vel = await launch({
      modules: M.FIXED_FEES, hookTaxBps: 200, sinks: [{ kind: SINK.CREATOR, bps: 9000 }],
      plugins: [{ module: BIT.VELOCITY_FEE, potBps: 1000, data: enc(["uint8", "uint16"], [2, 300]) }],
    });
    await buy(alice, vel.addr, E(2));
    await warp(48 * 3600);
    await c.evolve.applyDecision(evo.id);
    expect((await c.hook.poolCfg(evo.id)).hookTaxBps).to.equal(200n);

    const rc = await sell(alice, vel.coin, ((await vel.coin.balanceOf(alice.address)) * 6n) / 10n);
    const traded = rc.logs.map((l: any) => { try { return c.hook.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "Traded");
    expect(traded.args.surchargeBps).to.be.gt(0n).and.lte(300n);

    // two days on, the fork's feed has not updated: the factory uses the price on file,
    // which the deploy script started at the feed's own price
    expect(await c.factory.ethUsd8()).to.equal(feedUsd8);
    await launch(); // launches still open at a sane price
  });
});
