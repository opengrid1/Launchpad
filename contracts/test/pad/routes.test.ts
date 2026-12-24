import { expect } from "chai";
import { ethers } from "hardhat";
import { deployPad, launch, E, coder, type Pad } from "./fixture";

/**
 * A coin paired with something other than ETH, traded with ETH along a route:
 * WETH to a dollar to a stock, through ordinary Uniswap v4 pools that stand in
 * for a stock venue. And the flywheel turning stock fees into ETH on that route.
 */
describe("pad: ETH routes to a non-ETH pair", () => {
  let p: Pad;
  let usd: any, stock: any, USD: string, STOCK: string;
  let route: string, shortRoute: string;
  const Q96 = 2n ** 96n;
  const sqrt = (v: bigint) => { let x = v, y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + v / x) / 2n; } return x; };

  /** An ordinary pool between two tokens at `bPerA` (raw b per raw a, as a fraction), with deep liquidity. */
  const pool = async (a: string, b: string, num: bigint, den: bigint, liquidity: bigint) => {
    const aIs0 = BigInt(a) < BigInt(b);
    const key = { currency0: aIs0 ? a : b, currency1: aIs0 ? b : a, fee: 3000, tickSpacing: 60, hooks: ethers.ZeroAddress };
    // price is currency1 per currency0
    const [n, d] = aIs0 ? [num, den] : [den, num];
    await p.pm.initialize(key, sqrt((n * Q96 * Q96) / d));
    const lp = await p.d("MockV4Lp", p.PM);
    for (const t of [usd, stock, p.weth]) await t.connect(p.bob).approve(await lp.getAddress(), ethers.MaxUint256);
    await lp.connect(p.bob).seed(key, -887220, 887220, liquidity);
    return key;
  };
  const encode = (hops: any[]) => coder.encode(
    ["bytes", "address[]", "tuple(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)[]"], ["0x", [], hops],
  );

  before(async () => {
    p = await deployPad();
    usd = await p.d("MockToken", "Dollar", "USD", 6);
    stock = await p.d("MockToken", "Stock", "STK", 18);
    USD = await usd.getAddress(); STOCK = await stock.getAddress();
    await usd.mint(p.bob.address, 10_000_000n * 10n ** 6n);
    await stock.mint(p.bob.address, E(100_000));
    await p.weth.connect(p.bob).deposit({ value: E(2000) });
    // 1 WETH = 3,000 USD; 1 STK = 100 USD
    const k1 = await pool(p.WETH, USD, 3000n * 10n ** 6n, 10n ** 18n, 10n ** 16n);
    const k2 = await pool(USD, STOCK, 10n ** 18n, 100n * 10n ** 6n, 10n ** 17n);
    route = encode([k1, k2]);
    shortRoute = encode([k1]);
    await p.factory.connect(p.admin).setQuoteAsset(STOCK, true, 100n * 10n ** 8n, ethers.ZeroAddress);
    await p.factory.connect(p.admin).setQuoteAsset(USD, true, 10n ** 8n, ethers.ZeroAddress);
  });

  it("buys and sells a stock-paired coin with ETH, and the preview matches", async () => {
    const { coin, addr, id } = await launch(p, { quote: STOCK });
    const spend = E(0.05); // $150 into a $5,000 coin

    const preview: bigint = await p.router.connect(p.alice).previewVia.staticCall(addr, STOCK, route, true, spend);
    await p.router.connect(p.alice).buyVia(addr, STOCK, route, preview, p.alice.address, { value: spend });
    const got: bigint = await coin.balanceOf(p.alice.address);
    expect(got).to.equal(preview);
    // 3% of the supply for $150, less two 0.3% hops, the 1% fee and the price moving
    expect(Number(got) / 1e27).to.be.within(0.027, 0.030);
    expect(await stock.balanceOf(p.alice.address)).to.equal(0n);
    expect(await stock.balanceOf(p.ROUTER)).to.equal(0n);
    expect(await usd.balanceOf(p.ROUTER)).to.equal(0n);
    expect(await p.bank.creatorFees(id), "the fee is taken in the stock").to.be.gt(0n);

    await ethers.provider.send("evm_mine", []);
    await coin.connect(p.alice).approve(p.ROUTER, got);
    const sellPreview: bigint = await p.router.connect(p.alice).previewVia.staticCall(addr, STOCK, route, false, got);
    const before = await ethers.provider.getBalance(p.alice.address);
    const rc = await (await p.router.connect(p.alice).sellVia(addr, STOCK, got, route, sellPreview, p.alice.address)).wait();
    const back = (await ethers.provider.getBalance(p.alice.address)) - before + rc.gasUsed * rc.gasPrice;
    expect(back).to.equal(sellPreview);
    expect(back).to.be.gt((spend * 95n) / 100n).and.lt(spend);
  });

  it("holds the trader to the minimum and refuses a route that does not fit", async () => {
    const { addr } = await launch(p, { quote: STOCK });
    const preview: bigint = await p.router.connect(p.alice).previewVia.staticCall(addr, STOCK, route, true, E(0.01));
    await expect(p.router.connect(p.alice).buyVia(addr, STOCK, route, preview + 1n, p.alice.address, { value: E(0.01) }))
      .to.be.revertedWithCustomError(p.router, "Slippage");
    // a route that stops at the dollar does not reach the stock
    await expect(p.router.connect(p.alice).buyVia(addr, STOCK, shortRoute, 0, p.alice.address, { value: E(0.01) }))
      .to.be.revertedWithCustomError(p.router, "BadRoute");
    // a route with no hops, or one that does not start at WETH
    await expect(p.router.connect(p.alice).buyVia(addr, STOCK, encode([]), 0, p.alice.address, { value: E(0.01) }))
      .to.be.revertedWithCustomError(p.router, "BadRoute");
    // the same coin still trades in the stock itself
    await stock.mint(p.alice.address, E(1));
    await stock.connect(p.alice).approve(p.ROUTER, E(1));
    await p.router.connect(p.alice).buyOn(addr, STOCK, E(1), 0, p.alice.address);
  });

  it("a dollar-paired coin uses the one-hop route", async () => {
    const { coin, addr } = await launch(p, { quote: USD });
    const preview: bigint = await p.router.connect(p.carol).previewVia.staticCall(addr, USD, shortRoute, true, E(0.02));
    await p.router.connect(p.carol).buyVia(addr, USD, shortRoute, preview, p.carol.address, { value: E(0.02) });
    expect(await coin.balanceOf(p.carol.address)).to.equal(preview);
  });

  it("the flywheel converts stock fees to ETH along the route, never under its floor", async () => {
    const FURNACE = await p.furnace.getAddress();
    await p.factory.connect(p.admin).setFeeRecipient(FURNACE);
    await p.furnace.connect(p.admin).setKeeper(p.keeper.address);
    // the flywheel buys back an ETH-paired coin through the router, and reads prices from its factory
    const official = await launch(p, {});
    await p.furnace.connect(p.admin).setTarget(p.ROUTER, official.addr);
    const { addr } = await launch(p, { quote: STOCK });
    await p.router.connect(p.alice).buyVia(addr, STOCK, route, 0, p.alice.address, { value: E(0.2) });
    await p.factory.pushPlatformFees([addr]);
    const held: bigint = await stock.balanceOf(FURNACE);
    expect(held).to.be.gt(0n);

    await expect(p.furnace.connect(p.keeper).convert(STOCK, held, 0)).to.be.revertedWithCustomError(p.furnace, "NoRoute");
    await p.furnace.connect(p.admin).setRoute(STOCK, route);
    const reference: bigint = await p.furnace.referenceEth(STOCK, held);
    const before: bigint = await p.furnace.pending();
    await p.furnace.connect(p.keeper).convert(STOCK, held, 0);
    const out = (await p.furnace.pending()) - before;
    expect(await stock.balanceOf(FURNACE)).to.equal(0n);
    expect(out).to.be.gte((reference * 9n) / 10n).and.lte(reference);

    // with a price on file far above the market, the swap would come in under the floor and is refused
    await p.router.connect(p.alice).buyVia(addr, STOCK, route, 0, p.alice.address, { value: E(0.2) });
    await p.factory.pushPlatformFees([addr]);
    await p.factory.connect(p.admin).setQuoteAsset(STOCK, true, 200n * 10n ** 8n, ethers.ZeroAddress);
    const more: bigint = await stock.balanceOf(FURNACE);
    await expect(p.furnace.connect(p.keeper).convert(STOCK, more, 0)).to.be.reverted;
    await p.factory.connect(p.admin).setQuoteAsset(STOCK, true, 100n * 10n ** 8n, ethers.ZeroAddress);
  });
});
