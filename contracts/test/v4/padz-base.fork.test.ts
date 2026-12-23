import { expect } from "chai";
import { ethers, network } from "hardhat";

// Base mainnet fork: coins paired with ZEC (Coinbase Wrapped ZEC, 8 decimals) on the flat-fee launcher (PadZFactory with
// PadV2's hook, coin and router): 1% of every trade to the platform and the creator's own 0%, 0.25% or 0.5%, in ZEC.
//   FORK=1 FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://mainnet.base.org ROBINHOOD_CHAIN_ID=8453 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/padz-base.fork.test.ts
const POOL_MANAGER = "0x498581fF718922c3f8e6A244956aF099B2652b2b";
const STATE_VIEW = "0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71";
const WETH = "0x4200000000000000000000000000000000000006";
const ROUTER02 = "0x2626664c2603336E57B271c5C0b26F421741e481";
const CBZEC = "0xb2000000000000000000008501b13360000cb2ec";
const CBZEC_USDC_V3 = "0x824eD9D2f9ca65636ebA5A89D3BC3c9FE7cc3F9a"; // Uniswap V3 USDC/cbZEC 1% (token0 USDC, 6 dp; token1 cbZEC, 8 dp)
const ETH_USD_FEED = "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70";
const LIMITS: [number, number, bigint] = [40, 15, 5_000_000n];
const HOOK_FLAGS = (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const E = ethers.parseEther;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function decimals() view returns (uint8)"];
const coder = ethers.AbiCoder.defaultAbiCoder();
const v3Path = (...hops: (string | number)[]) => ethers.solidityPacked(hops.map((_, i) => (i % 2 ? "uint24" : "address")), hops);
const KEY_T = "tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)[]";
const route = (v3: string, cl: string[] = []) => coder.encode(["bytes", "address[]", KEY_T], [v3, cl, []]);
// ETH -> cbZEC on Uniswap V3, the 1% pool, which is where the liquidity is.
const ZEC_ROUTE = route(v3Path(WETH, 10000, CBZEC));
const zec = (v: bigint) => (Number(v) / 1e8).toFixed(8);

async function deployAll(admin: any) {
  const c2 = await (await ethers.getContractFactory("HookDeployer")).deploy();
  const c2Addr = await c2.getAddress();
  const Hook = await ethers.getContractFactory("PadV2Hook");
  const init = ethers.concat([Hook.bytecode, coder.encode(["address", "address"], [POOL_MANAGER, admin.address])]);
  const hash = ethers.keccak256(init);
  let salt = "", hookAddr = "";
  for (let i = 0n; i < 2_000_000n; i++) {
    const s = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const a = ethers.getCreate2Address(c2Addr, s, hash);
    if ((BigInt(a) & FLAG_MASK) === HOOK_FLAGS) { salt = s; hookAddr = a; break; }
  }
  await (await c2.deploy(salt, init)).wait();
  const hook = await ethers.getContractAt("PadV2Hook", hookAddr);
  const tokenDeployer = await (await ethers.getContractFactory("PadV2TokenDeployer")).deploy();
  const feed = new ethers.Contract(ETH_USD_FEED, ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"], ethers.provider);
  const ethUsd8 = (await feed.latestRoundData())[1];
  const factory = await (await ethers.getContractFactory("PadZFactory")).deploy(
    admin.address, admin.address, POOL_MANAGER, hookAddr, await tokenDeployer.getAddress(), WETH, ethUsd8, ...LIMITS,
  );
  const router = await (await ethers.getContractFactory("PadV2Router")).deploy(POOL_MANAGER, await factory.getAddress(), WETH, ROUTER02);
  await (await factory.connect(admin).setConverter(await router.getAddress())).wait();
  await (await tokenDeployer.setFactory(await factory.getAddress())).wait();
  await (await hook.connect(admin).setFactory(await factory.getAddress())).wait();
  return { factory, router, hook };
}

/** USD per whole cbZEC, from its Uniswap V3 pool against USDC. */
async function zecUsd8(): Promise<bigint> {
  const pool = new ethers.Contract(CBZEC_USDC_V3, ["function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)"], ethers.provider);
  const sp = (await pool.slot0())[0] as bigint;
  // raw cbZEC per raw USDC = (sp / 2^96)^2  =>  USD per cbZEC = 1e8/1e6 / that, in 8 dp
  return (100n * (1n << 192n) * 10n ** 8n) / (sp * sp);
}

/** `creatorFee`: 0, 25 or 50 (bps of a trade). `to`: who is paid it. */
const params = (creatorFee: number, to: "creator" | "holders" = "creator") => {
  const taxBps = 100 + creatorFee, part = Math.floor((creatorFee * 10_000) / taxBps);
  return { name: "Zec Test", symbol: "ZTST", metadataURI: "{}", pair: CBZEC, taxBps, creatorBps: to === "creator" ? part : 0, holderBps: to === "holders" ? part : 0, burnBps: 0, lpBps: 0, maxTxBps: 0, antiMev: false };
};
async function launch(factory: any, creator: any, p: any, ethIn = 0n, r = "0x") {
  const n = Number(await factory.totalTokens());
  await (await factory.connect(creator).launch(p, ethers.hexlify(ethers.randomBytes(32)), r, { value: ethIn })).wait();
  return ethers.getContractAt("PadV2Token", await factory.allTokens(n));
}

async function capUsd(factory: any, coin: string, pairUsd8: bigint): Promise<number> {
  const view = new ethers.Contract(STATE_VIEW, ["function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)"], ethers.provider);
  const key = await factory.poolKeyOf(coin);
  const id = ethers.keccak256(coder.encode(["address", "address", "uint24", "int24", "address"], [key[0], key[1], key[2], key[3], key[4]]));
  const sp = Number((await view.getSlot0(id))[0]) / 2 ** 96;
  const raw = BigInt(key[0]) === BigInt(coin) ? sp * sp : 1 / (sp * sp); // raw pair per raw coin
  return (raw * 1e27) / 1e8 * (Number(pairUsd8) / 1e8);
}

async function pastSnipe() {
  await network.provider.send("evm_increaseTime", [60]);
  for (let i = 0; i < 3; i++) await network.provider.send("evm_mine", []);
}

describe("flat-fee launcher on Base (fork): coins paired with ZEC", function () {
  this.timeout(1_800_000);
  const cbzec = new ethers.Contract(CBZEC, ERC20, ethers.provider);

  // cbZEC is a B-20 token: a precompile of the Base node, which a hardhat fork cannot run. A plain 8-decimal token is
  // put at its address, and every pool that holds cbZEC is given the balance it really holds at the forked block, so
  // the Uniswap pools trade at their real prices and depths. What Coinbase's own token does beyond a plain transfer
  // (it can be paused or frozen by its issuer) is not covered here.
  before(async () => {
    const real = new ethers.JsonRpcProvider(process.env.ROBINHOOD_RPC_URL, 8453, { staticNetwork: true });
    const at = Number(process.env.FORK_BLOCK), live = new ethers.Contract(CBZEC, ERC20, real);
    const holders = ["0x00278697f1264852eF465b6CAC9183639db22AA7", CBZEC_USDC_V3, POOL_MANAGER];
    const held = await Promise.all(holders.map((h) => live.balanceOf(h, { blockTag: at }) as Promise<bigint>));
    const mock = await (await ethers.getContractFactory("MockPairToken")).deploy();
    await network.provider.send("hardhat_setCode", [CBZEC, await ethers.provider.getCode(await mock.getAddress())]);
    const z = await ethers.getContractAt("MockPairToken", CBZEC);
    for (let i = 0; i < holders.length; i++) await (await z.mint(holders[i], held[i])).wait();
    console.log("      cbZEC in its pools at the forked block: " + held.map(zec).join(", "));
  });

  it("the fee a launch may choose: 1% to the platform, and 0%, 0.25% or 0.5% to the creator or the holders; nothing else", async () => {
    const [admin, creator] = await ethers.getSigners();
    const { factory } = await deployAll(admin);
    const usd = await zecUsd8();
    console.log("      ZEC price from its Uniswap pool: $" + (Number(usd) / 1e8).toFixed(2));
    // Not approved yet: no launch.
    await expect(launch(factory, creator, params(25))).to.be.revertedWithCustomError(factory, "QuoteNotApproved");
    await (await factory.connect(admin).setQuoteAsset(CBZEC, true, usd, ethers.ZeroAddress)).wait();
    for (const [fee, to] of [[0, "creator"], [25, "creator"], [50, "creator"], [25, "holders"], [50, "holders"]] as const) {
      const coin = await launch(factory, creator, params(fee, to));
      expect(await coin.creatorBps()).to.equal(to === "creator" ? Math.floor((fee * 10_000) / (100 + fee)) : 0);
      expect(await coin.holderBps()).to.equal(to === "holders" ? Math.floor((fee * 10_000) / (100 + fee)) : 0);
    }
    const bad = (change: object) => expect(launch(factory, creator, { ...params(25), ...change })).to.be.revertedWithCustomError(factory, "InvalidParams");
    await bad({ taxBps: 200, creatorBps: 5000 });       // a 2% fee
    await bad({ taxBps: 300, creatorBps: 6666 });       // a 3% fee
    await bad({ taxBps: 175, creatorBps: 4285 });       // a 0.75% creator fee
    await bad({ taxBps: 110, creatorBps: 909 });        // not a step of 0.25%
    await bad({ taxBps: 75, creatorBps: 0 });           // under the platform's 1%
    await bad({ creatorBps: 3000 });                    // more of the fee than the creator's part
    await bad({ creatorBps: 1000 });                    // less: the platform would take more than 1%
    await bad({ creatorBps: 1000, holderBps: 1000 });   // both
    await bad({ creatorBps: 1000, burnBps: 1000 });     // a burn share
    await bad({ creatorBps: 1000, lpBps: 1000 });       // a liquidity share
  });

  it("a ZEC coin: launches at about $3,000, trades with ETH through the ZEC pool, and takes 1% + 0.25% in ZEC", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    const usd = await zecUsd8();
    await (await factory.connect(admin).setQuoteAsset(CBZEC, true, usd, ethers.ZeroAddress)).wait();
    const plain = await launch(factory, creator, params(25));
    expect(await capUsd(factory, await plain.getAddress(), usd)).to.be.closeTo(3000, 60);
    // With a first buy in ETH, in the same transaction.
    const coin = await launch(factory, creator, params(25), E("0.01"), ZEC_ROUTE);
    const addr = await coin.getAddress();
    console.log("      market cap after a 0.01 ETH first buy: $" + (await capUsd(factory, addr, usd)).toFixed(0));
    expect(await coin.balanceOf(creator.address)).to.be.gt(0n);
    await pastSnipe();

    // One buy, measured: what entered in ZEC, and what of it was taken.
    const pm0 = (await cbzec.balanceOf(POOL_MANAGER)) as bigint, held0 = (await cbzec.balanceOf(addr)) as bigint;
    const p0 = (await coin.platformFees()) as bigint, c0 = (await coin.creatorFees()) as bigint;
    await (await router.connect(alice).buy(addr, ZEC_ROUTE, 0, { value: E("0.3") })).wait();
    const platform = ((await coin.platformFees()) as bigint) - p0, toCreator = ((await coin.creatorFees()) as bigint) - c0;
    const fee = ((await cbzec.balanceOf(addr)) as bigint) - held0, zecIn = ((await cbzec.balanceOf(POOL_MANAGER)) as bigint) - pm0 + fee;
    console.log(`      a 0.3 ETH buy brought ${zec(zecIn)} ZEC: fee ${zec(fee)} (${((Number(fee) / Number(zecIn)) * 100).toFixed(3)}%), platform ${zec(platform)} (${((Number(platform) / Number(zecIn)) * 100).toFixed(3)}%), creator ${zec(toCreator)} (${((Number(toCreator) / Number(zecIn)) * 100).toFixed(3)}%)`);
    expect(platform + toCreator).to.equal(fee);
    expect(Number(fee) / Number(zecIn)).to.be.closeTo(0.0125, 0.0001);
    expect(Number(platform) / Number(zecIn)).to.be.closeTo(0.01, 0.0001);
    expect(Number(toCreator) / Number(zecIn)).to.be.closeTo(0.0025, 0.0001);
    expect(await coin.balanceOf(alice.address)).to.be.gt(0n);

    // A sell pays the same fee, and the seller gets ETH.
    await (await router.connect(bob).buy(addr, ZEC_ROUTE, 0, { value: E("0.2") })).wait();
    const bal = (await coin.balanceOf(alice.address)) as bigint;
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    const eth0 = await ethers.provider.getBalance(alice.address), p1 = (await coin.platformFees()) as bigint;
    await (await router.connect(alice).sell(addr, bal, ZEC_ROUTE, 0)).wait();
    expect(await ethers.provider.getBalance(alice.address)).to.be.gt(eth0);
    expect(await coin.platformFees()).to.be.gt(p1);
    console.log("      0.3 ETH in, then everything sold: " + ethers.formatEther((await ethers.provider.getBalance(alice.address)) - eth0) + " ETH back (two ZEC-pool crossings at 1% and two coin trades at 1.25%, and price moves)");

    // The creator is paid in ZEC, or as ETH; the platform's share goes to the fee recipient in ZEC.
    const due = (await coin.creatorFees()) as bigint, z0 = (await cbzec.balanceOf(creator.address)) as bigint;
    await (await coin.connect(creator).claimCreatorFees(false, 0, "0x")).wait();
    expect(((await cbzec.balanceOf(creator.address)) as bigint) - z0).to.equal(due);
    await (await router.connect(bob).buy(addr, ZEC_ROUTE, 0, { value: E("0.1") })).wait();
    const ce0 = await ethers.provider.getBalance(creator.address);
    const rc = await (await coin.connect(creator).claimCreatorFees(true, 0, ZEC_ROUTE)).wait();
    expect((await ethers.provider.getBalance(creator.address)) + rc!.gasUsed * rc!.gasPrice).to.be.gt(ce0);
    const owed = (await coin.platformFees()) as bigint, a0 = (await cbzec.balanceOf(admin.address)) as bigint;
    await (await factory.connect(bob).pushPlatformFees([addr])).wait();
    expect(((await cbzec.balanceOf(admin.address)) as bigint) - a0).to.equal(owed);
    console.log("      platform's share paid to its recipient: " + zec(owed) + " ZEC");
    expect(await cbzec.balanceOf(await router.getAddress())).to.equal(0n);
  });

  it("a coin that pays its holders: 0.5% of every trade is theirs, in ZEC", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    await (await factory.connect(admin).setQuoteAsset(CBZEC, true, await zecUsd8(), ethers.ZeroAddress)).wait();
    const coin = await launch(factory, creator, params(50, "holders"));
    const addr = await coin.getAddress();
    await pastSnipe();
    await (await router.connect(alice).buy(addr, ZEC_ROUTE, 0, { value: E("0.3") })).wait();
    await network.provider.send("evm_mine", []);
    const held0 = (await cbzec.balanceOf(addr)) as bigint, pm0 = (await cbzec.balanceOf(POOL_MANAGER)) as bigint, p0 = (await coin.platformFees()) as bigint;
    await (await router.connect(bob).buy(addr, ZEC_ROUTE, 0, { value: E("0.3") })).wait();
    await network.provider.send("evm_mine", []);
    const fee = ((await cbzec.balanceOf(addr)) as bigint) - held0, zecIn = ((await cbzec.balanceOf(POOL_MANAGER)) as bigint) - pm0 + fee;
    const platform = ((await coin.platformFees()) as bigint) - p0;
    expect(Number(platform) / Number(zecIn)).to.be.closeTo(0.01, 0.0001);
    expect(await coin.creatorFees()).to.equal(0n);
    const owedA = (await coin.pendingRewards(alice.address)) as bigint, owedB = (await coin.pendingRewards(bob.address)) as bigint;
    console.log(`      a 0.3 ETH buy: platform ${zec(platform)} ZEC (${((Number(platform) / Number(zecIn)) * 100).toFixed(3)}%); holders are owed ${zec(owedA)} (Alice) and ${zec(owedB)} (Bob) ZEC`);
    expect(owedA).to.be.gt(0n);
    const z0 = (await cbzec.balanceOf(alice.address)) as bigint;
    await (await coin.connect(alice).claimRewards()).wait();
    expect(((await cbzec.balanceOf(alice.address)) as bigint) - z0).to.be.gte(owedA);
  });

  it("the admin's powers, as on Inkbeat's first set: pause, the fee recipient, the pairs, and taking a coin's liquidity out; nobody else", async () => {
    const [admin, creator, alice, bob, safe] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    await (await factory.connect(admin).setQuoteAsset(CBZEC, true, await zecUsd8(), ethers.ZeroAddress)).wait();
    const coin = await launch(factory, creator, params(25));
    const addr = await coin.getAddress();
    await pastSnipe();
    await (await router.connect(alice).buy(addr, ZEC_ROUTE, 0, { value: E("0.5") })).wait();
    // Only the admin.
    for (const who of [creator, alice]) {
      await expect(factory.connect(who).pause()).to.be.revertedWithCustomError(factory, "NotAdmin");
      await expect(factory.connect(who).setFeeRecipient(who.address)).to.be.revertedWithCustomError(factory, "NotAdmin");
      await expect(factory.connect(who).setQuoteAsset(WETH, true, 1n, ethers.ZeroAddress)).to.be.reverted;
      await expect(factory.connect(who).collect(addr, 10_000, who.address)).to.be.revertedWithCustomError(factory, "NotAdmin");
    }
    // Pause stops launches, not trades.
    await (await factory.connect(admin).pause()).wait();
    await expect(launch(factory, creator, params(0))).to.be.revertedWithCustomError(factory, "LaunchesPaused");
    await (await router.connect(bob).buy(addr, ZEC_ROUTE, 0, { value: E("0.05") })).wait();
    await (await factory.connect(admin).resume()).wait();
    // The fee recipient.
    await (await factory.connect(admin).setFeeRecipient(safe.address)).wait();
    const owed = (await coin.platformFees()) as bigint;
    await (await factory.connect(bob).pushPlatformFees([addr])).wait();
    expect(await cbzec.balanceOf(safe.address)).to.equal(owed);
    // Taking liquidity out: half, then the rest. The ZEC buyers paid in and the coins left in the pool go to the wallet named.
    const z0 = (await cbzec.balanceOf(safe.address)) as bigint, k0 = (await coin.balanceOf(safe.address)) as bigint;
    await (await factory.connect(admin).collect(addr, 5_000, safe.address)).wait();
    const zHalf = ((await cbzec.balanceOf(safe.address)) as bigint) - z0;
    expect(zHalf).to.be.gt(0n);
    expect(((await coin.balanceOf(safe.address)) as bigint) - k0).to.be.gt(0n);
    await (await factory.connect(admin).collect(addr, 10_000, safe.address)).wait();
    const zAll = ((await cbzec.balanceOf(safe.address)) as bigint) - z0;
    console.log("      taken out by the admin: " + zec(zAll) + " ZEC and " + ethers.formatEther(((await coin.balanceOf(safe.address)) as bigint) - k0) + " coins");
    expect(zAll).to.be.gt(zHalf);
    // With all of it out, the coin cannot be bought.
    await expect(router.connect(bob).buy(addr, ZEC_ROUTE, 0, { value: E("0.05") })).to.be.reverted;
  });
});
