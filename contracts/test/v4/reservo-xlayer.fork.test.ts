import { expect } from "chai";
import { ethers, network } from "hardhat";

// X Layer mainnet fork: Reservo (buying gives a full-range liquidity position NFT). The same tests as the LP coins on
// Base (lp-base.fork.test.ts), against X Layer's pool manager and its OKB / USD feed. "ETH" below is the native asset: OKB.
//   FORK=1 FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://rpc.xlayer.tech ROBINHOOD_CHAIN_ID=196 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/reservo-xlayer.fork.test.ts
const POOL_MANAGER = "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
const ETH_USD_FEED = "0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE"; // OKB / USD on X Layer, 8 decimals: the native asset here is OKB
// beforeInitialize | beforeAddLiquidity | beforeSwap | afterSwap | beforeSwapReturnDelta | afterSwapReturnDelta
const HOOK_FLAGS = (1n << 13n) | (1n << 11n) | (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const E = ethers.parseEther;
const coder = ethers.AbiCoder.defaultAbiCoder();
const far = () => Math.floor(Date.now() / 1000) + 10 ** 7;

async function deployAll(admin: any, fee: any) {
  const c2 = await (await ethers.getContractFactory("HookDeployer")).deploy();
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("ReservoHook");
  const init = ethers.concat([Hook.bytecode, coder.encode(["address", "address", "address", "address", "uint64"], [POOL_MANAGER, admin.address, fee.address, ETH_USD_FEED, 3000n * 10n ** 8n])]);
  const hash = ethers.keccak256(init);
  let salt = "", hookAddr = "";
  for (let i = 0n; i < 3_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { salt = s; hookAddr = a; break; }
  }
  await (await c2.deploy(salt, init)).wait();
  const hook = await ethers.getContractAt("ReservoHook", hookAddr);
  const positions = await (await ethers.getContractFactory("ReservoPositions")).deploy(hookAddr);
  const coinDeployer = await (await ethers.getContractFactory("ReservoCoinDeployer")).deploy(hookAddr);
  await (await hook.connect(admin).wire(await positions.getAddress(), await coinDeployer.getAddress())).wait();
  const router = await (await ethers.getContractFactory("TestRouter")).deploy(POOL_MANAGER);
  return { hook, positions, router };
}

async function launch(hook: any, creator: any, ethIn = 0n) {
  const n = Number(await hook.coinCount());
  const rc = await (await hook.connect(creator).launch("LP Test", "LPT", "{}", 0, { value: ethIn })).wait();
  const coin = await ethers.getContractAt("ReservoCoin", await hook.allCoins(n));
  return { coin, rc };
}

const ethBal = (a: string) => ethers.provider.getBalance(a);
const after = async (s: number) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };
const gasOf = (rc: any) => rc.gasUsed * rc.gasPrice;

/** Sum of every open position's pending rewards for `coin`. */
async function pendingSum(hook: any, positions: any) {
  let sum = 0n;
  const next = Number(await positions.nextId());
  for (let id = 1; id < next; id++) {
    const p = await hook.positionOf(id);
    if (p.liquidity > 0n) sum += await hook.pendingReward(id);
  }
  return sum;
}

/** The hook can pay every owed reward and the platform's fees. */
async function expectSolvent(hook: any, positions: any) {
  const owed = (await hook.platformFees()) + (await pendingSum(hook, positions));
  expect(await ethBal(await hook.getAddress())).to.be.gte(owed);
}

describe("Reservo (X Layer fork)", function () {
  this.timeout(600_000);
  before(function () { if (process.env.FORK !== "1") this.skip(); });

  it("launch: whole supply in the pool from a ~$3,000 cap, creator's first buy is a position at the plain 3%", async () => {
    const [admin, fee, creator] = await ethers.getSigners();
    const { hook, positions } = await deployAll(admin, fee);
    const b0 = await ethBal(creator.address);
    const { coin, rc } = await launch(hook, creator, E("0.01"));
    const c = await hook.coins(await coin.getAddress());
    expect(await coin.totalSupply()).to.equal(E("1000000000"));
    expect(await coin.balanceOf(POOL_MANAGER)).to.be.gt(E("999999000"));
    expect(await coin.creator()).to.equal(creator.address);
    // start price: coins per ETH = 1e9 * ethUsd / 3000 (tick rounded down to spacing 60: up to 0.6% richer)
    const ethUsd = Number(await hook.ethUsdPrice()) / 1e8;
    const capUsd = 1e9 / 1.0001 ** Number(c.startTick) * ethUsd;
    console.log("      start tick", c.startTick.toString(), "cap $", capUsd.toFixed(0));
    expect(capUsd).to.be.within(3000, 3020);
    expect(await positions.ownerOf(1)).to.equal(creator.address);
    expect((await positions.idsOf(creator.address)).map(Number)).to.deep.equal([1]);
    const p = await hook.positionOf(1);
    expect(p.liquidity).to.be.gt(0n);
    expect(c.buyerLiquidity).to.equal(p.liquidity);
    // 3% of the ETH swapped (about half) went to the platform (no positions existed yet); the rest is the position.
    const spent = b0 - (await ethBal(creator.address)) - gasOf(rc);
    const v = await hook.positionValue(1);
    console.log("      position", ethers.formatEther(v.eth), "ETH +", ethers.formatUnits(v.coinAmount, 18), "coins; platform", ethers.formatEther(await hook.platformFees()), "spent", ethers.formatEther(spent));
    expect(await hook.platformFees()).to.be.closeTo(E("0.00015"), E("0.000005"));
    expect(spent).to.be.lte(E("0.01"));
    await expectSolvent(hook, positions);
  });

  it("buy: the split leaves almost nothing over; 1% of the swap to positions, 2% to the platform; anti-snipe fee early", async () => {
    const [admin, fee, creator, alice, bob] = await ethers.getSigners();
    const { hook, positions } = await deployAll(admin, fee);
    const { coin } = await launch(hook, creator, E("0.05"));
    const addr = await coin.getAddress();
    // In the first seconds a buy pays the anti-snipe fee.
    const [early] = await hook.feeBpsNow(addr);
    expect(early).to.be.gt(9000n);
    await after(21);
    expect((await hook.feeBpsNow(addr))[0]).to.equal(300n);

    const pf0 = await hook.platformFees();
    const pend0 = await hook.pendingReward(1);
    const a0 = await ethBal(alice.address);
    const rc = await (await hook.connect(alice).buy(addr, alice.address, 0, far(), { value: E("0.2") })).wait();
    const ev = rc.logs.map((l: any) => { try { return hook.interface.parseLog(l); } catch { return null; } }).find((x: any) => x?.name === "Bought");
    const swapped = ev.args.ethSwapped as bigint;
    const refund = ev.args.refund as bigint;
    console.log("      swapped", ethers.formatEther(swapped), "of 0.2; refund", ethers.formatEther(refund), "coin dust", ethers.formatUnits(await coin.balanceOf(alice.address), 18));
    expect(swapped).to.be.within(E("0.099"), E("0.103"));
    expect(refund).to.be.lt(E("0.0002")); // under 0.1% left over
    expect(await coin.balanceOf(alice.address)).to.be.lt(E("100")); // dust only (1e9 supply)
    const feeTaken = (swapped * 300n) / 10000n;
    expect((await hook.platformFees()) - pf0).to.be.closeTo((feeTaken * 2n) / 3n, 2n);
    // the creator's position is the only one: it gets the whole 1%
    expect((await hook.pendingReward(1)) - pend0).to.be.closeTo(feeTaken / 3n, 1000n);
    expect(await hook.pendingReward(2)).to.equal(0n); // a buyer does not earn its own fee
    const spent = a0 - (await ethBal(alice.address)) - gasOf(rc);
    expect(spent).to.equal(E("0.2") - refund);
    await expectSolvent(hook, positions);

    // too small, unknown coin, expired, slippage
    await expect(hook.connect(bob).buy(addr, bob.address, 0, far(), { value: E("0.00009") })).to.be.revertedWithCustomError(hook, "BuyTooSmall");
    await expect(hook.connect(bob).buy(bob.address, bob.address, 0, far(), { value: E("0.01") })).to.be.revertedWithCustomError(hook, "UnknownCoin");
    await expect(hook.connect(bob).buy(addr, bob.address, 0, 1, { value: E("0.01") })).to.be.revertedWithCustomError(hook, "Expired");
    await expect(hook.connect(bob).buy(addr, bob.address, 2n ** 127n, far(), { value: E("0.01") })).to.be.revertedWithCustomError(hook, "Slippage");
  });

  it("other apps can buy and sell, exact in or out, paying 3%; they cannot add liquidity or make pools", async () => {
    const [admin, fee, creator, alice] = await ethers.getSigners();
    const { hook, positions, router } = await deployAll(admin, fee);
    const { coin } = await launch(hook, creator, E("0.05"));
    const addr = await coin.getAddress();
    await after(21);
    await (await hook.connect(alice).buy(addr, alice.address, 0, far(), { value: E("0.3") })).wait();
    const k = await hook.poolKeyOf(addr);
    const key = [k[0], k[1], k[2], k[3], k[4]];
    // buy through another app (a router): goes through, pays 3% of the ETH in, gets coins (no position)
    const nft0 = await positions.nextId();
    let pfA = await hook.platformFees(), rA = await hook.pendingReward(1) + await hook.pendingReward(2);
    const c0 = await coin.balanceOf(alice.address);
    await (await router.connect(alice).swapExactIn(key, true, E("0.01"), alice.address, { value: E("0.01") })).wait();
    expect(await coin.balanceOf(alice.address)).to.be.gt(c0);
    expect(await positions.nextId()).to.equal(nft0);
    let feeBuy = (await hook.platformFees()) - pfA + (await hook.pendingReward(1)) + (await hook.pendingReward(2)) - rA;
    expect(feeBuy).to.be.closeTo((E("0.01") * 300n) / 10000n, 2n);
    // exact-output buy: 1,000,000 coins out, the fee grossed up on the ETH paid in
    pfA = await hook.platformFees(); rA = await hook.pendingReward(1) + await hook.pendingReward(2);
    const e9 = await ethBal(alice.address), c1 = await coin.balanceOf(alice.address);
    // (1,000,000 coins cost about 0.05 OKB here, where they cost about 0.001 ETH on Base: more is sent, the rest comes back)
    const rcb = await (await router.connect(alice).swapExactOut(key, true, E("1000000"), alice.address, { value: E("0.5") })).wait();
    expect((await coin.balanceOf(alice.address)) - c1).to.equal(E("1000000"));
    const paid = e9 - (await ethBal(alice.address)) - gasOf(rcb);
    feeBuy = (await hook.platformFees()) - pfA + (await hook.pendingReward(1)) + (await hook.pendingReward(2)) - rA;
    console.log("      router exact-out buy: paid", ethers.formatEther(paid), "fee", ethers.formatEther(feeBuy));
    expect(feeBuy * 10000n / paid).to.be.within(299n, 300n);
    await expectSolvent(hook, positions);
    // alice gets coins by exiting her position (coins + ETH)
    await (await hook.connect(alice).exit(2, false, 0, 0, far())).wait();
    const coins = await coin.balanceOf(alice.address);
    expect(coins).to.be.gt(E("1000000"));
    await (await coin.connect(alice).approve(await router.getAddress(), ethers.MaxUint256)).wait();

    // exact-input sell through the router
    const pf0 = await hook.platformFees(), r0 = await hook.pendingReward(1);
    const e0 = await ethBal(alice.address);
    const rc = await (await router.connect(alice).swapExactIn(key, false, coins / 4n, alice.address)).wait();
    const got = (await ethBal(alice.address)) - e0 + gasOf(rc);
    const feeIn = (await hook.platformFees()) - pf0 + (await hook.pendingReward(1)) - r0;
    console.log("      router sell: got", ethers.formatEther(got), "fee", ethers.formatEther(feeIn));
    expect(feeIn * 10000n / (got + feeIn)).to.be.within(299n, 300n);
    // exact-output sell through the router: 0.001 ETH out, fee on top
    const pf1 = await hook.platformFees(), r1 = await hook.pendingReward(1);
    const e1 = await ethBal(alice.address);
    const rc2 = await (await router.connect(alice).swapExactOut(key, false, E("0.001"), alice.address)).wait();
    expect((await ethBal(alice.address)) - e1 + gasOf(rc2)).to.equal(E("0.001"));
    const feeOut = (await hook.platformFees()) - pf1 + (await hook.pendingReward(1)) - r1;
    expect(feeOut).to.be.closeTo((E("0.001") * 300n) / 9700n, 2n);
    await expectSolvent(hook, positions);

    // nobody else can add liquidity to the pool or create a pool with this hook
    const pm = await ethers.getContractAt(["function initialize((address,address,uint24,int24,address),uint160) returns (int24)"], POOL_MANAGER);
    const other = [ethers.ZeroAddress, "0x4200000000000000000000000000000000000006", 0, 60, await hook.getAddress()];
    await expect(pm.initialize(other, 2n ** 96n)).to.be.reverted;
    const outsider = await (await ethers.getContractFactory("LpOutsider")).deploy(POOL_MANAGER);
    await expect(outsider.add(key, { value: E("1") })).to.be.reverted;
  });

  it("sell through the hook, exit to ETH, claim, transfer a position: every wei accounted for", async () => {
    const [admin, fee, creator, alice, bob, carol] = await ethers.getSigners();
    const { hook, positions } = await deployAll(admin, fee);
    const { coin } = await launch(hook, creator, E("0.02"));
    const addr = await coin.getAddress();
    await after(21);
    for (const [w, v] of [[alice, "0.4"], [bob, "0.25"], [carol, "0.1"], [alice, "0.05"]] as [any, string][]) {
      await (await hook.connect(w).buy(addr, w.address, 0, far(), { value: E(v) })).wait();
    }
    expect((await positions.idsOf(alice.address)).map(Number)).to.deep.equal([2, 5]);
    // bob exits with coins and sells them through the hook
    await (await hook.connect(bob).exit(3, false, 0, 0, far())).wait();
    await expect(positions.ownerOf(3)).to.be.reverted;
    const bc = await coin.balanceOf(bob.address);
    await (await coin.connect(bob).approve(await hook.getAddress(), bc)).wait();
    const b0 = await ethBal(bob.address);
    const rc = await (await hook.connect(bob).sell(addr, bc, 0, bob.address, far())).wait();
    console.log("      bob sold coins for", ethers.formatEther((await ethBal(bob.address)) - b0 + gasOf(rc)), "ETH");
    await expectSolvent(hook, positions);

    // rewards: claim pays exactly pendingReward
    const pend = await hook.pendingReward(2);
    expect(pend).to.be.gt(0n);
    const a0 = await ethBal(alice.address);
    const rc2 = await (await hook.connect(alice).claim(2)).wait();
    expect((await ethBal(alice.address)) - a0 + gasOf(rc2)).to.equal(pend);
    expect(await hook.pendingReward(2)).to.equal(0n);
    await expect(hook.connect(bob).claim(2)).to.be.revertedWithCustomError(hook, "NotOwner");

    // alice gives position 5 to carol: carol owns it, its rewards and its exit
    await (await positions.connect(alice).transferFrom(alice.address, carol.address, 5)).wait();
    expect((await positions.idsOf(alice.address)).map(Number)).to.deep.equal([2]);
    expect((await positions.idsOf(carol.address)).map(Number).sort()).to.deep.equal([4, 5]);
    await expect(hook.connect(alice).exit(5, true, 0, 0, far())).to.be.revertedWithCustomError(hook, "NotOwner");

    // everyone exits to ETH; the platform collects; the hook keeps only rounding dust
    for (const [w, id] of [[carol, 5], [carol, 4], [alice, 2], [creator, 1]] as [any, number][]) {
      const v = await hook.positionValue(id);
      const e0 = await ethBal(w.address);
      const r = await (await hook.connect(w).exit(id, true, 0, 0, far())).wait();
      const got = (await ethBal(w.address)) - e0 + gasOf(r);
      console.log(`      #${id} exit to ETH: got`, ethers.formatEther(got), "(was", ethers.formatEther(v.eth), "ETH +", ethers.formatUnits(v.coinAmount, 18), "coins + reward", ethers.formatEther(v.reward) + ")");
      expect(got).to.be.gt(v.eth + v.reward);
      await expectSolvent(hook, positions);
    }
    expect((await hook.coins(addr)).buyerLiquidity).to.equal(0n);
    const pf = await hook.platformFees();
    const f0 = await ethBal(fee.address);
    await (await hook.collectPlatformFees()).wait();
    expect((await ethBal(fee.address)) - f0).to.equal(pf);
    const dust = await ethBal(await hook.getAddress());
    console.log("      hook ETH left (rounding)", dust.toString(), "wei");
    expect(dust).to.be.lt(1000n);
    // the pool still holds the launch liquidity and its ETH: nobody can take it out
    expect(await coin.balanceOf(POOL_MANAGER)).to.be.gt(0n);
  });

  it("admin: only the admin sets the fee recipient and pauses launches; wiring is one-time", async () => {
    const [admin, fee, creator, mallory] = await ethers.getSigners();
    const { hook, positions } = await deployAll(admin, fee);
    await expect(hook.connect(mallory).setFeeRecipient(mallory.address)).to.be.revertedWithCustomError(hook, "NotAdmin");
    await expect(hook.connect(admin).wire(await positions.getAddress(), await positions.getAddress())).to.be.revertedWithCustomError(hook, "AlreadySet");
    await (await hook.connect(admin).setLaunchesPaused(true)).wait();
    await expect(hook.connect(creator).launch("X", "X", "", 0)).to.be.revertedWithCustomError(hook, "LaunchesArePaused");
    await (await hook.connect(admin).setLaunchesPaused(false)).wait();
    await expect(positions.connect(mallory).mint(mallory.address)).to.be.revertedWithCustomError(positions, "NotHook");
    await (await launch(hook, creator)).rc;
  });

  it("admin collect: pulls the launch liquidity only; buyers' positions, their rewards and exits are untouched", async () => {
    const [admin, fee, creator, alice, mallory] = await ethers.getSigners();
    const { hook, positions } = await deployAll(admin, fee);
    const { coin } = await launch(hook, creator, E("0.02"));
    const addr = await coin.getAddress();
    await after(21);
    await (await hook.connect(alice).buy(addr, alice.address, 0, far(), { value: E("0.3") })).wait();
    await expect(hook.connect(mallory).collect(addr, 10000, mallory.address)).to.be.revertedWithCustomError(hook, "NotAdmin");
    await expect(hook.connect(admin).collect(addr, 10001, admin.address)).to.be.revertedWithCustomError(hook, "BadParams");
    const before = await hook.coins(addr);
    const posBefore = await hook.positionValue(2);
    const e0 = await ethBal(fee.address), k0 = await coin.balanceOf(fee.address);
    await (await hook.connect(admin).collect(addr, 5000, fee.address)).wait();
    expect((await hook.coins(addr)).launchLiquidity).to.equal(before.launchLiquidity - before.launchLiquidity / 2n);
    const gotEth = (await ethBal(fee.address)) - e0, gotCoins = (await coin.balanceOf(fee.address)) - k0;
    const burned = await coin.balanceOf("0x000000000000000000000000000000000000dEaD");
    console.log("      collected half the launch liquidity:", ethers.formatEther(gotEth), "ETH; coins burned", ethers.formatUnits(burned, 18));
    expect(gotEth).to.be.gt(0n);
    expect(gotCoins).to.equal(0n); // the recipient gets no coins to dump into positions
    expect(burned).to.be.gt(E("100000000"));
    // positions: same liquidity, same rewards; the hook stays solvent and alice exits in full
    expect((await hook.positionValue(2)).liquidity).to.equal(posBefore.liquidity);
    expect((await hook.positionValue(2)).reward).to.equal(posBefore.reward);
    await expectSolvent(hook, positions);
    // after a collect the coin takes no new positions; exits, claims and sells go on
    expect((await hook.coins(addr)).closed).to.equal(true);
    await expect(hook.connect(alice).buy(addr, alice.address, 0, far(), { value: E("0.01") })).to.be.revertedWithCustomError(hook, "CoinClosed");
    await (await hook.connect(admin).collect(addr, 10000, fee.address)).wait();
    expect((await hook.coins(addr)).launchLiquidity).to.equal(0n);
    await (await hook.connect(alice).exit(2, true, 0, 0, far())).wait();
    await (await hook.connect(creator).exit(1, false, 0, 0, far())).wait();
    await expectSolvent(hook, positions);
  });

  it("rewards never exceed what was credited: many buys, claims, outside sells; fees collected; every exit still pays", async () => {
    const signers = await ethers.getSigners();
    const [admin, fee, creator] = signers;
    const users = signers.slice(3, 11);
    const { hook, positions, router } = await deployAll(admin, fee);
    const { coin } = await launch(hook, creator, E("0.003"));
    const addr = await coin.getAddress();
    await after(21);
    const k = await hook.poolKeyOf(addr);
    const key = [k[0], k[1], k[2], k[3], k[4]];
    // odd sizes so rounding bites
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < users.length; i++) {
        const u = users[i];
        await (await hook.connect(u).buy(addr, u.address, 0, far(), { value: E("0.0013") + BigInt(i * 7777 + round * 131) })).wait();
        await (await router.connect(u).swapExactIn(key, true, E("0.0007") + BigInt(i * 333), u.address, { value: E("0.001") })).wait();
        const bal = await coin.balanceOf(u.address);
        if (bal > 0n) {
          await (await coin.connect(u).approve(await router.getAddress(), bal)).wait();
          await (await router.connect(u).swapExactIn(key, false, bal / 3n + 17n, u.address)).wait();
        }
        const ids = await positions.idsOf(u.address);
        if (ids.length && (i + round) % 2 === 0) await (await hook.connect(u).claim(ids[0])).wait();
      }
      await expectSolvent(hook, positions);
    }
    await (await hook.collectPlatformFees()).wait();
    expect(await ethBal(await hook.getAddress())).to.be.gte(await pendingSum(hook, positions));
    for (const u of [creator, ...users]) for (const id of await positions.idsOf(u.address)) await (await hook.connect(u).exit(id, true, 0, 0, far())).wait();
    console.log("      after every exit the hook keeps", (await ethBal(await hook.getAddress())).toString(), "wei of rounding");
  });

  it("exit to ETH never gets stuck: with the launch liquidity removed, unsold coins come back as coins", async () => {
    const [admin, fee, creator] = await ethers.getSigners();
    const { hook, positions } = await deployAll(admin, fee);
    const { coin } = await launch(hook, creator, E("0.05"));
    const addr = await coin.getAddress();
    await after(21);
    await (await hook.connect(admin).collect(addr, 10000, admin.address)).wait();
    // the creator's position is the only liquidity left: its own coins cannot all be sold into nothing
    const e0 = await ethBal(creator.address), c0 = await coin.balanceOf(creator.address);
    const rc = await (await hook.connect(creator).exit(1, true, 0, 0, far())).wait();
    console.log("      sole position exit to ETH: got", ethers.formatEther((await ethBal(creator.address)) - e0 + gasOf(rc)), "ETH +", ethers.formatUnits((await coin.balanceOf(creator.address)) - c0, 18), "coins back");
    expect((await ethBal(creator.address)) - e0 + gasOf(rc)).to.be.gt(0n);
    await expectSolvent(hook, positions);
  });
});
