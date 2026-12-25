import { expect } from "chai";
import { ethers, network } from "hardhat";
import { INK, INK_ROUTES, deployStack, readFeedUsd8, routeFor } from "../../scripts/pad-lib";

/**
 * Coins paired with a stock or a dollar, bought and sold with ETH along a
 * route through the stock venue's own Uniswap v4 pools on Ink, and the
 * flywheel turning its stock fees back into ETH along the same route.
 *
 *   FORK=1 INK_FORK_BLOCK=<block> npx hardhat --config hardhat.config.pad.ts test test/pad/ink.routes.fork.test.ts
 */
const run = process.env.FORK === "1" ? describe : describe.skip;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function decimals() view returns (uint8)", "function symbol() view returns (string)"];
const E = (n: string | number) => ethers.parseEther(String(n));

run("Pad ETH routes on a fork of Ink mainnet", function () {
  this.timeout(1_800_000);
  let s: Awaited<ReturnType<typeof deployStack>>;
  let c: any, admin: any, keeper: any, creator: any, alice: any;
  let ethUsd8: bigint;
  const rows: Record<string, string>[] = [];

  /** The price of a pool on Ink's PoolManager, as currency1 per currency0 in raw units times 2^192. */
  const sqrtPriceOf = async (key: { currency0: string; currency1: string; fee: number; tickSpacing: number; hooks: string }) => {
    const id = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "address", "uint24", "int24", "address"], [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
    const slot = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["bytes32", "uint256"], [id, 6]));
    const pm = new ethers.Contract(INK.poolManager, ["function extsload(bytes32) view returns (bytes32)"], ethers.provider);
    return BigInt(await pm.extsload(slot)) & ((1n << 160n) - 1n);
  };

  /** What 1 whole unit of the route's last asset is worth in USD (8 decimals), read hop by hop from the venue's pools. */
  const venueUsd8 = async (symbol: string) => {
    const r = INK_ROUTES[symbol];
    let cur = INK.weth.toLowerCase();
    // value of one raw unit of `cur` in raw WETH, times 1e36 to keep precision
    let weiPerUnitX36 = 10n ** 36n;
    for (const key of r.hops) {
      const sqrt = await sqrtPriceOf(key);
      const zeroForOne = key.currency0.toLowerCase() === cur;
      const next = zeroForOne ? key.currency1 : key.currency0;
      // raw next per raw cur
      const num = zeroForOne ? sqrt * sqrt : 1n << 192n;
      const den = zeroForOne ? 1n << 192n : sqrt * sqrt;
      weiPerUnitX36 = (weiPerUnitX36 * den) / num;
      cur = next.toLowerCase();
    }
    const token = new ethers.Contract(cur, ERC20, ethers.provider);
    const decimals = BigInt(await token.decimals());
    return (weiPerUnitX36 * 10n ** decimals * ethUsd8) / 10n ** 36n / 10n ** 18n;
  };

  before(async () => {
    expect(Number((await ethers.provider.getNetwork()).chainId)).to.equal(INK.chainId);
    [, creator, alice] = await ethers.getSigners();
    await ethers.provider.send("evm_mine", []);
    ethUsd8 = await readFeedUsd8(INK.ethUsdFeed);
    s = await deployStack({
      poolManager: INK.poolManager, weth: INK.weth, wethFeed: INK.ethUsdFeed, wethUsd8: ethUsd8, admin: INK.admin,
      attester: INK.admin, startMcapUsd8: 5_000n * 10n ** 8n, launchFee: 0n, platformBps: 2000, swapRouter: ethers.ZeroAddress,
    });
    c = s.contracts;
    for (const who of [INK.admin, INK.keeper]) {
      await network.provider.request({ method: "hardhat_impersonateAccount", params: [ethers.getAddress(who)] });
      await network.provider.send("hardhat_setBalance", [ethers.getAddress(who), "0x56BC75E2D63100000"]);
    }
    admin = await ethers.getSigner(ethers.getAddress(INK.admin));
    keeper = await ethers.getSigner(ethers.getAddress(INK.keeper));
    await (await c.factory.connect(admin).setFeeRecipient(s.addresses.furnace)).wait();
    await (await c.furnace.connect(admin).setKeeper(keeper.address)).wait();
    // the flywheel buys back an ETH-paired coin through the router, and reads prices from its factory
    const official = {
      name: "Official", symbol: "OFF", metadataURI: "", quote: INK.weth, markets: [], modules: 0, hookTaxBps: 0, dynMaxBps: 0, dynSigmaBps: 0,
      snipeBps: 0, snipeWindow: 0, maxTxBps: 0, maxTxLiftTicks: 0, sinks: [], plugins: [], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n,
    };
    const rc = await (await c.factory.connect(creator).launch(official)).wait();
    const ev = rc.logs.map((l: any) => { try { return c.factory.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "Launched");
    await (await c.furnace.connect(admin).setTarget(s.addresses.router, ev.args.token)).wait();
  });

  for (const symbol of Object.keys(INK_ROUTES)) {
    it(`${symbol}: buy and sell with ETH along the route, then the flywheel converts its fees`, async () => {
      const r = INK_ROUTES[symbol];
      const route = routeFor(symbol)!;
      const token: any = new ethers.Contract(r.asset, ERC20, ethers.provider);
      expect(await token.symbol()).to.equal(symbol);
      const decimals = Number(await token.decimals());

      // the admin lists the asset at the venue's own price
      const usd8 = await venueUsd8(symbol);
      expect(usd8, "the venue pools give a price").to.be.gt(0n);
      await (await c.factory.connect(admin).setQuoteAsset(r.asset, true, usd8, ethers.ZeroAddress)).wait();

      const p = {
        name: `Via ${symbol}`, symbol: "VIA", metadataURI: "", quote: r.asset, markets: [],
        modules: (1 << 23) | (1 << 15), hookTaxBps: 200, dynMaxBps: 0, dynSigmaBps: 0, snipeBps: 0, snipeWindow: 0, maxTxBps: 0, maxTxLiftTicks: 0,
        sinks: [{ kind: 4, bps: 10_000, target: ethers.ZeroAddress }], plugins: [], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n,
      };
      const rc = await (await c.factory.connect(creator).launch(p)).wait();
      const ev = rc.logs.map((l: any) => { try { return c.factory.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "Launched");
      const coin: any = await ethers.getContractAt("PadCoinPlus", ev.args.token);

      // buy with ETH: the wallet's own holding of the pair asset is not touched. (It is not always zero:
      // when the pair tests run first in the same process, they leave some in this wallet.)
      const walletHeld: bigint = await token.balanceOf(alice.address);
      const spend = E(0.02);
      const preview: bigint = await c.router.connect(alice).previewVia.staticCall(ev.args.token, r.asset, route, true, spend);
      expect(preview, "the preview answers").to.be.gt(0n);
      const buyRc = await (await c.router.connect(alice).buyVia(ev.args.token, r.asset, route, (preview * 99n) / 100n, alice.address, { value: spend })).wait();
      const got: bigint = await coin.balanceOf(alice.address);
      expect(got).to.equal(preview);
      expect(await token.balanceOf(alice.address)).to.equal(walletHeld);
      // $31 of ETH into a $5,000 coin: about 0.6% of the supply, less the fees on the way
      const usdIn = (Number(spend) / 1e18) * (Number(ethUsd8) / 1e8);
      const share = Number(got) / 1e27;
      expect(share / (usdIn / 5000), "coins bought against the ETH spent").to.be.within(0.9, 1.0);

      // sell half for ETH
      await ethers.provider.send("evm_mine", []);
      await (await coin.connect(alice).approve(s.addresses.router, got / 2n)).wait();
      const sellPreview: bigint = await c.router.connect(alice).previewVia.staticCall(ev.args.token, r.asset, route, false, got / 2n);
      const before = await ethers.provider.getBalance(alice.address);
      const sellRc = await (await c.router.connect(alice).sellVia(ev.args.token, r.asset, got / 2n, route, (sellPreview * 99n) / 100n, alice.address)).wait();
      const ethBack = (await ethers.provider.getBalance(alice.address)) - before + sellRc.gasUsed * sellRc.gasPrice;
      expect(ethBack).to.equal(sellPreview);
      expect(ethBack).to.be.gt(spend / 3n).and.lt(spend / 2n);

      // a route that does not end at the pair asset is refused
      const wrong = routeFor(symbol === "USDG" ? "wSPYx" : "USDG")!;
      await expect(c.router.connect(alice).buyVia(ev.args.token, r.asset, wrong, 0, alice.address, { value: spend })).to.be.reverted;

      // the platform's share of the fees is in the pair asset; the flywheel swaps it to ETH along the same route
      await (await c.factory.pushPlatformFees([ev.args.token])).wait();
      const held: bigint = await token.balanceOf(s.addresses.furnace);
      expect(held, "the Furnace holds the pair asset").to.be.gt(0n);
      await expect(c.furnace.connect(keeper).convert(r.asset, held, 0)).to.be.revertedWithCustomError(c.furnace, "NoRoute");
      await (await c.furnace.connect(admin).setRoute(r.asset, route)).wait();
      const reference: bigint = await c.furnace.referenceEth(r.asset, held);
      const pendingBefore: bigint = await c.furnace.pending();
      await (await c.furnace.connect(keeper).convert(r.asset, held, 0)).wait();
      const converted = (await c.furnace.pending()) - pendingBefore;
      expect(await token.balanceOf(s.addresses.furnace)).to.equal(0n);
      expect(converted, "at least 90% of the reference price").to.be.gte((reference * 9n) / 10n);

      rows.push({
        pair: symbol, hops: String(r.hops.length), price: `$${(Number(usd8) / 1e8).toFixed(2)}`, "buy gas": buyRc.gasUsed.toString(), "sell gas": sellRc.gasUsed.toString(),
        "ETH back for half": ethers.formatEther(ethBack), "fees converted": `${ethers.formatUnits(held, decimals)} ${symbol} -> ${ethers.formatEther(converted)} ETH`,
        "vs reference": `${((Number(converted) / Number(reference)) * 100).toFixed(1)}%`,
      });
    });
  }

  after(() => { if (rows.length) console.table(rows); });
});
