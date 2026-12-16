import { expect } from "chai";
import { ethers, network } from "hardhat";

// Base mainnet fork: the second contract set with 8-decimal pair assets.
//   FORK=1 FORK_BLOCK=<recent block> ROBINHOOD_RPC_URL=https://mainnet.base.org ROBINHOOD_CHAIN_ID=8453 \
//   HARDHAT_CONFIG=hardhat.config.size.ts npx hardhat test test/v4/pad2-base.fork.test.ts
const POOL_MANAGER = "0x498581fF718922c3f8e6A244956aF099B2652b2b";
const STATE_VIEW = "0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71";
const WETH = "0x4200000000000000000000000000000000000006";
const ROUTER02 = "0x2626664c2603336E57B271c5C0b26F421741e481";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const CBBTC = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf";
const CBBTC_FEED = "0x07DA0E54543a844a80ABE69c8A12F22B3aA59f9D"; // Chainlink cbBTC/USD, 8 decimals
const NVDAC = "0xb20000000000000000000078ee7ce2fE4908108C"; // Coinbase tokenized NVIDIA (B20, 8 decimals)
const NVDAC_USDC_CL = "0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC"; // Aerodrome Slipstream USDC/NVDAc
const ETH_USD_FEED = "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70";
const LIMITS: [number, number, bigint] = [40, 15, 5_000_000n];
const PLATFORM_BPS = 2000;
const HOOK_FLAGS = (1n << 7n) | (1n << 6n) | (1n << 3n) | (1n << 2n);
const FLAG_MASK = (1n << 14n) - 1n;
const E = ethers.parseEther;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function decimals() view returns (uint8)", "function deposit() payable"];
const coder = ethers.AbiCoder.defaultAbiCoder();
const v3Path = (...hops: (string | number)[]) => ethers.solidityPacked(hops.map((_, i) => (i % 2 ? "uint24" : "address")), hops);
const KEY_T = "tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)[]";
const route = (v3: string, cl: string[] = []) => coder.encode(["bytes", "address[]", KEY_T], [v3, cl, []]);
// ETH -> cbBTC on Uniswap V3 (0.05%); ETH -> USDC on Uniswap V3 (0.05%) -> NVDAc on Aerodrome.
const CBBTC_ROUTE = route(v3Path(WETH, 500, CBBTC));
const NVDAC_ROUTE = route(v3Path(WETH, 500, USDC), [NVDAC_USDC_CL]);
// Aerodrome Slipstream pools from the same factory as NVDAc's: WETH/USDC (spacing 50) and WETH/cbBTC (spacing 10).
const AERO_USDC_ROUTE = route("0x", ["0x4a7af46bc8abc00048c6c7920a1488daf568366c"]);
const AERO_CBBTC_ROUTE = route("0x", ["0xbb5507daae822ba89c4da61bbfdf4b49a1666bac"]);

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
  const factory = await (await ethers.getContractFactory("PadV2Factory")).deploy(
    admin.address, admin.address, POOL_MANAGER, hookAddr, await tokenDeployer.getAddress(), WETH, ethUsd8, PLATFORM_BPS, ...LIMITS,
  );
  const router = await (await ethers.getContractFactory("PadV2Router")).deploy(POOL_MANAGER, await factory.getAddress(), WETH, ROUTER02);
  await (await factory.connect(admin).setConverter(await router.getAddress())).wait();
  await (await tokenDeployer.setFactory(await factory.getAddress())).wait();
  await (await hook.connect(admin).setFactory(await factory.getAddress())).wait();
  return { factory, router, hook };
}

/** USD per whole NVDAc, from its Aerodrome pool (token0 USDC, 6 dp; token1 NVDAc, 8 dp). */
async function nvdaUsd8(): Promise<bigint> {
  const pool = new ethers.Contract(NVDAC_USDC_CL, ["function slot0() view returns (uint160,int24,uint16,uint16,uint16,bool)"], ethers.provider);
  const sp = (await pool.slot0())[0] as bigint;
  // raw NVDAc per raw USDC = (sp / 2^96)^2  =>  USD per NVDAc = 1e8/1e6 / that, in 8 dp
  return (100n * (1n << 192n) * 10n ** 8n) / (sp * sp);
}

async function launch(factory: any, creator: any, pair: string, fee: number, split: [number, number, number, number], ethIn = 0n, r = "0x") {
  const n = Number(await factory.totalTokens());
  const p = { name: "Base Test", symbol: "BTST", metadataURI: "{}", pair, taxBps: fee * 100, creatorBps: split[0] * 100, holderBps: split[1] * 100, burnBps: split[2] * 100, lpBps: split[3] * 100, maxTxBps: 0, antiMev: false };
  await (await factory.connect(creator).launch(p, ethers.hexlify(ethers.randomBytes(32)), r, { value: ethIn })).wait();
  return ethers.getContractAt("PadV2Token", await factory.allTokens(n));
}

/** The coin's market cap in USD at its pool price. */
async function capUsd(factory: any, coin: string, pairUsd8: bigint, pairDec: number): Promise<number> {
  const view = new ethers.Contract(STATE_VIEW, ["function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)"], ethers.provider);
  const key = await factory.poolKeyOf(coin);
  const id = ethers.keccak256(coder.encode(["address", "address", "uint24", "int24", "address"], [key[0], key[1], key[2], key[3], key[4]]));
  const sp = Number((await view.getSlot0(id))[0]) / 2 ** 96;
  const raw = BigInt(key[0]) === BigInt(coin) ? sp * sp : 1 / (sp * sp); // raw pair per raw coin
  return raw * 1e27 / 10 ** pairDec * (Number(pairUsd8) / 1e8);
}

async function pastSnipe() {
  await network.provider.send("evm_increaseTime", [30]);
  for (let i = 0; i < 3; i++) await network.provider.send("evm_mine", []);
}

describe("pad v2 on Base (fork): pairs with 8 decimals and Aerodrome routes", function () {
  this.timeout(1_800_000);

  it("approves 6 to 18 decimal pairs, prices cbBTC from Chainlink, and refuses unsolicited pool callbacks", async () => {
    const [admin, stranger] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    await (await factory.connect(admin).setQuoteAsset(CBBTC, true, 0, CBBTC_FEED)).wait();
    await (await factory.connect(admin).setQuoteAsset(USDC, true, 1_0000_0000n, ethers.ZeroAddress)).wait(); // 6 decimals
    const btc = await factory.pairUsdPrice(CBBTC);
    console.log("      cbBTC price from Chainlink: $" + (Number(btc) / 1e8).toFixed(2));
    expect(btc).to.be.gt(10_000n * 10n ** 8n);
    await expect(router.connect(stranger).uniswapV3SwapCallback(1, 0, coder.encode(["address"], [WETH]))).to.be.revertedWithCustomError(router, "BadRoute");
  });

  it("every coin has the same runtime code, so one published source covers them all", async () => {
    const [admin, creator, other] = await ethers.getSigners();
    const { factory } = await deployAll(admin);
    await (await factory.connect(admin).setQuoteAsset(CBBTC, true, 0, CBBTC_FEED)).wait();
    const a = await launch(factory, creator, WETH, 2, [20, 60, 0, 0]);
    const b = await launch(factory, other, CBBTC, 3, [10, 30, 20, 20]);
    const ca = await ethers.provider.getCode(await a.getAddress()), cb = await ethers.provider.getCode(await b.getAddress());
    expect(ca.length).to.be.gt(1000);
    expect(ca).to.equal(cb);
    // and the settings still read back per coin
    expect(await a.holderBps()).to.equal(6000n); expect(await b.holderBps()).to.equal(3000n);
    expect(await a.paysEth()).to.equal(true); expect(await b.paysEth()).to.equal(false);
    expect(await b.minAutoSend()).to.be.gt(0n);
  });

  it("a hook reporting absurd fees cannot block transfers: the coin bounds its own books", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router, hook } = await deployAll(admin);
    const coin = await launch(factory, creator, WETH, 2, [20, 60, 0, 0], E("0.01"));
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    for (const w of [alice, bob]) await (await router.connect(w).buy(coinAddr, "0x", 0, { value: E("0.05") })).wait();
    await network.provider.send("evm_mine", []);
    // Act as the hook and report fees no trade could produce.
    const hookAddr = await hook.getAddress();
    await network.provider.send("hardhat_impersonateAccount", [hookAddr]);
    await network.provider.send("hardhat_setBalance", [hookAddr, "0x56BC75E2D63100000"]);
    const h = await ethers.getSigner(hookAddr);
    await expect(coin.connect(h).accrue(1n << 129n, 0, 0, 0, 0)).to.be.revertedWithCustomError(coin, "BadAccrue");
    const c0 = await coin.creatorFees();
    await (await coin.connect(h).accrue(1n << 128n, 0, 0, 0, 0)).wait(); // the largest allowed, repeatedly
    await (await coin.connect(h).accrue(1n << 128n, 0, 0, 0, 0)).wait();
    await network.provider.send("evm_mine", []);
    await network.provider.send("hardhat_stopImpersonatingAccount", [hookAddr]);
    // Holders' books stay sane, every transfer and trade still goes through.
    for (const w of [creator, alice, bob]) await coin.pendingRewards(w.address);
    await (await coin.connect(alice).transfer(bob.address, 1000n)).wait();
    await (await coin.connect(bob).transfer(alice.address, await coin.balanceOf(bob.address))).wait();
    const bal = await coin.balanceOf(alice.address);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    await (await router.connect(alice).sell(coinAddr, bal, "0x", 0)).wait();
    await (await router.connect(bob).buy(coinAddr, "0x", 0, { value: E("0.01") })).wait();
    // The reported fees were booked within bounds (the creator's share shows them).
    expect((await coin.creatorFees()) - c0).to.be.gt(1n << 120n);
  });

  it("cbBTC pair: launches at about $3,000, trades in ETH over Uniswap V3, pays holders in cbBTC and lets them claim as ETH", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    await (await factory.connect(admin).setQuoteAsset(CBBTC, true, 0, CBBTC_FEED)).wait();
    const coin = await launch(factory, creator, CBBTC, 2, [20, 60, 0, 0], E("0.01"), CBBTC_ROUTE);
    const coinAddr = await coin.getAddress();
    const btc = await factory.pairUsdPrice(CBBTC);
    // The creator's first buy has moved it a little from $3,000.
    const cap0 = await capUsd(factory, coinAddr, btc, 8);
    console.log("      market cap after the creator's 0.01 ETH first buy: $" + cap0.toFixed(0));
    expect(cap0).to.be.gt(3000).and.lt(30000);
    expect(await coin.balanceOf(creator.address)).to.be.gt(0n);
    await pastSnipe();
    for (const w of [alice, bob]) await (await router.connect(w).buy(coinAddr, CBBTC_ROUTE, 0, { value: E("0.3") })).wait();
    await network.provider.send("evm_mine", []);
    // Sell half of Alice's coins back to ETH along the same route.
    const bal = await coin.balanceOf(alice.address);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    const eth0 = await ethers.provider.getBalance(alice.address);
    await (await router.connect(alice).sell(coinAddr, bal / 2n, CBBTC_ROUTE, 0)).wait();
    expect(await ethers.provider.getBalance(alice.address)).to.be.gt(eth0);
    await network.provider.send("evm_mine", []);
    const cbbtc = new ethers.Contract(CBBTC, ERC20, ethers.provider);
    const owed = await coin.pendingRewards(bob.address);
    console.log("      Bob's holder rewards so far:", Number(owed) / 1e8, "cbBTC; held by the coin:", Number(await cbbtc.balanceOf(coinAddr)) / 1e8);
    expect(owed).to.be.gt(0n);
    // Claim as ETH through the router: cbBTC -> WETH on Uniswap V3.
    const bobEth = await ethers.provider.getBalance(bob.address);
    const rc = await (await coin.connect(bob).claimRewardsAsEth(0, CBBTC_ROUTE)).wait();
    const gasCost = rc!.gasUsed * rc!.gasPrice;
    expect((await ethers.provider.getBalance(bob.address)) + gasCost).to.be.gt(bobEth);
    expect(await coin.pendingRewards(bob.address)).to.equal(0n);
    for (const who of [await router.getAddress()]) expect(await cbbtc.balanceOf(who)).to.equal(0n);
  });

  it("USDC pair (6 decimals) over Aerodrome: launches at about $3,000, burns and deepens, and pays the creator as ETH back through Aerodrome", async () => {
    const [admin, creator, alice, bob] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    await (await factory.connect(admin).setQuoteAsset(USDC, true, 1_0000_0000n, ethers.ZeroAddress)).wait();
    const coin = await launch(factory, creator, USDC, 3, [10, 30, 20, 20]);
    const coinAddr = await coin.getAddress();
    const cap0 = await capUsd(factory, coinAddr, 1_0000_0000n, 6);
    console.log("      market cap at launch: $" + cap0.toFixed(0));
    expect(cap0).to.be.closeTo(3000, 60); // the start is within one tick-spacing step of $3,000
    await pastSnipe();
    const usdc = new ethers.Contract(USDC, ERC20, ethers.provider);
    for (const w of [alice, bob]) await (await router.connect(w).buy(coinAddr, AERO_USDC_ROUTE, 0, { value: E("0.2") })).wait();
    expect(await coin.totalBurned()).to.be.gt(0n);
    expect(await coin.totalLpAdded()).to.be.gt(0n);
    await network.provider.send("evm_mine", []);
    const bal = await coin.balanceOf(alice.address);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    const eth0 = await ethers.provider.getBalance(alice.address);
    await (await router.connect(alice).sell(coinAddr, bal, AERO_USDC_ROUTE, 0)).wait();
    expect(await ethers.provider.getBalance(alice.address)).to.be.gt(eth0);
    console.log("      burned", ethers.formatEther(await coin.totalBurned()), "coins; holder rewards", Number(await coin.totalHolderRewards()) / 1e6, "USDC");
    expect(await usdc.balanceOf(await router.getAddress())).to.equal(0n);
    let pending = 0n; for (const w of [creator, alice, bob]) pending += await coin.pendingRewards(w.address);
    const slack = (await usdc.balanceOf(coinAddr)) - (await coin.creatorFees()) - (await coin.platformFees()) - pending - (await coin.heldForHolders());
    expect(slack).to.be.gte(0n);
    const cEth = await ethers.provider.getBalance(creator.address);
    const rc = await (await coin.connect(creator).claimCreatorFees(true, 0, AERO_USDC_ROUTE)).wait();
    expect((await ethers.provider.getBalance(creator.address)) + rc!.gasUsed * rc!.gasPrice).to.be.gt(cEth);
  });

  it("routes mix: a cbBTC coin is bought through Aerodrome and sold through Uniswap V3", async () => {
    const [admin, creator, alice] = await ethers.getSigners();
    const { factory, router } = await deployAll(admin);
    await (await factory.connect(admin).setQuoteAsset(CBBTC, true, 0, CBBTC_FEED)).wait();
    const coin = await launch(factory, creator, CBBTC, 1, [0, 80, 0, 0]);
    const coinAddr = await coin.getAddress();
    await pastSnipe();
    await (await router.connect(alice).buy(coinAddr, AERO_CBBTC_ROUTE, 0, { value: E("0.1") })).wait();
    const bal = await coin.balanceOf(alice.address);
    expect(bal).to.be.gt(0n);
    await network.provider.send("evm_mine", []);
    await (await coin.connect(alice).approve(await router.getAddress(), bal)).wait();
    const eth0 = await ethers.provider.getBalance(alice.address);
    await (await router.connect(alice).sell(coinAddr, bal, CBBTC_ROUTE, 0)).wait();
    const back = (await ethers.provider.getBalance(alice.address)) - eth0;
    console.log("      0.1 ETH in through Aerodrome, back out through Uniswap V3:", ethers.formatEther(back), "ETH (before gas)");
    expect(back).to.be.gt(E("0.09"));
  });
});
