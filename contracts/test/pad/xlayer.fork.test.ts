import { expect } from "chai";
import { ethers, network } from "hardhat";
import { XLAYER, XLAYER_PAIRS, deployStack, readFeedUsd8 } from "../../scripts/pad-lib";

/**
 * The launchpad on a fork of X Layer mainnet, deployed as Dokex's will be (no liquidity lock, as Launchlab's):
 * a coin on OKB bought with the chain's own coin and sold back for it, and a coin on each dollar in XLAYER_PAIRS,
 * against the real token: listed, launched on, bought with, sold into, and the fees landing in that asset.
 *
 *   FORK=1 FORK_CHAIN=xlayer npx hardhat --config hardhat.config.pad.ts test test/pad/xlayer.fork.test.ts
 */
const run = process.env.FORK === "1" && process.env.FORK_CHAIN === "xlayer" ? describe : describe.skip;
const ERC20 = [
  "function symbol() view returns (string)", "function decimals() view returns (uint8)", "function balanceOf(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)",
];
// where OpenZeppelin's upgradeable ERC-20 keeps its balances
const OZ_ERC20_SLOT = 0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00n;
const lettersOnly = (text: string) => text.split("").filter((ch) => (ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9")).join("");

run("Pad on a fork of X Layer mainnet", function () {
  this.timeout(1_800_000);
  let s: Awaited<ReturnType<typeof deployStack>>;
  let c: any, admin: any, creator: any, alice: any;
  const rows: Record<string, string>[] = [];

  /** Give `who` a balance of a token by writing its storage: tries the usual places a balance mapping lives. */
  const deal = async (token: any, who: string, amount: bigint) => {
    const addr = await token.getAddress();
    const key = (slot: bigint) => ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [who, slot]));
    for (const slot of [OZ_ERC20_SLOT, 0n, 1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 9n, 10n, 51n, 101n, 201n]) {
      const k = key(slot);
      const before = await ethers.provider.getStorage(addr, k);
      await network.provider.send("hardhat_setStorageAt", [addr, k, ethers.zeroPadValue(ethers.toBeHex(amount), 32)]);
      if ((await token.balanceOf(who)) === amount) return true;
      await network.provider.send("hardhat_setStorageAt", [addr, k, before]);
    }
    return false;
  };

  before(async () => {
    expect(Number((await ethers.provider.getNetwork()).chainId)).to.equal(XLAYER.chainId);
    [, creator, alice] = await ethers.getSigners();
    await ethers.provider.send("evm_mine", []);
    const feedUsd8 = await readFeedUsd8(XLAYER.ethUsdFeed);
    expect(feedUsd8, "the OKB / USD feed answers").to.be.gt(0n);
    s = await deployStack({
      poolManager: XLAYER.poolManager, weth: XLAYER.weth, wethFeed: XLAYER.ethUsdFeed, wethUsd8: feedUsd8, admin: XLAYER.admin,
      attester: XLAYER.admin, startMcapUsd8: 5_000n * 10n ** 8n, launchFee: 0n, platformBps: 2000, swapRouter: ethers.ZeroAddress,
      minLpLock: 0,
    });
    c = s.contracts;
    await network.provider.request({ method: "hardhat_impersonateAccount", params: [ethers.getAddress(XLAYER.admin)] });
    await network.provider.send("hardhat_setBalance", [ethers.getAddress(XLAYER.admin), "0x56BC75E2D63100000"]);
    admin = await ethers.getSigner(ethers.getAddress(XLAYER.admin));
  });

  it("OKB: launch as the site's form does, buy with OKB, sell back for OKB, claim the fees", async () => {
    expect(Number(await c.factory.lpLock()), "no liquidity lock, as on Launchlab").to.equal(0);
    const wokb: any = new ethers.Contract(XLAYER.weth, ERC20, alice);
    expect(await wokb.symbol()).to.equal("WOKB");
    const okbUsd8: bigint = await c.factory.ethUsd8();
    // the site's form: the snipe tax on (90% falling to nothing over ten seconds), a 2% creator fee, nothing else
    const p = {
      name: "Okb Test", symbol: "OKBT", metadataURI: "", quote: XLAYER.weth, markets: [],
      modules: (1 << 0) | (1 << 23) | (1 << 15), hookTaxBps: 200, dynMaxBps: 0, dynSigmaBps: 0, snipeBps: 9000, snipeWindow: 10, maxTxBps: 0, maxTxLiftTicks: 0,
      sinks: [{ kind: 4, bps: 10_000, target: ethers.ZeroAddress }], plugins: [], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n,
    };
    const rc = await (await c.factory.connect(creator).launch(p)).wait();
    const ev = rc.logs.map((l: any) => { try { return c.factory.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "Launched");
    const coin: any = await ethers.getContractAt("PadCoinPlus", ev.args.token);
    // past the snipe window, so the buy pays the plain fees
    await ethers.provider.send("evm_increaseTime", [30]); await ethers.provider.send("evm_mine", []);
    const spend = (25n * 10n ** 8n * 10n ** 18n) / okbUsd8; // about $25 of OKB
    const okb0 = await ethers.provider.getBalance(alice.address);
    await (await c.router.connect(alice).buy(ev.args.token, 0, alice.address, { value: spend })).wait();
    const got: bigint = await coin.balanceOf(alice.address);
    const share = Number(got) / 1e27;
    expect(share, "the opening price matches a $5,000 market cap").to.be.within(0.0042, 0.0050);
    await (await coin.connect(alice).approve(s.addresses.router, got)).wait();
    const okb1 = await ethers.provider.getBalance(alice.address);
    await (await c.router.connect(alice).sell(ev.args.token, got, 0, alice.address)).wait();
    const okb2 = await ethers.provider.getBalance(alice.address);
    expect(okb2, "the sale paid out in OKB itself").to.be.gt(okb1);
    expect(await coin.balanceOf(alice.address)).to.equal(0n);
    const owed: bigint = await c.bank.creatorFees(ev.args.poolId);
    expect(owed, "creator fees accrued").to.be.gt(0n);
    const before = await wokb.balanceOf(creator.address);
    await (await c.bank.connect(creator).claimCreatorFees(ev.args.token)).wait();
    expect((await wokb.balanceOf(creator.address)) - before).to.be.gte(owed);
    rows.push({ pair: "OKB", decimals: "18", price: `$${(Number(okbUsd8) / 1e8).toFixed(2)}`, source: "feed", "supply bought for $25": `${(share * 100).toFixed(3)}%`, "launch gas": rc.gasUsed.toString(), "creator fee": `${ethers.formatEther(owed)} WOKB`, "round trip cost": `${ethers.formatEther(okb0 - okb2)} OKB` } as any);
  });

  for (const pair of XLAYER_PAIRS) {
    it(`${pair.symbol}: list, launch, buy and sell`, async () => {
      const token: any = new ethers.Contract(pair.address, ERC20, alice);
      const symbol = (await token.symbol()).replace("₮", "T");
      const decimals = Number(await token.decimals());
      expect(symbol, "the address is the asset we think it is").to.equal(pair.symbol.replace("₮", "T"));
      expect(decimals).to.equal(pair.decimals);

      // the price: the feed where Ink has one, otherwise a price on file
      const feedUsd8 = pair.feed ? await readFeedUsd8(pair.feed) : 0n;
      if (pair.feed) expect(feedUsd8, "its USD feed answers").to.be.gt(0n);
      const onFile = pair.usd > 0 ? BigInt(Math.round(pair.usd * 1e8)) : 200n * 10n ** 8n; // a stand-in for the stocks with no feed
      await (await c.factory.connect(admin).setQuoteAsset(pair.address, true, onFile, pair.feed || ethers.ZeroAddress)).wait();
      const usd8: bigint = await c.factory.quoteUsd8(pair.address);
      expect(usd8).to.be.gt(0n);

      // launch on it: a 2% hook tax that goes to the creator
      const p = {
        name: `On ${pair.symbol}`, symbol: `P${lettersOnly(pair.symbol).slice(0, 8).toUpperCase()}`, metadataURI: "", quote: pair.address, markets: [],
        modules: (1 << 23) | (1 << 15), hookTaxBps: 200, dynMaxBps: 0, dynSigmaBps: 0, snipeBps: 0, snipeWindow: 0, maxTxBps: 0, maxTxLiftTicks: 0,
        sinks: [{ kind: 4, bps: 10_000, target: ethers.ZeroAddress }], plugins: [], vesting: "0x", airdrop: "0x", evolve: "0x", dao: "0x", devBuy: 0n,
      };
      const rc = await (await c.factory.connect(creator).launch(p)).wait();
      const ev = rc.logs.map((l: any) => { try { return c.factory.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "Launched");
      const coin: any = await ethers.getContractAt("PadCoinPlus", ev.args.token);

      // buy about $25 worth with the real token, then sell half back
      const spend = (25n * 10n ** 8n * 10n ** BigInt(decimals)) / usd8;
      expect(await deal(token, alice.address, spend), `could give the test wallet ${pair.symbol}`).to.equal(true);
      await (await token.approve(s.addresses.router, spend)).wait();
      await (await c.router.connect(alice).buyOn(ev.args.token, pair.address, spend, 0, alice.address)).wait();
      const got: bigint = await coin.balanceOf(alice.address);
      expect(got, "the buy returned coins").to.be.gt(0n);
      expect(await token.balanceOf(alice.address)).to.equal(0n);
      // $25 into a $5,000 coin should buy close to 0.5% of the supply, less the 3% fees: this checks the opening price
      const share = Number(got) / 1e27;
      expect(share, "the opening price matches a $5,000 market cap").to.be.within(0.0042, 0.0050);

      await ethers.provider.send("evm_mine", []);
      await (await coin.connect(alice).approve(s.addresses.router, got / 2n)).wait();
      await (await c.router.connect(alice).sellOn(ev.args.token, pair.address, got / 2n, 0, alice.address)).wait();
      const back: bigint = await token.balanceOf(alice.address);
      expect(back, "the sell paid out in the pair asset").to.be.gt(0n);
      expect(back).to.be.lt(spend);

      // the fees of both trades are owed in that asset, and the creator can take theirs
      const owed: bigint = await c.bank.creatorFees(ev.args.poolId);
      expect(owed, "creator fees accrued in the pair asset").to.be.gt(0n);
      const before = await token.balanceOf(creator.address);
      await (await c.bank.connect(creator).claimCreatorFees(ev.args.token)).wait();
      expect((await token.balanceOf(creator.address)) - before).to.be.gte(owed);

      rows.push({
        pair: pair.symbol, decimals: String(decimals), price: `$${(Number(usd8) / 1e8).toLocaleString("en-US", { maximumFractionDigits: 4 })}`,
        source: pair.feed ? (feedUsd8 === usd8 ? "feed" : "feed stale, on file") : "on file", "supply bought for $25": `${(share * 100).toFixed(3)}%`,
        "launch gas": rc.gasUsed.toString(), "creator fee": `${ethers.formatUnits(owed, decimals)} ${pair.symbol}`,
      });
    });
  }

  after(() => { if (rows.length) console.table(rows); });
});
