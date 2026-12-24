import { expect } from "chai";
import { ethers } from "hardhat";
import { deployPad, launch, type Pad } from "./fixture";

/**
 * The opening price on pair assets with few decimals or a high price. A coin
 * always opens at the same market cap in USD, whatever it is paired with.
 */
describe("pad: opening price on any pair asset", () => {
  let p: Pad;
  const cases: { name: string; decimals: number; usd: number }[] = [
    { name: "a 6-decimal dollar a hair above $1", decimals: 6, usd: 1.0001 },
    { name: "a 6-decimal dollar a hair under $1", decimals: 6, usd: 0.9988 },
    { name: "an 8-decimal bitcoin", decimals: 8, usd: 48_137.37 },
    { name: "an 18-decimal stock", decimals: 18, usd: 743.11 },
    { name: "an 18-decimal token worth a hundredth of a cent", decimals: 18, usd: 0.0001 },
    { name: "a 2-decimal token worth $1", decimals: 2, usd: 1 },
  ];

  before(async () => { p = await deployPad(); });

  for (const [i, k] of cases.entries()) {
    it(`${k.name} opens at $5,000 and trades`, async () => {
      const token: any = await p.d("MockToken", `Pair ${i}`, `PR${i}`, k.decimals);
      const addr = await token.getAddress();
      const usd8 = BigInt(Math.round(k.usd * 1e8));
      await p.factory.connect(p.admin).setQuoteAsset(addr, true, usd8, ethers.ZeroAddress);

      const { addr: coinAddr, id } = await launch(p, { quote: addr, name: `Coin ${i}`, symbol: `C${i}` });
      const coin: any = await ethers.getContractAt("PadCoin", coinAddr);

      // the market cap the pool opens at, from the lens
      const view = await p.lens.coin(coinAddr);
      const fdvUsd = Number(view.markets[0].fdvUsd8) / 1e8;
      // one tick spacing of the pool is the only rounding left: about 2%
      expect(fdvUsd, "opening market cap in USD").to.be.within(4_890, 5_110);

      // $50 of the pair asset buys close to 1% of the supply, less the 1% fee
      const spend = (50n * 10n ** 8n * 10n ** BigInt(k.decimals)) / usd8;
      await token.mint(p.alice.address, spend);
      await token.connect(p.alice).approve(await p.router.getAddress(), spend);
      await p.router.connect(p.alice).buyOn(coinAddr, addr, spend, 0, p.alice.address);
      const share = Number(await coin.balanceOf(p.alice.address)) / 1e27;
      expect(share, "share of the supply bought for $50").to.be.within(0.0093, 0.0102);

      // and it sells back into the same asset
      const half = (await coin.balanceOf(p.alice.address)) / 2n;
      await ethers.provider.send("evm_mine", []);
      await coin.connect(p.alice).approve(await p.router.getAddress(), half);
      await p.router.connect(p.alice).sellOn(coinAddr, addr, half, 0, p.alice.address);
      expect(await token.balanceOf(p.alice.address)).to.be.gt(0n);
      expect(await p.bank.creatorFees(id)).to.be.gt(0n);
    });
  }
});
